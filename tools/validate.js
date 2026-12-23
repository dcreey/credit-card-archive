// Checks the data the weekly job produced before it goes into a pull request. The data was read from banks' pages
// (and the Internet Archive), so it is treated as hostile: it must match exactly what our tools write, or nothing
// is proposed at all. This is an allow-list, not a search for bad things:
//   - each file has a fixed shape: only the fields our tools write, each of the right type; anything else fails
//   - numbers sit in sensible ranges (an annual fee of $0-1,500, an earn rate up to 25x or 10%, a credit up to $2,000)
//   - text may hold only letters, digits, spaces and ordinary punctuation (no < > { } = @ or control characters)
//     and is no longer than its field needs
//   - links are https, and only to sites of cards already in the published catalog, or Internet Archive copies of them
//   - every card a file mentions is in the catalog; logged changes use only the wording tools/lib.js generates
//   - limits on how much can change in one week: new cards, cards gone, changes logged, pages failing
// Usage: node tools/validate.js [--dir <folder with the new data>] [--base <git ref>] [--allow-host host]
//   --dir   where the files to check are (default: this repository); the weekly job checks the reading job's output
//   --base  what is already published, to compare with (default: HEAD)
// Exit code 1 with the problems listed when anything fails.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const opt = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
const dir = path.resolve(opt('--dir') || root);
const base = opt('--base') || 'HEAD';
const problems = [];
const fail = (where, what) => { if (problems.length < 60) problems.push(`${where}: ${what}`); };
const readNew = (f) => { const p = path.join(dir, f); if (!fs.existsSync(p)) return undefined; try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { fail(f, 'not valid JSON'); return undefined; } };
const readBase = (f) => { try { return JSON.parse(execFileSync('git', ['show', `${base}:${f}`], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 })); } catch { return undefined; } };

// --- Allowed sites: those of the published catalog and partner list, plus the Internet Archive.
const host = (u) => { try { return new URL(u).hostname.toLowerCase(); } catch { return null; } };
const baseCatalog = readBase('data/catalog.json') || { cards: [] };
const baseSingles = readBase('tools/singles.json') || { cards: [] };
const sites = new Set([...baseCatalog.cards, ...baseSingles.cards].map((c) => host(c.url)).filter(Boolean));
// The banks' own "all cards" pages that tools/discover.js reads, as published.
try { for (const m of execFileSync('git', ['show', `${base}:tools/discover.js`], { cwd: root, encoding: 'utf8' }).matchAll(/https:\/\/[a-z0-9.-]+/gi)) sites.add(host(m[0])); } catch { /* no published copy yet: catalog sites only */ }
if (opt('--allow-host')) sites.add(opt('--allow-host').toLowerCase());

// --- Value checks. Each returns '' when fine, or what's wrong.
const TEXT = /^[\p{L}\p{N} \-–—'’‘"“”,.;:/#®™℠&%()+$*?!·→~]*$/u; // ordinary prose, nothing that can be markup or code
// A web address in text would become a clickable link where the text is shown (GitHub turns www.x.com into one).
const ADDRESS = /:\/\/|\bwww\./i; // what GitHub turns into links (bare names like Booking.com stay text)
// Free-form fields (page notes, link texts on banks' lists) may mention an address only on a catalog site.
const foreign = (v) => (v.match(/https?:\/\/[^\s"'<>)]+|\bwww\.[^\s"'<>)]+/gi) || []).find((u) => !sites.has(host(/^www\./i.test(u) ? 'https://' + u : u)));
const text = (max) => (v) => (typeof v !== 'string' ? 'not text' : v.length > max ? `longer than ${max}` : !TEXT.test(v) ? `unexpected character ${JSON.stringify([...v].find((c) => !TEXT.test(c)))}` : ADDRESS.test(v) ? 'a web address in text' : '');
// eslint-disable-next-line no-control-regex -- control characters are exactly what this refuses
const loose = (max) => (v) => (typeof v !== 'string' ? 'not text' : v.length > max ? `longer than ${max}` : /[<>\u0000-\u001f\u007f`\u202a-\u202e\u2066-\u2069]/.test(v) ? 'markup or control characters' : foreign(v) ? `an address on a site not in the catalog (${foreign(v)})` : '');
const url = (v) => {
  if (typeof v !== 'string' || v.length > 400) return 'not a link';
  if (!/^https:\/\/[^\s"'<>`{}\\]+$/.test(v)) return 'not a plain https link';
  const h = host(v);
  if (h === 'web.archive.org') {
    const m = /^https:\/\/web\.archive\.org\/web\/\d{14}\/(https?:\/\/.+)$/.exec(v);
    return m && sites.has(host(m[1])) ? '' : 'Internet Archive link to a site not in the catalog';
  }
  return sites.has(h) ? '' : `links to ${h}, which is not a site in the published catalog`;
};
const int = (lo, hi) => (v) => (Number.isInteger(v) && v >= lo && v <= hi ? '' : `not a whole number from ${lo} to ${hi}`);
const bool = (v) => (typeof v === 'boolean' ? '' : 'not true/false');
const re = (r, what) => (v) => (typeof v === 'string' && r.test(v) ? '' : `not ${what}`);
const date = re(/^20\d\d-\d\d-\d\d$/, 'a date');
const iso = re(/^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/, 'a timestamp');
const ts = re(/^20\d{12}$/, 'an archive timestamp');
const id = re(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'a card id');
const hex = re(/^[0-9a-f]{16}$/, 'a text fingerprint');
const oneOf = (...xs) => (v) => (xs.includes(v) ? '' : `not one of ${xs.join(', ')}`);
const nullable = (f) => (v) => (v === null ? '' : f(v));
const arr = (f, max) => (v, where) => { if (!Array.isArray(v)) return 'not a list'; if (v.length > max) return `more than ${max} items`; v.forEach((x, i) => check(f, x, `${where}[${i}]`)); return ''; };
const map = (keyF, f, max) => (v, where) => { if (!v || typeof v !== 'object' || Array.isArray(v)) return 'not an object'; const e = Object.entries(v); if (e.length > max) return `more than ${max} entries`; for (const [k, x] of e) { const bad = keyF(k); if (bad) fail(`${where}.${k}`, `key ${bad}`); else check(f, x, `${where}.${k}`); } return ''; };
// An object with exactly these fields (those ending in ? may be missing); any other field fails.
const obj = (spec) => (v, where) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return 'not an object';
  for (const k of Object.keys(v)) if (!(k in spec) && !(k + '?' in spec)) fail(`${where}.${k}`, 'a field our tools never write');
  for (const [k0, f] of Object.entries(spec)) {
    const k = k0.replace(/\?$/, '');
    if (!(k in v)) { if (!k0.endsWith('?')) fail(`${where}.${k}`, 'missing'); continue; }
    check(f, v[k], `${where}.${k}`);
  }
  return '';
};
function check(f, v, where) { const bad = f(v, where); if (bad) fail(where, `${bad}${typeof v === 'string' ? ` (${JSON.stringify(v.slice(0, 60))})` : ''}`); }

// --- The shape of each file, as our tools write it.
const facts = obj({ fees: arr(int(0, 1500), 6), rates: arr(re(/^\d{1,2}(\.\d{1,2})?(x|%)$/, 'a rate like 3x or 2%'), 30), amounts: arr(int(5, 2000), 60) });
const SHAPES = {
  'data/catalog.json': obj({
    checked: date, method: text(400),
    cards: arr(obj({ id, issuer: text(80), name: text(140), url, business: bool, status: oneOf('listed', 'closed', 'not listed'), 'firstSeen?': date, 'lastSeen?': date, details: bool, 'program?': bool, 'storeOnly?': bool, 'source?': text(80), 'closed?': re(/^20\d\d-\d\d(-\d\d)?$/, 'a month or date'), 'note?': text(400) }), 800),
  }),
  'data/health.json': obj({
    about: text(2000),
    run: obj({ date: iso, from: text(80), pages: int(0, 2000), ok: int(0, 2000), blocked: int(0, 2000), gone: int(0, 2000), degraded: int(0, 2000), error: int(0, 2000), plain: int(0, 2000), chrome: int(0, 2000), stale: int(0, 2000) }),
    cards: map(id, obj({
      url, checked: iso, status: oneOf('ok', 'blocked', 'gone', 'degraded', 'error'), method: oneOf('plain', 'chrome'), http: nullable(int(100, 599)), note: loose(300),
      lastOk: nullable(iso), failStreak: int(0, 10000), since: nullable(date), textHash: nullable(hex), changed: nullable(date), chars: int(0, 1000000), 'detailsStale?': bool, 'fees?': arr(int(0, 1500), 10),
      'factVariants?': arr(obj({ facts, first: date, last: date }), 6), 'factsMethod?': oneOf('plain', 'chrome'), 'factsReads?': int(0, 100000), 'factsNew?': obj({ seen: date, facts }),
    }), 800),
  }),
  'data/changes.json': obj({
    'about?': text(2000), 'updated?': date,
    changes: arr(obj({ id, seen: date, confirmed: date, what: text(600), before: facts, after: facts, url, read: bool, 'archive?': url, 'archiveTries?': int(0, 10), 'archiveFailed?': bool }), 20000),
  }),
  'data/history.json': obj({
    about: text(2000), 'updated?': date,
    cards: map(id, obj({ url, checked: date, lastCapture: nullable(ts), copies: int(0, 1000), unreadable: int(0, 1000), 'sharedPage?': bool, 'outliers?': int(0, 1000),
      versions: arr(obj({ from: date, to: date, fee: nullable(int(0, 1500)), copies: int(0, 1000), textChanges: int(0, 1000), archive: url, lastArchive: url }), 200) }), 800),
  }),
  'data/history-captures.json': map(id, arr(obj({ ts, readable: bool, hash: nullable(hex), fee: nullable(int(0, 1500)) }), 1000), 800),
  'data/candidates.json': obj({ about: text(1000), checked: date,
    sites: map(id, obj({ checked: date, files: int(0, 1000), pages: int(0, 10000000), candidates: int(0, 100000) }), 100),
    cards: arr(obj({ issuer: id, url, firstSeen: date }), 300) }),
  'data/checks.json': obj({ about: text(1000), checked: date, cardsChecked: int(0, 2000),
    cards: map(id, arr(text(200), 10), 800) }),
  'data/listings.json': obj({ about: text(1000), issuers: map(id, obj({ checked: iso, status: oneOf('ok', 'failed'), found: int(0, 2000), previous: int(0, 2000), pages: arr(url, 20), note: text(300) }), 100) }),
};
// The issuers' card lists (link texts read from their "all cards" pages): kept in the repository but never on the site.
const LISTING = arr(obj({ url, texts: arr(loose(300), 20), from: url }), 1000);

// --- Check each file the job may propose.
const now = {};
for (const [f, shape] of Object.entries(SHAPES)) { now[f] = readNew(f); if (now[f] !== undefined) check(shape, now[f], f); }
const listingDir = path.join(dir, 'sources', 'catalog');
if (fs.existsSync(listingDir)) for (const f of fs.readdirSync(listingDir).filter((x) => x.endsWith('.json'))) {
  if (!/^[a-z0-9]+\.json$/.test(f)) continue; // local helper files; the job never proposes them
  const v = readNew(`sources/catalog/${f}`); if (v !== undefined) check(LISTING, v, `sources/catalog/${f}`);
}

// --- Consistency and limits on one week's change.
const cat = now['data/catalog.json'];
if (cat && Array.isArray(cat.cards)) {
  const ids = new Set(cat.cards.map((c) => c.id));
  const baseIds = new Set(baseCatalog.cards.map((c) => c.id));
  const added = [...ids].filter((x) => !baseIds.has(x));
  if (added.length > 15) fail('data/catalog.json', `${added.length} new cards in one week (at most 15)`);
  const listed = (c) => c.cards.filter((x) => x.status === 'listed').length;
  if (baseCatalog.cards.length && listed(cat) < 0.85 * listed(baseCatalog)) fail('data/catalog.json', `listed cards fell from ${listed(baseCatalog)} to ${listed(cat)}`);
  if (new Set(cat.cards.map((c) => c.id)).size !== cat.cards.length) fail('data/catalog.json', 'a card id appears twice');
  // Every card another file mentions must be in the catalog.
  for (const f of ['data/health.json', 'data/history.json', 'data/checks.json']) if (now[f] && now[f].cards) for (const k of Object.keys(now[f].cards)) if (!ids.has(k)) fail(`${f}.${k}`, 'not a card in the catalog');
  if (now['data/history-captures.json']) for (const k of Object.keys(now['data/history-captures.json'])) if (!ids.has(k)) fail(`data/history-captures.json.${k}`, 'not a card in the catalog');
  if (now['data/changes.json']) for (const c of now['data/changes.json'].changes || []) if (!ids.has(c.id)) fail(`data/changes.json ${c.id}`, 'not a card in the catalog');
}
const ch = now['data/changes.json'];
if (ch && Array.isArray(ch.changes)) {
  const before = (readBase('data/changes.json') || { changes: [] }).changes;
  if (ch.changes.length - before.length > 40) fail('data/changes.json', `${ch.changes.length - before.length} changes logged in one week (at most 40)`);
  // The wording must be exactly what tools/lib.js (as on main) writes for the entry's numbers, so the reading job
  // has no free text here at all.
  const { factChanges } = require('./lib.js');
  ch.changes.forEach((c, i) => { try { if (c.what !== factChanges(c.before, c.after)) fail(`data/changes.json changes[${i}].what`, 'not the wording its numbers produce'); } catch { fail(`data/changes.json changes[${i}]`, 'numbers missing'); } });
  // Earlier entries can only gain an archive link or be marked read, never be rewritten.
  before.forEach((b, i) => { const n = ch.changes[i]; if (!n || n.id !== b.id || n.what !== b.what || n.seen !== b.seen) fail(`data/changes.json changes[${i}]`, 'an earlier entry was changed or removed'); });
}
const run = now['data/health.json'] && now['data/health.json'].run;
if (run && run.pages && run.ok / run.pages < 0.8) fail('data/health.json', `only ${run.ok} of ${run.pages} pages loaded; the sites are probably blocking the job`);

if (problems.length) {
  console.log(`Failed: ${problems.length} problem${problems.length > 1 ? 's' : ''}${problems.length >= 60 ? ' (first 60)' : ''}\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`Passed: every file matches its expected shape; links go only to the ${sites.size} sites in the published catalog.`);
