// Usage: node tools/sitemap.js [--check | <out.xml>]
const fs = require('fs');
const path = require('path');
const { root, readJson } = require('./lib.js');

const SITE = 'https://wallet.usefulailab.org';
const pages = () => fs.readdirSync(root).filter((f) => f.endsWith('.html')).sort((a, b) => (a === 'index.html' ? -1 : b === 'index.html' ? 1 : a.localeCompare(b)));
const lastmod = () => String(readJson('data/health.json').run?.date || readJson('data/cards.json').checked).slice(0, 10);
const build = () => {
  const mod = lastmod();
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages().map((f) => `  <url><loc>${f === 'index.html' ? `${SITE}/` : `${SITE}/${f}`}</loc><lastmod>${mod}</lastmod></url>`).join('\n')}\n</urlset>\n`;
};

const arg = process.argv[2];
if (arg === '--check') {
  const problems = [], xml = build(), sh = fs.readFileSync(path.join(root, 'build.sh'), 'utf8'), llms = fs.readFileSync(path.join(root, 'llms.txt'), 'utf8');
  for (const f of pages()) {
    const loc = f === 'index.html' ? `${SITE}/` : `${SITE}/${f}`;
    if (!xml.includes(`<loc>${loc}</loc>`)) problems.push(`${f} is not in the sitemap`);
    if (!new RegExp(`\\b${f.replace('.', '\\.')}\\b`).test(sh)) problems.push(`build.sh doesn't publish ${f}`);
    if (f !== 'index.html' && !llms.includes(`${SITE}/${f}`)) problems.push(`llms.txt does not list ${f}`);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(lastmod())) problems.push('lastmod is not a date');
  if (!/tools\/sitemap\.js\s+dist\/sitemap\.xml/.test(sh)) problems.push('build.sh does not write dist/sitemap.xml');
  if (!fs.readFileSync(path.join(root, 'robots.txt'), 'utf8').includes(`Sitemap: ${SITE}/sitemap.xml`)) problems.push('robots.txt has no Sitemap line');
  if (!llms.includes(`${SITE}/sitemap.xml`)) problems.push('llms.txt does not mention the sitemap');
  if (problems.length) { console.log(`Sitemap check failed:\n- ${problems.join('\n- ')}`); process.exit(1); }
  console.log(`Sitemap check ok: ${pages().length} pages.`);
} else if (arg) fs.writeFileSync(arg, build());
else process.stdout.write(build());
