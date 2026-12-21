/* RecipeSnap Agent – the custom tools the model can call.
   Each tool has: a name, a description, a JSON schema for its arguments, and a run() function.
   A tool returns a plain object. When something is wrong it returns { error: "..." } with a message
   that tells the model what went wrong AND what to do instead, so it can recover on the next step.

   Needs scaler.js loaded first. Browser-only helpers (reading the tab, chrome.storage) are passed in
   through `env`, so the tools can also be tested in Node. */
(function (root) {
  const { parseQuantity, formatQuantity, scaleIngredient } = root.RecipeScaler;

  // ---------- units and ingredient densities ----------
  const VOLUME_ML = {
    cup: 236.6, tbsp: 14.79, tsp: 4.93, 'fl oz': 29.57, pint: 473.2, quart: 946.4, ml: 1, l: 1000
  };
  const WEIGHT_G = { g: 1, kg: 1000, oz: 28.35, lb: 453.6 };

  const UNIT_ALIASES = [
    [/^(cups?|c)$/, 'cup'], [/^(tablespoons?|tbsps?|tbs|tbl|T)$/, 'tbsp'], [/^(teaspoons?|tsps?|t)$/, 'tsp'],
    [/^(fluid ounces?|fl\.? ?oz)$/, 'fl oz'], [/^(pints?|pt)$/, 'pint'], [/^(quarts?|qt)$/, 'quart'],
    [/^(milliliters?|millilitres?|ml|mls)$/, 'ml'], [/^(liters?|litres?|l)$/, 'l'],
    [/^(grams?|g|gr)$/, 'g'], [/^(kilograms?|kgs?|kilos?)$/, 'kg'], [/^(ounces?|oz)$/, 'oz'], [/^(pounds?|lbs?|lb)$/, 'lb'],
    [/^(sticks?)$/, 'stick'], [/^(cloves?)$/, 'clove'], [/^(cans?|tins?)$/, 'can'], [/^(pinch(es)?)$/, 'pinch']
  ];
  function canonicalUnit(u) {
    const s = String(u || '').trim().replace(/\.$/, '');
    for (const [re, name] of UNIT_ALIASES) if (re.test(s) || re.test(s.toLowerCase())) return name;
    return null;
  }

  // grams per US cup (common kitchen reference values)
  const GRAMS_PER_CUP = [
    [/brown sugar/, 213], [/powdered sugar|icing sugar|confectioner/, 120], [/sugar/, 200],
    [/bread flour/, 127], [/whole wheat flour|atta/, 120], [/flour|maida|all-purpose/, 125],
    [/butter|ghee/, 227], [/oil/, 218], [/honey|maple|syrup|jaggery syrup/, 340],
    [/milk|buttermilk|yogh?urt|curd|cream|stock|broth|water|juice/, 240],
    [/cocoa/, 85], [/oats/, 90], [/rice/, 185], [/salt/, 288], [/baking powder|baking soda/, 220],
    [/cornstarch|corn starch|cornflour/, 128], [/chickpeas|beans|lentils|dal/, 200],
    [/cheese.*(grated|shredded)|(grated|shredded).*cheese/, 100], [/nuts|almonds|cashews|walnuts/, 140],
    [/chocolate chips/, 170], [/raisins/, 150], [/cabbage|spinach|lettuce/, 70], [/coriander|cilantro|basil|parsley/, 16]
  ];
  function gramsPerCup(ingredient) {
    const s = String(ingredient || '').toLowerCase();
    for (const [re, g] of GRAMS_PER_CUP) if (re.test(s)) return g;
    return null;
  }

  const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

  function parseAmount(a) {
    if (typeof a === 'number') return a;
    const q = parseQuantity(String(a || ''));
    return q ? q.value : NaN;
  }

  // ---------- ingredient line parsing (for merging) ----------
  const UNIT_WORD = /^\s*(fluid ounces?|fl\.? ?oz|cups?|c\.|tablespoons?|tbsps?|tbs|teaspoons?|tsps?|pints?|quarts?|milliliters?|millilitres?|ml|liters?|litres?|l|grams?|g|kilograms?|kgs?|ounces?|oz|pounds?|lbs?|sticks?|cloves?|cans?|tins?|pinch(?:es)?)\b\.?\s*/i;

  function parseLine(line) {
    const q = parseQuantity(line);
    if (!q) return { amount: null, unit: '', name: cleanName(line), text: line };
    let rest = q.rest.replace(/^\s*\([^)]*\)\s*/, ' '); // "2 (15 oz) cans beans" -> "cans beans"
    let unit = '';
    const m = rest.match(UNIT_WORD);
    if (m) { unit = canonicalUnit(m[1]) || m[1].toLowerCase(); rest = rest.slice(m[0].length); }
    let amount = q.value2 != null ? q.value2 : q.value; // ranges: buy for the upper end
    return { amount, unit, name: cleanName(rest), text: line };
  }
  function cleanName(s) {
    return String(s).toLowerCase()
      .replace(/\([^)]*\)/g, ' ')
      .split(',')[0]
      .replace(/^\s*(of|x)\s+/, '')
      .replace(/\b(large|medium|small|fresh|ripe|finely|chopped|diced|minced|softened|melted|white|granulated)\b/g, ' ')
      .replace(/\s+/g, ' ').trim()
      .replace(/([^s])s$/, '$1') // eggs -> egg, lemons -> lemon
      .replace(/oe$/, 'o');      // tomatoes -> tomato
  }

  // Display a merged amount: volumes in the handiest unit, counted items rounded up.
  function displayAmount(m) {
    if (m.kind === 'vol') {
      const ml = m.amount;
      if (ml >= VOLUME_ML.cup / 4) return { qty: formatQuantity(ml / VOLUME_ML.cup), unit: 'cup' };
      const tb = formatQuantity(ml / VOLUME_ML.tbsp);
      if (ml >= VOLUME_ML.tbsp && !tb.includes('.')) return { qty: tb, unit: 'tbsp' };
      return { qty: formatQuantity(ml / VOLUME_ML.tsp), unit: 'tsp' };
    }
    if (m.kind === 'wt') return { qty: formatQuantity(m.amount / WEIGHT_G[m.unit]), unit: m.unit };
    if (!m.unit || ['clove', 'can', 'stick'].includes(m.unit)) return { qty: String(Math.ceil(m.amount - 1e-9)), unit: m.unit };
    return { qty: formatQuantity(m.amount), unit: m.unit };
  }
  const plural = (unit, qty) => (unit === 'cup' && !/^(1|[0-9]\/[0-9])$/.test(qty) ? 'cups' : unit);

  // ---------- tool definitions ----------
  function defineTools(env) {
    async function resolveRecipe(ref) {
      if (!ref || ref === 'page' || ref === 'current_page') {
        const r = await env.getPageRecipe();
        if (r.error) return r;
        return { recipe: r.recipe };
      }
      const saved = await env.loadSaved();
      if (saved[ref]) return { recipe: saved[ref] };
      const byName = Object.values(saved).filter((x) => String(x.name).toLowerCase().includes(String(ref).toLowerCase()));
      if (byName.length === 1) return { recipe: byName[0] };
      return {
        error: `No saved recipe with id "${ref}". Call search_saved_recipes first and use the "id" it returns, ` +
          `or use "page" for the recipe on the open tab.`
      };
    }

    return [
      {
        name: 'get_page_recipe',
        description: 'Read the recipe on the web page that is open in the browser right now. Returns its name, servings, times, ingredient lines and steps. Use this whenever the user says "this recipe", "this page" or "the recipe I have open".',
        parameters: { type: 'object', properties: {}, additionalProperties: false },
        async run() {
          const r = await env.getPageRecipe();
          if (r.error) return r;
          const x = r.recipe;
          return {
            name: x.name, url: x.url, servings: x.servings || null,
            prep_minutes: x.prepTime || null, cook_minutes: x.cookTime || null, total_minutes: x.totalTime || null,
            ingredients: x.ingredients, steps: (x.instructions || []).filter((s) => s.type !== 'section').map((s) => s.text)
          };
        }
      },
      {
        name: 'search_saved_recipes',
        description: "Search the user's saved RecipeSnap recipes by name or ingredient. Returns matching recipes with their id, name, servings and ingredient count. Use an empty query to list all saved recipes.",
        parameters: {
          type: 'object',
          properties: { query: { type: 'string', description: 'Words to search for, e.g. "pancakes" or "chickpea". Empty string lists everything.' } },
          required: ['query'], additionalProperties: false
        },
        async run({ query = '' }) {
          const saved = Object.entries(await env.loadSaved());
          if (!saved.length) return { error: 'The user has no saved recipes yet. Tell them to save a recipe with the ♡ Save button (or load the sample recipes), or use get_page_recipe for the open page.' };
          const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
          const hits = saved.filter(([, r]) => {
            const hay = (r.name + ' ' + (r.ingredients || []).join(' ')).toLowerCase();
            return words.every((w) => hay.includes(w));
          });
          if (!hits.length) return { error: `No saved recipe matches "${query}". Saved recipes are: ${saved.map(([, r]) => r.name).join('; ')}. Try one of these names, or a shorter query.` };
          return { count: hits.length, recipes: hits.map(([id, r]) => ({ id, name: r.name, servings: r.servings || null, ingredient_count: (r.ingredients || []).length })) };
        }
      },
      {
        name: 'scale_recipe',
        description: 'Scale every ingredient quantity of a recipe to a new number of servings, with exact fraction maths. Returns the scale factor and the scaled ingredient lines. Always use this instead of scaling quantities yourself.',
        parameters: {
          type: 'object',
          properties: {
            recipe: { type: 'string', description: '"page" for the recipe on the open tab, or a saved recipe id from search_saved_recipes' },
            target_servings: { type: 'number', description: 'How many servings the user wants, e.g. 7' },
            original_servings: { type: 'number', description: 'Only if the recipe does not state its servings: how many it makes' }
          },
          required: ['recipe', 'target_servings'], additionalProperties: false
        },
        async run({ recipe, target_servings, original_servings }) {
          if (!(target_servings > 0)) return { error: `target_servings must be a number above 0, got ${JSON.stringify(target_servings)}.` };
          const r = await resolveRecipe(recipe);
          if (r.error) return r;
          const base = original_servings || r.recipe.servings;
          if (!(base > 0)) return { error: `"${r.recipe.name}" does not say how many servings it makes. Ask the user, or call scale_recipe again with original_servings set.` };
          const factor = target_servings / base;
          const lines = (r.recipe.ingredients || []).map((line) => {
            const s = scaleIngredient(line, factor);
            return s.qty ? (s.qty + s.rest) : line + (factor !== 1 ? ' (adjust to taste)' : '');
          });
          return { name: r.recipe.name, original_servings: base, target_servings, factor: round(factor, 4), ingredients: lines };
        }
      },
      {
        name: 'convert_to_metric',
        description: 'Convert a kitchen quantity to grams (and millilitres). Knows cups, tbsp, tsp, fl oz, oz, lb, sticks of butter, and the density of common ingredients (flour, sugar, butter, milk, oil, rice...). Use it for every unit conversion instead of guessing.',
        parameters: {
          type: 'object',
          properties: {
            amount: { type: 'string', description: 'The quantity, e.g. "1 1/2", "3/4" or "2"' },
            unit: { type: 'string', description: 'The unit, e.g. "cup", "tbsp", "tsp", "oz", "lb", "stick"' },
            ingredient: { type: 'string', description: 'What is being measured, e.g. "all-purpose flour"; needed to turn volume into grams' }
          },
          required: ['amount', 'unit', 'ingredient'], additionalProperties: false
        },
        async run({ amount, unit, ingredient }) {
          const n = parseAmount(amount);
          if (!isFinite(n) || n <= 0) return { error: `Could not read the amount "${amount}". Use a number or fraction like "2", "0.5" or "1 1/2".` };
          const u = canonicalUnit(unit);
          if (u === 'stick') return { amount: n, unit: 'stick', ingredient, grams: round(n * 113.4) };
          if (u && WEIGHT_G[u]) return { amount: n, unit: u, ingredient, grams: round(n * WEIGHT_G[u]) };
          if (u && VOLUME_ML[u]) {
            const ml = n * VOLUME_ML[u];
            const gpc = gramsPerCup(ingredient);
            if (!gpc) return { amount: n, unit: u, ingredient, millilitres: round(ml), grams: null, note: `No density known for "${ingredient}", so only the volume was converted. Give the millilitres, or retry with a simpler ingredient name like "flour", "sugar" or "milk".` };
            return { amount: n, unit: u, ingredient, millilitres: round(ml), grams: round((ml / VOLUME_ML.cup) * gpc), grams_per_cup_used: gpc };
          }
          return { error: `Unknown unit "${unit}". Supported units: cup, tbsp, tsp, fl oz, pint, quart, ml, l, g, kg, oz, lb, stick. Counted items (eggs, cloves, cans) cannot be converted to grams.` };
        }
      },
      {
        name: 'build_shopping_list',
        description: 'Make one combined shopping list for several recipes, each scaled to its own number of servings. Matching ingredients with the same unit are added together. Use this when the user is cooking more than one recipe.',
        parameters: {
          type: 'object',
          properties: {
            items: {
              type: 'array', minItems: 1,
              description: 'The recipes to cook',
              items: {
                type: 'object',
                properties: {
                  recipe: { type: 'string', description: '"page" or a saved recipe id from search_saved_recipes' },
                  target_servings: { type: 'number', description: 'Servings wanted for this recipe' }
                },
                required: ['recipe', 'target_servings'], additionalProperties: false
              }
            }
          },
          required: ['items'], additionalProperties: false
        },
        async run({ items }) {
          if (!Array.isArray(items) || !items.length) return { error: 'items must be a non-empty list like [{"recipe": "<id>", "target_servings": 4}].' };
          const merged = new Map(), used = [], problems = [];
          for (const it of items) {
            const r = await resolveRecipe(it.recipe);
            if (r.error) { problems.push(`${it.recipe}: ${r.error}`); continue; }
            const base = r.recipe.servings;
            if (!(base > 0)) { problems.push(`"${r.recipe.name}" has no servings count, so it was left out. Use scale_recipe with original_servings for it.`); continue; }
            const factor = it.target_servings / base;
            used.push({ name: r.recipe.name, servings: it.target_servings, factor: round(factor, 4) });
            for (const line of r.recipe.ingredients || []) {
              const p = parseLine(line);
              // Volumes are added up in ml and weights in grams, so "3 tbsp butter" + "1 cup butter" merge.
              const kind = VOLUME_ML[p.unit] ? 'vol' : WEIGHT_G[p.unit] ? 'wt' : 'other';
              const key = p.name + '|' + (kind === 'other' ? p.unit : kind);
              const prev = merged.get(key) || { name: p.name, unit: p.unit, kind, amount: 0, from: new Set() };
              if (p.amount != null) {
                const base = kind === 'vol' ? VOLUME_ML[p.unit] : kind === 'wt' ? WEIGHT_G[p.unit] : 1;
                prev.amount += p.amount * factor * base;
              }
              prev.from.add(r.recipe.name);
              merged.set(key, prev);
            }
          }
          if (!used.length) return { error: 'None of the recipes could be used. ' + problems.join(' ') };
          const list = [...merged.values()].map((m) => {
            if (!(m.amount > 0)) return { item: `${m.name} (as needed)`, for: [...m.from] };
            const d = displayAmount(m);
            const name = !d.unit && +d.qty > 1 && !/\s/.test(m.name) ? m.name + 's' : m.name; // 7 eggs
            return { item: `${d.qty}${d.unit ? ' ' + plural(d.unit, d.qty) : ''} ${name}`, for: [...m.from] };
          });
          return { recipes: used, shopping_list: list, ...(problems.length ? { warnings: problems } : {}) };
        }
      }
    ];
  }

  const api = { defineTools, parseLine, canonicalUnit, gramsPerCup };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.RecipeTools = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
