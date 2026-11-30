/* G0DC0D3 Monochrome Model Brand Icons (zero external URLs, zero inline styles, currentColor).
 * Canonical brand definitions live in data/model-benchmarks.json ("brands" + per-model "brand").
 * Third-party marks are rendered strictly as nominative model-family identifiers.
 */
(function initModelIcons(global) {
  'use strict';

  const BRAND_LABELS = Object.freeze({
    anthropic: 'Anthropic',
    openai: 'OpenAI',
    google: 'Google',
    xai: 'xAI',
    deepseek: 'DeepSeek',
    meta: 'Meta',
    qwen: 'Qwen',
    mistral: 'Mistral',
    glm: 'Z.ai / GLM',
    kimi: 'Moonshot / Kimi',
    minimax: 'MiniMax',
    nous: 'Nous Research',
    venice: 'Venice',
    nvidia: 'NVIDIA',
    cohere: 'Cohere',
    perplexity: 'Perplexity',
    copilot: 'GitHub Copilot',
    ollama: 'Ollama',
    openrouter: 'OpenRouter',
    conclave: 'Conclave',
    generic: 'Model'
  });

  // Fallback client-side matchers aligned with data/model-benchmarks.json ("brands").
  // Used only when an entry does not already carry backend-resolved meta.brand.
  const FAMILY_MATCHERS = [
    ['anthropic', /(?:^|[\/\s:_-])(?:anthropic|claude)(?:$|[\/\s:._-])/i],
    ['google', /(?:^|[\/\s:_-])(?:google|gemini|gemma|antigravity)(?:$|[\/\s:._-])/i],
    ['xai', /(?:^|[\/\s:_-])(?:x-?ai|grok)(?:$|[\/\s:._-])/i],
    ['deepseek', /deepseek/i],
    ['meta', /(?:^|[\/\s:_-])(?:meta-llama|meta|llama[-_.]?\d|llama\b|codellama|tinyllama|muse[-_.]?spark)(?:$|[\/\s:._-])/i],
    ['qwen', /(?:^|[\/\s:_-])(?:qwen|qwq|alibaba)(?:$|[\/\s:._-]|\d)/i],
    ['mistral', /mistral|mixtral|codestral|devstral|pixtral|ministral|magistral/i],
    ['glm', /(?:^|[\/\s:_-])(?:z-?ai|zhipu|zai-org|glm[-_.]?\d|glm\b|chatglm)(?:$|[\/\s:._-])/i],
    ['kimi', /(?:^|[\/\s:_-])(?:moonshot|moonshotai|kimi)(?:$|[\/\s:._-])/i],
    ['minimax', /minimax/i],
    ['nous', /(?:^|[\/\s:_-])(?:nousresearch|nous|hermes[-_.]?\d|hermes\b)(?:$|[\/\s:._-])/i],
    ['nvidia', /nvidia|nemotron/i],
    ['cohere', /cohere|command[-_.]?r|c4ai/i],
    ['perplexity', /\b(?:perplexity|sonar)\b/i],
    ['openai', /(?:^|[\/\s:_-])(?:openai|gpt[-_.]?(?:\d|oss)|chatgpt|codex|o[134](?:[-_.]?(?:mini|pro|preview))?)(?:$|[\/\s:._-])/i],
    ['copilot', /copilot/i]
  ];

  const AGGREGATOR_MATCHERS = [
    ['venice', /venice[-_.]?uncensored|dolphin[-_.]?(?:r1|mistral|3|4|24b|70b|llama|uncensored)|^venice(?:-catalog)?:/i],
    ['ollama', /^ollama:/i],
    ['openrouter', /^openrouter:/i]
  ];

  const KIND_FALLBACK = Object.freeze({
    claude: 'anthropic',
    codex: 'openai',
    'antigravity-cli': 'google',
    'gemini-cli': 'google',
    'copilot-cli': 'copilot',
    ollama: 'ollama'
  });

  const PREFIX_FALLBACK = Object.freeze({
    anthropic: 'anthropic',
    claude: 'anthropic',
    openai: 'openai',
    codex: 'openai',
    gemini: 'google',
    google: 'google',
    antigravity: 'google',
    xai: 'xai',
    meta: 'meta',
    deepseek: 'deepseek',
    qwen: 'qwen',
    mistral: 'mistral',
    glm: 'glm',
    kimi: 'kimi',
    minimax: 'minimax',
    nous: 'nous',
    nvidia: 'nvidia',
    cohere: 'cohere',
    perplexity: 'perplexity',
    copilot: 'copilot',
    venice: 'venice',
    'venice-catalog': 'venice',
    ollama: 'ollama',
    openrouter: 'openrouter'
  });

  // Monochrome 24x24 geometric marks; mode is 'fill' or 'stroke'.
  const ICONS = Object.freeze({
    // Anthropic / Claude: clean radiating starburst
    anthropic: {
      mode: 'fill',
      body: '<path d="M12 2.2l1.15 6.45 4.8-4.45-2.9 5.85 6.45-1.15-5.3 3.95 5.3 3.95-6.45-1.15 2.9 5.85-4.8-4.45L12 21.8l-1.15-6.45-4.8 4.45 2.9-5.85-6.45 1.15 5.3-3.95-5.3-3.95 6.45 1.15-2.9-5.85 4.8 4.45L12 2.2Z"/>'
    },
    // OpenAI: crisp 6-petal interwoven geometric blossom
    openai: {
      mode: 'fill',
      body: '<path d="M21.2 10.1a5.4 5.4 0 0 0-.46-4.45 5.48 5.48 0 0 0-5.9-2.63A5.46 5.46 0 0 0 10.7 1.2a5.48 5.48 0 0 0-5.22 3.8A5.46 5.46 0 0 0 1.84 7.64a5.48 5.48 0 0 0 .67 6.43 5.4 5.4 0 0 0 .46 4.45 5.48 5.48 0 0 0 5.9 2.63 5.46 5.46 0 0 0 4.13 1.82 5.48 5.48 0 0 0 5.22-3.8 5.46 5.46 0 0 0 3.64-2.64 5.48 5.48 0 0 0-.66-6.43Zm-8.2 11.44a4.06 4.06 0 0 1-2.61-.95l.13-.07 4.33-2.5a.7.7 0 0 0 .35-.61v-6.1l1.83 1.06a.07.07 0 0 1 .04.05v5.05a4.08 4.08 0 0 1-4.07 4.07ZM4.25 17.8a4.05 4.05 0 0 1-.49-2.73l.13.08 4.33 2.5a.7.7 0 0 0 .71 0l5.28-3.05v2.11a.07.07 0 0 1-.03.06l-4.37 2.52a4.08 4.08 0 0 1-5.56-1.49Zm-1.14-9.43A4.06 4.06 0 0 1 5.23 6.6v5.15a.7.7 0 0 0 .35.61l5.28 3.05-1.83 1.06a.07.07 0 0 1-.06.01L4.6 13.95a4.08 4.08 0 0 1-1.49-5.58Zm15.05 3.5-5.28-3.05 1.83-1.05a.07.07 0 0 1 .06-.01l4.37 2.52a4.08 4.08 0 0 1-.63 7.36v-5.15a.7.7 0 0 0-.35-.62Zm1.82-2.75-.13-.08-4.33-2.5a.7.7 0 0 0-.71 0L9.53 9.59V7.48a.07.07 0 0 1 .03-.06l4.37-2.52a4.08 4.08 0 0 1 6.05 4.22ZM8.52 12.9l-1.83-1.06a.07.07 0 0 1-.04-.05V6.74a4.08 4.08 0 0 1 6.68-3.12l-.13.07-4.33 2.5a.7.7 0 0 0-.35.61v6.1Zm1-2.15 2.35-1.36 2.36 1.36v2.72l-2.36 1.36-2.35-1.36v-2.72Z"/>'
    },
    // Google / Gemini: crisp 4-point concave star
    google: {
      mode: 'fill',
      body: '<path d="M12 2c.6 5.25 4.75 9.4 10 10-5.25.6-9.4 4.75-10 10-.6-5.25-4.75-9.4-10-10 5.25-.6 9.4-4.75 10-10Z"/>'
    },
    // xAI / Grok: crisp diagonal slash-X mark
    xai: {
      mode: 'fill',
      body: '<path d="M4.2 19.6 10.6 11 4.8 4.2h3.4l4.1 4.9 4.5-6.1h3L13.5 11.4l6.3 8.2h-3.4l-4.6-6-4.6 6H4.2Z"/>'
    },
    // DeepSeek: stylized minimalist whale silhouette
    deepseek: {
      mode: 'fill',
      body: '<path d="M21.4 7.6c-1.5.4-2.8 1.5-3.3 2.9-.7-2.7-3.4-4.7-6.7-4.7-4.2 0-7.6 3.1-7.6 7.1 0 3.7 3.1 6.3 7.7 6.3 4.8 0 8.5-3 9.1-7.4 1.1-.8 1.9-2.1 2-3.5-.3-.5-.7-.8-1.2-.7ZM9.4 13.4a1.15 1.15 0 1 1 0-2.3 1.15 1.15 0 0 1 0 2.3Z"/>'
    },
    // Meta / Llama: clean continuous infinity loop
    meta: {
      mode: 'stroke',
      body: '<path d="M7.3 7.5c-2.6 0-4.6 2.1-4.6 4.7 0 2.5 1.9 4.3 4.1 4.3 2.1 0 3.5-1.6 5.2-4.5 1.7-2.9 3.1-4.5 5.2-4.5 2.2 0 4.1 1.8 4.1 4.3 0 2.6-2 4.7-4.6 4.7-2.1 0-3.4-1.5-4.7-3.6-1.3-2.2-2.6-5.4-4.7-5.4Z"/>'
    },
    // Qwen: crisp 6-point hexagonal crystal star
    qwen: {
      mode: 'fill',
      body: '<path d="M12 2.2 15 7.4h6l-3 5.2 3 5.2h-6L12 23l-3-5.2H3l3-5.2-3-5.2h6L12 2.2Zm0 5.5-2.6 4.9L12 17.5l2.6-4.9L12 7.7Z"/>'
    },
    // Mistral: iconic 5-row geometric pixel M
    mistral: {
      mode: 'fill',
      body: '<path d="M3 4h3.5v3.2H3V4Zm14.5 0H21v3.2h-3.5V4ZM3 7.2h7v3.2H3V7.2Zm11 0h7v3.2h-7V7.2ZM3 10.4h18v3.2H3v-3.2Zm0 3.2h3.5v3.2H3v-3.2Zm7.25 0h3.5v3.2h-3.5v-3.2Zm7.25 0H21v3.2h-3.5v-3.2ZM3 16.8h6v3.2H3v-3.2Zm12 0h6v3.2h-6v-3.2Z"/>'
    },
    // Z.ai / GLM: crisp geometric faceted Z prism
    glm: {
      mode: 'fill',
      body: '<path d="M4.5 4.5h15v3.1L9.6 16.4h9.9v3.1h-15v-3.1l9.9-8.8H4.5V4.5Z"/>'
    },
    // Moonshot / Kimi: crisp geometric K + moon orb
    kimi: {
      mode: 'fill',
      body: '<path d="M5 4h3.2v6.8L14.5 4h4l-6.6 7.2L19 20h-4l-5.6-7-1.2 1.3V20H5V4Zm13.2 2.2a1.9 1.9 0 1 1 0 3.8 1.9 1.9 0 0 1 0-3.8Z"/>'
    },
    // MiniMax: harmonic wave M bars
    minimax: {
      mode: 'fill',
      body: '<rect x="3" y="8" width="2.8" height="10" rx="1.4"/><rect x="7.3" y="4.5" width="2.8" height="15" rx="1.4"/><rect x="11.6" y="7" width="2.8" height="10" rx="1.4"/><rect x="15.9" y="4.5" width="2.8" height="15" rx="1.4"/><rect x="20.2" y="8" width="2.3" height="10" rx="1.15"/>'
    },
    // Nous Research / Hermes: geometric winged diamond emblem
    nous: {
      mode: 'stroke',
      body: '<path d="M12 4.2 15.2 12 12 19.8 8.8 12 12 4.2ZM3 8.5c2.2 0 4.1 1 5.4 2.7M3.8 12.2c1.8 0 3.3.5 4.6 1.5M21 8.5c-2.2 0-4.1 1-5.4 2.7M20.2 12.2c-1.8 0-3.3.5-4.6 1.5"/>'
    },
    // Venice: crisp faceted double-V diamond arch
    venice: {
      mode: 'fill',
      body: '<path d="M3.5 4.8h3.7L12 15.7 16.8 4.8h3.7L13.5 20h-3L3.5 4.8Zm6.3 0h4.4L12 10.2 9.8 4.8Z"/>'
    },
    // NVIDIA: geometric spiral eye
    nvidia: {
      mode: 'stroke',
      body: '<path d="M2.8 12c2.2-4.2 5.4-6.3 9.2-6.3 4.1 0 7.4 2.3 9.2 6.3-1.8 4-5.1 6.3-9.2 6.3-3.4 0-6.2-1.8-7.7-4.6 1.3-2.1 3.7-3.6 6.5-3.6 2.9 0 5.1 1.5 5.9 3.6-.8 1.5-2.5 2.5-4.4 2.5-1.8 0-3.1-1-3.1-2.3 0-1.1.9-1.9 2.1-1.9"/>'
    },
    // Cohere: iconic twin organic capsule nodes
    cohere: {
      mode: 'fill',
      body: '<path d="M13.5 4.2c3.5 0 6.3 2.3 6.3 5.2 0 2.7-2.4 4.8-5.7 4.8H8.6c-2.6 0-4.4-1.6-4.4-3.8 0-3.5 4.3-6.2 9.3-6.2ZM7.4 15.8h4.2c1.5 0 2.7 1 2.7 2.2s-1.2 2.2-2.7 2.2H7.4c-1.8 0-3.2-1-3.2-2.2s1.4-2.2 3.2-2.2Zm9.7.3a2.1 2.1 0 1 1 0 4.2 2.1 2.1 0 0 1 0-4.2Z"/>'
    },
    // Perplexity: geometric faceted compass prism
    perplexity: {
      mode: 'stroke',
      body: '<path d="M12 3v18M5.2 6.5 12 12l6.8-5.5M5.2 17.5 12 12l6.8 5.5M5.2 6.5v11M18.8 6.5v11M3.5 12h17"/>'
    },
    // GitHub Copilot: crisp visor goggles
    copilot: {
      mode: 'stroke',
      body: '<path d="M5.5 8.5h13a3 3 0 0 1 3 3v3a4 4 0 0 1-4 4h-2.8l-1.4-2h-2.6l-1.4 2H6.5a4 4 0 0 1-4-4v-3a3 3 0 0 1 3-3ZM8 8.5V7a4 4 0 0 1 8 0v1.5M8.5 13v1.6M15.5 13v1.6"/>'
    },
    // Ollama: clean minimalist llama head silhouette
    ollama: {
      mode: 'stroke',
      body: '<path d="M8.5 9.2V4.5c0-1 1.6-1 1.8.2l.5 3.3h2.4l.5-3.3c.2-1.2 1.8-1.2 1.8-.2v4.7a5.5 5.5 0 0 1 2 4.3c0 3.3-2.5 6-5.5 6s-5.5-2.7-5.5-6a5.5 5.5 0 0 1 2-4.3ZM10.2 13.2h.01M13.8 13.2h.01M11 15.8c.6.5 1.4.5 2 0"/>'
    },
    // OpenRouter: clean routing split-fork arrows
    openrouter: {
      mode: 'stroke',
      body: '<path d="M4 12h4.2c1.8 0 2.8-1.4 3.8-3.4C13 6.6 14 5.5 16 5.5h3.5M17 3l2.8 2.5L17 8M8.2 12c1.8 0 2.8 1.4 3.8 3.4 1 2 2 3.1 4 3.1h3.5M17 16l2.8 2.5L17 21"/>'
    },
    // Conclave multi-model council icon
    conclave: {
      mode: 'stroke',
      body: '<path d="M12 3 20 12l-8 9-8-9 8-9Zm0 5.2L15.6 12 12 15.8 8.4 12 12 8.2Z"/>'
    },
    // Generic fallback microchip
    generic: {
      mode: 'stroke',
      body: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/><path d="M9.5 3v3.5M14.5 3v3.5M9.5 17.5V21M14.5 17.5V21M3 9.5h3.5M3 14.5h3.5M17.5 9.5H21M17.5 14.5H21"/>'
    }
  });

  // Single-source matcher compiler: prefers live server-supplied `window.__G0D_MODEL_BRANDS`
  // (loaded directly from data/model-benchmarks.json via /api/state), falling back to static
  // matchers only prior to bootstrap.
  const AGGREGATOR_IDS = new Set(['venice', 'ollama', 'openrouter', 'generic']);
  let cachedBrandsRef = null;
  let compiledFamilyMatchers = FAMILY_MATCHERS;
  let compiledAggregatorMatchers = AGGREGATOR_MATCHERS;

  function getActiveMatchers() {
    const serverBrands = global.__G0D_MODEL_BRANDS;
    if (serverBrands && typeof serverBrands === 'object' && serverBrands !== cachedBrandsRef) {
      const fam = [];
      const agg = [];
      for (const [id, info] of Object.entries(serverBrands)) {
        if (!info?.match) continue;
        try {
          const rx = new RegExp(info.match, 'i');
          if (AGGREGATOR_IDS.has(id)) agg.push([id, rx]);
          else fam.push([id, rx]);
        } catch {}
      }
      if (fam.length) {
        cachedBrandsRef = serverBrands;
        compiledFamilyMatchers = fam;
        compiledAggregatorMatchers = agg.length ? agg : AGGREGATOR_MATCHERS;
      }
    }
    return { family: compiledFamilyMatchers, aggregator: compiledAggregatorMatchers };
  }

  function resolveBrand(input) {
    if (!input) return 'generic';
    if (typeof input === 'string') {
      const trimmed = input.trim().toLowerCase();
      if (Object.prototype.hasOwnProperty.call(ICONS, trimmed)) return trimmed;
    }
    const obj = typeof input === 'string' ? { id: input, model: input, label: input } : input;
    const explicit = obj?.meta?.brand || obj?.brand;
    if (explicit && Object.prototype.hasOwnProperty.call(ICONS, explicit) && explicit !== 'generic') {
      return explicit;
    }

    const { family, aggregator } = getActiveMatchers();
    const rawId = String(obj?.id || '').trim();
    const rawModel = String(obj?.model || '').trim();
    const rawLabel = String(obj?.label || obj?.name || '').trim();
    const strippedId = rawId.replace(/^(?:openrouter|venice-catalog|venice|ollama|local|cli|openai|anthropic|gemini|xai|meta|nous):/i, '');
    const strippedLabel = rawLabel.replace(/\s*[·|-]\s*(?:openrouter|venice(?:\s+catalog)?|ollama|local|api|cli)\s*$/i, '');
    const modelText = `${rawModel} ${strippedId} ${strippedLabel}`.trim();

    // Explicit vendor namespace (e.g. `meta-llama/...`) takes priority over broad model tokens.
    if (rawModel.includes('/')) {
      const vendorSlug = rawModel.split('/')[0].trim();
      if (vendorSlug) {
        for (const [id, rx] of family) {
          if (rx.test(vendorSlug)) return id;
        }
      }
    }

    if (modelText) {
      for (const [id, rx] of family) {
        if (rx.test(modelText)) return id;
      }
      for (const [id, rx] of aggregator) {
        if (rx.test(modelText)) return id;
      }
    }

    const prefix = rawId.includes(':') ? rawId.split(':')[0].toLowerCase() : '';
    if (prefix && Object.prototype.hasOwnProperty.call(PREFIX_FALLBACK, prefix)) {
      return PREFIX_FALLBACK[prefix];
    }
    if (obj?.kind && Object.prototype.hasOwnProperty.call(KIND_FALLBACK, obj.kind)) {
      return KIND_FALLBACK[obj.kind];
    }
    const fullText = `${rawId} ${rawModel} ${rawLabel}`.trim();
    if (fullText) {
      for (const [id, rx] of family) {
        if (rx.test(fullText)) return id;
      }
      for (const [id, rx] of aggregator) {
        if (rx.test(fullText)) return id;
      }
    }
    return 'generic';
  }

  function label(brandOrInput) {
    const id = resolveBrand(brandOrInput);
    const serverBrands = global.__G0D_MODEL_BRANDS;
    if (serverBrands && serverBrands[id] && serverBrands[id].label) {
      return serverBrands[id].label;
    }
    return BRAND_LABELS[id] || 'Model';
  }

  function svg(brandOrInput, opts = {}) {
    const id = resolveBrand(brandOrInput);
    const spec = ICONS[id] || ICONS.generic;
    const size = Number(opts.size) || 14;
    const extraClass = opts.className ? ` ${String(opts.className).replace(/[^a-zA-Z0-9 _-]/g, '')}` : '';
    const modeClass = spec.mode === 'fill' ? 'is-fill' : 'is-stroke';
    return `<svg class="model-brand-icon brand-${id} ${modeClass}${extraClass}" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${spec.body}</svg>`;
  }

  global.G0DModelIcons = Object.freeze({
    BRAND_IDS: Object.freeze(Object.keys(ICONS)),
    BRAND_LABELS,
    resolveBrand,
    label,
    svg
  });
})(typeof window !== 'undefined' ? window : globalThis);
