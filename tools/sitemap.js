// Writes sitemap.xml for wallet.usefulailab.org (lab rule 23). build.sh runs it: `node tools/sitemap.js dist/sitemap.xml`.
// The site has four pages and no per-card pages (a card is a view inside a page, picked in the browser), so the
// sitemap lists the home page and every top-level *.html page. <lastmod> is the date of the last weekly check of
// the card pages (data/health.json run date), or the card details' checked date.
// `node tools/sitemap.js --check` (part of `npm run lint`) fails if a page is missing from the output,
// if build.sh doesn't publish sitemap.xml, or if robots.txt / llms.txt don't agree with the sitemap.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const SITE = 'https://wallet.usefulailab.org';
const readJson = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));

function pages() {
  return fs.readdirSync(root).filter((f) => f.endsWith('.html')).sort((a, b) => (a === 'index.html' ? -1 : b === 'index.html' ? 1 : a.localeCompare(b)));
}
function lastmod() {
  const run = readJson('data/health.json').run;
  const d = (run && run.date) || readJson('data/cards.json').checked;
  return String(d).slice(0, 10);
}
function build() {
  const mod = lastmod();
  const urls = pages().map((f) => [f === 'index.html' ? `${SITE}/` : `${SITE}/${f}`, mod]);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([u, m]) => `  <url><loc>${u}</loc><lastmod>${m}</lastmod></url>`).join('\n')}\n</urlset>\n`;
}

const arg = process.argv[2];
if (arg === '--check') {
  const problems = [];
  const xml = build();
  for (const f of pages()) {
    const loc = f === 'index.html' ? `${SITE}/` : `${SITE}/${f}`;
    if (!xml.includes(`<loc>${loc}</loc>`)) problems.push(`${f} is not in the sitemap`);
    if (!new RegExp(`\\b${f.replace('.', '\\.')}\\b`).test(fs.readFileSync(path.join(root, 'build.sh'), 'utf8'))) problems.push(`build.sh doesn't publish ${f}`);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(lastmod())) problems.push('lastmod is not a date');
  const sh = fs.readFileSync(path.join(root, 'build.sh'), 'utf8');
  if (!/tools\/sitemap\.js\s+dist\/sitemap\.xml/.test(sh)) problems.push('build.sh does not write dist/sitemap.xml');
  if (!fs.readFileSync(path.join(root, 'robots.txt'), 'utf8').includes(`Sitemap: ${SITE}/sitemap.xml`)) problems.push('robots.txt has no Sitemap line');
  const llms = fs.readFileSync(path.join(root, 'llms.txt'), 'utf8');
  if (!llms.includes(`${SITE}/sitemap.xml`)) problems.push('llms.txt does not mention the sitemap');
  for (const f of pages()) if (f !== 'index.html' && !llms.includes(`${SITE}/${f}`)) problems.push(`llms.txt does not list ${f}`);
  if (problems.length) { console.log(`Sitemap check failed:\n- ${problems.join('\n- ')}`); process.exit(1); }
  console.log(`Sitemap check ok: ${pages().length} pages.`);
} else if (arg) {
  fs.writeFileSync(arg, build());
} else {
  process.stdout.write(build());
}
