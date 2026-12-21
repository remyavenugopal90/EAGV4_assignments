/* RecipeSnap Agent – the loop.
   Each turn sends the WHOLE conversation so far (user queries, model replies, tool calls, tool results)
   back to the model, runs any tools it asks for, and repeats until the model gives a final answer.
   Uses each provider's native tool calling: Gemini functionCall / Claude tool_use. */
(function (root) {
  const MAX_STEPS = 10;            // max model calls for one user query
  const REQUEST_TIMEOUT_MS = 90000;

  const SYSTEM_PROMPT = [
    'You are RecipeSnap Agent, a cooking assistant inside a Chrome extension.',
    'You have tools to read the recipe on the open page, search the user\'s saved recipes, scale recipes, convert units to grams and build combined shopping lists.',
    'Rules:',
    '- Never do quantity maths or unit conversions yourself. Always call a tool for them, then use the tool\'s numbers exactly.',
    '- Never invent recipe contents. Read them with get_page_recipe or search_saved_recipes.',
    '- Before each tool call, write one short sentence saying what you will do next and why.',
    '- If a tool returns an error, read the message, fix the call, and try again (or ask the user if you cannot).',
    '- Finish with a short, clear answer. Use a list for ingredients or shopping items.'
  ].join('\n');

  async function postJSON(url, headers, body, signal) {
    const t = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    let res;
    try {
      res = await fetch(url, {
        method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, t]) : t
      });
    } catch (e) {
      if (e.name === 'TimeoutError') throw new Error(`No reply within ${REQUEST_TIMEOUT_MS / 1000} s.`);
      if (e.name === 'AbortError') throw e;
      throw new Error('Network error: could not reach the API (' + e.message + '). Check your internet connection.');
    }
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) { /* not JSON */ }
    if (!res.ok) {
      const msg = (json && json.error && (json.error.message || json.error.type)) || text.slice(0, 300) || res.statusText;
      const err = new Error(`API error ${res.status}: ${msg}${res.status === 401 || res.status === 403 ? ' (check the API key in Settings)' : ''}`);
      err.status = res.status; err.body = text;
      throw err;
    }
    return json;
  }

  // ---------- provider adapters: keep the history in the provider's own format ----------
  // Each adapter has: addUser(text), call(signal) -> { text, toolCalls:[{id,name,args}], inputTokens, outputTokens },
  // addToolResults([{id,name,result,isError}]), history (raw messages, for the log).

  function claudeAdapter(model, apiKey, tools) {
    const messages = [];
    return {
      history: messages,
      addUser(text) { messages.push({ role: 'user', content: text }); },
      async call(signal) {
        const data = await postJSON('https://api.anthropic.com/v1/messages', {
          'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true'
        }, {
          model: model.id, max_tokens: 4096, system: SYSTEM_PROMPT, messages,
          tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }))
        }, signal);
        messages.push({ role: 'assistant', content: data.content });
        return {
          text: data.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim(),
          toolCalls: data.content.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, args: b.input || {} })),
          inputTokens: (data.usage && data.usage.input_tokens) || 0,
          outputTokens: (data.usage && data.usage.output_tokens) || 0
        };
      },
      addToolResults(results) {
        messages.push({
          role: 'user',
          content: results.map((r) => ({ type: 'tool_result', tool_use_id: r.id, content: JSON.stringify(r.result), ...(r.isError ? { is_error: true } : {}) }))
        });
      }
    };
  }

  let geminiNoThinkingConfig = false;
  function geminiAdapter(model, apiKey, tools) {
    const contents = [];
    const declarations = tools.map((t) => ({
      name: t.name, description: t.description,
      ...(Object.keys(t.parameters.properties || {}).length ? { parametersJsonSchema: t.parameters } : {})
    }));
    return {
      history: contents,
      addUser(text) { contents.push({ role: 'user', parts: [{ text }] }); },
      async call(signal) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model.id)}:generateContent`;
        const body = (low) => ({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents,
          tools: [{ functionDeclarations: declarations }],
          ...(low ? { generationConfig: { thinkingConfig: { thinkingLevel: 'low' } } } : {})
        });
        let data;
        try {
          data = await postJSON(url, { 'x-goog-api-key': apiKey }, body(!geminiNoThinkingConfig), signal);
        } catch (e) {
          if (e.status !== 400 || geminiNoThinkingConfig || !/thinking/i.test(e.body || '')) throw e;
          geminiNoThinkingConfig = true;
          data = await postJSON(url, { 'x-goog-api-key': apiKey }, body(false), signal);
        }
        const cand = data.candidates && data.candidates[0];
        if (!cand || !cand.content) throw new Error('Gemini returned no answer' + (cand && cand.finishReason ? ` (finishReason: ${cand.finishReason})` : '') + '.');
        // Keep the model's content exactly as returned: Gemini needs its thought signatures sent back.
        contents.push(cand.content);
        const parts = cand.content.parts || [];
        const u = data.usageMetadata || {};
        return {
          text: parts.filter((p) => p.text && !p.thought).map((p) => p.text).join('\n').trim(),
          toolCalls: parts.filter((p) => p.functionCall).map((p, i) => ({ id: p.functionCall.id || `call_${contents.length}_${i}`, rawId: p.functionCall.id, name: p.functionCall.name, args: p.functionCall.args || {} })),
          inputTokens: u.promptTokenCount || 0,
          outputTokens: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0)
        };
      },
      addToolResults(results) {
        contents.push({
          role: 'user',
          parts: results.map((r) => ({ functionResponse: { name: r.name, ...(r.rawId ? { id: r.rawId } : {}), response: r.result } }))
        });
      }
    };
  }

  /**
   * A chat session with the agent. Call ask(query) as many times as you like: every call carries all
   * the earlier queries, replies, tool calls and results. onEvent receives each step for the UI.
   */
  function createSession({ model, apiKey, tools, onEvent }) {
    const adapter = model.provider === 'gemini' ? geminiAdapter(model, apiKey, tools) : claudeAdapter(model, apiKey, tools);
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    const totals = { calls: 0, inputTokens: 0, outputTokens: 0, cost: 0 };
    const emit = (e) => onEvent && onEvent({ time: new Date().toISOString(), ...e });

    async function ask(query, signal) {
      adapter.addUser(query);
      emit({ type: 'user', text: query });
      for (let step = 1; step <= MAX_STEPS; step++) {
        const t0 = performance.now();
        emit({ type: 'thinking', step });
        const r = await adapter.call(signal);
        const ms = performance.now() - t0;
        totals.calls++; totals.inputTokens += r.inputTokens; totals.outputTokens += r.outputTokens;
        totals.cost += (r.inputTokens * model.priceIn + r.outputTokens * model.priceOut) / 1e6;

        if (!r.toolCalls.length) {
          emit({ type: 'final', step, text: r.text || '(no text)', ms, totals: { ...totals } });
          return r.text;
        }
        if (r.text) emit({ type: 'reasoning', step, text: r.text, ms });

        const results = [];
        for (const call of r.toolCalls) {
          emit({ type: 'tool_call', step, id: call.id, name: call.name, args: call.args });
          const tool = byName[call.name];
          let result, isError = false;
          const tt = performance.now();
          if (!tool) {
            result = { error: `There is no tool called "${call.name}". Available tools: ${tools.map((t) => t.name).join(', ')}.` };
          } else {
            try { result = await tool.run(call.args || {}); } catch (e) { result = { error: `${call.name} failed: ${e.message}` }; }
          }
          if (result && result.error) isError = true;
          emit({ type: 'tool_result', step, id: call.id, name: call.name, result, isError, ms: performance.now() - tt });
          results.push({ ...call, result, isError });
        }
        adapter.addToolResults(results);
      }
      const msg = `Stopped after ${MAX_STEPS} model calls without a final answer.`;
      emit({ type: 'error', text: msg, totals: { ...totals } });
      return msg;
    }

    return { ask, history: adapter.history, totals };
  }

  const api = { createSession, SYSTEM_PROMPT, MAX_STEPS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.RecipeAgent = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
