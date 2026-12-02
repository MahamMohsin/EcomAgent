// Small client for any OpenAI-compatible chat-completions API that supports tool calling.
// Keys stay on the server. Settings come from .env (LLM_API_KEY, LLM_MODEL, LLM_BASE_URL).

import { checkCooldown, recordLimit } from './rate-limit.js';
import { AsyncLocalStorage } from 'node:async_hooks';

const usageScope = new AsyncLocalStorage();

export function withModelUsage(onUsage, run) {
  return usageScope.run(onUsage, run);
}

export function llmSettings() {
  const key = process.env.LLM_API_KEY;
  const model = process.env.LLM_MODEL;
  if (!key || !model) throw new Error('Live mode needs LLM_API_KEY and LLM_MODEL in .env.');
  return { key, model, baseUrl: (process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '') };
}

// Send the conversation plus tool definitions. Returns one assistant message:
// { role: 'assistant', content, tool_calls? }
export async function chatWithTools(messages, tools) {
  const { key, model, baseUrl } = llmSettings();
  checkCooldown(baseUrl);
  let usage = null;
  let body;
  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      signal: AbortSignal.timeout(45000),
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        temperature: 0,
        messages,
        tools: tools.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })),
        tool_choice: 'auto',
      }),
    });
    if (response.status === 429) throw recordLimit(baseUrl, response.headers);
    if (!response.ok) throw new Error(`Model service returned HTTP ${response.status}. Check provider configuration.`);
    body = await response.json();
    usage = body.usage ?? null;
  } finally {
    usageScope.getStore()?.(usage);
  }
  const message = body.choices?.[0]?.message;
  if (!message) throw new Error('Model service returned an empty response.');
  return {
    role: 'assistant',
    content: message.content || '',
    ...(message.tool_calls?.length ? { tool_calls: message.tool_calls } : {}),
    // Preserve provider continuation metadata across tool turns (including Gemini).
    ...(message.extra_content ? { extra_content: message.extra_content } : {}),
  };
}
