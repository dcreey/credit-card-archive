// Checks cards sold on a partner's own site (not on a bank's card list): does the page load,
// what does it call itself, and does it say the card is closed? Writes sources/catalog/singles-check.json.
const fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
// Usage: node tools/check-singles.js [file]  (default tools/singles.json; a file of candidates works too)
const file = process.argv[2] || path.join(__dirname, 'singles.json');
const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const list = Array.isArray(raw) ? raw : raw.cards;
const closedWords = /no longer (accepting|available|offered)|not accepting (new )?applications|has been discontinued/i;
(async () => {
  const out = [];
  for (const c of list) {
    let status = null, html = '', how = 'plain';
    try { const r = await fetch(c.url, { headers: { 'User-Agent': UA, Accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(25000) }); status = r.status; html = await r.text(); } catch (e) { status = 'error'; }
    const text = (h) => h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    if (status !== 200 || text(html).length < 2000) {
      try { html = execFileSync(CHROME, ['--headless=new', '--disable-gpu', `--user-agent=${UA}`, '--virtual-time-budget=12000', '--dump-dom', c.url], { encoding: 'utf8', timeout: 90000, maxBuffer: 50 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }); how = 'chrome'; } catch { how = 'chrome failed'; }
    }
    const t = text(html);
    const title = ((html.match(/<title[^>]*>([^<]*)/i) || [])[1] || '').trim().slice(0, 90);
    const row = { ...c, status, how, textKB: Math.round(t.length / 1024), title, closedHint: (t.match(new RegExp('.{0,80}(' + closedWords.source + ').{0,80}', 'i')) || [''])[0] };
    out.push(row);
    console.log([c.name, status, how, row.textKB + 'KB', JSON.stringify(title), row.closedHint ? 'CLOSED? ' + row.closedHint : ''].join(' | '));
  }
  fs.writeFileSync(path.join(__dirname, '..', 'sources', 'catalog', process.argv[2] ? 'singles-candidates-check.json' : 'singles-check.json'), JSON.stringify(out, null, 2));
})();
