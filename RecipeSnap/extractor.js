/*
 * RecipeSnap – page extractor.
 * Injected into the active tab by the popup (chrome.scripting.executeScript).
 * The value of the final expression is returned to the popup, so it must be
 * plain JSON-serialisable data.
 *
 * Strategy (most reliable first):
 *   1. schema.org Recipe in JSON-LD   (used by most recipe sites & plugins)
 *   2. schema.org Recipe in microdata (itemscope / itemprop)
 *   3. Heuristics: known recipe-plugin markup, then "Ingredients" /
 *      "Instructions" headings followed by lists.
 */
(() => {
  const clean = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

  // Decode entities / strip tags from strings that come from JSON-LD,
  // without executing anything (DOMParser documents are inert).
  const parser = new DOMParser();
  const stripHtml = (s) => {
    if (s == null) return '';
    const str = String(s);
    if (!/[<&]/.test(str)) return clean(str);
    const doc = parser.parseFromString('<body>' + str, 'text/html');
    return clean(doc.body.textContent);
  };

  const asArray = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);

  const hasType = (obj, type) =>
    obj && typeof obj === 'object' &&
    asArray(obj['@type']).some((t) => String(t).toLowerCase() === type.toLowerCase());

  // ---------- time helpers ----------
  // ISO-8601 duration ("PT1H20M", "P0DT0H15M") -> minutes
  function isoToMinutes(v) {
    if (!v) return null;
    const m = String(v).trim().match(/^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i);
    if (!m) return textToMinutes(v);
    const mins = (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0) + (+m[4] || 0) / 60;
    return mins > 0 ? Math.round(mins) : null;
  }

  // Free text ("1 hr 20 mins", "45 minutes", "1h30") -> minutes
  function textToMinutes(t) {
    if (!t) return null;
    const s = String(t).toLowerCase();
    let total = 0, found = false;
    const d = s.match(/(\d+(?:\.\d+)?)\s*(?:days?|d\b)/);
    const h = s.match(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h\b|h(?=\d))/);
    const m = s.match(/(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|m\b)/);
    if (d) { total += +d[1] * 1440; found = true; }
    if (h) { total += +h[1] * 60; found = true; }
    if (m) { total += +m[1]; found = true; }
    if (!found) {
      const n = s.match(/^\s*(\d+)\s*$/);
      if (n) { total = +n[1]; found = true; }
    }
    return found && total > 0 ? Math.round(total) : null;
  }

  function parseServings(v) {
    for (const item of asArray(v)) {
      const m = String(item).match(/\d+(?:\.\d+)?/);
      if (m) return parseFloat(m[0]);
    }
    return null;
  }

  function yieldText(v) {
    const arr = asArray(v).map(stripHtml).filter(Boolean);
    // Prefer the most descriptive entry ("4 servings" over "4")
    return arr.sort((a, b) => b.length - a.length)[0] || '';
  }

  function pickImage(v) {
    for (const img of asArray(v)) {
      if (!img) continue;
      if (typeof img === 'string') return absUrl(img);
      if (img.url) return absUrl(asArray(img.url)[0]);
      if (img.contentUrl) return absUrl(img.contentUrl);
      if (img['@id'] && /^https?:/.test(img['@id'])) return img['@id'];
    }
    return '';
  }

  function absUrl(u) {
    if (!u || typeof u !== 'string' || !u.trim()) return '';
    try { return new URL(u.trim(), location.href).href; } catch (_) { return ''; }
  }

  // ---------- instructions normaliser ----------
  // Output: [{ type: 'section', text }, { type: 'step', text }, ...]
  function normaliseInstructions(raw, byId) {
    const out = [];
    const pushText = (t) => {
      const txt = stripHtml(t);
      if (!txt) return;
      // A single blob of text: split into steps on newlines / numbered lines
      const parts = String(t).includes('\n')
        ? String(t).split(/\n+/)
        : txt.split(/(?:^|\s)(?=\d{1,2}[.)]\s+[A-Z])/);
      parts.map(stripHtml).map((p) => p.replace(/^\d{1,2}[.)]\s*/, '')).filter(Boolean)
        .forEach((p) => out.push({ type: 'step', text: p }));
    };
    const walk = (node) => {
      if (node == null) return;
      if (typeof node === 'string') return pushText(node);
      if (Array.isArray(node)) return node.forEach(walk);
      if (typeof node !== 'object') return;
      if (node['@id'] && byId && byId[node['@id']] && byId[node['@id']] !== node && Object.keys(node).length === 1) {
        return walk(byId[node['@id']]);
      }
      if (hasType(node, 'HowToSection') || (node.itemListElement && !node.text)) {
        if (node.name) out.push({ type: 'section', text: stripHtml(node.name) });
        return walk(node.itemListElement);
      }
      if (hasType(node, 'ItemList')) return walk(node.itemListElement);
      const text = node.text || node.description || node.name;
      if (text) {
        const t = stripHtml(text);
        if (t) out.push({ type: 'step', text: t });
      }
    };
    walk(raw);
    return out;
  }

  // ---------- 1. JSON-LD ----------
  function findRecipeObjects(node, acc, seen) {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) { node.forEach((n) => findRecipeObjects(n, acc, seen)); return; }
    if (hasType(node, 'Recipe')) acc.push(node);
    for (const key of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item', 'hasPart', 'about']) {
      if (node[key] && typeof node[key] === 'object') findRecipeObjects(node[key], acc, seen);
    }
  }

  function fromJsonLd() {
    const recipes = [];
    const byId = {};
    document.querySelectorAll('script[type="application/ld+json" i]').forEach((s) => {
      let data;
      try {
        data = JSON.parse(s.textContent.replace(/[\u0000-\u001F]+/g, ' '));
      } catch (_) { return; }
      // Index @id nodes so references can be resolved
      (function index(n) {
        if (!n || typeof n !== 'object') return;
        if (Array.isArray(n)) return n.forEach(index);
        if (n['@id']) byId[n['@id']] = n;
        if (n['@graph']) index(n['@graph']);
      })(data);
      findRecipeObjects(data, recipes, new Set());
    });
    if (!recipes.length) return null;
    // Pick the recipe with the most content
    const score = (r) => asArray(r.recipeIngredient || r.ingredients).length * 2 +
      asArray(r.recipeInstructions).length + (r.name ? 1 : 0);
    const r = recipes.sort((a, b) => score(b) - score(a))[0];

    let author = '';
    const a = asArray(r.author)[0];
    if (a) author = stripHtml(typeof a === 'string' ? a : (byId[a['@id']] || a).name || '');

    return {
      name: stripHtml(r.name || r.headline),
      description: stripHtml(r.description),
      image: pickImage(r.image) || pickImage(r.thumbnailUrl),
      author,
      prepTime: isoToMinutes(r.prepTime),
      cookTime: isoToMinutes(r.cookTime),
      totalTime: isoToMinutes(r.totalTime),
      servings: parseServings(r.recipeYield || r.yield),
      yieldText: yieldText(r.recipeYield || r.yield),
      ingredients: asArray(r.recipeIngredient || r.ingredients).map(stripHtml).filter(Boolean),
      instructions: normaliseInstructions(r.recipeInstructions, byId),
      method: 'structured data (JSON-LD)'
    };
  }

  // ---------- 2. Microdata ----------
  function fromMicrodata() {
    const root = document.querySelector('[itemscope][itemtype*="schema.org/Recipe" i]');
    if (!root) return null;
    // Only props belonging to this scope (not nested itemscopes, e.g. author)
    const props = (name) => Array.from(root.querySelectorAll(`[itemprop~="${name}"]`))
      .filter((el) => {
        const owner = el.hasAttribute('itemscope') ? el.parentElement && el.parentElement.closest('[itemscope]') : el.closest('[itemscope]');
        return owner === root;
      });
    const val = (el) => {
      if (!el) return '';
      return el.getAttribute('content') || el.getAttribute('datetime') ||
        (el.tagName === 'META' ? el.getAttribute('content') : '') ||
        (el.tagName === 'IMG' ? el.src : '') ||
        (el.tagName === 'LINK' ? el.href : '') || el.textContent;
    };
    const first = (name) => val(props(name)[0]);

    const ingredients = [...props('recipeIngredient'), ...props('ingredients')].map((e) => clean(val(e))).filter(Boolean);

    let instructions = [];
    const instEls = props('recipeInstructions');
    instEls.forEach((el) => {
      const lis = el.querySelectorAll('li');
      if (lis.length) lis.forEach((li) => { const t = clean(li.textContent); if (t) instructions.push({ type: 'step', text: t }); });
      else instructions.push(...normaliseInstructions(el.innerText || el.textContent));
    });

    const yieldVal = first('recipeYield');
    return {
      name: clean(first('name')),
      description: clean(first('description')),
      image: absUrl(first('image')) || '',
      author: clean(first('author')),
      prepTime: isoToMinutes(first('prepTime')),
      cookTime: isoToMinutes(first('cookTime')),
      totalTime: isoToMinutes(first('totalTime')),
      servings: parseServings(yieldVal),
      yieldText: clean(yieldVal),
      ingredients,
      instructions,
      method: 'structured data (microdata)'
    };
  }

  // ---------- 3. Heuristics ----------
  const visibleText = (el) => clean(el.innerText || el.textContent);

  function textsFrom(selectorList) {
    for (const sel of selectorList) {
      const els = Array.from(document.querySelectorAll(sel)).filter((e) => !e.closest('nav, footer, header, aside .related, [class*="comment" i]'));
      const texts = els.map(visibleText).filter((t) => t && t.length < 500);
      if (texts.length >= 2) return texts;
    }
    return [];
  }

  const HEADING = 'h1,h2,h3,h4,h5,h6,strong,b,p,span,div';

  // Find a heading-like element whose text matches `re`, then collect the
  // list items (or paragraphs) that follow it until the next heading.
  function listAfterHeading(re) {
    const candidates = Array.from(document.querySelectorAll(HEADING)).filter((el) => {
      if (el.closest('nav, footer, header, [class*="comment" i]')) return false;
      if (el.children.length > 2) return false;
      const t = visibleText(el);
      return t.length < 40 && re.test(t);
    });
    for (const h of candidates) {
      // Walk forward through following siblings (and up the tree if needed)
      let node = h;
      for (let up = 0; up < 3 && node; up++) {
        const items = [];
        let sib = node.nextElementSibling;
        while (sib) {
          if (/^H[1-6]$/.test(sib.tagName) && items.length) break;
          const lis = sib.matches('ul,ol') ? sib.querySelectorAll(':scope > li') : sib.querySelectorAll('li');
          if (lis.length) lis.forEach((li) => { const t = visibleText(li); if (t) items.push(t); });
          else if (sib.tagName === 'P' && items.length < 40) {
            const t = visibleText(sib);
            if (t && t.length < 600) items.push(t);
          }
          if (items.length > 60) break;
          if (/^H[1-6]$/.test(sib.tagName) && !items.length) { /* sub-heading before list, keep going */ }
          sib = sib.nextElementSibling;
        }
        if (items.length >= 2) return items;
        node = node.parentElement;
      }
    }
    return [];
  }

  function findTimeByLabel(labelRe) {
    const body = document.body ? document.body.innerText : '';
    const re = new RegExp(labelRe.source + '\\s*(?:time)?\\s*[:\\-]?\\s*((?:\\d+(?:\\.\\d+)?\\s*(?:days?|hours?|hrs?|h|minutes?|mins?|m)\\b\\s*(?:and\\s*)?)+)', 'i');
    const m = body.match(re);
    return m ? textToMinutes(m[1]) : null;
  }

  function fromHeuristics() {
    let ingredients = textsFrom([
      '.wprm-recipe-ingredient', '.tasty-recipes-ingredients li', '.mv-create-ingredients li',
      '.recipe-ingredients li', '.ingredients-list li', '.ingredient-list li', '.ingredients li',
      '[class*="ingredient" i] li', 'li[class*="ingredient" i]'
    ]);
    if (ingredients.length < 2) ingredients = listAfterHeading(/^ingredients?\b/i);

    let steps = textsFrom([
      '.wprm-recipe-instruction-text', '.tasty-recipes-instructions li', '.mv-create-instructions li',
      '.recipe-instructions li', '.recipe-directions li', '.instructions li', '.directions li', '.method li',
      '[class*="instruction" i] li', '[class*="direction" i] li', 'li[class*="step" i]'
    ]);
    if (steps.length < 2) steps = listAfterHeading(/^(instructions?|directions?|method|steps|preparation|how to make( it)?)\b/i);

    if (ingredients.length < 2) return null;

    const meta = (p) => {
      const el = document.querySelector(`meta[property="${p}"], meta[name="${p}"]`);
      return el ? el.getAttribute('content') : '';
    };
    const h1 = document.querySelector('h1');
    const name = clean((h1 && visibleText(h1)) || meta('og:title') || document.title);

    const bodyText = document.body ? document.body.innerText : '';
    const servMatch = bodyText.match(/(?:serves|servings|yield|makes)\s*[:\-]?\s*(\d+(?:\s*[-–]\s*\d+)?)/i);

    return {
      name,
      description: clean(meta('og:description') || meta('description')),
      image: absUrl(meta('og:image')) || '',
      author: clean(meta('author')),
      prepTime: findTimeByLabel(/prep(?:aration)?/),
      cookTime: findTimeByLabel(/cook(?:ing)?/),
      totalTime: findTimeByLabel(/total/),
      servings: servMatch ? parseServings(servMatch[1]) : null,
      yieldText: servMatch ? clean(servMatch[0]) : '',
      ingredients: [...new Set(ingredients)],
      instructions: [...new Set(steps)].map((t) => ({ type: 'step', text: t.replace(/^\d{1,2}[.)]\s*/, '') })),
      method: 'page layout (best guess)'
    };
  }

  // ---------- run ----------
  try {
    const strategies = [fromJsonLd, fromMicrodata, fromHeuristics];
    let best = null;
    for (const fn of strategies) {
      let r = null;
      try { r = fn(); } catch (e) { r = null; }
      if (r && r.ingredients && r.ingredients.length) {
        // Fill gaps from heuristics (e.g. JSON-LD without instructions)
        if (!best) best = r;
        else {
          for (const k of Object.keys(r)) {
            const empty = best[k] == null || best[k] === '' || (Array.isArray(best[k]) && !best[k].length);
            if (empty && k !== 'method') best[k] = r[k];
          }
        }
        if (best.instructions.length && best.name) break;
      }
    }
    if (!best) return { ok: false, error: 'No recipe found on this page.' };

    if (!best.totalTime && (best.prepTime || best.cookTime)) {
      best.totalTime = (best.prepTime || 0) + (best.cookTime || 0);
    }
    if (!best.name) best.name = clean(document.title) || 'Untitled recipe';
    best.url = location.href;
    best.source = location.hostname.replace(/^www\./, '');
    return { ok: true, recipe: best };
  } catch (e) {
    return { ok: false, error: 'Could not read this page: ' + (e && e.message) };
  }
})();
