/* RecipeSnap – popup logic */
(() => {
  const { scaleIngredient, formatQuantity } = window.RecipeScaler;
  const STORAGE_KEY = 'recipesnap.recipes';

  // ---------- tiny DOM helper (always uses textContent – page data is untrusted) ----------
  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
      else if (k === 'text') node.textContent = v;
      else node.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) {
      if (c == null || c === false) continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  }
  const $ = (sel) => document.querySelector(sel);
  const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '');

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), 1800);
  }

  function fmtMinutes(m) {
    if (!m) return '';
    const h = Math.floor(m / 60), min = m % 60;
    if (h && min) return `${h} hr ${min} min`;
    if (h) return `${h} hr`;
    return `${min} min`;
  }

  // ---------- storage ----------
  async function loadSaved() {
    const data = await chrome.storage.local.get(STORAGE_KEY);
    return data[STORAGE_KEY] || {};
  }
  async function writeSaved(map) {
    await chrome.storage.local.set({ [STORAGE_KEY]: map });
    updateCount(map);
  }
  function updateCount(map) {
    $('#saved-count').textContent = Object.keys(map).length;
  }
  function recipeId(r) {
    const s = (r.url || '').split('#')[0] + '|' + (r.name || '');
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
    return 'r' + (h >>> 0).toString(36);
  }

  // ---------- tabs ----------
  document.querySelectorAll('.tab').forEach((btn) => btn.addEventListener('click', () => showTab(btn.dataset.tab)));
  function showTab(name) {
    document.querySelectorAll('.tab').forEach((b) => {
      const on = b.dataset.tab === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on);
    });
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
    if (name === 'saved') { closeDetail(); renderSavedList(); }
  }

  // ---------- recipe renderer (shared by both views) ----------
  // opts: { savedMap, onSavedChange, showDelete }
  function renderRecipe(container, recipe, opts = {}) {
    const base = recipe.servings && recipe.servings > 0 ? recipe.servings : null;
    const state = {
      servings: recipe._servings || base || 1,
      checked: new Set()
    };
    const id = recipeId(recipe);

    container.replaceChildren();

    if (safeUrl(recipe.image)) {
      const img = el('img', { class: 'recipe-hero', src: recipe.image, alt: '' });
      img.addEventListener('error', () => img.remove());
      container.append(img);
    }

    container.append(el('h2', { class: 'recipe-title', text: recipe.name }));

    const metaBits = [];
    if (recipe.source) {
      metaBits.push(safeUrl(recipe.url)
        ? el('a', { href: recipe.url, target: '_blank', rel: 'noopener', text: recipe.source })
        : recipe.source);
    }
    if (recipe.author) metaBits.push(' · by ' + recipe.author);
    if (metaBits.length) container.append(el('div', { class: 'recipe-meta' }, metaBits));
    if (recipe.description) container.append(el('p', { class: 'recipe-desc', text: recipe.description }));

    // Time chips
    const chips = el('div', { class: 'chips' });
    const addChip = (label, mins) => { if (mins) chips.append(el('div', { class: 'chip' }, label, el('strong', { text: fmtMinutes(mins) }))); };
    addChip('Prep', recipe.prepTime);
    addChip('Cook', recipe.cookTime);
    addChip('Total', recipe.totalTime);
    if (!chips.children.length) chips.append(el('div', { class: 'chip' }, 'Time', el('strong', { text: 'Not listed' })));
    container.append(chips);

    // Actions
    const actions = el('div', { class: 'actions' });
    const saveBtn = el('button', { class: 'btn primary' });
    const setSaveState = (saved) => {
      saveBtn.className = 'btn ' + (saved ? 'saved' : 'primary');
      saveBtn.textContent = saved ? '♥ Saved' : '♡ Save recipe';
      saveBtn.title = saved ? 'Click to remove from favourites' : 'Save to your favourites';
    };
    saveBtn.addEventListener('click', async () => {
      const map = await loadSaved();
      if (map[id]) {
        delete map[id];
        await writeSaved(map);
        setSaveState(false);
        toast('Removed from saved recipes');
        if (opts.onSavedChange) opts.onSavedChange(false);
      } else {
        const copy = { ...recipe };
        delete copy._servings;
        map[id] = { ...copy, id, savedAt: Date.now() };
        await writeSaved(map);
        setSaveState(true);
        toast('Saved to your recipes');
        if (opts.onSavedChange) opts.onSavedChange(true);
      }
    });
    loadSaved().then((m) => setSaveState(!!m[id]));
    actions.append(saveBtn);

    const copyBtn = el('button', { class: 'btn', title: 'Copy recipe as text', text: '⧉ Copy' });
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(recipeAsText(recipe, state.servings / (base || 1), state.servings, base));
        toast('Recipe copied');
      } catch (_) { toast('Could not copy'); }
    });
    actions.append(copyBtn);

    if (safeUrl(recipe.url) && opts.showOpen) {
      actions.append(el('a', { class: 'btn', href: recipe.url, target: '_blank', rel: 'noopener', text: '↗ Open page' }));
    }
    container.append(actions);

    // Servings control
    const step = base ? 1 : 0.5;
    const min = base ? 1 : 0.5;
    const input = el('input', { class: 'servings-input', type: 'number', min, step, 'aria-label': base ? 'Servings' : 'Batch multiplier' });
    const minus = el('button', { class: 'step-btn', 'aria-label': 'Decrease', text: '−' });
    const plus = el('button', { class: 'step-btn', 'aria-label': 'Increase', text: '+' });
    const reset = el('button', { class: 'reset', text: 'reset' });
    const sub = el('small');
    const servBox = el('div', { class: 'servings' },
      el('div', { class: 'servings-label' }, base ? 'Servings' : 'Batch size', sub),
      el('div', { class: 'stepper' }, minus, input, plus, reset)
    );
    container.append(servBox);

    // Ingredients
    const ingTitle = el('h3', { class: 'section-title' }, `Ingredients (${recipe.ingredients.length})`, el('small', { text: 'tap to tick off' }));
    const ingList = el('ul', { class: 'ingredients' });
    container.append(ingTitle, ingList);

    function renderIngredients() {
      const factor = state.servings / (base || 1);
      ingList.replaceChildren();
      recipe.ingredients.forEach((line, i) => {
        const s = scaleIngredient(line, factor);
        const cb = el('input', { type: 'checkbox', 'aria-label': 'Got it' });
        cb.checked = state.checked.has(i);
        const li = el('li', { class: state.checked.has(i) ? 'done' : '' }, cb,
          el('span', {}, s.qty ? el('span', { class: 'qty' + (s.scaled ? ' changed' : ''), text: s.qty }) : null, s.rest));
        const toggle = () => {
          if (state.checked.has(i)) state.checked.delete(i); else state.checked.add(i);
          li.classList.toggle('done'); cb.checked = state.checked.has(i);
        };
        li.addEventListener('click', (e) => { if (e.target !== cb) toggle(); });
        cb.addEventListener('change', () => { toggle(); cb.checked = state.checked.has(i); });
        ingList.append(li);
      });
    }

    function setServings(n) {
      n = Math.max(min, Math.round(n / step) * step);
      if (!isFinite(n)) n = base || 1;
      state.servings = n;
      recipe._servings = n;
      input.value = n;
      minus.disabled = n <= min;
      const original = base || 1;
      reset.hidden = n === original;
      sub.textContent = base
        ? (n === base ? (recipe.yieldText && !/^\d+$/.test(recipe.yieldText) ? recipe.yieldText : 'as written') : `original: ${base}`)
        : (n === 1 ? 'servings not listed' : `×${formatQuantity(n)} original`);
      renderIngredients();
    }
    minus.addEventListener('click', () => setServings(state.servings - step));
    plus.addEventListener('click', () => setServings(state.servings + step));
    reset.addEventListener('click', () => setServings(base || 1));
    input.addEventListener('change', () => setServings(parseFloat(input.value)));
    setServings(state.servings);

    // Instructions
    const steps = recipe.instructions || [];
    container.append(el('h3', { class: 'section-title', text: 'Instructions' }));
    if (steps.length) {
      const ol = el('ol', { class: 'steps' });
      steps.forEach((s) => ol.append(el('li', { class: s.type === 'section' ? 'section' : 'step', text: s.text })));
      container.append(ol);
    } else {
      container.append(el('p', { class: 'recipe-desc', text: 'No step-by-step instructions were found on this page.' }));
    }

    if (recipe.method) container.append(el('div', { class: 'method-note', text: 'Extracted from ' + recipe.method }));
  }

  function recipeAsText(r, factor, servings, base) {
    const lines = [r.name, ''];
    if (base) lines.push(`Servings: ${servings}`);
    const t = [['Prep', r.prepTime], ['Cook', r.cookTime], ['Total', r.totalTime]].filter((x) => x[1]).map((x) => `${x[0]}: ${fmtMinutes(x[1])}`);
    if (t.length) lines.push(t.join(' | '));
    lines.push('', 'INGREDIENTS');
    r.ingredients.forEach((i) => { const s = scaleIngredient(i, factor); lines.push('• ' + (s.qty ? s.qty : '') + s.rest); });
    lines.push('', 'INSTRUCTIONS');
    let n = 0;
    (r.instructions || []).forEach((s) => lines.push(s.type === 'section' ? `\n${s.text}` : `${++n}. ${s.text}`));
    if (r.url) lines.push('', 'Source: ' + r.url);
    return lines.join('\n');
  }

  // ---------- Extract view ----------
  function setStatus(kind, title, text, actionLabel, action) {
    const box = $('#extract-status');
    box.replaceChildren();
    if (!kind) return;
    box.append(kind === 'loading' ? el('div', { class: 'spinner' }) : el('div', { class: 'empty-icon', text: kind === 'error' ? '🍳' : '📖' }));
    if (title) box.append(el('h3', { text: title }));
    if (text) box.append(el('p', { text }));
    if (actionLabel) {
      const b = el('button', { class: 'btn', text: actionLabel });
      b.addEventListener('click', action);
      box.append(b);
    }
  }

  async function extract() {
    $('#extract-result').replaceChildren();
    setStatus('loading', 'Reading recipe…');
    let tab;
    try {
      [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    } catch (_) { /* ignore */ }

    if (!tab || !/^https?:/i.test(tab.url || '')) {
      setStatus('error', 'Open a recipe page first',
        'RecipeSnap works on regular websites. Browser pages like the New Tab page or the Chrome Web Store can’t be read.',
        'View saved recipes', () => showTab('saved'));
      return;
    }

    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['extractor.js']
      });
      const res = results && results[0] && results[0].result;
      if (!res || !res.ok) {
        setStatus('error', 'No recipe found here',
          (res && res.error ? res.error + ' ' : '') + 'Try the AI extraction, or open the full recipe page (not a list or search results).',
          '✨ Extract with AI', aiExtract);
        return;
      }
      setStatus(null);
      renderRecipe($('#extract-result'), res.recipe, { onSavedChange: () => {} });
    } catch (e) {
      setStatus('error', 'Couldn’t read this page',
        'This site doesn’t allow extensions to read its content. ' + (e && e.message ? '(' + e.message + ')' : ''),
        'Try again', extract);
    }
  }

  // ---------- AI extraction (streaming + schema validation + one retry) ----------
  const LLM = window.RecipeLLM;
  const modelSelect = $('#ai-model');
  const aiRunBtn = $('#ai-run');
  let aiController = null;

  async function initAiBar() {
    const settings = await LLM.loadSettings();
    modelSelect.replaceChildren(...Object.entries(settings.models).map(([key, m]) =>
      el('option', { value: key, text: `${m.label} (${m.id})` })));
    modelSelect.value = settings.activeModel;
  }
  modelSelect.addEventListener('change', () => LLM.saveSettings({ activeModel: modelSelect.value }));
  aiRunBtn.addEventListener('click', () => aiExtract());
  $('#ai-settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
  // sidePanel.open() must run straight from the click, so look up the window id beforehand.
  let popupWindowId = null;
  chrome.windows.getCurrent().then((w) => { popupWindowId = w.id; });
  $('#open-agent').addEventListener('click', () => {
    chrome.sidePanel.open({ windowId: popupWindowId }).then(() => window.close(), (e) => toast('Could not open the agent: ' + e.message));
  });

  async function readPageText(tab) {
    const [r] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => ({ text: (document.body && document.body.innerText) || '', title: document.title, url: location.href })
    });
    return r && r.result;
  }

  async function aiExtract() {
    if (aiController) aiController.abort();
    const controller = (aiController = new AbortController());
    const box = $('#ai-stream'), pre = $('#ai-stream-text'), note = $('#ai-stream-note');
    const title = $('#ai-stream-title'), timer = $('#ai-stream-timer');
    $('#extract-result').replaceChildren();
    setStatus(null);

    let tab;
    try { [tab] = await chrome.tabs.query({ active: true, currentWindow: true }); } catch (_) { /* ignore */ }
    if (!tab || !/^https?:/i.test(tab.url || '')) {
      setStatus('error', 'Open a recipe page first', 'AI extraction reads the text of a regular web page.');
      return;
    }

    let page;
    try { page = await readPageText(tab); } catch (e) {
      setStatus('error', 'Couldn’t read this page', (e && e.message) || '', 'Try again', aiExtract);
      return;
    }

    const settings = await LLM.loadSettings();
    const modelKey = modelSelect.value || settings.activeModel;
    const label = settings.models[modelKey].label;

    box.hidden = false;
    pre.textContent = '';
    note.textContent = '';
    note.className = 'ai-note';
    aiRunBtn.disabled = true;
    let lastErrors = [];
    const t0 = performance.now();
    const tick = setInterval(() => { timer.textContent = ((performance.now() - t0) / 1000).toFixed(1) + ' s'; }, 100);

    try {
      const result = await LLM.extractRecipe({
        modelKey, settings, pageText: page.text, title: page.title, signal: controller.signal,
        onAttempt: (n) => {
          title.textContent = `${label} · attempt ${n} of 2 · streaming…`;
          if (n === 2) {
            note.textContent = 'Validation failed, retrying with the errors:\n' + lastErrors.map((e) => '• ' + e).join('\n');
            pre.textContent = '';
          }
        },
        onValidation: (n, v) => { lastErrors = v.errors; },
        onDelta: (d) => { pre.textContent += d; pre.scrollTop = pre.scrollHeight; }
      });
      clearInterval(tick);
      if (controller !== aiController) return;

      const stats = `${result.attempts} attempt${result.attempts > 1 ? 's' : ''} · first token ${fmtSec(result.ttftMs)} · total ${fmtSec(result.latencyMs)} · ` +
        `${result.inputTokens + result.outputTokens} tokens · $${result.cost.toFixed(5)}`;

      if (!result.ok) {
        title.textContent = `${label} · reply failed validation`;
        note.textContent = 'Still invalid after one retry:\n' + result.errors.map((e) => '• ' + e).join('\n') + '\n' + stats;
        return;
      }
      if (!result.data.is_recipe) {
        box.hidden = true;
        setStatus('error', 'No recipe on this page', `${label} read the page and found no recipe. (${stats})`, 'Try again', aiExtract);
        return;
      }
      title.textContent = `${label} · valid JSON ✓`;
      box.hidden = true;
      const recipe = LLM.toRecipe(result.data, { url: page.url, modelLabel: label });
      const out = $('#extract-result');
      renderRecipe(out, recipe, { onSavedChange: () => {} });
      out.prepend(el('div', { class: 'ai-stats' }, el('span', { class: 'ok', text: 'Schema valid ✓ ' }), stats));
    } catch (e) {
      clearInterval(tick);
      if (e && e.name === 'AbortError') return;
      title.textContent = `${label} · error`;
      note.textContent = (e && e.message) || String(e);
      if (e && e.needsKey) note.textContent += '\nClick ⚙ to open Settings.';
    } finally {
      if (controller === aiController) aiRunBtn.disabled = false;
    }
  }

  function fmtSec(ms) { return ms == null ? '–' : (ms / 1000).toFixed(2) + ' s'; }

  // ---------- Saved view ----------
  const searchInput = $('#search');
  searchInput.addEventListener('input', () => renderSavedList());

  function highlight(text, terms) {
    if (!terms.length) return [text];
    const re = new RegExp('(' + terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi');
    return text.split(re).map((part, i) => (i % 2 ? el('mark', { text: part }) : part));
  }

  async function renderSavedList() {
    const map = await loadSaved();
    updateCount(map);
    const list = $('#saved-list');
    list.replaceChildren();

    const q = searchInput.value.trim().toLowerCase();
    // Split on commas or whitespace: every term must match name or an ingredient
    const terms = q ? q.split(/[\s,]+/).filter(Boolean) : [];
    const all = Object.values(map).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));

    if (!all.length) {
      list.append(el('div', { class: 'status' },
        el('div', { class: 'empty-icon', text: '♡' }),
        el('h3', { text: 'No saved recipes yet' }),
        el('p', { text: 'Open a recipe, click RecipeSnap, then “Save recipe”. Your favourites will appear here.' })));
      return;
    }

    const results = [];
    for (const r of all) {
      const name = (r.name || '').toLowerCase();
      const ings = (r.ingredients || []).map((i) => i.toLowerCase());
      const ok = terms.every((t) => name.includes(t) || ings.some((i) => i.includes(t)));
      if (!ok) continue;
      const matchedIngs = terms.length
        ? (r.ingredients || []).filter((i) => terms.some((t) => i.toLowerCase().includes(t) && !name.includes(t)))
        : [];
      results.push({ r, matchedIngs });
    }

    if (!results.length) {
      list.append(el('div', { class: 'status' },
        el('div', { class: 'empty-icon', text: '🔍' }),
        el('h3', { text: 'No matches' }),
        el('p', { text: `No saved recipe has “${searchInput.value.trim()}” in its name or ingredients.` })));
      return;
    }

    for (const { r, matchedIngs } of results) {
      const thumb = safeUrl(r.image)
        ? el('img', { class: 'thumb', src: r.image, alt: '' })
        : el('div', { class: 'thumb', text: '🍲' });
      if (thumb.tagName === 'IMG') thumb.addEventListener('error', () => thumb.replaceWith(el('div', { class: 'thumb', text: '🍲' })));

      const subBits = [r.source, r.totalTime ? fmtMinutes(r.totalTime) : '', `${(r.ingredients || []).length} ingredients`].filter(Boolean);
      const item = el('button', { class: 'saved-item' }, thumb,
        el('div', { class: 'saved-info' },
          el('div', { class: 'saved-name' }, highlight(r.name || 'Untitled', terms)),
          el('div', { class: 'saved-sub', text: subBits.join(' · ') }),
          matchedIngs.length ? el('div', { class: 'saved-match' }, 'Contains: ', highlight(matchedIngs.slice(0, 2).join('; '), terms)) : null));
      item.addEventListener('click', () => openDetail(r.id));
      list.append(item);
    }
  }

  async function openDetail(id) {
    const map = await loadSaved();
    const r = map[id];
    if (!r) return renderSavedList();
    $('#saved-list-wrap').hidden = true;
    const detail = $('#saved-detail');
    detail.hidden = false;
    detail.replaceChildren();

    const back = el('button', { class: 'btn ghost', text: '← All saved' });
    back.addEventListener('click', () => { closeDetail(); renderSavedList(); });
    const del = el('button', { class: 'btn ghost danger', text: '🗑 Delete' });
    del.addEventListener('click', async () => {
      const m = await loadSaved();
      delete m[id];
      await writeSaved(m);
      toast('Recipe deleted');
      closeDetail();
      renderSavedList();
    });
    detail.append(el('div', { class: 'detail-bar' }, back, del));

    const body = el('div');
    detail.append(body);
    renderRecipe(body, { ...r }, { showOpen: true });
    $('main').scrollTop = 0;
  }

  function closeDetail() {
    $('#saved-detail').hidden = true;
    $('#saved-detail').replaceChildren();
    $('#saved-list-wrap').hidden = false;
  }

  // Keep counts in sync if storage changes elsewhere
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[STORAGE_KEY]) updateCount(changes[STORAGE_KEY].newValue || {});
  });

  // ---------- start: one click on the toolbar icon = extract ----------
  loadSaved().then(updateCount);
  initAiBar();
  extract();
})();
