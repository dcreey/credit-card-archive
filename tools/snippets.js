// Prints the benefit-looking sentences from each card's fetched text (the longer of tier a / b),
// so extraction reads a few KB per card instead of the whole page.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const ids = process.argv.slice(2);
const decode = (s) => s.replace(/&reg;/g, '®').replace(/&ntilde;/g, 'ñ').replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&lt;|&gt;/g, '').replace(/&[a-z]+;/g, ' ');
const want = /(\$\d|annual fee|statement credit|\d+(\.\d+)?\s?(x|%)\b|points? per|miles? per|activat|enroll|through \d|each (month|year|calendar)|semi-?annual|every (four|4) years|lounge|priority pass|global entry|tsa)/i;
for (const id of ids) {
  const dir = path.join(root, 'sources', id);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.txt')).map((f) => path.join(dir, f));
  const text = decode(files.map((f) => fs.readFileSync(f, 'utf8')).sort((a, b) => b.length - a.length)[0]);
  const seen = new Set(); const out = [];
  for (const s of text.split(/(?<=[.!?])\s+(?=[A-Z$])/)) {
    const t = s.trim().slice(0, 260);
    if (t.length < 20 || !want.test(t) || seen.has(t)) continue;
    seen.add(t); out.push(t);
  }
  console.log(`===== ${id} (${out.length} sentences)`);
  console.log(out.join('\n').slice(0, Number(process.env.MAX || 5000)));
}
