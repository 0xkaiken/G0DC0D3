import { callOverseerChain } from './overseer.mjs';
import { checkProviderPrivacyAllowed, DEFAULT_PRIVACY_SETTINGS, redactOutboundText } from './privacy.mjs';

/**
 * Witty AI Chat Auto-Titler — Instant 0ms cleanup + lightweight background LLM titling
 * with a crisp touch of dry wit & editorial flair.
 *
 * Strictly privacy-gated (Local-Only / ZDR / Ephemeral / secret redaction) and
 * never overwrites owner-renamed titles (task.titleSource === 'owner').
 */

const TITLE_SYSTEM_PROMPT = [
  'You name conversations for an engineering and creative AI workspace.',
  'Given the opening user request and optional assistant snippet, write ONE crisp, memorable title (3–6 words, max 48 characters).',
  'Style: sharp, specific, and genuinely informative with a light touch of dry wit, clever wordplay, or subtle flair — like a great magazine headline or inventive lab notebook title.',
  'Never be cheesy, generic ("Chat about X", "Help with Y", "Coding Task"), robotic, or verbatim copy-paste of the user prompt.',
  'Return ONLY valid JSON: {"title":"Your Crisp Witty Title"} — no quotes inside the title, no emojis, no trailing period.',
].join('\n');

const FILLER_OPENERS_RE = /^(?:(?:hey|hi|hello|yo|sup|ok|okay|alright|so|well|um|uh|yeh|yeah|yep|pls|please|plz)\b[\s,!.?-]*)+/i;
const POLITE_LEADIN_RE = /^(?:(?:fren|friend|dude|bro|man|there)\b[\s,!.?-]*|(?:can|could|would|will)\s+(?:you|u|we)\s+(?:please\s+)?|(?:let'?s|lets)\s+|i\s+(?:want|need|would\s+like)\s+(?:you\s+)?to\s+|help\s+me\s+(?:to\s+)?)+/i;

export function cleanInstantTitle(rawText = '', fallback = 'New conversation') {
  let s = String(rawText || '')
    .replace(/<attached_file\b[^>]*>[\s\S]*?<\/attached_file>/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return fallback;

  // Strip casual chat openers ("ok hey fren!! can we work on...")
  const stripped = s.replace(FILLER_OPENERS_RE, '').replace(POLITE_LEADIN_RE, '').trim();
  if (stripped.length >= 6) s = stripped;

  // Trim to first sentence/clause if long
  const clause = s.split(/(?<=[.!?])\s+/)[0] || s;
  if (clause.length >= 10 && clause.length <= 68) s = clause;
  s = s.replace(/[?!.…,:;]+$/g, '').trim();
  if (!s) return fallback;

  // Capitalize first letter cleanly without mangling code/acronyms
  if (/^[a-z]/.test(s)) s = s[0].toUpperCase() + s.slice(1);
  if (s.length > 64) {
    const cut = s.slice(0, 61).replace(/\s+\S*$/, '').trim();
    s = `${cut || s.slice(0, 61).trim()}…`;
  }
  return s || fallback;
}

export function sanitizeGeneratedTitle(raw = '') {
  const firstLine = String(raw || '').replace(/\0/g, '').split(/\r?\n/).map(l => l.trim()).find(Boolean) || '';
  let s = firstLine.replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 4; i += 1) {
    const prev = s;
    s = s
      .replace(/^(?:chat\s+)?title\s*:\s*/i, '')
      .replace(/^\s*["'“”`*_#-]+/, '')
      .replace(/["'“”`*_#.?!]+\s*$/, '')
      .trim();
    if (s === prev) break;
  }
  if (!s || s.length < 3 || s.length > 72) return null;
  if (/^(?:untitled|new\s+chat|new\s+conversation|conversation|chat)$/i.test(s)) return null;
  const red = redactOutboundText(s, []);
  if (red.redactedCount > 0 || red.text !== s) return null;
  return s;
}

function selectFastTitleProviders(runtime, task, privacy) {
  const candidates = [];
  const seen = new Set();
  const add = (p) => {
    if (!p || !p.id || seen.has(p.id)) return;
    if (p.kind === 'scripted' || p.available === false || p.closed) return;
    if (!checkProviderPrivacyAllowed(p, privacy).allowed) return;
    seen.add(p.id);
    candidates.push(p);
  };

  // 1. Prefer fast/flash/mini/local HTTP providers first (0.5–1.5s, tiny token cost)
  const all = [...(runtime?.providers?.values?.() || [])];
  const fastRanked = all
    .filter(p => p && p.kind === 'http' && p.available !== false && !p.closed && checkProviderPrivacyAllowed(p, privacy).allowed)
    .sort((a, b) => {
      const score = (p) => {
        const hay = `${p.id} ${p.model || ''} ${p.label || ''}`.toLowerCase();
        if (p.tier === 'local') return 100;
        if (/flash|mini|haiku|nano|fast|lite|turbo|small/.test(hay)) return 90;
        if (/sonnet|gemini-4|gpt-5|deepseek|glm|qwen/.test(hay)) return 70;
        return 50;
      };
      return score(b) - score(a);
    });
  for (const p of fastRanked.slice(0, 2)) add(p);

  // 2. Active task provider (including Venice catalog directChat models!)
  if (task?.providerId) {
    try {
      const active = runtime.selectedProvider?.(task.providerId, task.workspaceKind);
      add(active);
    } catch {}
  }

  // 3. Configured Overseer (often already a snappy model)
  const ov = runtime?._resolveOverseer?.();
  if (ov?.provider) add(ov.provider);

  // 4. Any other eligible live provider (including local CLI/ACP if nothing else)
  for (const p of all) add(p);

  return candidates.slice(0, 3);
}

export async function generateWittyChatTitle({
  runtime,
  task,
  events = [],
  signal = null,
} = {}) {
  if (!runtime || !task) return { ok: false, reason: 'missing_task' };
  const { privacy, onOutbound, extraSecrets } = runtime.outboundOptions
    ? runtime.outboundOptions()
    : { privacy: DEFAULT_PRIVACY_SETTINGS, onOutbound: undefined, extraSecrets: [] };

  const providers = selectFastTitleProviders(runtime, task, privacy);
  if (!providers.length) {
    const instant = cleanInstantTitle(task.objective || task.title);
    return { ok: true, title: instant, source: 'heuristic', providerId: null };
  }

  const firstReply = (Array.isArray(events) ? events : [])
    .find(e => e && e.type === 'model.response' && !e.data?.superseded && e.data?.response?.type === 'message' && typeof e.data.response.text === 'string');
  const objectiveClean = redactOutboundText(String(task.objective || '').slice(0, 900), extraSecrets).text;
  const replySnippet = firstReply
    ? redactOutboundText(String(firstReply.data.response.text || '').slice(0, 500), extraSecrets).text
    : '';
  const followupSnippets = (task.followups || [])
    .slice(0, 2)
    .map(f => redactOutboundText(String(f?.message || '').slice(0, 200), extraSecrets).text)
    .filter(Boolean);

  const userPayload = JSON.stringify({
    openingPrompt: objectiveClean,
    ...(followupSnippets.length ? { followups: followupSnippets } : {}),
    ...(replySnippet ? { assistantPreview: replySnippet } : {}),
    ...(task.sourcePath ? { project: String(task.sourcePath).split(/[\\/]/).filter(Boolean).at(-1) } : {}),
  });

  const res = await callOverseerChain({
    provider: providers[0],
    backupProviders: providers.slice(1),
    system: TITLE_SYSTEM_PROMPT,
    user: userPayload,
    privacy,
    onOutbound,
    extraSecrets,
    signal,
    maxTokens: 120,
  });

  const candidateTitle = sanitizeGeneratedTitle(res?.json?.title || res?.raw || '');
  if (res?.ok && candidateTitle) {
    return {
      ok: true,
      title: candidateTitle,
      source: 'ai',
      providerId: res.providerId || providers[0].id,
    };
  }

  const instant = cleanInstantTitle(task.objective || task.title);
  return { ok: true, title: instant, source: 'heuristic', providerId: null };
}
