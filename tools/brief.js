// Short benefit summary of a card's fetched text, for reading many cards quickly.
// node tools/brief.js <id> [maxChars]
const fs = require('fs'), path = require('path');
const [id, max = 1800] = process.argv.slice(2);
const dir = path.join(__dirname, '..', 'sources', id);
const text = fs.readdirSync(dir).filter((f) => f.endsWith('.txt')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).sort((a, b) => b.length - a.length)[0]
  .replace(/&reg;/g, '®').replace(/&[a-z#0-9]+;/g, ' ');
const want = /(annual fee|\$\d+ (credit|statement|back|off)|statement credit|\d+(\.\d+)?\s?(x|%)\s|(miles|points) (per|on|for every)|companion|free (first )?checked bag|first checked bag|priority boarding|lounge|club pass|upgrade|anniversary|mqd|status|enroll|activat|per (calendar|cardmember|account) year|each (year|month))/i;
const skip = /(apr|balance transfer|cash advance|penalty|foreign transaction|late payment|minimum interest|variable|offer may not be available|welcome offer|new cardmember bonus|bonus (miles|points) after|after you spend|in the first \d+ months|terms apply\.?$)/i;
const seen = new Set(); const out = [];
for (const s of text.split(/(?<=[.!?‡*†])\s+(?=[A-Z$0-9])/)) {
  const t = s.trim().slice(0, 220);
  if (t.length < 25 || !want.test(t) || skip.test(t)) continue;
  const k = t.slice(0, 60); if (seen.has(k)) continue; seen.add(k); out.push(t);
}
const fees = [...new Set((text.match(/(annual fee:? (of )?\$\d[\d,]*|annual fee (is|will be) \$\d[\d,]*|(has|with) an? \$\d[\d,]* annual fee|\$\d[\d,]* (intro )?annual fee|annual fee[^.]{0,30}first year, then \$\d[\d,]*|no annual fee|\$\d+ annual fee)/gi) || []).map((x) => x.toLowerCase()))].filter((x) => !/additional|authorized/.test(x)).slice(0, 4).join(' || ');
console.log(`### ${id}  [fee: ${fees}]\n` + out.join('\n').slice(0, +max));
