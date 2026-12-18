/* RecipeSnap – model calls with streaming, JSON-schema validation and one retry.
   Supports Google Gemini (Flash) and Anthropic Claude (Haiku). Used by popup.js and bench.js.
   Needs schema.js loaded first. */
(function (root) {
  const { RECIPE_SCHEMA, parseAndValidate } = root.RecipeSchema;

  const SETTINGS_KEY = 'recipesnap.ai';

  // Prices are USD per 1M tokens. Edit them in Settings if they change.
  const DEFAULT_MODELS = {
    'gemini-flash': { label: 'Gemini Flash', provider: 'gemini', id: 'gemini-3.8-flash', priceIn: 0.75, priceOut: 3.75 },
    'claude-haiku': { label: 'Claude Haiku', provider: 'anthropic', id: 'claude-haiku-5-5', priceIn: 0.10, priceOut: 0.50 }
  };

  const MAX_PAGE_CHARS = 15000;

  async function loadSettings() {
    const data = await chrome.storage.local.get(SETTINGS_KEY);
    const s = data[SETTINGS_KEY] || {};
    const models = {};
    for (const [k, def] of Object.entries(DEFAULT_MODELS)) models[k] = { ...def, ...((s.models || {})[k] || {}) };
    return {
      geminiKey: s.geminiKey || '',
      anthropicKey: s.anthropicKey || '',
      activeModel: s.activeModel && models[s.activeModel] ? s.activeModel : 'gemini-flash',
      models
    };
  }
  async function saveSettings(patch) {
    const data = await chrome.storage.local.get(SETTINGS_KEY);
    await chrome.storage.local.set({ [SETTINGS_KEY]: { ...(data[SETTINGS_KEY] || {}), ...patch } });
  }

  // ---------- prompt ----------
  const SYSTEM_PROMPT = [
    'You extract recipes from the text of a web page.',
    'Reply with ONE JSON object and nothing else: no prose, no markdown fences.',
    'The object must follow this JSON Schema exactly (no extra properties):',
    JSON.stringify(RECIPE_SCHEMA),
    'Rules:',
    '- Copy ingredient lines as written, keeping quantities and units ("1 1/2 cups milk").',
    '- Put each instruction step in its own string, without step numbers.',
    '- Times are whole minutes. Use null for anything the page does not state. Do not invent values.',
    '- If total time is not stated but prep and cook are, total_minutes = prep + cook.',
    '- If the text contains no recipe, return is_recipe false, name "", null numbers and empty arrays.'
  ].join('\n');

  function userPrompt(pageText, title) {
    const text = String(pageText || '').slice(0, MAX_PAGE_CHARS);
    return `Page title: ${title || '(none)'}\n\nPage text:\n"""\n${text}\n"""`;
  }

  // ---------- Server-sent events reader ----------
  async function* readSSE(response) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      // Normalise CRLF on the whole buffer so a \r\n split across two chunks is still handled.
      buf = (buf + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n');
      let idx;
      while ((idx = buf.indexOf('\n\n')) !== -1) {
        const block = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        let event = 'message';
        const data = [];
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
        }
        if (data.length) yield { event, data: data.join('\n') };
      }
    }
  }

  async function httpError(res, provider) {
    let detail = '';
    try {
      const body = await res.json();
      detail = (body.error && (body.error.message || body.error.type)) || JSON.stringify(body);
    } catch (_) { detail = res.statusText; }
    const hint = res.status === 401 || res.status === 403 ? ' Check the API key in Settings.' : '';
    const err = new Error(`${provider} error ${res.status}: ${detail}.${hint}`);
    err.status = res.status;
    return err;
  }

  let geminiNoThinkingConfig = false; // set if the model rejects thinkingConfig

  // ---------- providers: each streams text and returns { text, inputTokens, outputTokens } ----------
  async function streamGemini({ model, apiKey, messages, onDelta, signal }) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model.id)}:streamGenerateContent?alt=sse`;
    const send = (lowThinking) => fetch(url, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
        generationConfig: {
          responseMimeType: 'application/json',
          // Extraction needs little reasoning; long default thinking made replies take minutes.
          ...(lowThinking ? { thinkingConfig: { thinkingLevel: 'low' } } : {})
        }
      })
    });
    let res = await send(!geminiNoThinkingConfig);
    if (res.status === 400 && !geminiNoThinkingConfig) {
      const body = await res.clone().text();
      if (/thinking/i.test(body)) { geminiNoThinkingConfig = true; res = await send(false); }
    }
    if (!res.ok) throw await httpError(res, 'Gemini');
    let text = '', usage = {};
    for await (const ev of readSSE(res)) {
      const chunk = JSON.parse(ev.data);
      if (chunk.error) throw new Error('Gemini error: ' + chunk.error.message);
      const parts = (chunk.candidates && chunk.candidates[0] && chunk.candidates[0].content && chunk.candidates[0].content.parts) || [];
      for (const p of parts) {
        if (p.text && !p.thought) { text += p.text; onDelta && onDelta(p.text); }
      }
      if (chunk.usageMetadata) usage = chunk.usageMetadata;
    }
    return {
      text,
      inputTokens: usage.promptTokenCount || 0,
      // thinking tokens are billed as output
      outputTokens: (usage.candidatesTokenCount || 0) + (usage.thoughtsTokenCount || 0)
    };
  }

  async function streamAnthropic({ model, apiKey, messages, onDelta, signal }) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: model.id,
        max_tokens: 4096,
        stream: true,
        system: SYSTEM_PROMPT,
        messages: messages.map((m) => ({ role: m.role, content: m.content }))
      })
    });
    if (!res.ok) throw await httpError(res, 'Claude');
    let text = '', inputTokens = 0, outputTokens = 0;
    for await (const ev of readSSE(res)) {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'error') throw new Error('Claude error: ' + (msg.error && msg.error.message));
      if (msg.type === 'message_start') {
        const u = msg.message.usage || {};
        inputTokens = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
        outputTokens = u.output_tokens || 0;
      } else if (msg.type === 'content_block_delta' && msg.delta.type === 'text_delta') {
        text += msg.delta.text;
        onDelta && onDelta(msg.delta.text);
      } else if (msg.type === 'message_delta' && msg.usage) {
        outputTokens = msg.usage.output_tokens || outputTokens;
      }
    }
    return { text, inputTokens, outputTokens };
  }


  const REQUEST_TIMEOUT_MS = 90000;

  function withTimeout(signal, ms) {
    const t = AbortSignal.timeout(ms);
    return signal ? AbortSignal.any([signal, t]) : t;
  }

  function isNetworkError(e) {
    return e && (e.name === 'TypeError' || e.name === 'TimeoutError');
  }

  /** Retry once after 2 s when the request never reached the server (offline, DNS, dropped connection, timeout). */
  async function callWithNetworkRetry(fn, signal) {
    try {
      return await fn();
    } catch (e) {
      if (!isNetworkError(e) || (signal && signal.aborted)) throw friendly(e);
      await new Promise((r) => setTimeout(r, 2000));
      try { return await fn(); } catch (e2) { throw friendly(e2); }
    }
  }

  function friendly(e) {
    if (e && e.name === 'TimeoutError') { const x = new Error(`No reply within ${REQUEST_TIMEOUT_MS / 1000} s (timed out).`); x.network = true; return x; }
    if (e && e.name === 'TypeError') { const x = new Error('Network error: could not reach the API (' + e.message + '). Check your internet connection.'); x.network = true; return x; }
    return e;
  }

  function costOf(model, inTok, outTok) {
    return (inTok * model.priceIn + outTok * model.priceOut) / 1e6;
  }

  /**
   * Extract a recipe from page text. Streams each attempt through onDelta.
   * If the first reply fails validation, retries ONCE, sending the errors back to the model.
   * onValidation(attempt, { ok, jsonOk, errors }) is called after each attempt.
   * Returns { ok, data, attempts, firstTryValid, validJsonAttempts, latencyMs, ttftMs, inputTokens, outputTokens, cost, errors }.
   */
  async function extractRecipe({ modelKey, settings, pageText, title, onDelta, onAttempt, onValidation, signal }) {
    settings = settings || (await loadSettings());
    const model = settings.models[modelKey];
    if (!model) throw new Error('Unknown model ' + modelKey);
    const apiKey = model.provider === 'gemini' ? settings.geminiKey : settings.anthropicKey;
    if (!apiKey) {
      const err = new Error(`No ${model.provider === 'gemini' ? 'Gemini' : 'Anthropic'} API key. Add it in Settings.`);
      err.needsKey = true;
      throw err;
    }
    const stream = model.provider === 'gemini' ? streamGemini : streamAnthropic;

    const messages = [{ role: 'user', content: userPrompt(pageText, title) }];
    const result = {
      ok: false, data: null, attempts: 0, firstTryValid: false, validJsonAttempts: 0,
      latencyMs: 0, ttftMs: null, inputTokens: 0, outputTokens: 0, cost: 0, errors: [], model: model.label, modelId: model.id
    };
    const t0 = performance.now();

    for (let attempt = 1; attempt <= 2; attempt++) {
      result.attempts = attempt;
      onAttempt && onAttempt(attempt);
      let r;
      try {
        r = await callWithNetworkRetry(() => stream({
          model, apiKey, messages, signal: withTimeout(signal, REQUEST_TIMEOUT_MS),
          onDelta: (d) => {
            if (result.ttftMs == null) result.ttftMs = performance.now() - t0;
            onDelta && onDelta(d, attempt);
          }
        }), signal);
      } catch (e) {
        e.latencyMs = performance.now() - t0;
        throw e;
      }
      result.inputTokens += r.inputTokens;
      result.outputTokens += r.outputTokens;

      const v = parseAndValidate(r.text);
      onValidation && onValidation(attempt, v);
      if (v.jsonOk) result.validJsonAttempts++;
      if (v.ok) {
        result.ok = true;
        result.data = v.data;
        if (attempt === 1) result.firstTryValid = true;
        result.errors = [];
        break;
      }
      result.errors = v.errors;
      if (attempt === 1) {
        messages.push({ role: 'assistant', content: r.text || '(empty reply)' });
        messages.push({
          role: 'user',
          content: 'Your reply failed validation with these errors:\n' +
            v.errors.slice(0, 20).map((e) => '- ' + e).join('\n') +
            '\nReply again with ONLY the corrected JSON object that follows the schema.'
        });
      }
    }
    result.latencyMs = performance.now() - t0;
    result.cost = costOf(model, result.inputTokens, result.outputTokens);
    return result;
  }

  /** Convert validated model JSON into the recipe object the popup renders and saves. */
  function toRecipe(data, { url, modelLabel } = {}) {
    let source = '';
    try { source = new URL(url).hostname.replace(/^www\./, ''); } catch (_) { /* ignore */ }
    const total = data.total_minutes != null ? data.total_minutes
      : (data.prep_minutes != null && data.cook_minutes != null ? data.prep_minutes + data.cook_minutes : null);
    return {
      name: data.name,
      url: url || '',
      source,
      servings: data.servings || null,
      yieldText: data.servings ? String(data.servings) : '',
      prepTime: data.prep_minutes || 0,
      cookTime: data.cook_minutes || 0,
      totalTime: total || 0,
      ingredients: data.ingredients,
      instructions: data.steps.map((text) => ({ type: 'step', text })),
      method: 'AI (' + (modelLabel || 'model') + ')'
    };
  }

  root.RecipeLLM = { DEFAULT_MODELS, loadSettings, saveSettings, extractRecipe, toRecipe, SYSTEM_PROMPT };
})(typeof window !== 'undefined' ? window : globalThis);
