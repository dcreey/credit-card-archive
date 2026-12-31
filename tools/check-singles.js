// Usage: node tools/check-singles.js [file]
const path = require('path');
const { fetchPlain, fetchChrome, toText, readJson, writeJson } = require('./lib.js');

const raw = readJson(process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, 'singles.json'));
const closedRe = /.{0,80}(no longer (accepting|available|offered)|not accepting (new )?applications|has been discontinued).{0,80}/i;
(async () => {
  const out = [];
  for (const c of Array.isArray(raw) ? raw : raw.cards) {
    let r = await fetchPlain(c.url), how = 'plain';
    const status = r.error ? 'error' : r.http;
    if (status !== 200 || toText(r.html).length < 2000) {
      r = await fetchChrome(c.url, 12000);
      how = r.error ? 'chrome failed' : 'chrome';
    }
    const t = toText(r.html), title = ((r.html.match(/<title[^>]*>([^<]*)/i) || [])[1] || '').trim().slice(0, 90);
    const row = { ...c, status, how, textKB: Math.round(t.length / 1024), title, closedHint: (t.match(closedRe) || [''])[0] };
    out.push(row);
    console.log([c.name, status, how, row.textKB + 'KB', JSON.stringify(title), row.closedHint ? 'CLOSED? ' + row.closedHint : ''].join(' | '));
  }
  writeJson(`sources/catalog/${process.argv[2] ? 'singles-candidates-check.json' : 'singles-check.json'}`, out, 2);
})();
