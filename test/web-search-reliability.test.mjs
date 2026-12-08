import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDuckDuckGoHtml, safeWebSearch } from '../src/web-fetch.mjs';

test('search tolerates ordinary HTML attribute and class-list variations', async () => {
  const html = `<main><div class='web-result result highlighted'>
    <a HREF='//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2Fguide' CLASS='result__a highlighted'>Caf&#xE9; &amp; docs</a>
    <div class='muted result__snippet'>A <b>useful</b> guide &apos;today&apos;.</div>
    </div><section><a href=https://example.net/ class=result__a>Another source</a>
    <span class=result__snippet>Plain attributes.</span></section></main>`;
  const out = await safeWebSearch({ query: 'fixture docs' }, {
    fetchImpl: async () => new Response(html, { headers: { 'content-type': 'text/html' } }),
  });
  assert.equal(out.results.length, 2);
  assert.deepEqual(out.results[0], { title: 'Café & docs', url: 'https://example.org/guide', snippet: "A useful guide 'today'." });
  assert.equal(out.results[1].snippet, 'Plain attributes.');
});

test('search deduplicates before applying the limit and keeps usable complete URLs', () => {
  const longUrl = 'https://example.org/docs?q=' + 'a'.repeat(1200);
  const html = [
    ['https://example.org/a', 'First'], ['https://example.org/a', 'Duplicate'], [longUrl, 'Long link'], ['https://example.net/', 'Last'],
  ].map(([url, title]) => `<div class="result"><a class="result__a" href="${url}">${title}</a></div>`).join('');
  const results = parseDuckDuckGoHtml(html, 3);
  assert.equal(results.length, 3);
  assert.equal(results[1].url, longUrl);
  assert.equal(results[2].title, 'Last');
});

test('search only unwraps the search provider redirect format and ignores non-web links', () => {
  const ownQuery = 'https://example.org/?uddg=https%3A%2F%2Fexample.net%2F';
  const providerPage = 'https://duckduckgo.com/duckduckgo-help-pages/privacy/';
  const html = `<div class="result"><a class="result__a" href="${ownQuery}">Own query</a></div>
    <div class="result"><a class="result__a" href="${providerPage}">Provider help</a></div>
    <div class="result"><a class="result__a" href="mailto:hello@example.org">Email</a></div>`;
  assert.deepEqual(parseDuckDuckGoHtml(html).map(result => result.url), [ownQuery, providerPage]);
});
