/* RecipeSnap Agent – side panel UI: runs the agent and shows its reasoning chain. */
(async () => {
  const $ = (s) => document.querySelector(s);
  const LLM = window.RecipeLLM;
  const STORAGE_KEY = 'recipesnap.recipes';

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text; // page and model text is untrusted: never innerHTML
    return n;
  }
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 1800);
  }
  const fmtMs = (ms) => (ms == null ? '' : (ms / 1000).toFixed(2) + ' s');

  // ---------- environment for the tools ----------
  const env = {
    async loadSaved() {
      const d = await chrome.storage.local.get(STORAGE_KEY);
      return d[STORAGE_KEY] || {};
    },
    async getPageRecipe() {
      let tab;
      try { [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); } catch (_) { /* ignore */ }
      if (!tab || !/^https?:/i.test(tab.url || '')) {
        return { error: 'The open tab is not a web page (it may be a new tab or a browser page). Tell the user to open a recipe page, or use their saved recipes instead.' };
      }
      try {
        const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['extractor.js'] });
        const res = r && r.result;
        if (!res || !res.ok) return { error: `No recipe found on ${new URL(tab.url).hostname}. Tell the user to open the full recipe page (not a list or search results), or use a saved recipe.` };
        return { recipe: res.recipe };
      } catch (e) {
        return { error: `RecipeSnap is not allowed to read ${new URL(tab.url).hostname} yet. Tell the user to click "Allow reading any recipe page" in the panel (or click the RecipeSnap icon on that page once), then ask again.` };
      }
    }
  };
  const tools = window.RecipeTools.defineTools(env);

  // ---------- model picker ----------
  let settings = await LLM.loadSettings();
  const modelSel = $('#model');
  modelSel.replaceChildren(...Object.entries(settings.models).map(([k, m]) => {
    const o = el('option', null, `${m.label} (${m.id})`); o.value = k; return o;
  }));
  modelSel.value = settings.activeModel;
  modelSel.addEventListener('change', () => { LLM.saveSettings({ activeModel: modelSel.value }); newChat(); });
  $('#settings').addEventListener('click', () => chrome.runtime.openOptionsPage());

  // ---------- session + chain rendering ----------
  let session = null, sessionModel = null, events = [], controller = null, pendingEl = null;
  const chain = $('#chain');

  function clearPending() { if (pendingEl) { pendingEl.remove(); pendingEl = null; } }
  function add(node) { chain.append(node); chain.parentElement.scrollTop = chain.parentElement.scrollHeight; return node; }
  function stepBox(cls, label, text, ms) {
    const box = el('div', 'step ' + cls);
    const l = el('span', 'label', label);
    if (ms != null) l.append(el('span', 'ms', fmtMs(ms)));
    box.append(l);
    if (text != null) box.append(document.createTextNode(text));
    return box;
  }

  function onEvent(e) {
    events.push(e);
    clearPending();
    switch (e.type) {
      case 'user': add(stepBox('user', 'You', e.text)); break;
      case 'thinking': pendingEl = add(el('div', 'step pending', `Step ${e.step} · asking ${sessionModel.label}…`)); break;
      case 'reasoning': add(stepBox('reasoning', `💭 Step ${e.step} · model reasoning`, e.text, e.ms)); break;
      case 'tool_call': add(stepBox('tool', `🔧 Tool call: ${e.name}`, JSON.stringify(e.args, null, 2))); break;
      case 'tool_result': {
        const json = JSON.stringify(e.result, null, 2);
        const box = stepBox('result' + (e.isError ? ' err' : ''), (e.isError ? '⚠ Tool error: ' : '📦 Tool result: ') + e.name, null, e.ms);
        if (json.length > 600) {
          const d = el('details'); d.append(el('summary', null, `Show result (${json.length} characters)`), el('div', null, json));
          box.append(d);
        } else box.append(document.createTextNode(json));
        add(box);
        break;
      }
      case 'final': add(stepBox('final', `✅ Answer · step ${e.step}`, e.text, e.ms)); showStats(e.totals); break;
      case 'error': add(stepBox('error', '❌ Stopped', e.text)); if (e.totals) showStats(e.totals); break;
    }
    $('#copy-log').disabled = $('#dl-log').disabled = !events.length;
  }
  function showStats(t) {
    $('#stats').textContent = `${t.calls} model calls · ${t.inputTokens + t.outputTokens} tokens · $${t.cost.toFixed(5)}`;
  }

  function newChat() {
    if (controller) controller.abort();
    session = null; events = [];
    chain.replaceChildren($('#intro') || introNode);
    $('#intro').hidden = false;
    $('#stats').textContent = '';
    $('#copy-log').disabled = $('#dl-log').disabled = true;
  }
  const introNode = $('#intro');

  async function run(query) {
    settings = await LLM.loadSettings();
    const model = settings.models[modelSel.value];
    const apiKey = model.provider === 'gemini' ? settings.geminiKey : settings.anthropicKey;
    if (!apiKey) { toast(`Add your ${model.provider === 'gemini' ? 'Gemini' : 'Anthropic'} API key in Settings first`); return; }
    $('#intro').hidden = true;
    if (!session) {
      sessionModel = model;
      session = window.RecipeAgent.createSession({ model, apiKey, tools, onEvent });
    }
    controller = new AbortController();
    $('#send').disabled = true; $('#send').textContent = 'Running…';
    try {
      await session.ask(query, controller.signal);
    } catch (e) {
      clearPending();
      if (e.name !== 'AbortError') onEvent({ type: 'error', text: e.message, totals: session.totals });
    } finally {
      $('#send').disabled = false; $('#send').textContent = 'Run ▶';
    }
  }

  $('#form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const q = $('#query').value.trim();
    if (!q || $('#send').disabled) return;
    $('#query').value = '';
    run(q);
  });
  $('#query').addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); $('#form').requestSubmit(); }
  });
  document.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => { $('#query').value = c.textContent; $('#query').focus(); }));
  $('#new').addEventListener('click', newChat);

  // ---------- log export ----------
  function logMarkdown() {
    const used = [...new Set(events.filter((e) => e.type === 'tool_call').map((e) => e.name))];
    const L = [`# RecipeSnap Agent log`, '', `- Model: ${sessionModel ? `${sessionModel.label} (\`${sessionModel.id}\`)` : ''}`,
      `- Date: ${new Date().toISOString().replace('T', ' ').slice(0, 19)} UTC`, `- Tools used: ${used.map((u) => '`' + u + '`').join(', ') || 'none'}`];
    if (session) L.push(`- Model calls: ${session.totals.calls} · tokens: ${session.totals.inputTokens + session.totals.outputTokens} · cost: $${session.totals.cost.toFixed(5)}`);
    L.push('');
    for (const e of events) {
      if (e.type === 'user') L.push(`## 🧑 User`, '', e.text, '');
      if (e.type === 'reasoning') L.push(`### 💭 Model (step ${e.step})`, '', e.text, '');
      if (e.type === 'tool_call') L.push(`### 🔧 Tool call (step ${e.step}): \`${e.name}\``, '', '```json', JSON.stringify(e.args, null, 2), '```', '');
      if (e.type === 'tool_result') L.push(`### ${e.isError ? '⚠ Tool error' : '📦 Tool result'}: \`${e.name}\``, '', '```json', JSON.stringify(e.result, null, 2), '```', '');
      if (e.type === 'final') L.push(`### ✅ Final answer (step ${e.step})`, '', e.text, '');
      if (e.type === 'error') L.push(`### ❌ Stopped`, '', e.text, '');
    }
    if (session) L.push('---', '', '<details><summary>Raw message history sent to the model on the last call</summary>', '', '```json', JSON.stringify(session.history, null, 2), '```', '', '</details>');
    return L.join('\n');
  }
  $('#copy-log').addEventListener('click', async () => { await navigator.clipboard.writeText(logMarkdown()); toast('Log copied'); });
  $('#dl-log').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([logMarkdown()], { type: 'text/markdown' }));
    a.download = `agent-log-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.md`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  // ---------- helpers for setup / demo ----------
  $('#allow').addEventListener('click', async () => {
    const ok = await chrome.permissions.request({ origins: ['https://*/*', 'http://*/*'] });
    toast(ok ? 'RecipeSnap can now read recipe pages' : 'Permission not granted');
  });
  $('#samples').addEventListener('click', async () => {
    const d = await chrome.storage.local.get(STORAGE_KEY);
    const map = d[STORAGE_KEY] || {};
    for (const r of SAMPLES) map[r.id] = { ...r, savedAt: Date.now() };
    await chrome.storage.local.set({ [STORAGE_KEY]: map });
    toast('Added 3 sample recipes to Saved');
  });

  const step = (text) => ({ type: 'step', text });
  const SAMPLES = [
    { id: 'sample-pancakes', name: 'Classic Pancakes', source: 'sample', url: '', servings: 4, yieldText: '4', prepTime: 10, cookTime: 15, totalTime: 25,
      ingredients: ['1 1/2 cups all-purpose flour', '3 1/2 teaspoons baking powder', '1 tablespoon sugar', '1/4 teaspoon salt', '1 1/4 cups milk', '1 egg', '3 tablespoons butter, melted'],
      instructions: [step('Whisk the flour, baking powder, sugar and salt.'), step('Add the milk, egg and melted butter; mix until smooth.'), step('Cook 1/4 cup of batter per pancake on a hot oiled pan, flipping once.')] },
    { id: 'sample-lemon-bars', name: "Grandma's Lemon Bars", source: 'sample', url: '', servings: 16, yieldText: '16 bars', prepTime: 20, cookTime: 45, totalTime: 65,
      ingredients: ['1 cup butter, softened', '1/2 cup white sugar', '2 cups all-purpose flour', '4 eggs', '1 1/2 cups white sugar', '1/4 cup all-purpose flour', '2 lemons, juiced'],
      instructions: [step('Heat the oven to 175°C.'), step('Press butter, 1/2 cup sugar and 2 cups flour into a pan; bake 15–20 minutes.'), step('Whisk eggs, remaining sugar, flour and lemon juice; pour over and bake 20 minutes.')] },
    { id: 'sample-chana-masala', name: 'Chana Masala', source: 'sample', url: '', servings: 4, yieldText: '4', prepTime: 10, cookTime: 30, totalTime: 40,
      ingredients: ['2 tbsp oil', '1 tsp cumin seeds', '1 onion, finely chopped', '1 tbsp ginger-garlic paste', '2 tomatoes, pureed', '1 1/2 tsp chana masala powder', '1/2 tsp turmeric', '480 g cooked chickpeas', '1 cup water', 'Salt to taste'],
      instructions: [step('Heat the oil and add the cumin seeds.'), step('Fry the onion until golden, then add the ginger-garlic paste.'), step('Add the tomatoes and spices; cook until the oil separates.'), step('Add the chickpeas, water and salt; simmer 15 minutes.')] }
  ];
})();
