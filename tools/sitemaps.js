// Usage: node tools/sitemaps.js [issuer ...]
const path = require('path');
const zlib = require('zlib');
const { UA, today, readJson, writeJson } = require('./lib.js');
const { ISSUERS } = require('./discover.js');

const only = process.argv.slice(2);
const MAX_FILES = 40, MAX_BYTES = 30 * 1024 * 1024;
const norm = (u) => u.replace(/[?#].*$/, '').replace(/\/$/, '');
const dir = (u) => { try { const x = new URL(u); return x.host + x.pathname.replace(/\/[^/]*$/, ''); } catch { return ''; } };
const last = (u) => { try { return new URL(u).pathname.split('/').filter(Boolean).pop() || ''; } catch { return ''; } };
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

async function sitePages(origin) {
  const robots = await get(origin + '/robots.txt');
  const queue = [...robots.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => m[1]);
  if (!queue.length) queue.push(origin + '/sitemap.xml');
  const originHost = new URL(origin).host, seen = new Set(), pages = new Set();
  let files = 0;
  while (queue.length && files < MAX_FILES) {
    queue.sort((a, b) => Number(/card|credit|product/i.test(b)) - Number(/card|credit|product/i.test(a)));
    const u = queue.shift();
    if (seen.has(u)) continue;
    seen.add(u);
    let host;
    try { host = new URL(u).host; } catch { continue; }
    if (host !== originHost) continue;
    const xml = await get(u);
    files++;
    if (/<sitemapindex/i.test(xml)) queue.push(...locs(xml));
    else for (const p of locs(xml)) pages.add(p);
  }
  return { files, pages };
}

(async () => {
  const day = today(), prev = readJson('data/candidates.json', { cards: [], sites: {} });
  const firstSeen = Object.fromEntries((prev.cards || []).map((c) => [c.url, c.firstSeen]));
  const catalog = readJson('data/catalog.json').cards;
  const singles = readJson(path.join(__dirname, 'singles.json'), { cards: [] }).cards;
  const known = new Set([...catalog, ...singles].map((c) => norm(c.url)));
  const cardDirs = new Set(catalog.map((c) => dir(norm(c.url))));
  const namedHosts = {};
  for (const c of catalog) { const r = (namedHosts[new URL(c.url).host] ||= { n: 0, card: 0 }); r.n++; if (/card/i.test(last(norm(c.url)))) r.card++; }
  const needsCard = (u) => { const r = namedHosts[new URL(u).host]; return r && r.card >= 0.7 * r.n; };
  const sites = { ...(prev.sites || {}) };
  const found = new Map((prev.cards || []).filter((c) => only.length && !only.includes(c.issuer)).map((c) => [c.url, c]));

  for (const [issuer, cfg] of Object.entries(ISSUERS)) {
    if (only.length && !only.includes(issuer)) continue;
    let files = 0, pages = 0, kept = 0;
    for (const origin of new Set(cfg.pages.map((p) => new URL(p).origin))) {
      const r = await sitePages(origin);
      files += r.files; pages += r.pages.size;
      for (const p of r.pages) {
        const u = norm(p);
        if (!u.startsWith('https://') || known.has(u) || !cfg.card.test(u) || found.has(u)) continue;
        if (!cardDirs.has(dir(u)) || NOT_A_CARD.test(last(u).replace(/\.(html?|aspx)$/, ''))) continue;
        if (needsCard(u) && !/card/i.test(last(u))) continue;
        found.set(u, { issuer, url: u, firstSeen: firstSeen[u] || day });
        kept++;
      }
    }
    sites[issuer] = { checked: day, files, pages, candidates: kept };
    console.log(`${issuer}: ${files} sitemap files, ${pages} pages, ${kept} possible new cards`);
  }
  const cards = [...found.values()].sort((a, b) => b.firstSeen.localeCompare(a.firstSeen) || a.url.localeCompare(b.url)).slice(0, 300);
  writeJson('data/candidates.json', { about: "Card pages found in the issuers' own sitemaps that are not in the catalog yet (tools/sitemaps.js). Only addresses matching the issuer's card pattern in tools/discover.js are kept. These are leads for a person to check, never added automatically. firstSeen: the first week a page was found.", checked: day, sites, cards });
  console.log(`${cards.length} possible new cards in all.`);
})();
