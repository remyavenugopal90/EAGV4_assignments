/* RecipeSnap – benchmark runner. Also exports checkExpect/summarize for Node tests. */
(function (root) {
  function inRange(n, [min, max]) { return n >= min && n <= max; }

  /** Compare validated model output with a task's expectations. Returns failed checks (empty = pass). */
  function checkExpect(data, expect) {
    const fails = [];
    if (data.is_recipe !== expect.is_recipe) {
      fails.push(`is_recipe: expected ${expect.is_recipe}, got ${data.is_recipe}`);
      return fails;
    }
    if (!expect.is_recipe) return fails;
    if (expect.name_includes && !String(data.name).toLowerCase().includes(expect.name_includes.toLowerCase()))
      fails.push(`name: expected to contain "${expect.name_includes}", got "${data.name}"`);
    for (const f of ['servings', 'prep_minutes', 'cook_minutes', 'total_minutes']) {
      if (f in expect && data[f] !== expect[f]) fails.push(`${f}: expected ${expect[f]}, got ${data[f]}`);
    }
    if (expect.servings_in && !expect.servings_in.includes(data.servings))
      fails.push(`servings: expected one of ${expect.servings_in.join('/')}, got ${data.servings}`);
    if (expect.ingredients && !inRange(data.ingredients.length, expect.ingredients))
      fails.push(`ingredients: expected ${expect.ingredients.join('–')}, got ${data.ingredients.length}`);
    if (expect.steps && !inRange(data.steps.length, expect.steps))
      fails.push(`steps: expected ${expect.steps.join('–')}, got ${data.steps.length}`);
    return fails;
  }

  function median(a) {
    if (!a.length) return null;
    const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  const pct = (n, d) => (d ? Math.round((100 * n) / d) + '%' : '–');
  const sec = (ms) => (ms == null ? '–' : (ms / 1000).toFixed(2) + ' s');

  /** rows: [{ model, modelId, task, success, firstTryValid, finalValid, validJsonAttempts, attempts, latencyMs, ttftMs, cost, error }] */
  function summarize(rows) {
    const byModel = {};
    for (const r of rows) (byModel[r.model] = byModel[r.model] || []).push(r);
    return Object.entries(byModel).map(([model, rs]) => {
      const n = rs.length;
      const attempts = rs.reduce((a, r) => a + r.attempts, 0);
      const lat = rs.filter((r) => !r.error).map((r) => r.latencyMs);
      const ttft = rs.filter((r) => r.ttftMs != null).map((r) => r.ttftMs);
      const cost = rs.reduce((a, r) => a + r.cost, 0);
      return {
        model, modelId: rs[0].modelId, runs: n,
        success: rs.filter((r) => r.success).length,
        firstTryValid: rs.filter((r) => r.firstTryValid).length,
        finalValid: rs.filter((r) => r.finalValid).length,
        validJsonAttempts: rs.reduce((a, r) => a + r.validJsonAttempts, 0),
        attempts,
        retries: rs.filter((r) => r.attempts > 1).length,
        errors: rs.filter((r) => r.error).length,
        medianLatencyMs: median(lat),
        p90LatencyMs: lat.length ? [...lat].sort((a, b) => a - b)[Math.min(lat.length - 1, Math.ceil(0.9 * lat.length) - 1)] : null,
        medianTtftMs: median(ttft),
        cost,
        costPerTask: n ? cost / n : 0
      };
    });
  }

  function markdown(summary, rows, meta) {
    const L = [];
    L.push('# RecipeSnap – model comparison', '');
    L.push(`Run on ${meta.date} · ${meta.tasks} tasks × ${meta.runs} run(s) per model · streaming, JSON schema validation, max 1 retry.`, '');
    L.push('| Model | Success | Valid JSON (1st try) | Schema-valid (after retry) | Retries used | Median latency | Median first token | Total cost | Cost / task |');
    L.push('|---|---|---|---|---|---|---|---|---|');
    for (const s of summary) {
      L.push(`| ${s.model} (\`${s.modelId}\`) | ${s.success}/${s.runs} (${pct(s.success, s.runs)}) | ${s.firstTryValid}/${s.runs} (${pct(s.firstTryValid, s.runs)}) | ${s.finalValid}/${s.runs} (${pct(s.finalValid, s.runs)}) | ${s.retries} | ${sec(s.medianLatencyMs)} | ${sec(s.medianTtftMs)} | $${s.cost.toFixed(4)} | $${s.costPerTask.toFixed(5)} |`);
    }
    L.push('', '- **Success**: schema-valid reply (after at most one retry) whose fields match the expected answer.');
    L.push('- **Valid JSON (1st try)**: the first reply parsed and passed the schema with no retry.');
    L.push('- **Latency**: from request start to the final valid reply, including any retry. **First token**: time until streamed text started arriving.');
    L.push('- **Cost**: from token counts reported by each API × list price per 1M tokens: ' + meta.prices + '.', '');
    L.push('## Per task', '');
    L.push('| Task | Model | Result | Attempts | Latency | Cost | Notes |', '|---|---|---|---|---|---|---|');
    for (const r of rows) {
      L.push(`| ${r.task} | ${r.model} | ${r.success ? '✅ pass' : '❌ fail'} | ${r.attempts} | ${sec(r.latencyMs)} | $${r.cost.toFixed(5)} | ${(r.error || r.fails.join('; ') || '').replace(/\|/g, '/')} |`);
    }
    return L.join('\n');
  }

  function csv(rows) {
    const head = ['task', 'model', 'model_id', 'run', 'success', 'first_try_valid', 'final_valid', 'attempts', 'latency_ms', 'ttft_ms', 'input_tokens', 'output_tokens', 'cost_usd', 'notes'];
    const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    return [head.join(',')].concat(rows.map((r) => [r.task, r.model, r.modelId, r.run, r.success, r.firstTryValid, r.finalValid, r.attempts,
      Math.round(r.latencyMs), r.ttftMs == null ? '' : Math.round(r.ttftMs), r.inputTokens, r.outputTokens, r.cost.toFixed(6),
      r.error || r.fails.join('; ')].map(q).join(','))).join('\n');
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { checkExpect, summarize, markdown, csv };
    return;
  }

  // ---------------- browser UI ----------------
  const LLM = root.RecipeLLM;
  const $ = (s) => document.querySelector(s);
  let rows = [], summary = [], meta = null, controller = null;

  function esc(s) { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; }

  async function init() {
    const s = await LLM.loadSettings();
    $('#model-boxes').innerHTML = Object.entries(s.models).map(([k, m]) =>
      `<label><input type="checkbox" value="${esc(k)}" checked> ${esc(m.label)} <code>${esc(m.id)}</code></label>`).join(' ');
  }

  function render() {
    if (!summary.length) return;
    $('#summary').innerHTML = `<table><tr><th>Model</th><th class="num">Success</th><th class="num">Valid JSON (1st try)</th><th class="num">Schema-valid (after retry)</th>
      <th class="num">Retries</th><th class="num">Median latency</th><th class="num">Median first token</th><th class="num">Total cost</th><th class="num">Cost / task</th></tr>` +
      summary.map((s) => `<tr><td>${esc(s.model)}<br><code>${esc(s.modelId)}</code></td>
        <td class="num">${s.success}/${s.runs} (${pct(s.success, s.runs)})</td>
        <td class="num">${s.firstTryValid}/${s.runs} (${pct(s.firstTryValid, s.runs)})</td>
        <td class="num">${s.finalValid}/${s.runs} (${pct(s.finalValid, s.runs)})</td>
        <td class="num">${s.retries}</td><td class="num">${sec(s.medianLatencyMs)}</td><td class="num">${sec(s.medianTtftMs)}</td>
        <td class="num">$${s.cost.toFixed(4)}</td><td class="num">$${s.costPerTask.toFixed(5)}</td></tr>`).join('') + '</table>';
    $('#md').value = markdown(summary, rows, meta);
    $('#detail').innerHTML = '<table><tr><th>Task</th><th>Model</th><th>Result</th><th class="num">Attempts</th><th class="num">Latency</th><th class="num">Cost</th><th>Notes</th></tr>' +
      rows.map((r) => `<tr><td>${esc(r.task)}<div class="why">${esc(r.kind)}</div></td><td>${esc(r.model)}</td>
        <td class="${r.success ? 'pass' : 'fail'}">${r.success ? 'pass' : 'fail'}</td><td class="num">${r.attempts}</td>
        <td class="num">${sec(r.latencyMs)}</td><td class="num">$${r.cost.toFixed(5)}</td>
        <td class="why">${esc(r.error || r.fails.join('; '))}</td></tr>`).join('') + '</table>';
  }

  async function run() {
    const settings = await LLM.loadSettings();
    const models = [...document.querySelectorAll('#model-boxes input:checked')].map((i) => i.value);
    const runs = Math.max(1, Math.min(5, parseInt($('#runs').value, 10) || 1));
    if (!models.length) { $('#progress').textContent = 'Pick at least one model.'; return; }
    const { tasks } = await (await fetch(chrome.runtime.getURL('tasks.json'))).json();

    rows = []; summary = [];
    meta = {
      date: new Date().toISOString().slice(0, 16).replace('T', ' '), tasks: tasks.length, runs,
      prices: models.map((k) => `${settings.models[k].label} $${settings.models[k].priceIn} in / $${settings.models[k].priceOut} out`).join('; ')
    };
    controller = new AbortController();
    $('#run').disabled = true; $('#stop').disabled = false; $('#live').hidden = false;
    const total = models.length * tasks.length * runs;
    let done = 0, networkFails = 0;

    try {
      // Interleave models per task so both see the same network conditions.
      for (let run = 1; run <= runs; run++) {
        for (const task of tasks) {
          for (const key of models) {
            if (controller.signal.aborted) throw new DOMException('stopped', 'AbortError');
            const m = settings.models[key];
            $('#progress').textContent = `${done + 1} / ${total}`;
            $('#live-title').textContent = `${m.label} · ${task.id}`;
            $('#live-text').textContent = '';
            const row = { task: task.id, kind: task.kind, model: m.label, modelId: m.id, run, success: false, firstTryValid: false, finalValid: false,
              validJsonAttempts: 0, attempts: 0, latencyMs: 0, ttftMs: null, inputTokens: 0, outputTokens: 0, cost: 0, fails: [], error: '' };
            try {
              const r = await LLM.extractRecipe({
                modelKey: key, settings, pageText: task.text, title: task.title, signal: controller.signal,
                onAttempt: (n) => { if (n === 2) $('#live-text').textContent += '\n\n--- validation failed, retry ---\n'; },
                onDelta: (d) => { const p = $('#live-text'); p.textContent += d; p.scrollTop = p.scrollHeight; }
              });
              Object.assign(row, {
                firstTryValid: r.firstTryValid, finalValid: r.ok, validJsonAttempts: r.validJsonAttempts, attempts: r.attempts,
                latencyMs: r.latencyMs, ttftMs: r.ttftMs, inputTokens: r.inputTokens, outputTokens: r.outputTokens, cost: r.cost
              });
              if (r.ok) { row.fails = checkExpect(r.data, task.expect); row.success = row.fails.length === 0; }
              else row.fails = ['invalid after retry: ' + r.errors.slice(0, 3).join('; ')];
            } catch (e) {
              if (e.name === 'AbortError' && controller.signal.aborted) throw e;
              row.error = e.message || String(e);
              row.attempts = Math.max(1, row.attempts);
              row.latencyMs = e.latencyMs || 0;
              if (e.needsKey) throw e;
              networkFails = e.network ? networkFails + 1 : 0;
            }
            if (!row.error) networkFails = 0;
            rows.push(row); done++;
            summary = summarize(rows); render();
            if (networkFails >= 3) throw new Error('Stopped: 3 network errors in a row. Check your internet connection, then run again. These results are not usable.');
          }
        }
      }
      $('#progress').textContent = `Done: ${done} runs.`;
    } catch (e) {
      $('#progress').textContent = e.name === 'AbortError' ? `Stopped after ${done} runs.` : e.message;
    } finally {
      $('#run').disabled = false; $('#stop').disabled = true; $('#live').hidden = true;
    }
  }

  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  $('#run').addEventListener('click', run);
  $('#stop').addEventListener('click', () => controller && controller.abort());
  $('#copy').addEventListener('click', async () => { await navigator.clipboard.writeText($('#md').value); $('#copy').textContent = 'Copied ✓'; setTimeout(() => { $('#copy').textContent = '⧉ Copy Markdown'; }, 1200); });
  $('#dl-md').addEventListener('click', () => download('RESULTS.md', $('#md').value, 'text/markdown'));
  $('#dl-csv').addEventListener('click', () => download('results.csv', csv(rows), 'text/csv'));
  init();
})(typeof window !== 'undefined' ? window : globalThis);
