import { randomUUID } from 'node:crypto';
import { veniceEndpoint } from './venice-catalog.mjs';
import { checkProviderPrivacyAllowed } from './privacy.mjs';

const starters = [
  ['!GRADE', 'Evaluate the work against the supplied rubric. If there is no rubric, state the criteria first. Score each criterion, cite evidence, and suggest the most valuable revision.'],
  ['!SOCRATIC', 'Help me examine the idea through questions. Start with one question about its main assumption. Use my answer to decide what to ask next.'],
  ['!COUNCIL', 'Consider the question from three relevant professional perspectives. Give each a concrete observation, identify their disagreement, and end with a recommendation.'],
];
const key = 'prompt_commands_v1';
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
function field(value, label, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
    throw fail(label + ' must contain between 1 and ' + max + ' characters.');
  return value.trim();
}
function tag(value) {
  if (typeof value !== 'string' || !/^![A-Z][A-Z0-9_-]{0,30}\+?$/.test(value))
    throw fail('Use a tag beginning with ! and an uppercase letter, such as !GRADE.');
  return value;
}

export function createPromptCommands(store) {
  const read = store.db.prepare('SELECT data FROM local_state WHERE key=?');
  const write = store.db.prepare('UPDATE local_state SET data=? WHERE key=?');
  store.db.prepare('INSERT OR IGNORE INTO local_state(key,data) VALUES(?,?)').run(key, JSON.stringify(
    starters.map(([tag, prompt]) => ({tag, prompt, version:randomUUID()}))
  ));
  const list = () => JSON.parse(read.get(key).data);
  let revision = randomUUID();
  function change(body, remove = false) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail('Invalid request body.', 400);
    const result = store.transaction(() => {
      const commands = list(), name = tag(body.tag);
      const original = body.originalTag === undefined ? name : tag(body.originalTag);
      const index = commands.findIndex(command => command.tag === original);
      const expectedVersion = body.version ?? null;
      if ((commands[index]?.version ?? null) !== expectedVersion || (remove && index < 0))
        throw fail('This command changed in another window. Reopen it to edit the latest version.', 409);
      if (remove) commands.splice(index, 1);
      else {
        if (original !== name && commands.some(command => command.tag === name)) throw fail('That tag already exists.', 409);
        const updated = {tag:name, prompt:field(body.prompt,'Prompt',6000), version:randomUUID()};
        if (index >= 0) commands[index] = updated;
        else {
          if (commands.length >= 128) throw fail('The library holds up to 128 commands.');
          commands.push(updated);
        }
      }
      commands.sort((a,b) => a.tag.localeCompare(b.tag));
      write.run(JSON.stringify(commands),key);
      return commands;
    });
    revision = randomUUID();
    return result;
  }
  return {list, change, get revision() { return revision; }};
}

function isTextCapableProvider(p, privacy) {
  if (!p || p.kind === 'scripted' || p.available === false || p.closed) return false;
  if (typeof p.draft !== 'function' && typeof p.plainChat !== 'function' && !(typeof p.catalogChat === 'function' && p.baseUrl === veniceEndpoint)) return false;
  if (privacy && !checkProviderPrivacyAllowed(p, privacy).allowed) return false;
  return true;
}

function pickTextProvider(providers, outboundOpts = {}) {
  const privacy = outboundOpts?.privacy || null;
  const overseer = outboundOpts?.overseerProvider;
  if (isTextCapableProvider(overseer, privacy)) return overseer;
  const all = [...providers.values()].filter(p => isTextCapableProvider(p, privacy));
  return all.find(p => typeof p.draft === 'function')
    || all.find(p => p.baseUrl === veniceEndpoint && p.protocol === 'openai-chat' && typeof p.catalogChat === 'function')
    || all[0]
    || null;
}

async function callTextProvider(provider, systemPrompt, userPrompt, { maxTokens = 800, signal, outboundOpts = {} } = {}) {
  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
  const bound = Math.min(provider.maxOutputTokens || maxTokens, maxTokens);
  if (typeof provider.draft === 'function') {
    return provider.draft(messages, signal, bound, { temperature: 0.3 }, outboundOpts);
  }
  const choice = { ...provider, model: provider.model, maxOutputTokens: bound };
  if (typeof provider.catalogChat === 'function' && provider.baseUrl === veniceEndpoint) {
    return provider.catalogChat(choice, { task: { objective: `${systemPrompt}\n${userPrompt}`, persona: 'focused' }, history: [] }, signal, outboundOpts);
  }
  return provider.plainChat(choice, messages, signal, { max_tokens: bound, temperature: 0.3 }, outboundOpts);
}

function extractJsonObject(raw) {
  const cleaned = String(raw || '').trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const direct = JSON.parse(cleaned);
    if (direct && typeof direct === 'object' && !Array.isArray(direct)) return direct;
  } catch {}
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start >= 0 && end > start) {
    const sliced = cleaned.slice(start, end + 1);
    const parsed = JSON.parse(sliced);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  }
  throw new Error('No valid JSON object in widget response');
}

export async function revisePromptCommand(providers, body, outboundOpts = {}) {
  const prompt = field(body.prompt,'Prompt',6000), instruction = field(body.instruction,'Revision request',2000);
  const provider = pickTextProvider(providers, outboundOpts);
  if (!provider) throw fail('Connect a model in Settings → Models (or configure Overseer) to draft a revision.', 409);
  const systemPrompt = 'Edit the reusable prompt in the user JSON according to the revision request. Return ONLY the revised instructions as plain text. Do not carry out the prompt itself.';
  const signal = AbortSignal.timeout(60000);
  const result = await callTextProvider(provider, systemPrompt, JSON.stringify({ prompt, instruction }), {
    maxTokens: 2000,
    signal,
    outboundOpts,
  });
  if (!result || result.type !== 'message' || (result.finish && result.finish !== 'done')) {
    const status = result?.code === 'PRIVACY_LOCAL_ONLY' || result?.code === 'PRIVACY_STRICT_ZDR' ? 403 : 502;
    throw fail(result?.message || 'Overseer could not return a complete revision.', status);
  }
  return {prompt:field(result.text,'Proposed prompt',6000), model:provider.label || provider.model || provider.id};
}

export { generateHomeWidget, fetchWidgetData, fallbackWidgetFromPrompt, sanitizeWidgetSpec } from './widget-engine.mjs';
