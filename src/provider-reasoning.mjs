// One effort decision for initial turns, catalog requests and continuations.
// These are request hints: enforcement still depends on the model/server.
export function cappedEffort(effort = 'medium', cap) {
  const levels = ['fast', 'medium', 'high', 'max'];
  const index = levels.indexOf(String(effort).toLowerCase());
  const requested = index < 0 ? 1 : index;
  return levels[Math.min(requested, cap === 'low' ? 0 : cap === 'medium' ? 1 : 3)];
}

export function catalogReasoningEffort(supported, effort, cap) {
  if (!supported) return undefined;
  const effective = cappedEffort(effort, cap);
  return effective === 'fast' ? 'low' : effective === 'medium' ? undefined : 'high';
}

export function applyReasoningPolicy(provider, body, { effort, reasoningCap, allowThinking = true } = {}) {
  const model = String(provider.model || '');
  const supportsReasoning = Boolean(provider.modelMetadata?.supportsReasoning)
    || /(?:o1|o3|o4|gpt-[56]|claude[-_.]?(?:(?:opus|sonnet|haiku)[-_.]?)?(?:3[.-]7|[45])|gemini[-_.]?(?:2\.5|3|4)|glm[-_.]?5|qwen[-_.]?[34]|kimi[-_.]?k2|deepseek-r1|qwq|thinking|reasoning)/i.test(model);
  if (!supportsReasoning) return;
  const effective = cappedEffort(effort, reasoningCap);
  const xhigh = /(?:gpt-5\.[234]|gpt-6)/i.test(model);
  const apiEffort = effective === 'fast' ? 'low' : effective === 'max' ? (xhigh ? 'xhigh' : 'high') : effective;
  if (provider.protocol === 'openai-responses') {
    body.reasoning = { effort: apiEffort, summary: 'auto' };
    return;
  }
  if (provider.protocol === 'anthropic') {
    // Calculate after the final owner override and context clamp. Manual thinking
    // requires >=1024 tokens and strictly less than max_tokens.
    if (!allowThinking || !['high', 'max'].includes(effective)) return;
    const limit = Number(body.max_tokens);
    const budget = Math.min(effective === 'max' ? 24576 : 8192,
      Math.floor(limit * (effective === 'max' ? 0.6 : 0.4)));
    if (budget >= 1024 && budget < limit) {
      body.thinking = { type: 'enabled', budget_tokens: budget };
      delete body.temperature;
      delete body.top_p;
    }
    return;
  }
  if (provider.protocol !== 'openai-chat') return;
  if (/generativelanguage\.googleapis\.com/i.test(provider.baseUrl) && /gemini[-_.]?(?:3|4)/i.test(model)) {
    const level = apiEffort === 'xhigh' ? 'high' : apiEffort;
    body.extra_body = { ...(body.extra_body || {}), google: { ...(body.extra_body?.google || {}), thinking_config: { include_thoughts: true, thinking_level: level } } };
  } else if (provider.tier === 'local') {
    const remaining = Math.max(0, Math.floor(Number(body.max_tokens) || 0) - 256);
    if (effective === 'fast') {
      body.chat_template_kwargs = { ...(body.chat_template_kwargs || {}), enable_thinking: false };
      body.reasoning_budget = 0;
      // Some MLX-VLM templates pre-open thinking. Keep a small positive counter
      // rather than disabling its counter with top-level enable_thinking=false.
      body.thinking_budget = Math.min(128, remaining);
    } else {
      const budget = Math.min(effective === 'max' ? 24576 : effective === 'high' ? 8192 : 2048, remaining);
      body.reasoning_budget = budget;
      body.thinking_budget = budget;
      if (effective !== 'medium') body.reasoning_effort = 'high';
    }
  } else if (apiEffort !== 'medium') {
    body.reasoning_effort = apiEffort === 'xhigh' ? 'high' : apiEffort;
  }
}
