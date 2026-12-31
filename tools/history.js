// Usage: node tools/history.js [--only id,id] [--limit N] [--since YYYY] [--per quarter|month] [--rebuild]
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { root, today, sleep, readJson, writeJson, toText, benefitText, hash, nameWords, opt } = require('./lib.js');

const UA = 'card-wallet-history/1.0 (+https://github.com/dcreey/credit-card-archive)';
// Use curl: archive.org returns 429 to Node's built-in fetch regardless of headers.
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

function otherWords(k, catalog) {
  const own = new Set(nameWords(k.name)), out = new Set();
  for (const o of catalog) if (o.issuer === k.issuer && o.id !== k.id) for (const w of nameWords(o.name)) if (!own.has(w) && w.length > 3) out.add(w);
  return { own: [...own], others: [...out] };
}

function feeOf(text, k, catalog = []) {
  const names = k ? otherWords(k, catalog) : { own: [], others: [] };
  const has = (s, words) => words.some((w) => new RegExp(`(?<![a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`, 'i').test(s));
  const t = text.replace(/\s+/g, ' ');
  const then = t.match(/annual fee[^.$]{0,60}first year,? then \$(\d[\d,]*)/i) || t.match(/\$0 (?:intro(?:ductory)? )?annual fee[^.]{0,60}then \$(\d[\d,]*)/i);
  if (then) return +then[1].replace(/,/g, '');
  for (const m of t.matchAll(/\$(\d[\d,]*) annual fee|annual fee(?: is| of|:)? \$(\d[\d,]*)|annual fee for [^.$]{0,60}? is \$(\d[\d,]*)/gi)) {
    const around = t.slice(Math.max(0, m.index - 40), m.index).split('.').at(-1) + m[0];
    if (/authorized|additional|employee|companion/i.test(around)) continue;
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 60).split('.')[0];
    if (/^\s*for\b/i.test(after) && has(after, names.others) && !has(after, names.own)) continue;
    return +(m[1] || m[2] || m[3]).replace(/,/g, '');
  }
  const noFee = [...t.matchAll(/no annual fee(.{0,30})|annual fee\s*[–—-]\s*none/gi)].find((m) => m[1] === undefined || (
    !/with\s*$/i.test(t.slice(Math.max(0, m.index - 6), m.index)) &&
    !/^\s*[A-Z][\w ]{0,20}[®™℠]/.test(m[1]) &&
    !/^\s*\*?\s*(\(\d+\)\s*)?(opens|category|page|cards|(business )?credit cards|low intro|0% intro|[}/"]|for (companion|authorized|additional|employee))/i.test(m[1])));
  return noFee ? 0 : null;
}

function buildVersions(captures, url) {
  const list = captures.filter((c) => c.readable).sort((a, b) => a.ts.localeCompare(b.ts));
  const feeAt = list.map((c) => c.fee);
  const withFee = feeAt.map((f, i) => (f == null ? -1 : i)).filter((i) => i >= 0);
  let outliers = 0;
  // Drop lone fees differing from both neighbours (typically cross-sell fees on the page).
  withFee.forEach((i, j) => {
    const before = j > 0 ? list[withFee[j - 1]].fee : null, after = j < withFee.length - 1 ? list[withFee[j + 1]].fee : null;
    if ((before == null || before !== list[i].fee) && (after == null || after !== list[i].fee) && (before != null || after != null)) { feeAt[i] = null; outliers++; }
  });
  const versions = [];
  let lastHash = null;
  list.forEach((c, i) => {
    const fee = feeAt[i], v = versions.at(-1);
    const date = `${c.ts.slice(0, 4)}-${c.ts.slice(4, 6)}-${c.ts.slice(6, 8)}`, archive = `https://web.archive.org/web/${c.ts}/${url}`;
    if (v && (fee == null || v.fee == null || fee === v.fee)) {
      if (v.fee == null) v.fee = fee;
      v.to = date; v.copies++; if (c.hash !== lastHash) v.textChanges++; v.lastArchive = archive;
    } else versions.push({ from: date, to: date, fee, copies: 1, textChanges: 0, archive, lastArchive: archive });
    lastHash = c.hash;
  });
  return { versions, outliers };
}

if (require.main === module) (async () => {
  const args = process.argv.slice(2);
  const only = opt(args, '--only') ? opt(args, '--only').split(',') : null;
  const limit = +opt(args, '--limit', Infinity), since = opt(args, '--since', '2018'), per = opt(args, '--per', 'quarter');
  const out = readJson('data/history.json', { cards: {} });
  const caps = readJson('data/history-captures.json', {});
  const catalog = readJson('data/catalog.json', { cards: [] }).cards;
  const changeCopies = readJson('data/changes.json', { changes: [] }).changes.filter((c) => c.archive).map((c) => ({ id: c.id, ts: c.archive.split('/')[4] }));
  const save = () => {
    out.about = "Each card page's history from the Internet Archive. versions: runs of archived copies (about one a quarter) that stated the same annual fee, with the dates of the first and last copy, the fee (null if none was found), how many times the benefit wording changed within the run (textChanges: rewording, new dates and welcome offers count too), and links to the first and last archived copy. unreadable: copies that held no terms, usually pages built by scripts. outliers: lone copies whose fee matched neither neighbour (usually another card's fee on the page); their fee is ignored.";
    out.updated = today();
    writeJson('data/history.json', out);
    fs.writeFileSync(path.join(root, 'data', 'history-captures.json'), JSON.stringify(caps) + '\n');
  };

  if (args.includes('--rebuild')) {
    for (const [id, card] of Object.entries(out.cards)) {
      if (!caps[id]) continue;
      if (!card.sharedPage) for (const c of caps[id]) {
        const file = path.join(root, 'sources', 'wayback', id, `${c.ts}.html`);
        if (c.readable && fs.existsSync(file)) c.fee = feeOf(toText(fs.readFileSync(file, 'utf8')), catalog.find((x) => x.id === id), catalog);
      }
      const { versions, outliers } = buildVersions(caps[id], card.url);
      delete card.outliers;
      out.cards[id] = { ...card, ...(outliers ? { outliers } : {}), versions };
    }
    save();
    return console.log(`Regrouped ${Object.keys(out.cards).length} cards.`);
  }

  let todo = catalog.filter((k) => k.status === 'listed' && !k.program && !/^http:\/\/127/.test(k.url));
  if (only) todo = todo.filter((k) => only.includes(k.id));
  todo = todo.slice(0, limit);
  const seenUrl = new Map(), perUrl = {};
  for (const k of catalog) perUrl[k.url.split('#')[0]] = (perUrl[k.url.split('#')[0]] || 0) + 1;
  let n = 0;
  for (const k of todo) {
    n++;
    const url = k.url.split('#')[0];
    if (seenUrl.has(url)) { out.cards[k.id] = { ...out.cards[seenUrl.get(url)] }; caps[k.id] = caps[seenUrl.get(url)]; continue; }
    seenUrl.set(url, k.id);
    const prev = out.cards[k.id] || { versions: [] };
    const from = prev.lastCapture ? String(+prev.lastCapture + 1) : since;
    const idx = await wayback(`https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(url)}&output=json&fl=timestamp,original,statuscode,digest&filter=statuscode:200&filter=mimetype:text/html&collapse=timestamp:6&from=${from}`);
    if (idx.status !== 200) { console.log(`[${n}/${todo.length}] ${k.id}: index unavailable (${idx.status || idx.error})`); continue; }
    let rows = [];
    try { rows = JSON.parse(idx.body || '[]').slice(1); } catch { rows = []; }
    const keep = new Set(changeCopies.filter((c) => c.id === k.id).map((c) => c.ts));
    const period = (ts) => (per === 'month' ? ts.slice(0, 6) : ts.slice(0, 4) + 'Q' + Math.ceil(+ts.slice(4, 6) / 3));
    rows = rows.filter((r, i) => keep.has(r[0]) || i === 0 || period(r[0]) !== period(rows[i - 1][0]));
    rows = rows.filter((r, i) => keep.has(r[0]) || i === 0 || r[3] !== rows[i - 1][3]);
    if (prev.lastCapture) rows = rows.filter((r) => keep.has(r[0]) || period(r[0]) !== period(prev.lastCapture));
    for (const ts of keep) if (!rows.some((r) => r[0] === ts)) rows.push([ts, url]);
    rows.sort((x, y) => x[0].localeCompare(y[0]));
    const captures = [...(caps[k.id] || [])], dir = path.join(root, 'sources', 'wayback', k.id), have = new Set(captures.map((c) => c.ts));
    fs.mkdirSync(dir, { recursive: true });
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
      const text = toText(html), lower = text.toLowerCase(), words = nameWords(k.name);
      const named = !words.length || words.filter((w) => lower.includes(w)).length >= Math.ceil(words.length / 2);
      const benefits = benefitText(text), readable = named && benefits.length >= 80;
      captures.push({ ts, readable, hash: readable ? hash(benefits) : null, fee: readable && perUrl[url] === 1 ? feeOf(text, k, catalog) : null });
    }
    const { versions, outliers } = buildVersions(captures, url);
    out.cards[k.id] = { url, checked: today(), ...(perUrl[url] > 1 ? { sharedPage: true } : {}), lastCapture: captures.length ? captures.map((c) => c.ts).sort().pop() : prev.lastCapture || null, copies: captures.length, unreadable: captures.filter((c) => !c.readable).length, ...(outliers ? { outliers } : {}), versions };
    caps[k.id] = captures;
    const fees = [...new Set(versions.map((v) => v.fee).filter((f) => f != null))];
    console.log(`[${n}/${todo.length}] ${k.id}: ${rows.length} new copies, ${versions.length} versions${fees.length ? ', fees ' + fees.map((f) => '$' + f).join(' → ') : ''}${out.cards[k.id].unreadable ? `, ${out.cards[k.id].unreadable} unreadable` : ''}`);
    save();
  }
  save();
})();

module.exports = { feeOf, buildVersions };
