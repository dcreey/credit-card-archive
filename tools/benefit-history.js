// Timelines of each card's benefits (fee, earn rates, credits, perks) from its archived pages.
// Builds on tools/history.js, which saves the Internet Archive's copies in sources/wayback/<id>/ and lists them
// in data/history-captures.json.
//
// Usage:
//   node tools/benefit-history.js --inputs <folder>   write <folder>/<id>.txt for each card: the first archived copy's
//                                                      benefit text in full, then the sentences each later copy added
//                                                      and removed. This is what gets read.
//   node tools/benefit-history.js --inputs <folder> --new   only cards with archived copies newer than their last
//                                                      recorded period: the last period as recorded, then what each
//                                                      newer copy added and removed. The answer lists only new periods
//                                                      and sets "append": true. Run node tools/history.js first to fetch
//                                                      the newer copies, including those saved when the daily read
//                                                      spotted a change (data/changes.json).
//   node tools/benefit-history.js --from <folder>     merge <folder>/<id>.json (shape below) into data/benefits-history.json
//
// Reading turns each input into periods: a new period starts only when an ongoing benefit changes (rewording and
// welcome offers don't count). It can be done in a Claude Code session or with any model, using the rules in
// docs/benefit-history.md. Only the facts are published, never the page text (README, "Data and copyright").
//
// <id>.json: { "periods": [ { "from": "YYYY-MM-DD", "annualFee": n|null, "earn": [{rate, unit, on}],
//              "credits": [{name, perYear, period}], "perks": [string], "changes": string } ], "notes": string }
const fs = require('fs');
const path = require('path');
const { toText, benefitText } = require('./lib.js');

const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const opt = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
const caps = JSON.parse(fs.readFileSync(path.join(root, 'data', 'history-captures.json'), 'utf8'));
const history = JSON.parse(fs.readFileSync(path.join(root, 'data', 'history.json'), 'utf8')).cards;
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'data', 'catalog.json'), 'utf8')).cards;
const outFile = path.join(root, 'data', 'benefits-history.json');
const changesFile = path.join(root, 'data', 'changes.json');
const changes = fs.existsSync(changesFile) ? JSON.parse(fs.readFileSync(changesFile, 'utf8')) : null;
const dateOf = (ts) => `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}`;
const copies = (id) => (caps[id] || []).filter((c) => c.readable).sort((a, b) => (a.ts < b.ts ? -1 : 1));
// Lines that are page code rather than sentences (Citi embeds its whole card list as script data).
const junk = (l) => /[{}\\]|":|\w+\s*:\s*\\?"|&#\d+;|\bvar\b|function\(/.test(l) || l.length > 500;

const outNow = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, 'utf8')) : { cards: {} };
const onlyNew = args.includes('--new');
const textOf = (id, c) => benefitText(toText(fs.readFileSync(path.join(root, 'sources', 'wayback', id, `${c.ts}.html`), 'utf8'))).split('\n').filter((l) => !junk(l));
if (opt('--inputs')) {
  const dir = opt('--inputs');
  fs.mkdirSync(dir, { recursive: true });
  let n = 0;
  for (const id of Object.keys(caps)) {
    const k = catalog.find((x) => x.id === id);
    if (!k) continue; // a page shared by several cards (Bilt) is read for the named card only
    let prev = null;
    const parts = [];
    let list = copies(id);
    if (onlyNew) {
      // Start from the copy that ended the last recorded period; only newer copies are compared to it.
      const rec = outNow.cards[id];
      if (!rec) continue;
      const last = rec.periods.at(-1);
      const base = [...list].reverse().find((c) => dateOf(c.ts) <= last.to);
      list = list.filter((c) => dateOf(c.ts) > last.to);
      if (!base || !list.length || !fs.existsSync(path.join(root, 'sources', 'wayback', id, `${base.ts}.html`))) continue;
      const { archive, ...facts } = last;
      parts.push(`== Last recorded period (already in the history; answer with only the periods that come after it, and "append": true)\n${JSON.stringify(facts, null, 1)}`);
      prev = new Set(textOf(id, base));
    }
    for (const c of list) {
      const file = path.join(root, 'sources', 'wayback', id, `${c.ts}.html`);
      if (!fs.existsSync(file)) continue;
      const lines = benefitText(toText(fs.readFileSync(file, 'utf8'))).split('\n').filter((l) => !junk(l));
      const set = new Set(lines);
      if (!prev && !onlyNew) parts.push(`== ${dateOf(c.ts)} (copy ${c.ts}) full text\n${lines.join('\n')}`);
      else {
        const add = lines.filter((x) => !prev.has(x));
        const rem = [...prev].filter((x) => !set.has(x));
        parts.push(`== ${dateOf(c.ts)} (copy ${c.ts}) ${add.length || rem.length ? '' : 'no change'}${add.length ? '\n+ ' + add.join('\n+ ') : ''}${rem.length ? '\n- ' + rem.map((x) => x.slice(0, 100)).join('\n- ') : ''}`);
      }
      prev = set;
    }
    if (!parts.length || (onlyNew && parts.length < 2)) continue;
    fs.writeFileSync(path.join(dir, `${id}.txt`), `Card: ${k.issuer} ${k.name}\nid: ${id}\n\n${parts.join('\n\n')}\n`);
    n++;
  }
  console.log(`Wrote ${n} inputs to ${dir}.`);
} else if (opt('--from')) {
  const dir = opt('--from');
  const out = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, 'utf8')) : { cards: {} };
  const PERIODS = ['monthly', 'quarterly', 'semiannual', 'calendar-year', 'cardmember-year', 'every-4-years', 'once', 'unknown'];
  let ok = 0;
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    const id = f.replace(/\.json$/, '');
    const list = copies(id);
    let r;
    try { r = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { console.log(`  ${id}: not JSON; skipped`); continue; }
    const bad = [];
    // An answer to a --new input lists only the periods after the recorded ones (possibly none).
    if (r.append) {
      const rec = out.cards[id];
      if (!rec) bad.push('append to a card with no history');
      else {
        r.periods = [...rec.periods.map(({ to, archive, ...p }) => p), ...(r.periods || []).filter((p) => p.from > rec.periods.at(-1).to)];
        r.notes = [rec.notes, r.notes].filter(Boolean).join(' ');
      }
    }
    if (!Array.isArray(r.periods) || !r.periods.length) bad.push('no periods');
    for (const p of r.periods || []) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(p.from)) bad.push(`from "${p.from}"`);
      if (p.annualFee !== null && typeof p.annualFee !== 'number') bad.push('annualFee');
      for (const e of p.earn || []) if (typeof e.rate !== 'number' || !['x', '%'].includes(e.unit) || typeof e.on !== 'string') bad.push('earn');
      for (const c of p.credits || []) if (typeof c.name !== 'string' || (c.perYear !== null && typeof c.perYear !== 'number') || !PERIODS.includes(c.period)) bad.push('credit');
    }
    if (!list.length) bad.push('no archived copies');
    if (bad.length) { console.log(`  ${id}: skipped (${[...new Set(bad)].slice(0, 3).join('; ')})`); continue; }
    const periods = r.periods.sort((a, b) => (a.from < b.from ? -1 : 1)).map((p, i, all) => {
      // The copy each period starts at, the last copy before the next period, and links to both.
      const first = list.find((c) => dateOf(c.ts) >= p.from) || list[0];
      const next = all[i + 1];
      const last = [...list].reverse().find((c) => !next || dateOf(c.ts) < next.from) || first;
      const url = history[id] ? history[id].url : '';
      // The benefit text often leaves out the fee line; data/history.json reads it from the whole page.
      const feeV = p.annualFee == null && history[id] ? (history[id].versions || []).find((v) => v.fee != null && v.from <= dateOf(last.ts) && v.to >= dateOf(first.ts)) : null;
      return {
        from: dateOf(first.ts), to: dateOf(last.ts),
        annualFee: feeV ? feeV.fee : p.annualFee, earn: p.earn || [], credits: p.credits || [], perks: p.perks || [],
        ...(i && p.changes ? { changes: p.changes } : {}),
        archive: `https://web.archive.org/web/${first.ts}/${url}`,
      };
    });
    // Changes the daily read spotted on or before the last copy are now read into the history.
    if (changes) for (const c of changes.changes) if (c.id === id && !c.read && c.seen <= periods.at(-1).to) c.read = true;
    out.cards[id] = { url: history[id] ? history[id].url : '', copies: list.length, periods, ...(r.notes ? { notes: r.notes } : {}), readBy: process.env.READ_BY || 'Claude (Claude Code session)', updated: new Date().toISOString().slice(0, 10), reviewed: false };
    ok++;
  }
  out.about = "Each card's ongoing benefits over time, read from its official page as archived by the Internet Archive (about one copy a quarter since 2018). periods: from and to are the dates of the first and last archived copy showing that set of benefits; a new period starts when the fee, an earn rate, a credit or a perk changes (rewording and welcome offers don't count). changes says what changed from the period before. archive links to the copy where the period starts. Read by Claude from the archived text and not yet checked by a person (reviewed: false); the dates are as precise as the archive's copies.";
  out.updated = new Date().toISOString().slice(0, 10);
  out.cards = Object.fromEntries(Object.entries(out.cards).sort());
  fs.writeFileSync(outFile, JSON.stringify(out, null, 1) + '\n');
  if (changes) fs.writeFileSync(changesFile, JSON.stringify(changes, null, 1) + '\n');
  console.log(`Merged ${ok} cards into data/benefits-history.json.`);
} else {
  console.log('Usage: node tools/benefit-history.js --inputs <folder> | --from <folder>');
}
