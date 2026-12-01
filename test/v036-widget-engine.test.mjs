import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateHomeWidget,
  fetchWidgetData,
  fallbackWidgetFromPrompt,
  sanitizeWidgetSpec,
  LIVE_WIDGET_KINDS,
} from '../src/widget-engine.mjs';

test('Widget Engine v2: resolves all 18 interactive & live widget kinds cleanly', () => {
  const cases = [
    ['weather tracker', 'weather'],
    ['weather in Tokyo', 'weather'],
    ['BTC ETH SOL live price tracker', 'crypto'],
    ['NVDA and SPY stock ticker', 'stock'],
    ['USD to EUR exchange rate', 'fx'],
    ['track github stars for elder-plinius/OBLITERATUS', 'github_repo'],
    ['Hacker News AI headlines', 'feed'],
    ['box breathing pacer', 'breathing'],
    ['stopwatch for deep work', 'stopwatch'],
    ['10 minute tea timer', 'pomodoro'],
    ['morning launch checklist for shipping a release', 'checklist'],
    ['daily gym habit streak tracker', 'habit'],
    ['help me stay hydrated and hit 8 glasses a day', 'counter'],
    ['NYC London Tokyo world clock', 'world_clock'],
    ['convert 100 pounds to kg', 'converter'],
    ['how many days until 2027', 'countdown'],
    ['daily stoic quotes', 'quote'],
    ['quick button to run security audit', 'prompt_shortcut'],
    ['remember to call mom at 5pm', 'note'],
  ];
  for (const [prompt, expectedKind] of cases) {
    const w = fallbackWidgetFromPrompt(prompt);
    assert.equal(w.kind, expectedKind, `prompt "${prompt}" expected ${expectedKind}, got ${w.kind}`);
    assert.ok(w.id.startsWith('custom-'));
    assert.ok(w.title.length > 0 && w.title.length <= 40);
  }
  const conv = fallbackWidgetFromPrompt('convert 100 pounds to kg');
  assert.equal(conv.config.fromUnit, 'lb');
  assert.equal(conv.config.toUnit, 'kg');
  assert.equal(conv.config.input, 100);
  assert.equal(fallbackWidgetFromPrompt('10 minute tea timer').title, 'Tea Timer');
  assert.equal(fallbackWidgetFromPrompt('countdown to my birthday 2027-05-14').title, 'Birthday');
});

test('Widget Engine v2: rescues lazy LLM responses, blocks SSRF/traversal, and enforces Local-Only privacy', async () => {
  // 1. Lazy LLM guardrail upgrades prompt_shortcut -> real live weather widget
  const lazyProvider = {
    id: 'lazy-llm',
    label: 'LazyMock',
    async draft() {
      return {
        type: 'message',
        text: JSON.stringify({
          kind: 'prompt_shortcut',
          title: 'Weather',
          value: 'Check live',
          sub: 'Click to fetch live',
          config: { prompt: 'Check weather' },
        }),
      };
    },
  };
  const rescued = await generateHomeWidget(new Map([['lazy-llm', lazyProvider]]), { prompt: 'weather tracker' });
  assert.equal(rescued.widget.kind, 'weather');
  assert.equal(rescued.widget.config.city, 'San Francisco');

  // 2. Local-Only privacy blocks all 6 live data adapters without outbound fetches
  for (const kind of LIVE_WIDGET_KINDS) {
    const blocked = await fetchWidgetData(
      { kind, config: { city: 'Tokyo', symbols: ['BTC'], base: 'USD', target: 'EUR', repo: 'a/b' } },
      { privacy: { mode: 'local_only' } }
    );
    assert.equal(blocked.ok, false);
    assert.equal(blocked.blocked, true);
    assert.equal(blocked.code, 'PRIVACY_LOCAL_ONLY');
  }

  // 3. SSRF & path-traversal rejection
  for (const [kind, config] of [
    ['github_repo', { repo: '../../etc/passwd' }],
    ['github_repo', { repo: 'http://127.0.0.1:8080/admin' }],
    ['stock', { symbols: ['../secret'] }],
    ['fx', { base: '../../', target: 'EUR' }],
  ]) {
    const res = await fetchWidgetData({ kind, config });
    assert.equal(res.ok, false, `Expected ${kind} traversal/SSRF payload to be rejected`);
  }

  // 4. Sanitizer strips HTML/script chars from city and rejects invalid timeZones
  const wx = sanitizeWidgetSpec({ kind: 'weather', config: { city: '<script>alert(1)</script>' } });
  assert.equal(/[<>]/.test(wx.config.city), false);
  const clk = sanitizeWidgetSpec({ kind: 'world_clock', config: { timeZone: 'Not/A_Real_Zone' } });
  assert.equal(clk.config.timeZone, 'UTC');
});
