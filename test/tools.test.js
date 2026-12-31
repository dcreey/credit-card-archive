// Unit tests for the pipeline helpers and page resilience edge cases.
const test = require('node:test');
const assert = require('node:assert/strict');
const { feeOf, buildVersions } = require('../tools/history.js');
const { benefitFacts, factChanges, classify, cardLabel, opt } = require('../tools/lib.js');
const { open } = require('./page.js');

test('history feeOf handles regex-special characters in sibling card names', () => {
  const catalog = [
    { id: 'bank-cash', issuer: 'Demo Bank', name: 'Demo Cash Rewards' },
    { id: 'bank-disney', issuer: 'Demo Bank', name: 'Disney+ Premier Card' },
    { id: 'bank-mt', issuer: 'Demo Bank', name: 'M&T Flagship Card' },
  ];
  const card = catalog[0];
  // Cross-sell mentioning sibling cards with + and & must not throw or steal the fee.
  assert.equal(feeOf('$49 annual fee for Disney+ Premier Card. $0 annual fee for Demo Cash Rewards.', card, catalog), 0);
  assert.equal(feeOf('$95 annual fee for M&T Flagship Card. No annual fee.', card, catalog), 0);
  // Intro waiver followed by ongoing fee returns the ongoing fee.
  assert.equal(feeOf('$0 intro annual fee for the first year, then $150.', card, catalog), 150);
  // Authorized-user fee is skipped.
  assert.equal(feeOf('$195 for each authorized user annual fee. $550 annual fee.', card, catalog), 550);
  // Navigation menu text ("No Annual Fee Cards (19)") is not treated as $0 (Rule 37: unknown -> null).
  assert.equal(feeOf('Explore Credit Cards with No Annual Fee Cards (19) opens a new page.', card, catalog), null);
});

test('history buildVersions filters lone outlier fees and keeps null-fee continuations', () => {
  const url = 'https://bank.example/gold';
  const captures = [
    { ts: '20200101000000', readable: true, hash: 'aaa', fee: 95 },
    { ts: '20200401000000', readable: true, hash: 'aaa', fee: 95 },
    { ts: '20200701000000', readable: true, hash: 'bbb', fee: 550 }, // lone cross-sell outlier
    { ts: '20210101000000', readable: true, hash: 'ccc', fee: null }, // fee missing continues run
    { ts: '20210401000000', readable: true, hash: 'ccc', fee: 95 },
    { ts: '20210701000000', readable: true, hash: 'ccc', fee: 95 },
    { ts: '20220101000000', readable: true, hash: 'ddd', fee: 150 },
    { ts: '20220701000000', readable: true, hash: 'ddd', fee: 150 },
  ];
  const { versions, outliers } = buildVersions(captures, url);
  assert.equal(outliers, 1);
  assert.equal(versions.length, 2);
  assert.equal(versions[0].fee, 95);
  assert.equal(versions[0].copies, 6);
  assert.equal(versions[1].fee, 150);
  assert.equal(versions[1].copies, 2);
});

test('lib helpers: benefitFacts, factChanges, classify, cardLabel, opt', () => {
  const a = benefitFacts('Annual fee $95. Earn 3x on dining and 1% on everything else.\n$100 statement credit per year.');
  const b = benefitFacts('Annual fee $150. Earn 4x on dining and 1% on everything else.\n$120 statement credit per year.');
  assert.deepEqual(a, { fees: [95], rates: ['1%', '3x'], amounts: [100] });
  assert.equal(factChanges(a, b), 'Annual fee $95 → $150; the 4x rate now appears on the page; the 3x rate is no longer on the page; the $120 credit or discount amount now appears on the page; the $100 amount is no longer on the page');
  assert.equal(factChanges(a, a), '');

  const card = { name: 'Sapphire Reserve', url: 'https://bank.example/sapphire' };
  assert.equal(classify({ http: 404, html: 'Not found', finalUrl: card.url }, card).status, 'gone');
  assert.equal(classify({ http: 403, html: 'Access denied', finalUrl: card.url }, card).status, 'blocked');
  assert.equal(classify({ http: 200, html: 'x'.repeat(2000), finalUrl: card.url }, card).status, 'degraded');

  assert.equal(cardLabel('Chase', 'Chase Sapphire Reserve'), 'Chase Sapphire Reserve');
  assert.equal(cardLabel('Chase', 'chase freedom flex'), 'chase freedom flex');
  assert.equal(cardLabel('Chase', 'Sapphire Reserve'), 'Chase Sapphire Reserve');
  assert.equal(cardLabel('', 'Apple Card'), 'Apple Card');

  assert.equal(opt(['--limit', '5'], '--limit'), '5');
  assert.equal(opt(['--dry'], '--limit', '10'), '10');
});

test('pages handle malformed hashes and missing optional dates gracefully', async () => {
  const base = {
    'data/cards.json': { periods: {}, cards: [] },
    'data/catalog.json': { cards: [{ id: 'gold', issuer: 'Test Bank', name: 'Gold', url: 'https://bank.example/gold', business: false, status: 'listed' }] },
    'data/health.json': { run: { date: '2026-12-28T10:00:00Z', from: 'x', pages: 1, ok: 1, blocked: 0, gone: 0, degraded: 0, error: 0, plain: 1, chrome: 0, stale: 0 }, cards: {} },
    'data/listings.json': { issuers: {} },
    'data/history.json': { cards: { gold: { url: 'https://bank.example/gold', versions: [{ from: '2020-01-01', fee: 50 }, { from: '2024-01-01', fee: 95 }] } } },
    'data/benefits-history.json': { cards: {} },
    'data/changes.json': { changes: [] },
  };
  // Malformed percent-encoding in hash must not crash history.html.
  const h = await open('history.html', base, { hash: '#%E0%A4%A' });
  assert.equal(h.html('#card'), '');
  // Missing history.updated must not render "(updated undefined)" on status.html.
  const s = await open('status.html', base);
  assert.doesNotMatch(s.el('#histsum').textContent, /undefined/);
  assert.match(s.html('#changes'), /Not checked yet/);
});
