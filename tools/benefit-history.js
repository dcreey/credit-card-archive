// Usage: node tools/benefit-history.js --inputs <dir> [--new] | --from <dir>
const fs = require('fs');
const path = require('path');
const { root, today, readJson, writeJson, toText, benefitText, opt } = require('./lib.js');

const args = process.argv.slice(2);
const caps = readJson('data/history-captures.json');
const history = readJson('data/history.json').cards;
const catalog = readJson('data/catalog.json').cards;
const changes = readJson('data/changes.json', null);
const outNow = readJson('data/benefits-history.json', { cards: {} });
const dateOf = (ts) => `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}`;
const copies = (id) => (caps[id] || []).filter((c) => c.readable).sort((a, b) => a.ts.localeCompare(b.ts));
const wb = (id, ts) => path.join(root, 'sources', 'wayback', id, `${ts}.html`);
// Drop script/JSON fragments (e.g. Citi's embedded card list).
const junk = (l) => /[{}\\]|":|\w+\s*:\s*\\?"|&#\d+;|\bvar\b|function\(/.test(l) || l.length > 500;
const textOf = (id, c) => benefitText(toText(fs.readFileSync(wb(id, c.ts), 'utf8'))).split('\n').filter((l) => !junk(l));

const inDir = opt(args, '--inputs'), fromDir = opt(args, '--from');
if (inDir) {
  const onlyNew = args.includes('--new');
  fs.mkdirSync(inDir, { recursive: true });
  let n = 0;
  for (const id of Object.keys(caps)) {
    const k = catalog.find((x) => x.id === id);
    if (!k) continue;
    let prev = null, list = copies(id);
    const parts = [];
    if (onlyNew) {
      const rec = outNow.cards[id];
      if (!rec) continue;
      const last = rec.periods.at(-1);
      const base = [...list].reverse().find((c) => dateOf(c.ts) <= last.to);
      list = list.filter((c) => dateOf(c.ts) > last.to);
      if (!base || !list.length || !fs.existsSync(wb(id, base.ts))) continue;
      const { archive, ...facts } = last;
      parts.push(`== Last recorded period (already in the history; answer with only the periods that come after it, and "append": true)\n${JSON.stringify(facts, null, 1)}`);
      prev = new Set(textOf(id, base));
    }
    for (const c of list) {
      if (!fs.existsSync(wb(id, c.ts))) continue;
      const lines = textOf(id, c), set = new Set(lines);
      if (!prev && !onlyNew) parts.push(`== ${dateOf(c.ts)} (copy ${c.ts}) full text\n${lines.join('\n')}`);
      else {
        const add = lines.filter((x) => !prev.has(x)), rem = [...prev].filter((x) => !set.has(x));
        parts.push(`== ${dateOf(c.ts)} (copy ${c.ts}) ${add.length || rem.length ? '' : 'no change'}${add.length ? '\n+ ' + add.join('\n+ ') : ''}${rem.length ? '\n- ' + rem.map((x) => x.slice(0, 100)).join('\n- ') : ''}`);
      }
      prev = set;
    }
    if (!parts.length || (onlyNew && parts.length < 2)) continue;
    fs.writeFileSync(path.join(inDir, `${id}.txt`), `Card: ${k.issuer} ${k.name}\nid: ${id}\n\n${parts.join('\n\n')}\n`);
    n++;
  }
  console.log(`Wrote ${n} inputs to ${inDir}.`);
} else if (fromDir) {
  const PERIODS = ['monthly', 'quarterly', 'semiannual', 'calendar-year', 'cardmember-year', 'every-4-years', 'once', 'unknown'];
  let ok = 0;
  for (const f of fs.readdirSync(fromDir).filter((x) => x.endsWith('.json')).sort()) {
    const id = f.replace(/\.json$/, ''), list = copies(id), bad = [];
    let r;
    try { r = JSON.parse(fs.readFileSync(path.join(fromDir, f), 'utf8')); } catch { console.log(`  ${id}: not JSON; skipped`); continue; }
    if (r.append) {
      const rec = outNow.cards[id];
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
    const url = history[id] ? history[id].url : '';
    const periods = r.periods.sort((a, b) => a.from.localeCompare(b.from)).map((p, i, all) => {
      const first = list.find((c) => dateOf(c.ts) >= p.from) || list[0];
      const next = all[i + 1];
      const last = [...list].reverse().find((c) => !next || dateOf(c.ts) < next.from) || first;
      // Backfill annual fee from history.json when benefit text omitted it.
      const feeV = p.annualFee == null && history[id] ? (history[id].versions || []).find((v) => v.fee != null && v.from <= dateOf(last.ts) && v.to >= dateOf(first.ts)) : null;
      return { from: dateOf(first.ts), to: dateOf(last.ts), annualFee: feeV ? feeV.fee : p.annualFee, earn: p.earn || [], credits: p.credits || [], perks: p.perks || [], ...(i && p.changes ? { changes: p.changes } : {}), archive: `https://web.archive.org/web/${first.ts}/${url}` };
    });
    if (changes) for (const c of changes.changes) if (c.id === id && !c.read && c.seen <= periods.at(-1).to) c.read = true;
    outNow.cards[id] = { url, copies: list.length, periods, ...(r.notes ? { notes: r.notes } : {}), readBy: process.env.READ_BY || 'Claude (Claude Code session)', updated: today(), reviewed: false };
    ok++;
  }
  outNow.about = "Each card's ongoing benefits over time, read from its official page as archived by the Internet Archive (about one copy a quarter since 2018). periods: from and to are the dates of the first and last archived copy showing that set of benefits; a new period starts when the fee, an earn rate, a credit or a perk changes (rewording and welcome offers don't count). changes says what changed from the period before. archive links to the copy where the period starts. Read by Claude from the archived text and not yet checked by a person (reviewed: false); the dates are as precise as the archive's copies.";
  outNow.updated = today();
  outNow.cards = Object.fromEntries(Object.entries(outNow.cards).sort());
  writeJson('data/benefits-history.json', outNow);
  if (changes) writeJson('data/changes.json', changes);
  console.log(`Merged ${ok} cards into data/benefits-history.json.`);
} else {
  console.log('Usage: node tools/benefit-history.js --inputs <folder> | --from <folder>');
}
