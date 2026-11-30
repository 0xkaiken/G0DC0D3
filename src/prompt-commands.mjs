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
    const result = store.transaction(() => {
      const commands = list(), name = tag(body.tag);
      const original = body.originalTag === undefined ? name : tag(body.originalTag);
      const index = commands.findIndex(command => command.tag === original);
      if ((commands[index]?.version ?? null) !== body.version || (remove && index < 0))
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
  if (typeof p.draft !== 'function' && typeof p.plainChat !== 'function' && typeof p.catalogChat !== 'function') return false;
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

const VALID_WIDGET_KINDS = new Set(['pomodoro', 'countdown', 'counter', 'world_clock', 'prompt_shortcut', 'metric', 'quote', 'note']);

function sanitizeWidgetSpec(raw, fallbackPrompt) {
  const kind = VALID_WIDGET_KINDS.has(raw?.kind) ? raw.kind : 'note';
  const title = String(raw?.title || fallbackPrompt || 'Custom Widget').trim().slice(0, 40) || 'Custom Widget';
  const icon = String(raw?.icon || '✦').trim().slice(0, 4) || '✦';
  const value = String(raw?.value || '').trim().slice(0, 64);
  const sub = String(raw?.sub || '').trim().slice(0, 90);
  const cfg = raw?.config && typeof raw.config === 'object' ? raw.config : {};
  const config = {};
  if (kind === 'pomodoro') config.minutes = Math.max(1, Math.min(180, Number(cfg.minutes) || 25));
  if (kind === 'countdown' && typeof cfg.targetIso === 'string') {
    const ts = Date.parse(cfg.targetIso.slice(0, 40));
    config.targetIso = Number.isFinite(ts) ? new Date(ts).toISOString() : new Date(Date.now() + 7 * 86400 * 1000).toISOString();
  }
  if (kind === 'world_clock' && typeof cfg.timeZone === 'string') config.timeZone = cfg.timeZone.slice(0, 48);
  if (kind === 'prompt_shortcut') config.prompt = String(cfg.prompt || fallbackPrompt || '').trim().slice(0, 1000);
  if (kind === 'counter') {
    config.count = Number.isFinite(Number(cfg.count)) ? Number(cfg.count) : 0;
    config.unit = String(cfg.unit || '').trim().slice(0, 20);
  }
  return {
    id: `custom-${crypto.randomUUID().slice(0, 8)}`,
    kind,
    title,
    icon,
    value,
    sub,
    config,
    enabled: true,
    createdAt: new Date().toISOString()
  };
}

function fallbackWidgetFromPrompt(prompt) {
  const s = String(prompt || '').trim();
  const low = s.toLowerCase();
  const minMatch = low.match(/(\d+)\s*(?:m|min|minute|minutes)\b/);
  if (/\b(pomodoro|timer|sprint|focus)\b/.test(low)) {
    const minutes = minMatch ? Math.max(1, Math.min(180, Number(minMatch[1]))) : 25;
    return sanitizeWidgetSpec({
      kind: 'pomodoro',
      title: `${minutes}m Focus`,
      icon: '⏱',
      value: `${String(minutes).padStart(2, '0')}:00`,
      sub: 'Click to start · double-click reset',
      config: { minutes }
    }, s);
  }
  if (/\b(counter|tracker|tally|count|streak|habit|reps|commits)\b/.test(low)) {
    const title = s.replace(/\b(build|make|create|add|a|an|me|widget|for|counter|tracker)\b/gi, '').trim() || 'Counter';
    return sanitizeWidgetSpec({
      kind: 'counter',
      title: title.slice(0, 32),
      icon: '＋',
      value: '0',
      sub: 'Click +1 · right-click -1',
      config: { count: 0 }
    }, s);
  }
  if (/\b(tokyo|london|paris|berlin|utc|sydney|seoul|dubai|nyc|new york|la|los angeles|sf|san francisco|clock|time in)\b/.test(low)) {
    const zones = [
      ['tokyo', 'Asia/Tokyo', 'Tokyo'], ['london', 'Europe/London', 'London'], ['paris', 'Europe/Paris', 'Paris'],
      ['berlin', 'Europe/Berlin', 'Berlin'], ['sydney', 'Australia/Sydney', 'Sydney'], ['seoul', 'Asia/Seoul', 'Seoul'],
      ['dubai', 'Asia/Dubai', 'Dubai'], ['new york', 'America/New_York', 'New York'], ['nyc', 'America/New_York', 'NYC'],
      ['los angeles', 'America/Los_Angeles', 'LA'], ['san francisco', 'America/Los_Angeles', 'SF'], ['utc', 'UTC', 'UTC']
    ];
    const hit = zones.find(([k]) => low.includes(k)) || ['utc', 'UTC', 'UTC'];
    return sanitizeWidgetSpec({
      kind: 'world_clock',
      title: `${hit[2]} Time`,
      icon: '◷',
      value: '--:--',
      sub: hit[1],
      config: { timeZone: hit[1] }
    }, s);
  }
  if (/\b(countdown|days until|launch|deadline|new year)\b/.test(low)) {
    const now = new Date();
    const isoMatch = s.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    const daysMatch = low.match(/\bin\s+(\d{1,3})\s+days?\b/);
    let target;
    if (isoMatch) target = new Date(`${isoMatch[1]}T00:00:00Z`);
    else if (daysMatch) target = new Date(Date.now() + Math.max(1, Number(daysMatch[1])) * 86400 * 1000);
    else if (low.includes('new year')) target = new Date(Date.UTC(now.getUTCFullYear() + 1, 0, 1, 0, 0, 0));
    else target = new Date(Date.now() + 7 * 86400 * 1000);
    if (Number.isNaN(target.getTime())) target = new Date(Date.now() + 7 * 86400 * 1000);
    const label = low.includes('new year') ? 'New Year' : s.replace(/\b(countdown|to|days until|build|make|create|a|widget)\b/gi, '').trim().slice(0, 28) || 'Countdown';
    return sanitizeWidgetSpec({
      kind: 'countdown',
      title: label,
      icon: '⌛',
      value: '…',
      sub: target.toISOString().slice(0, 10),
      config: { targetIso: target.toISOString() }
    }, s);
  }
  if (/\b(shortcut|button|launcher|quick|run|smoke|audit|prompt)\b/.test(low)) {
    const title = s.replace(/\b(build|make|create|add|a|an|quick|button|launcher|shortcut|widget|for|to)\b/gi, '').trim() || 'Quick Launch';
    return sanitizeWidgetSpec({
      kind: 'prompt_shortcut',
      title: title.slice(0, 30),
      icon: '⚡',
      value: 'Launch',
      sub: 'Click to send to composer',
      config: { prompt: s }
    }, s);
  }
  return sanitizeWidgetSpec({
    kind: 'note',
    title: 'Custom Tile',
    icon: '✦',
    value: s.slice(0, 48),
    sub: 'Custom dashboard widget',
    config: {}
  }, s);
}

export async function generateHomeWidget(providers, body, outboundOpts = {}) {
  const prompt = field(body?.prompt, 'Widget idea', 800);
  const provider = pickTextProvider(providers, outboundOpts);
  if (!provider) {
    return { widget: fallbackWidgetFromPrompt(prompt), model: 'local-fallback', fallback: true };
  }
  const todayIso = new Date().toISOString().slice(0, 10);
  const systemPrompt = [
    `You are GODMODE's Zen Widget Architect (today is ${todayIso}).`,
    'Turn the user request into one ultra-clean, interactive home-screen dashboard tile.',
    'Return ONLY raw valid JSON (no markdown fences, no prose) matching:',
    '{"title":"2-3 crisp words","kind":"pomodoro|countdown|counter|world_clock|prompt_shortcut|metric|quote|note","icon":"1 minimal monochrome unicode glyph like ⏱ ◷ ⌛ ＋ ⚡ ✦ ◈ ⛨ ⌘","value":"short punchy display value","sub":"short 3-6 word hint","config":{"minutes":25,"targetIso":"YYYY-MM-DDTHH:MM:SSZ","timeZone":"Valid IANA tz e.g. Asia/Tokyo","prompt":"complete actionable prompt to fill composer","count":0,"unit":"optional short unit"}}',
    'Rules: Pick the most interactive kind that matches intent (pomodoro for timers/sprints, countdown for dates/deadlines using today as reference, world_clock for cities/timezones, counter for habits/tallies/reps, prompt_shortcut for workflows/audits/launchers, quote for mantras/stoic lines, note/metric otherwise). Keep copy minimalist, Dieter Rams clean, zero emojis if a geometric glyph fits.'
  ].join(' ');
  const signal = AbortSignal.timeout(30000);
  try {
    const result = await callTextProvider(provider, systemPrompt, prompt, {
      maxTokens: 450,
      signal,
      outboundOpts,
    });
    if (!result || result.type === 'error' || !result.text) {
      throw new Error(result?.message || 'Empty widget response');
    }
    const parsed = extractJsonObject(result.text);
    return { widget: sanitizeWidgetSpec(parsed, prompt), model: provider.label || provider.model || provider.id, fallback: false };
  } catch {
    return { widget: fallbackWidgetFromPrompt(prompt), model: 'local-fallback', fallback: true };
  }
}
