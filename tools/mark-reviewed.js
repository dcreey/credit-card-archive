// Marks cards' details as checked by a person against the page as it is now.
// Usage: node tools/mark-reviewed.js <id> [id...]     (ids from cards.json)
//        node tools/mark-reviewed.js --baseline      (every card with details and no sourceHash yet: use once, when
//                                                      the details were read from today's pages)
// Sets sourceHash to the page's current text hash (data/health.json), so a later change to the page shows as stale.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const file = path.join(root, 'data', 'cards.json');
const db = JSON.parse(fs.readFileSync(file, 'utf8'));
const health = JSON.parse(fs.readFileSync(path.join(root, 'data', 'health.json'), 'utf8')).cards;
const hByUrl = Object.fromEntries(Object.values(health).map((h) => [h.url.replace(/\/$/, ''), h]));
const args = process.argv.slice(2);
const baseline = args.includes('--baseline');
const today = new Date().toISOString().slice(0, 10);
let n = 0;
for (const c of db.cards) {
  if (baseline ? c.sourceHash : !args.includes(c.id)) continue;
  const h = hByUrl[c.url.replace(/\/$/, '')];
  if (!h || !h.textHash) { if (!baseline) console.log(`${c.id}: no successful read of its page yet; not marked`); continue; }
  c.sourceHash = h.textHash;
  if (!baseline) c.reviewed = true;
  // --baseline only ties the details to the page's text; no person looked, so it never adds a date or a name.
  if (!baseline) { c.checked = today; c.checkedBy = 'person'; } else if (!c.checked) c.checked = null;
  n++;
}
fs.writeFileSync(file, JSON.stringify(db, null, 2) + '\n');
console.log(`marked ${n} card${n === 1 ? '' : 's'} as reviewed`);
