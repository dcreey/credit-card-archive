// Finds the cards each issuer lists today, from its own "all cards" pages.
// Usage: node tools/discover.js [issuer ...]
// Renders each listing page in headless Chrome, collects links that look like card product pages,
// and writes sources/catalog/<issuer>.json (candidates to review) plus the raw HTML.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const { CHROME } = require('./lib.js');
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const out = path.join(__dirname, '..', 'sources', 'catalog');

// pages: the issuer's listing pages. card: which links count as card product pages.
const ISSUERS = {
  usaa: { pages: ['https://www.usaa.com/banking/credit-cards/'], generic: true },
  fifththird: { pages: ['https://www.53.com/content/fifth-third/en/personal-banking/bank/credit-cards.html'], generic: true },
  huntington: { pages: ['https://www.huntington.com/Personal/credit-cards'], generic: true },
  keybank: { pages: ['https://www.key.com/personal/credit-cards/compare-credit-cards.html'], generic: true },
  regions: { pages: ['https://www.regions.com/personal-banking/credit-cards'], generic: true },
  mtb: { pages: ['https://www3.mtb.com/personal/credit-cards'], generic: true },
  bmo: { pages: ['https://www.bmo.com/en-us/main/personal/credit-cards/'], generic: true },
  santander: { pages: ['https://www.santanderbank.com/personal/credit-cards'], generic: true },
  fnbo: { pages: ['https://www.fnbo.com/credit-cards/'], generic: true },
  firsttech: { pages: ['https://www.firsttechfed.com/credit-cards'], generic: true },
  becu: { pages: ['https://www.becu.org/everyday-banking/credit-cards'], generic: true },
  schoolsfirst: { pages: ['https://www.schoolsfirstfcu.org/credit-cards'], generic: true },
  golden1: { pages: ['https://www.golden1.com/credit-cards'], generic: true },
  bread: { pages: ['https://www.breadfinancial.com/en/consumers/products/credit-cards.html'], generic: true },
  synchronymc: { pages: ['https://www.synchrony.com/financing/synchrony-mastercards'], generic: true },
  imprint: { pages: ['https://imprint.co/partners'], card: /^https:\/\/(www\.)?imprint\.co\/partners\/[a-z0-9-]+\/?$/ },
  alliant: { pages: ['https://www.alliantcreditunion.org/bank/credit-cards'], generic: true },
  chase: { pages: ['https://creditcards.chase.com/all-credit-cards', 'https://creditcards.chase.com/business-credit-cards'], card: /^https:\/\/creditcards\.chase\.com\/[a-z-]+-credit-cards\/[a-z0-9-]+(\/[a-z0-9-]+)*\/?$/ },
  amex: { pages: ['https://www.americanexpress.com/us/credit-cards/view-all-personal-cards/', 'https://www.americanexpress.com/us/credit-cards/', 'https://www.americanexpress.com/us/credit-cards/business/business-credit-cards/'], card: /^https:\/\/www\.americanexpress\.com\/(us\/credit-cards\/(business\/business-credit-cards\/(?!compare)[a-z0-9-]+|card\/[a-z0-9-]+)|en-us\/business\/credit-cards\/[a-z0-9-]+)\/?$/ },
  citi: { pages: ['https://www.citi.com/credit-cards/compare/view-all-credit-cards'], card: /^https:\/\/www\.citi\.com\/credit-cards\/[a-z0-9-]+-credit-card$|^https:\/\/www\.citi\.com\/credit-cards\/[a-z0-9-]+card$/ },
  capitalone: { pages: ['https://www.capitalone.com/credit-cards/compare/', 'https://www.capitalone.com/credit-cards/cash-back/', 'https://www.capitalone.com/credit-cards/travel-and-miles/', 'https://www.capitalone.com/credit-cards/fair-and-building/', 'https://www.capitalone.com/credit-cards/students/', 'https://www.capitalone.com/small-business/credit-cards/'], card: /^https:\/\/www\.capitalone\.com\/(credit-cards|small-business\/credit-cards)\/[a-z0-9-]+\/?$/ },
  bofa: { pages: ['https://www.bankofamerica.com/credit-cards/'], card: /^https:\/\/www\.bankofamerica\.com\/credit-cards\/products\/[a-z0-9-]+\/?$/ },
  wellsfargo: { pages: ['https://creditcards.wellsfargo.com/'], card: /^https:\/\/creditcards\.wellsfargo\.com\/(business-credit-cards\/)?[a-z0-9-]+-card\/?$/ },
  usbank: { pages: ['https://www.usbank.com/credit-cards.html', 'https://www.usbank.com/credit-cards/co-branded-credit-cards.html', 'https://www.usbank.com/business-banking/business-credit-cards.html'], card: /^https:\/\/www\.usbank\.com\/(business-banking\/business-)?credit-cards\/[a-z0-9-]+\.html$/ },
  discover: { pages: ['https://www.discover.com/credit-cards/', 'https://www.discover.com/credit-cards/secured-credit-card/'], card: /^https:\/\/www\.discover\.com\/credit-cards\/[a-z-]+\/[a-z0-9-]+(\.html|\/)$/ },
  barclays: { pages: ['https://cards.barclaycardus.com/banking/cards/'], card: /^https:\/\/cards\.barclaycardus\.com\/banking\/cards\/[a-z0-9-]+\/?$/ },
  pnc: { pages: ['https://www.pnc.com/en/personal-banking/banking/credit-cards.html'], card: /^https:\/\/www\.pnc\.com\/en\/personal-banking\/banking\/credit-cards\/[a-z0-9-]+\.html$/ },
  truist: { pages: ['https://www.truist.com/credit-cards'], card: /^https:\/\/www\.truist\.com\/credit-cards\/[a-z0-9-]+$/ },
  td: { pages: ['https://www.td.com/us/en/personal-banking/credit-cards'], card: /^https:\/\/www\.td\.com\/us\/en\/personal-banking\/credit-cards\/[a-z0-9-]+$/ },
  navyfederal: { pages: ['https://www.navyfederal.org/loans-cards/credit-cards.html'], card: /^https:\/\/www\.navyfederal\.org\/loans-cards\/credit-cards\/[a-z0-9-]+\.html$/ },
  usaa: { pages: ['https://www.usaa.com/banking/credit-cards/'], card: /^https:\/\/www\.usaa\.com\/banking\/credit-cards\/[a-z0-9-]+\/?$/ },
  penfed: { pages: ['https://www.penfed.org/credit-cards'], card: /^https:\/\/www\.penfed\.org\/credit-cards\/[a-z0-9-]+$/ },
  citizens: { pages: ['https://www.citizensbank.com/credit-cards/overview.aspx'], card: /^https:\/\/www\.citizensbank\.com\/credit-cards\/[a-z0-9-]+\.aspx$/ },
  alliant_old: { pages: ['https://www.alliantcreditunion.org/bank/credit-cards'], card: /^https:\/\/www\.alliantcreditunion\.org\/bank\/[a-z0-9-]*credit-card[a-z0-9-]*$/ },
  creditone: { pages: ['https://www.creditonebank.com/credit-cards'], card: /^https:\/\/www\.creditonebank\.com\/credit-cards\/[a-z0-9-]+$/ },
  cardless: { pages: ['https://www.cardless.com/'], card: /^https:\/\/www\.cardless\.com\/customers\/[a-z-]+$/ },
  synchrony: { pages: ['https://www.synchrony.com/credit-cards'], card: /^https:\/\/www\.synchrony\.com\/[a-z0-9-\/]+$/ },
};

// Headless Chrome first (runs the page's scripts); if it hangs, a plain request.
async function render(url) {
  try { return chrome(url); } catch (e) {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: AbortSignal.timeout(30000) });
    return '<!-- plain request -->' + await r.text();
  }
}
function chrome(url) {
  return execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage', `--user-agent=${UA}`, '--virtual-time-budget=15000', '--dump-dom', url],
    { encoding: 'utf8', timeout: 150000, maxBuffer: 80 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
}
const clean = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&reg;|&#174;|®/g, '®').replace(/&trade;|™|℠|&#8480;/g, '').replace(/&amp;/g, '&').replace(/&[a-z#0-9]+;/g, ' ').replace(/\s+/g, ' ').trim();

fs.mkdirSync(out, { recursive: true });
const cached = process.argv.includes('--cached'); // re-read saved pages instead of fetching
const only = process.argv.slice(2).filter((a) => a !== '--cached');
// For issuers without a hand-written pattern: any same-site link whose path mentions a card.
const JUNK = /(login|sign-?in|apply|faq|help|contact|support|calculator|compare|benefits|learn|article|blog|insight|education|disclosure|agreement|privacy|terms|security|rates|activate|pay|statement|locat|about|career|news|resources|offers?$|prequal)/i;
function genericCard(page) {
  const host = new URL(page).host;
  return { test: (u) => { try { const x = new URL(u); return x.host === host && /card/i.test(x.pathname) && x.pathname !== new URL(page).pathname && !JUNK.test(x.pathname); } catch { return false; } } };
}
for (const cfg of Object.values(ISSUERS)) if (cfg.generic) cfg.card = genericCard(cfg.pages[0]);
module.exports = { ISSUERS };
const listingsFile = path.join(__dirname, '..', 'data', 'listings.json');
const listings = fs.existsSync(listingsFile) ? JSON.parse(fs.readFileSync(listingsFile, 'utf8')).issuers : {};
if (require.main === module) (async () => {
for (const [issuer, cfg] of Object.entries(ISSUERS)) {
  if (only.length && !only.includes(issuer)) continue;
  const found = new Map();
  const report = [];
  for (const page of cfg.pages) {
    let html = '';
    const saved = path.join(out, `${issuer}-${cfg.pages.indexOf(page)}.html`);
    try { html = cached && fs.existsSync(saved) ? fs.readFileSync(saved, 'utf8') : await render(page); } catch (e) { report.push(`${page}: error ${String(e.message).slice(0, 80)}`); continue; }
    if (!cached) fs.writeFileSync(saved, html);
    for (const m of html.matchAll(/<a\b[^>]*href="([^"#]+)[^"]*"[^>]*>([\s\S]*?)<\/a>/gi)) {
      let href;
      try { href = new URL(m[1].replace(/&amp;/g, '&'), page); } catch { continue; }
      href.search = '';
      const u = href.toString();
      if (!cfg.card.test(u)) continue;
      const text = clean(m[2]);
      const e = found.get(u) || { url: u, texts: new Set(), from: page };
      if (text && text.length < 90) e.texts.add(text);
      found.set(u, e);
    }
    for (const m of html.matchAll(/https:\/\/[a-z0-9.-]+\/[^\s"'<>()\\]+/gi)) {
      const u = m[0].split(/[?#]/)[0];
      if (cfg.card.test(u) && !found.has(u)) found.set(u, { url: u, texts: new Set(), from: page });
    }
    report.push(`${page}: ${Math.round(html.length / 1024)}KB`);
  }
  const list = [...found.values()].map((e) => ({ url: e.url, texts: [...e.texts].slice(0, 6), from: e.from }));
  // If a listing page lost most of its cards, the page probably failed to load (or blocked us):
  // keep the previous list so its cards aren't marked "not listed", and record the failure.
  const file = path.join(out, `${issuer}.json`);
  const before = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).length : 0;
  const failed = before >= 2 && list.length < before / 2;
  if (!failed) fs.writeFileSync(file, JSON.stringify(list, null, 2));
  listings[issuer] = { checked: new Date().toISOString(), status: failed ? 'failed' : 'ok', found: list.length, previous: before, pages: cfg.pages, note: failed ? `found ${list.length} card links, down from ${before}; kept the previous list` : '' };
  console.log(`${issuer}: ${list.length} card links${failed ? ` (DOWN FROM ${before}: kept the previous list)` : ''}  (${report.join(' | ')})`);
}
  if (!cached) fs.writeFileSync(listingsFile, JSON.stringify({ about: "Each issuer's all-cards page, as read by tools/discover.js. failed: the page returned far fewer cards than last time, so the previous list was kept.", issuers: listings }, null, 1) + '\n');
})();
