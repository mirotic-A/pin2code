const PROVIDERS = {
  deepseek: { key: 'DEEPSEEK_API_KEY', base: 'https://api.deepseek.com' },
  openai: { key: 'OPENAI_API_KEY', base: 'https://api.openai.com/v1' },
  qwen: { key: 'DASHSCOPE_API_KEY', base: null },
};

export function createProvider({ provider, model, baseUrl, timeoutMs = 90000 }, env = process.env, fetchImpl = fetch) {
  const preset = PROVIDERS[provider];
  if (!preset) throw new Error('provider must be deepseek, openai or qwen');
  if (!model?.trim()) throw new Error('An explicit --model is required for reproducibility');
  const apiKey = env[preset.key];
  if (!apiKey?.trim()) throw new Error(`Set ${preset.key} in your local environment`);
  const base = baseUrl || env[`${provider.toUpperCase()}_BASE_URL`] || preset.base;
  if (!base) throw new Error('Set --base-url to the compatible API endpoint shown in your model console');
  const url = new URL(base.replace(/\/+$/, '') + '/chat/completions');
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('Model base URL must use HTTPS without credentials, query or fragment');
  }
  const redact = (value) => String(value).split(apiKey).join('[REDACTED]');
  return {
    metadata: { provider, requestedModel: model, endpoint: url.href },
    redact,
    async complete(messages, tools) {
      let response;
      try {
        response = await fetchImpl(url, {
          method: 'POST', redirect: 'error',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ model, messages, ...(tools ? { tools, tool_choice: 'auto' } : {}), stream: false }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        throw new Error('Model request failed or timed out; check endpoint and network');
      }
      // Do not expose provider error bodies, which may contain credentials or request content.
      if (!response.ok) throw new Error(`Model HTTP ${response.status}`);
      const data = await response.json();
      const choice = data.choices?.[0];
      if (!choice?.message || choice.message.role !== 'assistant') throw new Error('Invalid model response');
      if (!['stop', 'tool_calls'].includes(choice.finish_reason)) {
        throw new Error(`Model response incomplete: ${choice.finish_reason}`);
      }
      const source = choice.message;
      const message = { role: 'assistant', content: source.content ?? null };
      if (source.tool_calls?.length) message.tool_calls = source.tool_calls;
      // Some reasoning models require this field on subsequent tool turns.
      if (source.reasoning_content != null) message.reasoning_content = source.reasoning_content;
      return { message, model: data.model, usage: data.usage, id: data.id };
    },
  };
}
