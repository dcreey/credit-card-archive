// Unit tests for the pages (run with `npm test`). The site itself never picks a "best" card: it shows each card's
// facts and writes the question for the visitor's own AI, so the tests check what that text holds.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { open, site } = require('./page.js');

const U = 'https://bank.example/';
const cat = (id, name, extra = {}) => ({ id, issuer: 'Test Bank', name, url: U + id, business: false, status: 'listed', firstSeen: '2026-12-01', lastSeen: '2026-12-27', details: true, ...extra });
const card = (id, name, extra = {}) => ({ id, issuer: 'Test Bank', name, url: U + id, fetch: 'plain', annualFee: 95, earn: [{ rate: 3, unit: 'x', on: 'Dining' }], credits: [], perks: [], checked: '2026-12-21', reviewed: true, ...extra });
const ok = { status: 'ok', lastOk: '2026-12-28T10:00:00Z', checked: '2026-12-28T10:00:00Z', changed: '2026-12-21', since: '2026-12-21', detailsStale: false };
const credit = (name, extra = {}) => ({ name, perYear: 100, period: 'calendar-year', activation: false, ...extra });
const period = { from: '2020-01-01', to: '2026-01-01', annualFee: 95, earn: [], credits: [], perks: [], archive: 'https://web.archive.org/web/20200101000000/' + U };

function files() {
  return {
    'data/cards.json': {
      checked: '2020-02-02', // the file's own date: must never be shown as a card's
      periods: { monthly: 'Resets every month', 'calendar-year': 'Resets January 1' },
      cards: [
        card('gold', 'Gold Travel', { credits: [credit('Hotel credit'), credit('Old credit', { perYear: 40, ends: '2026-12-29' }), credit('Last day credit', { perYear: 7, ends: '2026-12-30' })] }),
        card('mystery', 'Mystery', { annualFee: null, checked: null, earn: [], credits: [credit('Odd credit', { perYear: null, period: 'unknown', activation: null })] }),
        card('free', 'Free Cash', { annualFee: 0, checked: '2026-12-23' }),
        card('range', 'Range', { annualFee: null, feeNote: '$0 to $99 a year', checked: '2026-12-22' }),
        card('shop', 'Office', { business: true, checked: '2026-12-24', checkedBy: 'person' }),
        card('store', 'Storefront', { checked: '2026-12-25' }),
      ],
    },
    'data/catalog.json': {
      checked: '2020-03-03',
      cards: [cat('gold', 'Gold Travel'), cat('mystery', 'Mystery'), cat('free', 'Free Cash'), cat('range', 'Range'), cat('shop', 'Office', { business: true }), cat('store', 'Storefront', { storeOnly: true }),
        cat('unread', 'Unread', { issuer: 'Other Bank', lastSeen: '2026-12-20' }), cat('gone', 'Gone', { status: 'not listed' }),
        cat('partner-x', 'Partner', { issuer: 'Partner Co', source: "card's own page", lastSeen: undefined }), cat('partner-y', 'Undated', { issuer: 'Undated Co', source: "card's own page" })],
    },
    'data/health.json': { run: { date: '2026-12-28T10:00:00Z', from: 'x', pages: 2, ok: 2, blocked: 0, gone: 0, degraded: 0, error: 0, plain: 2, chrome: 0, stale: 0 }, cards: { gold: ok, mystery: ok, free: { ...ok, status: 'blocked', failStreak: 1, lastOk: '2026-12-19T10:00:00Z' }, 'partner-x': { ...ok, lastOk: '2026-12-26T10:00:00Z' } } },
    'data/listings.json': { issuers: {} },
    'data/history.json': { updated: '2020-04-04', cards: { gold: { url: U + 'gold', checked: '2026-12-18', versions: [{ from: '2020-01-01', fee: 50 }, { from: '2024-01-01', fee: 95 }] } } },
    'data/benefits-history.json': { updated: '2020-05-05', cards: { gold: { url: U, copies: 2, updated: '2026-12-17', periods: [period], reviewed: false }, mystery: { url: U, copies: 1, periods: [{ ...period, annualFee: null }], reviewed: false } } },
    'data/changes.json': { changes: [] },
  };
}
const FILE_DATES = /2020-0[2-5]-0[2-5]/;
// The part of a list that belongs to one card.
const part = (html, tag, name) => html.split(tag).find((x) => x.includes(name)) || '';

test('every entry shows its date', async (t) => {
  await t.test('picker', async () => {
    const h = (await open('index.html', files())).html('#picker');
    assert.match(part(h, '<label', 'Gold Travel'), /Checked 2026-12-21 by Claude \(AI\)/);
    assert.match(part(h, '<label', 'Free Cash'), /Checked 2026-12-23/);
    assert.match(part(h, '<label', 'Mystery'), /Not checked yet/);
    assert.match(part(h, '<label', 'Unread'), /Not checked yet/);
    assert.doesNotMatch(h, FILE_DATES);
  });
  await t.test('wallet results', async () => {
    const p = await open('index.html', files(), { picked: ['gold', 'mystery', 'unread', 'shop'] });
    const h = p.html('#wallet');
    assert.match(part(h, '<div class="card">', 'Gold Travel'), /Checked 2026-12-21 by Claude \(AI\)/);
    assert.match(part(h, '<div class="card">', 'Office'), /Checked 2026-12-24 by a person/);
    assert.match(part(h, '<div class="card">', 'Mystery'), /Not checked yet/);
    assert.match(part(h, '<div class="card">', 'Unread'), /Not checked yet/);
    assert.match(h, /Page last loaded 2026-12-28/);
    assert.doesNotMatch(h, /Page checked/);
  });
  await t.test('coverage lists', async () => {
    const p = await open('coverage.html', files());
    const banks = p.html('#catalog'), cards = p.html('#coverage');
    assert.match(part(banks, '<tr>', '>Test Bank'), /list last read 2026-12-27/);
    assert.match(part(banks, '<tr>', '>Other Bank'), /list last read 2026-12-20/);
    assert.match(part(banks, '<tr>', '>Partner Co'), /Card page last loaded 2026-12-26/);
    assert.match(part(banks, '<tr>', '>Undated Co'), /Not checked yet/);
    assert.match(part(cards, '<tr>', 'Gold Travel'), /Checked 2026-12-21/);
    assert.match(part(cards, '<tr>', 'Mystery'), /Not checked yet/);
    assert.doesNotMatch(banks + cards + p.el('#catsum').textContent, FILE_DATES);
  });
  await t.test('history page', async () => {
    const p = await open('history.html', files(), { hash: '#gold' });
    assert.match(p.html('#card'), /Checked 2026-12-17 by Claude \(AI\), from the archived copies/);
    assert.match(p.html('#card'), /<b>Today<\/b><div class="note">Checked 2026-12-21/);
    p.search('gold');
    assert.match(p.html('#results'), /Checked 2026-12-17/);
    p.search('mystery');
    assert.match(p.html('#results'), /Not checked yet/);
    assert.doesNotMatch(p.html('#results') + p.html('#card'), FILE_DATES);
  });
  await t.test('status page', async () => {
    const p = await open('status.html', files());
    assert.match(p.html('#changes'), /Updated 2026-12-18/);
    assert.match(p.html('#problems'), /Page last tried 2026-12-28/);
  });
  await t.test('the published data', () => {
    const read = (f) => JSON.parse(fs.readFileSync(path.join(site, 'data', f), 'utf8'));
    const today = new Date().toISOString().slice(0, 10);
    for (const c of read('cards.json').cards) assert.ok(c.checked === null || (/^20\d\d-\d\d-\d\d$/.test(c.checked) && c.checked <= today), `${c.id}: ${c.checked}`);
    for (const [id, c] of Object.entries(read('benefits-history.json').cards)) assert.match(c.updated || '', /^20\d\d-\d\d-\d\d$/, id);
  });
});

test('Copy for AI gives each card its own date and calls the weekly date what it is', async () => {
  const p = await open('index.html', files(), { picked: ['gold', 'mystery', 'unread'] });
  const text = await p.ask('credits');
  assert.match(part(text, '\n', 'Test Bank Gold Travel: fee $95'), /Checked 2026-12-21 by Claude \(AI\)\. Source: https:\/\/bank\.example\/gold/);
  assert.match(part(text, '\n', 'Test Bank Mystery: fee'), /Not checked yet/);
  assert.match(part(text, '\n', 'Other Bank Unread:'), /not checked yet/);
  assert.match(text, /last loaded the pages on 2026-12-28/);
  assert.doesNotMatch(text, /checked 2026-12-28/i);
  assert.match(part(await p.ask('shop'), '\n', 'Free Cash'), /Checked 2026-12-23/);
});

test('unknown values are shown as unknown, never as $0 or a blank', async () => {
  const p = await open('index.html', files(), { picked: ['mystery', 'range', 'unread'] });
  const row = part(p.html('#picker'), '<label', 'Mystery');
  assert.match(row, /fee not known/);
  assert.doesNotMatch(row, /\$0/);
  assert.match(part(p.html('#picker'), '<label', 'Range'), /\$0 to \$99 a year/);
  assert.match(part(p.html('#picker'), '<label', 'Free Cash'), /<small>\$0<\/small>/);
  const w = p.html('#wallet');
  assert.match(w, /Annual fee not known/);
  assert.match(w, /Not counted: 3 cards with no single known fee; 1 credit with no yearly amount; credits on 1 card not read yet/);
  assert.equal(part(w, '<tr>', 'Odd credit').match(/Not stated/g).length, 4); // amount, reset, activation, end date
  const line = part(await p.ask('keep'), '\n', 'Test Bank Mystery: fee');
  assert.match(line, /fee not known\. Earn: not stated\. Credits: Odd credit amount not stated \(reset not stated, activation not stated\)/);
  const h = await open('history.html', files(), { hash: '#mystery' });
  assert.match(h.html('#card'), /Fee[\s\S]*not known/);
});

test('a credit past its end date is marked ended and left out of the total', async () => {
  const p = await open('index.html', files(), { picked: ['gold'] });
  const w = p.html('#wallet');
  assert.match(w, /credits if you use every one \$107\/yr/); // 100 + 7; the $40 one ended yesterday
  assert.match(part(w, '<tr>', 'Old credit'), /Ended/);
  assert.doesNotMatch(part(w, '<tr>', 'Last day credit'), /Ended/); // still good on its last day
  const text = await p.ask('credits');
  assert.match(text, /Old credit [^;]*ENDED 2026-12-29/);
  assert.match(text, /Last day credit [^;]*ends 2026-12-30/);
});

test('the shopping question compares every card in scope, in the same order, with no favourite', async () => {
  const p = await open('index.html', files(), { picked: ['gold'] });
  const names = (t) => [...t.matchAll(/^Test Bank ([\w ]+): fee/gm)].map((m) => m[1]);
  assert.deepEqual(names(await p.ask('shop')), ['Gold Travel', 'Mystery', 'Free Cash', 'Range']);
  p.tick('#showBiz'); p.tick('#showStore');
  assert.deepEqual(names(await p.ask('shop')), ['Gold Travel', 'Mystery', 'Free Cash', 'Range', 'Office', 'Storefront']);
  assert.deepEqual(names(await p.ask('which')), ['Gold Travel']); // the other questions use only the picked cards
});

test('search and filters', async () => {
  const p = await open('index.html', files());
  const shown = () => [...p.html('#picker').matchAll(/value="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(shown(), ['gold', 'mystery', 'free', 'range', 'unread', 'partner-x', 'partner-y']);
  p.type('#search', 'travel GOLD'); // any order, any case
  assert.deepEqual(shown(), ['gold']);
  p.type('#search', 'gone'); // a card its bank no longer lists is found only by searching
  assert.deepEqual(shown(), ['gone']);
  p.type('#search', 'zzz');
  assert.match(p.html('#picker'), /No cards match/);
  p.type('#search', ''); p.tick('#showBiz'); p.tick('#showStore');
  assert.ok(shown().includes('shop') && shown().includes('store'));
  const q = await open('index.html', files(), { search: '?q=office&business=1' });
  assert.match(q.html('#picker'), /value="shop"/);
});

test('no web address ever holds the picked cards', async () => {
  const p = await open('index.html', files());
  p.pick('gold'); p.pick('mystery');
  p.type('#search', 'cash'); p.tick('#showBiz');
  for (const q of ['credits', 'which', 'keep', 'gap']) for (const llm of ['claude', 'chatgpt']) {
    const text = await p.ask(q, llm);
    assert.match(text, /I have these credit cards: Test Bank Gold Travel/); // copied, to paste
  }
  assert.equal(p.opened.length, 8);
  assert.equal(p.addresses.at(-1), '/?q=cash&business=1&ask=gap');
  for (const a of [...p.opened, ...p.addresses]) assert.doesNotMatch(decodeURIComponent(a), /gold|mystery|credit cards/i, a);
});

test('the history page shows today\'s details when a card\'s id differs between files', async () => {
  const f = files();
  f['data/cards.json'].cards[0].id = 'old-gold-id'; // same page address, other id (18 real cards)
  assert.match((await open('history.html', f, { hash: '#gold' })).html('#card'), /<b>Today<\/b>/);
});

test('a card on a list that failed to load keeps the day it was last seen', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'card-catalog-'));
  const put = (f, v) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), JSON.stringify(v)); };
  try {
    const regions = 'https://www.regions.com/personal-banking/credit-cards/life-credit-card', pnc = 'https://www.pnc.com/en/personal-banking/banking/credit-cards/test-visa';
    put('sources/catalog/regions.json', [{ url: regions, texts: ['Life Visa Credit Card'] }]);
    put('sources/catalog/pnc.json', [{ url: pnc, texts: ['Test Visa Credit Card'] }]);
    put('data/cards.json', { cards: [] });
    put('data/catalog.json', { cards: [cat('regions-life', 'Life', { url: regions, lastSeen: '2026-12-22' })] });
    put('data/listings.json', { issuers: { regions: { checked: '2026-12-28T00:00:00Z', status: 'failed' }, pnc: { checked: '2026-12-28T00:00:00Z', status: 'ok' } } });
    put('data/health.json', { cards: { 'bilt-bilt-blue': { lastOk: '2026-12-20T00:00:00Z' }, 'partner-loaded': { lastOk: '2026-12-21T00:00:00Z' } } });
    put('tools/singles.json', { cards: [{ issuer: 'A', name: 'Loaded', url: U + 'l' }, { issuer: 'A', name: 'Never', url: U + 'n' }] });
    fs.copyFileSync(path.join(site, 'tools', 'build-catalog.js'), path.join(dir, 'tools', 'build-catalog.js'));
    execFileSync(process.execPath, [path.join(dir, 'tools', 'build-catalog.js')]);
    const seen = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(dir, 'data', 'catalog.json'), 'utf8')).cards.map((c) => [c.url, c.lastSeen]));
    assert.equal(seen[regions], '2026-12-22');
    assert.equal(seen[pnc], '2026-12-28');
    assert.equal(seen['https://www.bilt.com/card#blue'], '2026-12-20'); // no list to read: its own page's date
    assert.equal(seen[U + 'l'], '2026-12-21');
    assert.equal(seen[U + 'n'], undefined);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
