// Builds each card's history from the Internet Archive (Wayback Machine): when its benefit text changed,
// and the annual fee its page stated in each version.
// Usage: node tools/history.js [--only id,id] [--limit N] [--since YYYY] [--per quarter|month] [--rebuild]
//   --rebuild  regroup the copies already saved in data/history-captures.json, without fetching anything
// About 10 seconds per archived copy (archive.org is slow and asks for a gentle pace): a card back to 2018 at one
// copy a quarter takes 5 minutes, all cards about a day. It can be stopped and re-run: fetched copies are kept.
//
// For each listed card page:
//   1. ask the Wayback Machine's index (CDX) for archived copies, one a quarter (or month), skipping copies
//      that are byte-for-byte the same;
//   2. fetch each copy once ("id_" = the page as archived, without the Wayback toolbar) and keep it in
//      sources/wayback/<id>/ so it is never fetched again;
//   3. keep the benefit sentences (tools/lib.js) and find the annual fee;
//   4. merge consecutive copies with the same benefit text into one version.
// Writes data/history.json: per card, its versions with dates, the fee found, and a link to the archived copy.
// The page text itself is not published (see README, "Data and copyright"). Later runs only ask for copies
// newer than the last one seen.
const fs = require('fs');
const path = require('path');
const { toText, benefitText, hash, nameWords } = require('./lib.js');

const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const only = opt('--only') ? opt('--only').split(',') : null;
const limit = +opt('--limit', Infinity);
const since = opt('--since', '2018');
const per = opt('--per', 'quarter');
const UA = 'card-wallet-history/1.0 (+https://github.com/dcreey/credit-card-archive)';
const outFile = path.join(root, 'data', 'history.json');
const out = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, 'utf8')) : { cards: {} };
// What each archived copy gave (date, fee, text fingerprint): kept in the repository so later runs, here or in
// GitHub Actions, only fetch newer copies, but not published (build.sh leaves it out).
const capFile = path.join(root, 'data', 'history-captures.json');
const caps = fs.existsSync(capFile) ? JSON.parse(fs.readFileSync(capFile, 'utf8')) : {};
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'data', 'catalog.json'), 'utf8')).cards;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const changesFile = path.join(root, 'data', 'changes.json');
const changeCopies = fs.existsSync(changesFile) ? JSON.parse(fs.readFileSync(changesFile, 'utf8')).changes.filter((c) => c.archive).map((c) => ({ id: c.id, ts: c.archive.split('/')[4] })) : [];

// The Wayback Machine asks clients to go slowly. One request at a time, and back off when it says so.
// Requests go through curl: archive.org answers Node's own fetch with 429 whatever its headers (December 2026).
const { execFile } = require('child_process');
const curl = (url) => new Promise((resolve) => {
  execFile('curl', ['-s', '-L', '--compressed', '-m', '90', '-A', UA, '-w', '\n%{http_code}', url], { maxBuffer: 64 * 1024 * 1024 }, (err, stdout) => {
    if (err && !stdout) return resolve({ status: null, body: '', error: String(err.message || err) });
    const i = stdout.lastIndexOf('\n');
    resolve({ status: +stdout.slice(i + 1) || null, body: stdout.slice(0, i) });
  });
});
let last = 0;
async function wayback(url, attempt = 0) {
  const wait = 2000 - (Date.now() - last);
  if (wait > 0) await sleep(wait);
  last = Date.now();
  const res = await curl(url);
  if ((res.status === 429 || res.status === null || res.status >= 500) && attempt < 4) {
    console.log(`    archive.org said ${res.status || res.error}; waiting ${30 * (attempt + 1)}s`);
    await sleep(30000 * (attempt + 1));
    return wayback(url, attempt + 1);
  }
  return res;
}

// The annual fee a page states. "$0 intro annual fee for the first year, then $95" is $95; "$795 annual fee;
// $195 for each authorized user" is $795. Menu links like "No Annual Fee Opens ... page" don't count.
// Words that name the issuer's other cards and not this one ("flagship" on a Navy Federal cashRewards page).
// Used only right after "annual fee for": generic words ("priority", "unlimited") are common in page text.
function otherWords(k) {
  const own = new Set(nameWords(k.name));
  const out = new Set();
  for (const o of catalog) if (o.issuer === k.issuer && o.id !== k.id) for (const w of nameWords(o.name)) if (!own.has(w) && w.length > 3) out.add(w);
  return { own: [...own], others: [...out] };
}

function feeOf(text, k) {
  const names = k ? otherWords(k) : { own: [], others: [] };
  const has = (s, words) => words.some((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\function feeOf(text) {')}\\b`, 'i').test(s));
  const t = text.replace(/\s+/g, ' ');
  const then = t.match(/annual fee[^.$]{0,60}first year,? then \$(\d[\d,]*)/i) || t.match(/\$0 (?:intro(?:ductory)? )?annual fee[^.]{0,60}then \$(\d[\d,]*)/i);
  if (then) return +then[1].replace(/,/g, '');
  // The first fee the page states is the card's own; later ones are usually other cards (a cross-sell, a
  // comparison table, or the issuer's whole card list embedded in the page).
  let first = null;
  // "$795 annual fee", "annual fee: $95", "The annual fee for the Platinum Card® is $895".
  for (const m of t.matchAll(/\$(\d[\d,]*) annual fee|annual fee(?: is| of|:)? \$(\d[\d,]*)|annual fee for [^.$]{0,60}? is \$(\d[\d,]*)/gi)) {
    const around = t.slice(Math.max(0, m.index - 40), m.index) + m[0];
    if (/authorized|additional|employee|companion/i.test(around)) continue;
    // "$49 annual fee for Visa Signature® Flagship Rewards": a fee said to be for another card.
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 60);
    if (/^\s*for\b/i.test(after) && has(after, names.others) && !has(after, names.own)) continue;
    first = { at: m.index, fee: +(m[1] || m[2] || m[3]).replace(/,/g, '') };
    break;
  }
  if (first) return first.fee;
  // No fee in dollars: "No annual fee" or "Annual Fee – None" means $0, unless it's a menu label
  // ("Credit Cards with No Annual Fee", "No Annual Fee Cards (19)") or about another card.
  const noFee = [...t.matchAll(/no annual fee(.{0,30})|annual fee\s*[–—-]\s*none/gi)].find((m) => m[1] === undefined || (
    !/with\s*$/i.test(t.slice(Math.max(0, m.index - 6), m.index)) &&
    !/^\s*[A-Z][\w ]{0,20}[®™℠]/.test(m[1]) && // a cross-sell: "No annual fee AAdvantage® MileUp® card"
    !/^\s*\*?\s*(\(\d+\)\s*)?(opens|category|page|cards|(business )?credit cards|low intro|0% intro|[}\/"]|for (companion|authorized|additional|employee))/i.test(m[1])));
  return noFee ? 0 : null;
}

(async () => {
  if (args.includes('--rebuild')) {
    for (const [id, card] of Object.entries(out.cards)) {
      if (!caps[id]) continue;
      // Re-read the fee from copies cached on this machine (sources/wayback), so a better fee reader applies to old copies.
      if (!card.sharedPage) for (const c of caps[id]) {
        const file = path.join(root, 'sources', 'wayback', id, `${c.ts}.html`);
        if (c.readable && fs.existsSync(file)) c.fee = feeOf(toText(fs.readFileSync(file, 'utf8')), catalog.find((x) => x.id === id));
      }
      const { versions, outliers } = buildVersions(caps[id], card.url);
      delete card.outliers;
      out.cards[id] = { ...card, ...(outliers ? { outliers } : {}), versions };
    }
    save();
    console.log(`Regrouped ${Object.keys(out.cards).length} cards.`);
    return;
  }
  let todo = catalog.filter((k) => k.status === 'listed' && !k.program && !/^http:\/\/127/.test(k.url));
  if (only) todo = todo.filter((k) => only.includes(k.id));
  todo = todo.slice(0, limit);
  const seenUrl = new Map();
  // Pages that several cards share (Bilt's three cards): the fee on them can't be tied to one card.
  const perUrl = {};
  for (const k of catalog) perUrl[k.url.split('#')[0]] = (perUrl[k.url.split('#')[0]] || 0) + 1;
  let n = 0;
  for (const k of todo) {
    n++;
    const url = k.url.split('#')[0];
    // Cards that share a page (Bilt) share its history.
    if (seenUrl.has(url)) { out.cards[k.id] = { ...out.cards[seenUrl.get(url)] }; caps[k.id] = caps[seenUrl.get(url)]; continue; }
    seenUrl.set(url, k.id);
    const prev = out.cards[k.id] || { versions: [] };
    const from = prev.lastCapture ? String(+prev.lastCapture + 1) : since;
    const cdx = `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(url)}&output=json&fl=timestamp,original,statuscode,digest&filter=statuscode:200&filter=mimetype:text/html&collapse=timestamp:6&from=${from}`;
    const idx = await wayback(cdx);
    if (idx.status !== 200) { console.log(`[${n}/${todo.length}] ${k.id}: index unavailable (${idx.status || idx.error})`); continue; }
    let rows = [];
    try { rows = JSON.parse(idx.body || '[]').slice(1); } catch { rows = []; }
    // The index gives the first copy of each month. Keep one per quarter (the default) unless --per month,
    // and skip copies identical to the one before (same digest).
    // Copies saved when the daily read spotted a benefit change (tools/archive-save.js) are always kept.
    const keep = new Set(changeCopies.filter((c) => c.id === k.id).map((c) => c.ts));
    const period = (ts) => (per === 'month' ? ts.slice(0, 6) : ts.slice(0, 4) + 'Q' + Math.ceil(+ts.slice(4, 6) / 3));
    rows = rows.filter((r, i) => keep.has(r[0]) || i === 0 || period(r[0]) !== period(rows[i - 1][0]));
    rows = rows.filter((r, i) => keep.has(r[0]) || i === 0 || r[3] !== rows[i - 1][3]);
    // On later runs, the quarter of the last copy already has its copy.
    if (prev.lastCapture) rows = rows.filter((r) => keep.has(r[0]) || period(r[0]) !== period(prev.lastCapture));
    // The index shows one copy a month, so a change-day copy may not be listed: add it by its timestamp.
    for (const ts of keep) if (!rows.some((r) => r[0] === ts)) rows.push([ts, url]);
    rows.sort((x, y) => (x[0] < y[0] ? -1 : 1));
    const captures = [...(caps[k.id] || [])];
    const dir = path.join(root, 'sources', 'wayback', k.id);
    fs.mkdirSync(dir, { recursive: true });
    const have = new Set(captures.map((c) => c.ts));
    for (const [ts, original] of rows) {
      if (have.has(ts)) continue;
      const file = path.join(dir, `${ts}.html`);
      let html;
      if (fs.existsSync(file)) html = fs.readFileSync(file, 'utf8');
      else {
        const r = await wayback(`https://web.archive.org/web/${ts}id_/${original}`);
        if (r.status !== 200) continue;
        html = r.body;
        fs.writeFileSync(file, html);
      }
      const text = toText(html);
      const lower = text.toLowerCase();
      const words = nameWords(k.name);
      const named = !words.length || words.filter((w) => lower.includes(w)).length >= Math.ceil(words.length / 2);
      const benefits = benefitText(text);
      // Copies of pages that build their content with scripts often hold no terms; they can't be compared.
      const readable = named && benefits.length >= 80;
      captures.push({ ts, readable, hash: readable ? hash(benefits) : null, fee: readable && perUrl[url] === 1 ? feeOf(text, k) : null });
    }
    const { versions, outliers } = buildVersions(captures, url);
    out.cards[k.id] = {
      url, checked: new Date().toISOString().slice(0, 10), ...(perUrl[url] > 1 ? { sharedPage: true } : {}),
      lastCapture: captures.length ? captures.map((c) => c.ts).sort().pop() : prev.lastCapture || null,
      copies: captures.length, unreadable: captures.filter((c) => !c.readable).length,
      ...(outliers ? { outliers } : {}),
      versions,
    };
    caps[k.id] = captures;
    const fees = [...new Set(versions.map((v) => v.fee).filter((f) => f != null))];
    console.log(`[${n}/${todo.length}] ${k.id}: ${rows.length} new copies, ${versions.length} versions${fees.length ? ', fees ' + fees.map((f) => '$' + f).join(' → ') : ''}${out.cards[k.id].unreadable ? `, ${out.cards[k.id].unreadable} unreadable` : ''}`);
    save();
  }
  save();
})();

// Versions: runs of readable copies with the same annual fee. Wording changes inside a run are counted
// (textChanges), not split out: pages reword, re-date and swap welcome offers every few months.
// A lone copy whose fee differs from the copies on both sides (or from its one neighbour, at either end) is
// usually another card's fee on the page (a cross-sell, a comparison); its fee is ignored and counted in
// outliers. So a real change shows once two copies in a row agree.
function buildVersions(captures, url) {
  const list = captures.filter((c) => c.readable).sort((a, b) => (a.ts < b.ts ? -1 : 1));
  const feeAt = list.map((c) => c.fee);
  const withFee = feeAt.map((f, i) => (f == null ? -1 : i)).filter((i) => i >= 0);
  let outliers = 0;
  withFee.forEach((i, j) => {
    const before = j > 0 ? list[withFee[j - 1]].fee : null;
    const after = j < withFee.length - 1 ? list[withFee[j + 1]].fee : null;
    const lone = (before == null || before !== list[i].fee) && (after == null || after !== list[i].fee) && (before != null || after != null);
    if (lone) { feeAt[i] = null; outliers++; }
  });
  const versions = [];
  let lastHash = null;
  list.forEach((c, i) => {
    const fee = feeAt[i];
    const v = versions[versions.length - 1];
    const date = `${c.ts.slice(0, 4)}-${c.ts.slice(4, 6)}-${c.ts.slice(6, 8)}`;
    const archive = `https://web.archive.org/web/${c.ts}/${url}`;
    // A copy where no fee was found continues the run it's in.
    if (v && (fee == null || v.fee == null || fee === v.fee)) {
      if (v.fee == null) v.fee = fee;
      v.to = date; v.copies++; if (c.hash !== lastHash) v.textChanges++; v.lastArchive = archive;
    } else versions.push({ from: date, to: date, fee, copies: 1, textChanges: 0, archive, lastArchive: archive });
    lastHash = c.hash;
  });
  return { versions, outliers };
}

function save() {
  out.about = "Each card page's history from the Internet Archive. versions: runs of archived copies (about one a quarter) that stated the same annual fee, with the dates of the first and last copy, the fee (null if none was found), how many times the benefit wording changed within the run (textChanges: rewording, new dates and welcome offers count too), and links to the first and last archived copy. unreadable: copies that held no terms, usually pages built by scripts. outliers: lone copies whose fee matched neither neighbour (usually another card's fee on the page); their fee is ignored.";
  out.updated = new Date().toISOString().slice(0, 10);
  fs.writeFileSync(outFile, JSON.stringify(out, null, 1) + '\n');
  fs.writeFileSync(capFile, JSON.stringify(caps) + '\n');
}
