// Usage: node tools/discover.js [--cached] [issuer ...]
const fs = require('fs');
const path = require('path');
const { root, fetchPlain, fetchChrome, toText, readJson, writeJson } = require('./lib.js');

const out = path.join(root, 'sources', 'catalog');
const GENERIC_PAGES = {
  fifththird: 'https://www.53.com/content/fifth-third/en/personal-banking/bank/credit-cards.html',
  huntington: 'https://www.huntington.com/Personal/credit-cards',
  keybank: 'https://www.key.com/personal/credit-cards/compare-credit-cards.html',
  regions: 'https://www.regions.com/personal-banking/credit-cards',
  mtb: 'https://www3.mtb.com/personal/credit-cards',
  bmo: 'https://www.bmo.com/en-us/main/personal/credit-cards/',
  santander: 'https://www.santanderbank.com/personal/credit-cards',
  fnbo: 'https://www.fnbo.com/credit-cards/',
  firsttech: 'https://www.firsttechfed.com/credit-cards',
  becu: 'https://www.becu.org/everyday-banking/credit-cards',
  schoolsfirst: 'https://www.schoolsfirstfcu.org/credit-cards',
  golden1: 'https://www.golden1.com/credit-cards',
  bread: 'https://www.breadfinancial.com/en/consumers/products/credit-cards.html',
  synchronymc: 'https://www.synchrony.com/financing/synchrony-mastercards',
  alliant: 'https://www.alliantcreditunion.org/bank/credit-cards',
};
const JUNK = /(login|sign-?in|apply|faq|help|contact|support|calculator|compare|benefits|learn|article|blog|insight|education|disclosure|agreement|privacy|terms|security|rates|activate|pay|statement|locat|about|career|news|resources|offers?$|prequal)/i;
const genericCard = (page) => {
  const { host, pathname } = new URL(page);
  return { test: (u) => { try { const x = new URL(u); return x.host === host && /card/i.test(x.pathname) && x.pathname !== pathname && !JUNK.test(x.pathname); } catch { return false; } } };
};
const ISSUERS = {
  ...Object.fromEntries(Object.entries(GENERIC_PAGES).map(([k, p]) => [k, { pages: [p], card: genericCard(p) }])),
  imprint: { pages: ['https://imprint.co/partners'], card: /^https:\/\/(www\.)?imprint\.co\/partners\/[a-z0-9-]+\/?$/ },
  chase: { pages: ['https://creditcards.chase.com/all-credit-cards', 'https://creditcards.chase.com/business-credit-cards'], card: /^https:\/\/creditcards\.chase\.com\/[a-z-]+-credit-cards\/[a-z0-9-]+(\/[a-z0-9-]+)*\/?$/ },
  amex: { pages: ['https://www.americanexpress.com/us/credit-cards/view-all-personal-cards/', 'https://www.americanexpress.com/us/credit-cards/', 'https://www.americanexpress.com/us/credit-cards/business/business-credit-cards/'], card: /^https:\/\/www\.americanexpress\.com\/(us\/credit-cards\/(business\/business-credit-cards\/(?!compare)[a-z0-9-]*(card|amex)[a-z0-9-]*|card\/[a-z0-9-]+)|en-us\/business\/credit-cards\/[a-z0-9-]+)\/?$/ },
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
  creditone: { pages: ['https://www.creditonebank.com/credit-cards'], card: /^https:\/\/www\.creditonebank\.com\/credit-cards\/[a-z0-9-]+$/ },
  cardless: { pages: ['https://www.cardless.com/'], card: /^https:\/\/www\.cardless\.com\/customers\/[a-z-]+$/ },
  synchrony: { pages: ['https://www.synchrony.com/credit-cards'], card: /^https:\/\/www\.synchrony\.com\/[a-z0-9/-]+$/ },
};
module.exports = { ISSUERS };

async function render(url) {
  const c = await fetchChrome(url);
  if (!c.error && c.html) return c.html;
  const p = await fetchPlain(url);
  if (p.error) throw new Error(p.error);
  return '<!-- plain request -->' + p.html;
}

if (require.main === module) (async () => {
  fs.mkdirSync(out, { recursive: true });
  const cached = process.argv.includes('--cached');
  const only = process.argv.slice(2).filter((a) => a !== '--cached');
  const listings = readJson('data/listings.json', { issuers: {} }).issuers;
  for (const [issuer, cfg] of Object.entries(ISSUERS)) {
    if (only.length && !only.includes(issuer)) continue;
    const found = new Map(), report = [];
    for (const [idx, page] of cfg.pages.entries()) {
      const saved = path.join(out, `${issuer}-${idx}.html`);
      let html;
      try { html = cached && fs.existsSync(saved) ? fs.readFileSync(saved, 'utf8') : await render(page); } catch (e) { report.push(`${page}: error ${String(e.message).slice(0, 80)}`); continue; }
      if (!cached) fs.writeFileSync(saved, html);
      for (const m of html.matchAll(/<a\b[^>]*href="([^"#]+)[^"]*"[^>]*>([\s\S]*?)<\/a>/gi)) {
        let href;
        try { href = new URL(m[1].replace(/&amp;/g, '&'), page); } catch { continue; }
        href.search = '';
        const u = href.toString();
        if (!cfg.card.test(u)) continue;
        const text = toText(m[2]).replace(/[™℠]/g, '').trim();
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
    const file = path.join(out, `${issuer}.json`);
    const before = readJson(file, []).length;
    // Keep prior list if >50% of cards disappeared (likely blocked/failed page load).
    const failed = before >= 2 && list.length < before / 2;
    if (!failed) writeJson(file, list, 2);
    listings[issuer] = { checked: new Date().toISOString(), status: failed ? 'failed' : 'ok', found: list.length, previous: before, pages: cfg.pages, note: failed ? `found ${list.length} card links, down from ${before}; kept the previous list` : '' };
    console.log(`${issuer}: ${list.length} card links${failed ? ` (DOWN FROM ${before}: kept the previous list)` : ''}  (${report.join(' | ')})`);
  }
  if (!cached) writeJson('data/listings.json', { about: "Each issuer's all-cards page, as read by tools/discover.js. failed: the page returned far fewer cards than last time, so the previous list was kept.", issuers: listings });
})();
