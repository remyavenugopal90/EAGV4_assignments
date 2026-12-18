/* RecipeSnap – settings page */
(async () => {
  const LLM = window.RecipeLLM;
  const $ = (s) => document.querySelector(s);
  const s = await LLM.loadSettings();
  $('#geminiKey').value = s.geminiKey;
  $('#anthropicKey').value = s.anthropicKey;

  const box = $('#models');
  for (const [key, m] of Object.entries(s.models)) {
    const wrap = document.createElement('div');
    wrap.innerHTML = `<label>${key === 'gemini-flash' ? 'Gemini Flash' : 'Claude Haiku'} – model ID</label>
      <input data-k="${key}" data-f="id">
      <div class="row">
        <div><label>Input price</label><input data-k="${key}" data-f="priceIn" type="number" step="0.01" min="0"></div>
        <div><label>Output price</label><input data-k="${key}" data-f="priceOut" type="number" step="0.01" min="0"></div>
        <div><label>Display name</label><input data-k="${key}" data-f="label"></div>
      </div>`;
    box.append(wrap);
    for (const f of ['id', 'priceIn', 'priceOut', 'label']) wrap.querySelector(`[data-f="${f}"]`).value = m[f];
  }

  $('#save').addEventListener('click', async () => {
    const models = {};
    document.querySelectorAll('[data-k]').forEach((inp) => {
      const k = inp.dataset.k, f = inp.dataset.f;
      models[k] = models[k] || {};
      models[k][f] = inp.type === 'number' ? parseFloat(inp.value) || 0 : inp.value.trim();
    });
    await LLM.saveSettings({
      geminiKey: $('#geminiKey').value.trim(),
      anthropicKey: $('#anthropicKey').value.trim(),
      models
    });
    $('#msg').textContent = 'Saved ✓';
    setTimeout(() => { $('#msg').textContent = ''; }, 1500);
  });
})();
