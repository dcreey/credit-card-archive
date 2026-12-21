// node tools/find.js <card-id> <regex> [max]  -> unique matches in the card's fetched text
const fs = require('fs'), path = require('path');
const [id, re, max = 15] = process.argv.slice(2);
const dir = path.join(__dirname, '..', 'sources', id);
const text = fs.readdirSync(dir).filter((f) => f.endsWith('.txt')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join(' ')
  .replace(/&reg;/g, '®').replace(/&[a-z#0-9]+;/g, ' ');
console.log([...new Set(text.match(new RegExp(re, 'gi')) || [])].slice(0, +max).join('\n'));
