// Looks for card pages each issuer publishes that aren't in the catalog yet, from the issuers' own sitemaps
// (the list of pages a site gives search engines, named in its robots.txt). It catches cards an issuer leaves off
// its "all cards" page. Results go to data/candidates.json and the weekly pull request as "Possible new cards";
// nothing is added to the catalog automatically. A person adds a real card to tools/discover.js or singles.json.
// Only addresses that pass the issuer's card pattern in tools/discover.js, sit in the same folder as a card already
// in the catalog, and aren't named like a guide, tool or legal page are kept, on the issuer's own site.
// Usage: node tools/sitemaps.js [issuer ...]
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { UA } = require('./lib.js');
const { ISSUERS } = require('./discover.js');

const root = path.join(__dirname, '..');
const file = path.join(root, 'data', 'candidates.json');
const only = process.argv.slice(2);
const today = new Date().toISOString().slice(0, 10);
const MAX_FILES = 40; // sitemap files read per site
const MAX_BYTES = 30 * 1024 * 1024;
const norm = (u) => u.replace(/[?#].*$/, '').replace(/\/$/, '');
const dir = (u) => { try { const x = new URL(u); return x.host + x.pathname.replace(/\/[^/]*$/, ''); } catch { return ''; } };
const last = (u) => { try { return new URL(u).pathname.split('/').filter(Boolean).pop() || ''; } catch { return ''; } };
// Page names that are not card product pages: guides, tools, legal pages, other products.
const NOT_A_CARD = /(^|[-_.])(how|what|why|when|guide|tips?|ideas|faq|help|support|contact|compare|comparison|finder|search|calculator|benefits?|overview|terms|conditions|agreement|disclosures?|privacy|security|fraud|alerts?|emv|contactless|forms?|order|apply|application|login|sign|activate|pay(ment)?|statement|rates|api|test|regression|archive|debit|deposit|checking|savings|loan|mortgage|solutions|updater|rewards-program|balance-transfer|cash-back|travel|students?|business|personal|index|activation|resources?|faqs?|features|offers?|deals|prequalification|recommender|refer|friend|homepage|monitor|manage|use|get|insider|retrieve|upgrade|agreements?|applications?|increase|center|protection|applying|building|intro|rewards|points-rewards|build|cross-border|clear|first|most)([-_.]|$)/i;

async function get(url) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/xml,text/xml,text/plain,*/*' }, redirect: 'follow', signal: AbortSignal.timeout(30000) });
    if (!r.ok) return '';
    let buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_BYTES) return '';
    if (buf[0] === 0x1f && buf[1] === 0x8b) buf = zlib.gunzipSync(buf, { maxOutputLength: MAX_BYTES });
    return buf.toString('utf8');
  } catch { return ''; }
}
const locs = (xml) => [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, '&'));

// Every page address in a site's sitemaps, following sitemap indexes; sitemaps whose name suggests cards or
// products are read first, so the file limit is spent where cards are.
async function sitePages(origin) {
  const robots = await get(origin + '/robots.txt');
  const queue = [...robots.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => m[1]);
  if (!queue.length) queue.push(origin + '/sitemap.xml');
  const seen = new Set();
  const pages = new Set();
  let files = 0;
  while (queue.length && files < MAX_FILES) {
    queue.sort((a, b) => Number(/card|credit|product/i.test(b)) - Number(/card|credit|product/i.test(a)));
    const u = queue.shift();
    if (seen.has(u)) continue;
    seen.add(u);
    let host;
    try { host = new URL(u).host; } catch { continue; }
    if (host !== new URL(origin).host) continue; // only the issuer's own site
    const xml = await get(u);
    files++;
    if (/<sitemapindex/i.test(xml)) queue.push(...locs(xml));
    else for (const p of locs(xml)) pages.add(p);
  }
  return { files, pages };
}

(async () => {
  const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { cards: [], sites: {} };
  const firstSeen = Object.fromEntries((prev.cards || []).map((c) => [c.url, c.firstSeen]));
  const catalog = JSON.parse(fs.readFileSync(path.join(root, 'data', 'catalog.json'), 'utf8')).cards;
  const singles = fs.existsSync(path.join(__dirname, 'singles.json')) ? JSON.parse(fs.readFileSync(path.join(__dirname, 'singles.json'), 'utf8')).cards : [];
  const known = new Set([...catalog, ...singles].map((c) => norm(c.url)));
  // A new card page sits in the same folder as cards the issuer already lists (/credit-cards/<name>).
  const cardDirs = new Set(catalog.map((c) => dir(norm(c.url))));
  // Where most of an issuer's known card pages have "card" in their name, a new one must too.
  const namedHosts = {};
  for (const c of catalog) { const h = new URL(c.url).host; const r = (namedHosts[h] ||= { n: 0, card: 0 }); r.n++; if (/card/i.test(last(norm(c.url)))) r.card++; }
  const needsCard = (u) => { const r = namedHosts[new URL(u).host]; return r && r.card >= 0.7 * r.n; };
  const sites = { ...(prev.sites || {}) };
  const found = new Map((prev.cards || []).filter((c) => only.length && !only.includes(c.issuer)).map((c) => [c.url, c]));

  for (const [issuer, cfg] of Object.entries(ISSUERS)) {
    if (only.length && !only.includes(issuer)) continue;
    const origins = [...new Set(cfg.pages.map((p) => new URL(p).origin))];
    let files = 0, pages = 0, kept = 0;
    for (const origin of origins) {
      const r = await sitePages(origin);
      files += r.files; pages += r.pages.size;
      for (const p of r.pages) {
        const u = norm(p);
        if (!u.startsWith('https://') || known.has(u) || !cfg.card.test(u) || found.has(u)) continue;
        if (!cardDirs.has(dir(u)) || NOT_A_CARD.test(last(u).replace(/\.(html?|aspx)$/, ''))) continue;
        if (needsCard(u) && !/card/i.test(last(u))) continue;
        found.set(u, { issuer, url: u, firstSeen: firstSeen[u] || today });
        kept++;
      }
    }
    sites[issuer] = { checked: today, files, pages, candidates: kept };
    console.log(`${issuer}: ${files} sitemap files, ${pages} pages, ${kept} possible new cards`);
  }
  // Newest first; a site that lists hundreds of matches is more likely a loose pattern than new cards.
  const cards = [...found.values()].sort((a, b) => (a.firstSeen < b.firstSeen ? 1 : a.firstSeen > b.firstSeen ? -1 : a.url < b.url ? -1 : 1)).slice(0, 300);
  fs.writeFileSync(file, JSON.stringify({
    about: "Card pages found in the issuers' own sitemaps that are not in the catalog yet (tools/sitemaps.js). Only addresses matching the issuer's card pattern in tools/discover.js are kept. These are leads for a person to check, never added automatically. firstSeen: the first week a page was found.",
    checked: today, sites, cards,
  }, null, 1) + '\n');
  console.log(`${cards.length} possible new cards in all.`);
})();
