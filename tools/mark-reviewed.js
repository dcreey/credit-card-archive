// Usage: node tools/mark-reviewed.js --baseline | <id> [id...]
const { today, normUrl, readJson, writeJson } = require('./lib.js');

const db = readJson('data/cards.json');
const hByUrl = Object.fromEntries(Object.values(readJson('data/health.json').cards).map((h) => [normUrl(h.url), h]));
const args = process.argv.slice(2), baseline = args.includes('--baseline');
let n = 0;
for (const c of db.cards) {
  if (baseline ? c.sourceHash : !args.includes(c.id)) continue;
  const h = hByUrl[normUrl(c.url)];
  if (!h?.textHash) { if (!baseline) console.log(`${c.id}: no successful read of its page yet; not marked`); continue; }
  c.sourceHash = h.textHash;
  // --baseline links hashes without claiming a person checked the card.
  if (!baseline) { c.reviewed = true; c.checked = today(); c.checkedBy = 'person'; } else if (!c.checked) c.checked = null;
  n++;
}
writeJson('data/cards.json', db, 2);
console.log(`marked ${n} card${n === 1 ? '' : 's'} as reviewed`);
