// Fetches each card's official page and records what an automated job can read.
// Usage: node tools/fetch-check.js [a|b]
//   a = plain HTTP request (what a simple scheduled job would do)
//   b = headless Chrome (runs the page's scripts first)
// Saves raw pages to sources/<id>/<date>-<tier>.html and a summary to sources/fetch-<tier>.json.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const tier = process.argv[2] || 'a';
const root = path.join(__dirname, '..');
const cards = JSON.parse(fs.readFileSync(process.env.CARDS || path.join(__dirname, 'cards-to-check.json'), 'utf8')); // CARDS=<file> for another list
const date = new Date().toISOString().slice(0, 10);
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function toText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

const checks = {
  annualFee: /annual fee/i,
  earnRate: /(\d+(\.\d+)?\s?(x|%)\s|\d+\s(points|miles)\s(per|on))/i,
  credit: /statement credit|credit of up to|up to \$\d+.{0,40}credit/i,
  dollarAmounts: /\$\d{2,4}/,
};

async function fetchA(url) {
  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en-US,en;q=0.9' },
    signal: AbortSignal.timeout(30000),
  });
  return { status: res.status, finalUrl: res.url, html: await res.text() };
}

function fetchB(url) {
  const html = execFileSync(CHROME, [
    '--headless=new', '--disable-gpu', `--user-agent=${UA}`,
    '--virtual-time-budget=15000', '--dump-dom', url,
  ], { encoding: 'utf8', timeout: 60000, maxBuffer: 50 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  return { status: null, finalUrl: url, html };
}

(async () => {
  const only = process.argv.slice(3);
  const results = [];
  for (const card of cards) {
    if (only.length && !only.includes(card.id)) continue;
    let r;
    try {
      r = tier === 'b' ? fetchB(card.url) : await fetchA(card.url);
    } catch (e) {
      r = { status: 'error', finalUrl: card.url, html: '', error: String(e.message || e).slice(0, 120) };
    }
    const text = toText(r.html);
    const dir = path.join(root, 'sources', card.id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${date}-${tier}.html`), r.html);
    fs.writeFileSync(path.join(dir, `${date}-${tier}.txt`), text);
    const found = Object.fromEntries(Object.entries(checks).map(([k, re]) => [k, re.test(text)]));
    const row = { id: card.id, status: r.status, finalUrl: r.finalUrl, htmlKB: Math.round(r.html.length / 1024), textKB: Math.round(text.length / 1024), ...found, error: r.error };
    results.push(row);
    console.log([row.id, row.status, `${row.htmlKB}KB html`, `${row.textKB}KB text`, Object.entries(found).filter(([, v]) => v).map(([k]) => k).join(',') || '-', r.finalUrl !== card.url ? `-> ${r.finalUrl}` : '', row.error || ''].join('  '));
    await new Promise((s) => setTimeout(s, 1500));
  }
  fs.writeFileSync(path.join(root, 'sources', `fetch-${tier}${process.env.CARDS ? '-' + path.basename(process.env.CARDS, '.json') : ''}.json`), JSON.stringify({ date, tier, from: 'home internet connection', results }, null, 2));
})();
