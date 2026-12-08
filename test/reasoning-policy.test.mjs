import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { HttpProvider } from '../src/providers-http.mjs';

async function fixture(t, config = {}) {
  const bodies = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    bodies.push(JSON.parse(Buffer.concat(chunks)));
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(config.protocol === 'anthropic'
      ? { content: [{ type: 'text', text: 'Synthetic answer.' }], stop_reason: 'end_turn' }
      : config.protocol === 'openai-responses'
        ? { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: 'Synthetic answer.' }] }] }
        : { choices: [{ message: { role: 'assistant', content: 'Synthetic answer.' }, finish_reason: 'stop' }] }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const provider = new HttpProvider({ id: 'wire-fixture', tier: 'standard', model: 'gpt-6',
    maxOutputTokens: 16384, maxOutputTokensCeiling: 65536,
    baseUrl: `http://127.0.0.1:${server.address().port}/v1`, ...config });
  return { provider, bodies };
}

const context = (effort, generation = {}) => ({ task: { workspaceKind: 'conversation', objective: 'Explain a synthetic system.', effort, generation }, files: [], tools: [], history: [], followups: [] });

test('recovery caps never raise Fast effort on Responses or catalog paths', async t => {
  const { provider, bodies } = await fixture(t, { protocol: 'openai-responses' });
  await provider.turn(context('fast'), { requestProfile: { maxOutputTokens: 16384, reasoningCap: 'medium' } });
  assert.equal(bodies[0].reasoning.effort, 'low');
  const chat = await fixture(t);
  const choice = chat.provider.catalogChoice({ id: 'catalog-fixture', model: 'gpt-6', limit: 65536, supportsReasoning: true });
  await choice.turn(context('fast'), { requestProfile: { maxOutputTokens: 16384, reasoningCap: 'medium' } });
  assert.equal(chat.bodies[0].reasoning_effort, 'low');
});

for (const cap of ['low', 'medium']) test(`local reasoning respects ${cap} recovery cap on initial and continued requests`, async t => {
  const { provider, bodies } = await fixture(t, { model: 'Qwen4-8B', tier: 'local' });
  const opts = { requestProfile: { maxOutputTokens: 16384, reasoningCap: cap } };
  await provider.turn(context('high'), opts);
  await provider.continueTurn(context('high'), 'Partial answer.', undefined, opts);
  for (const body of bodies) {
    assert.equal(body.reasoning_budget, cap === 'low' ? 0 : 2048);
    assert.equal(body.thinking_budget, cap === 'low' ? 128 : 2048);
    assert.notEqual(body.reasoning_effort, 'high');
  }
});

test('manual Anthropic thinking follows recovery cap and final output/context limits', async t => {
  const { provider, bodies } = await fixture(t, { protocol: 'anthropic', model: 'claude-sonnet-4-5' });
  await provider.turn(context('high', { max_tokens: 1500 }));
  await provider.turn(context('max'), { requestProfile: { maxOutputTokens: 16384, reasoningCap: 'low' } });
  assert.ok(!bodies[0].thinking || (bodies[0].thinking.budget_tokens >= 1024 && bodies[0].thinking.budget_tokens < bodies[0].max_tokens));
  assert.equal(bodies[1].thinking, undefined, 'low recovery disables optional manual thinking');
  const small = await fixture(t, { protocol: 'anthropic', model: 'claude-sonnet-4-5', contextWindow: 2048 });
  await small.provider.turn(context('max'));
  assert.ok(!small.bodies[0].thinking || small.bodies[0].thinking.budget_tokens < small.bodies[0].max_tokens);
});

for (const effort of ['fast', 'medium', 'high', 'max']) test(`Responses preserves ${effort} effort through continuation`, async t => {
  const { provider, bodies } = await fixture(t, { protocol: 'openai-responses' });
  await provider.turn(context(effort));
  await provider.continueTurn(context(effort), 'Partial answer.');
  const expected = { fast: 'low', medium: 'medium', high: 'high', max: 'xhigh' }[effort];
  assert.deepEqual(bodies.map(body => body.reasoning?.effort), [expected, expected]);
  assert.ok(bodies.every(body => body.reasoning?.summary === 'auto'));
});

test('catalog continuation retains effort and its recovery cap', async t => {
  const { provider, bodies } = await fixture(t);
  const choice = provider.catalogChoice({ id: 'catalog-fixture', model: 'gpt-6', limit: 65536, supportsReasoning: true });
  await choice.continueChat(context('max'), 'Partial answer.', undefined, { requestProfile: { maxOutputTokens: 16384, reasoningCap: 'low' } });
  assert.equal(bodies[0].reasoning_effort, 'low');
});

test('local reasoning budget leaves space for a visible answer after output clamping', async t => {
  const { provider, bodies } = await fixture(t, { model: 'Qwen4-8B', tier: 'local', contextWindow: 8192 });
  await provider.turn(context('high', { max_tokens: 2048 }));
  assert.ok(bodies[0].thinking_budget < bodies[0].max_tokens);
  assert.ok(bodies[0].reasoning_budget < bodies[0].max_tokens);
});

for (const effort of ['fast', 'medium', 'high', 'max']) test(`local ${effort} keeps the same budget policy on continuation`, async t => {
  const { provider, bodies } = await fixture(t, { model: 'Qwen4-8B', tier: 'local' });
  await provider.turn(context(effort));
  await provider.continueTurn(context(effort), 'Partial answer.');
  const expected = { fast: 128, medium: 2048, high: 8192, max: 24576 }[effort];
  assert.deepEqual(bodies.map(body => body.thinking_budget), [expected, expected]);
  assert.ok(bodies.every(body => body.thinking_budget < body.max_tokens));
});

test('non-reasoning models receive no invented thinking parameters', async t => {
  const { provider, bodies } = await fixture(t, { model: 'llama-3.1-8b', tier: 'local' });
  await provider.turn(context('max'));
  await provider.continueTurn(context('max'), 'Partial answer.');
  assert.ok(bodies.every(body => !body.thinking && !body.reasoning && body.thinking_budget === undefined && body.reasoning_effort === undefined));
});

test('direct Gemini uses its native thinking config on turns and continuations', async t => {
  const bodies = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    bodies.push(JSON.parse(options.body));
    return new Response(JSON.stringify({ choices: [{ message: { content: 'Synthetic answer.' }, finish_reason: 'stop' }] }), { headers: { 'content-type': 'application/json' } });
  });
  const provider = new HttpProvider({ id: 'gemini-fixture', model: 'gemini-4-neon', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai' });
  for (const effort of ['fast', 'medium', 'high', 'max']) {
    await provider.turn(context(effort));
    await provider.continueTurn(context(effort), 'Partial answer.');
    const level = { fast: 'low', medium: 'medium', high: 'high', max: 'high' }[effort];
    assert.ok(bodies.slice(-2).every(body => body.extra_body?.google?.thinking_config?.thinking_level === level));
    assert.ok(bodies.slice(-2).every(body => body.extra_body.google.thinking_config.include_thoughts === true));
  }
});
