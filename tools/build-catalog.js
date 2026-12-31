// Builds data/catalog.json from sources/catalog/*.json and tools/singles.json. Standalone (copied alone in tests).
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const dir = path.join(root, 'sources', 'catalog');

const ISSUER_NAMES = {
  chase: 'Chase', amex: 'American Express', citi: 'Citi', capitalone: 'Capital One', bofa: 'Bank of America',
  wellsfargo: 'Wells Fargo', usbank: 'U.S. Bank', discover: 'Discover', barclays: 'Barclays', pnc: 'PNC',
  truist: 'Truist', td: 'TD Bank', navyfederal: 'Navy Federal', usaa: 'USAA', penfed: 'PenFed',
  citizens: 'Citizens', fifththird: 'Fifth Third', huntington: 'Huntington', regions: 'Regions', mtb: 'M&T Bank', bmo: 'BMO', fnbo: 'First National Bank of Omaha', becu: 'BECU', schoolsfirst: 'SchoolsFirst FCU', golden1: 'Golden 1', keybank: 'KeyBank', imprint: 'Imprint', bread: 'Bread Financial', synchronymc: 'Synchrony', alliant: 'Alliant', creditone: 'Credit One', synchrony: 'Synchrony', cardless: 'Cardless', bilt: 'Bilt',
};
const mapNames = (pfx, obj, sfx = '') => Object.fromEntries(Object.entries(obj).map(([k, v]) => [pfx + k, v + sfx]));

const FIX = {
  santander: { skip: 1 }, firsttech: { skip: 1 }, synchrony: { skip: 1 },
  chase: { exclude: /^[a-z-]+-credit-cards\/(sapphire|freedom|southwest|united|marriott-bonvoy|avios|disney|ihg|world-of-hyatt|chaseforbusiness|amazon)$/,
    names: { 'cash-back-credit-cards/instacart': 'Instacart Mastercard', 'balance-transfer-credit-cards/slate': 'Slate Edge', 'travel-credit-cards/aircanada/aeroplan': 'Aeroplan Card', 'cash-back-credit-cards/doordash': 'DoorDash Rewards Mastercard' } },
  citi: { exclude: /(costco-anywhere-visa-credit-card|att-points-plus-credit-card|costco-anywhere-visa-business-credit-card)$/, names: { 'credit-cards/citi-macys-credit-card': "Macy's Credit Card", 'credit-cards/exxon-mobil-credit-card': 'Exxon Mobil Credit Card' } },
  capitalone: { names: mapNames('credit-cards/', { ventureone: 'VentureOne', 'ventureone-good-credit': 'VentureOne (for good credit)', 'quicksilver-good-credit': 'Quicksilver (for good credit)', 'savor-good-credit': 'Savor (for good credit)', savorone: 'SavorOne', quicksilverone: 'QuicksilverOne', 't-mobile': 'T-Mobile Visa', rei: 'REI Co-op Mastercard', potterybarn: 'Pottery Barn Credit Card', westelm: 'West Elm Credit Card', 'williams-sonoma': 'Williams Sonoma Credit Card', thekeyrewards: 'The Key Rewards Visa (Williams Sonoma brands)', cabelas: "Cabela's CLUB Mastercard", 'bass-pro-shops': 'Bass Pro Shops CLUB Mastercard', 'bjs-wholesale-club': "BJ's One Mastercard", kohls: "Kohl's Card", 'discover-it-cash-back': 'Discover it Cash Back', 'club-business': 'Club Business Card', platinum: 'Platinum Mastercard', 'platinum-secured': 'Platinum Secured', 'savor-student': 'Savor Student', 'quicksilver-student': 'Quicksilver Student', 'quicksilver-secured': 'Quicksilver Secured' }),
    exclude: /\/(fair-and-building|cash-back|travel-and-miles|students|compare|get-my-card|benefits|faq|homepage|charge-cards|lets-connect|business-hub|prequalify|credit-card-offers|reviews|[a-z-]*-rewards|discover-it-cash-back)\/?$|^small-business\/credit-cards\/(travel-and-miles|cash-back)/ },
  wellsfargo: { exclude: /how-to|what-is/, names: { 'business-credit-cards/signify-business-cash-credit-card': 'Signify Business Cash Card' },
    add: [{ name: 'Choice Privileges Mastercard', url: 'https://www.choicehotels.com/choice-privileges/earn-points/mastercard-credit-card' },
      { name: 'Choice Privileges Select Mastercard', url: 'https://www.choicehotels.com/choice-privileges/earn-points/mastercard-credit-card#select' }] },
  imprint: { program: true, names: mapNames('partners/', { shell: 'Shell', albertsons: 'Albertsons', 'brooks-brothers': 'Brooks Brothers', kroger: 'Kroger', rakuten: 'Rakuten', 'h-e-b': 'H-E-B', booking: 'Booking.com', 'turkish-airlines': 'Turkish Airlines', fetch: 'Fetch', 'central-market': 'Central Market', 'westgate-resorts': 'Westgate Resorts', 'holiday-inn': 'Holiday Inn', 'horizon-hobby': 'Horizon Hobby', cb2: 'CB2', 'crate-barrel': 'Crate & Barrel' }, ' card (Imprint)') },
  keybank: { keep: /personal\/credit-cards\/(key-[a-z-]+-credit-card|keybank-[a-z-]+-mastercard)\.html$/,
    names: mapNames('personal/credit-cards/', { 'key-cashback-credit-card.html': 'Key Cashback Credit Card', 'key-secured-credit-card.html': 'Key Secured Credit Card', 'keybank-latitude-mastercard.html': 'KeyBank Latitude Credit Card' }) },
  usbank: { exclude: /extendpay|insider|co-branded-credit-cards|retrieve|benefits|business-credit-cards\.html|spend-management|accept-mail-offer/ },
  discover: { exclude: /reviews|card-smarts|calculator|credit-cards-to-build-credit/ },
  pnc: { exclude: /comparison|calculate|center/ },
  truist: { exclude: /deals$/, names: { 'credit-cards/enjoy-travel': 'Truist Enjoy Travel', 'credit-cards/enjoy-beyond': 'Truist Enjoy Beyond' } },
  td: { exclude: /credit-cards\/(points-rewards|cash-back|balance-transfer|low-intro-apr|travel|no-annual-fee|build-credit|business|payment-center|get-more-with-your-credit-card|benefits-features|credit-card-agreements|cross-border-applications|clear)$/ },
  navyfederal: { exclude: /prequalification|features|compare|cardholder-resources|faqs/, names: mapNames('loans-cards/credit-cards/', { 'flagship-premier-visa-signature.html': 'Flagship Premier Visa Signature', 'cash-rewards.html': 'cashRewards', 'cash-rewards-secured.html': 'cashRewards Secured', 'platinum.html': 'Platinum' }) },
  penfed: { exclude: /resource-center|contact-information|honors-advantage/ },
  citizens: { exclude: /overview\.aspx$/ },
  creditone: { exclude: /credit-cards\/platinum$/ },
  cardless: { exclude: /customers\/(alibaba|coinbase|qatar-airways|avianca-lifemiles|tap-air-portugal)$/, program: true, names: { 'customers/qatar-airways': 'Qatar Airways Privilege Club cards', 'customers/latam-airlines': "LATAM Airlines cards (no card details on LATAM's US page as of 2026-12-21)", 'customers/avianca-lifemiles': 'Avianca LifeMiles cards', 'customers/tap-air-portugal': 'TAP Air Portugal cards' } },
  bilt: { add: [{ name: 'Bilt Blue Card', url: 'https://www.bilt.com/card#blue' }, { name: 'Bilt Obsidian Card', url: 'https://www.bilt.com/card#obsidian' }, { name: 'Bilt Palladium Card', url: 'https://www.bilt.com/card#palladium' }], source: 'https://www.bilt.com/card' },
  fifththird: { keep: /credit-cards\/(fifth-third-cash-back|truly-simple|fifth-third-preferred-cash-back|secured-card)\.html$/, names: mapNames('content/fifth-third/en/personal-banking/bank/credit-cards/', { 'fifth-third-cash-back.html': 'Fifth Third 1.67% Cash/Back Card', 'fifth-third-preferred-cash-back.html': 'Fifth Third Preferred Cash/Back Card', 'truly-simple.html': 'Fifth Third Truly Simple Credit Card' }) },
  huntington: { keep: /credit-card\/[a-z-]+$/ },
  regions: { keep: /credit-cards\/(prestige|cash-rewards|life|explore|premium)-credit-card$/, prefix: 'Regions ' },
  mtb: { keep: /personal\/credit-cards\/(signature-card|card-with-rewards|visa-credit-card|secured-card)$/, prefix: 'M&T ' },
  bmo: { keep: /personal\/credit-cards\/bmo-[a-z-]+-credit-card\/?$/ },
  fnbo: { prefix: 'FNBO ', keep: /small-business\/credit-cards\/(evergreen|secured-business-edition)$/ },
  becu: { keep: /credit-card\/(rewards-points|low-rate|cash-back)-credit-card$/, prefix: 'BECU ' },
  schoolsfirst: { keep: /just-for-school-employees\/credit-card\/?$/, names: { 'products/just-for-school-employees/credit-card': 'SchoolsFirst School Employee Credit Card' } },
  golden1: { keep: /credit-cards\/member-[a-z-]+$/, prefix: 'Golden 1 ' },
  bread: { keep: /bread-(financial-cashback|rewards-credit)-card\.html$/ },
  synchronymc: { keep: /synchrony-(project-card|home-credit-card)$|car-care\/cardholder|luxury\/cardholder/, storeOnly: true, names: mapNames('financing/', { 'car-care/cardholder': 'Synchrony Car Care', 'luxury/cardholder': 'Synchrony Luxury', 'home/synchrony-home-credit-card': 'Synchrony HOME', 'synchrony-project-card': 'Synchrony Project Card' }) },
};

const titleFromUrl = (url) => new URL(url).pathname.split('/').filter(Boolean).pop().replace(/\.(html|aspx)$/, '').split('-').map((w) => (w.length <= 3 && /^(amp|x5|aa|nhl|td|pnc|bofa)$/.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(' ');
const junk = /^(see details|learn more|apply( now)?|compare|view all|opens|explore|card details|rates|pricing|terms|benefits|offer details)/i;
function bestName(texts) {
  const product = texts.find((t) => /links to product page/i.test(t));
  if (product) return product.replace(/links to product page/i, '').trim();
  return texts.map((t) => t.replace(/\s*(Opens|Button links|Links to)\b.*$/i, '').trim()).filter((t) => t && !junk.test(t) && t.length > 3).sort((a, b) => b.length - a.length)[0] || '';
}
const tidy = (s) => s.replace(/^(on the|more about) /i, '').replace(/^(Golden 1 )(on the|more about) /i, '$1').replace(/\s+(SPECIAL OFFER|Earn (up to )?[\d$]).*$/i, '').replace(/(\bCard®?)\s+(?!for\b|by\b|from\b)[A-Z][a-z].*$/, '$1').replace(/\s*®\s*/g, '® ').replace(/\s+SM\b/g, '').replace(/\s+/g, ' ').replace(/ ,/g, ',').replace(/® (?=[,)]|$)/g, '®').trim();
const slug = (issuer, url, full = false) => {
  const segs = new URL(url).pathname.replace(/\.(html|aspx)$/, '').split('/').filter(Boolean);
  return issuer + '-' + (full ? segs : segs.slice(-2)).join('-').replace(/-?credit-cards?-?/g, '-').replace(/^-|-$/g, '').replace(/--+/g, '-');
};

const norm = (u) => u.replace(/\/$/, ''), today = new Date().toISOString().slice(0, 10);
const readData = (f, none) => { const p = path.join(root, 'data', f); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : none; };
const prev = readData('catalog.json', { cards: [] });
const prevByUrl = Object.fromEntries(prev.cards.map((c) => [c.url, c]));
const detailed = new Set(readData('cards.json', { cards: [] }).cards.map((c) => norm(c.url)));
const listings = readData('listings.json', { issuers: {} }).issuers;
const health = readData('health.json', { cards: {} }).cards;
// Preserve prior lastSeen when an issuer's listing fetch failed; use page load date when there is no list.
const seenOn = (issuer, old) => { const l = listings[issuer], d = !l ? null : l.status === 'ok' ? l.checked.slice(0, 10) : old?.lastSeen; return d ? { lastSeen: d } : {}; };
const loadedOn = (id) => (health[id]?.lastOk ? { lastSeen: health[id].lastOk.slice(0, 10) } : {});

const cards = [], perIssuer = {};
for (const [issuer, fix] of Object.entries(FIX)) for (const a of fix.add || []) {
  const id = issuer + '-' + a.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-card-?$|-$/g, '');
  const noList = !listings[issuer] && !fs.existsSync(path.join(dir, `${issuer}.json`));
  cards.push({ id, issuer: ISSUER_NAMES[issuer], name: a.name, url: a.url, business: false, status: 'listed', firstSeen: prevByUrl[a.url]?.firstSeen || today, ...(noList ? { source: "card's own page", ...loadedOn(id) } : seenOn(issuer, prevByUrl[a.url])), details: detailed.has(norm(a.url)) });
  perIssuer[issuer] = (perIssuer[issuer] || 0) + 1;
}
for (const file of fs.readdirSync(dir).filter((f) => /^[a-z0-9]+\.json$/.test(f)).sort()) {
  const issuer = file.replace('.json', ''), fix = FIX[issuer] || {}, seen = new Set();
  for (const e of JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))) {
    const rel = e.url.replace(/^https:\/\/[^/]+\//, '').replace(/\/$/, '');
    if (fix.skip || (fix.exclude && fix.exclude.test(rel)) || (fix.keep && !fix.keep.test(rel))) continue;
    let name = fix.names?.[rel] || bestName(e.texts);
    if (!name || /^(learn more|see all features|card details|view card details|explore offer)$/i.test(name) || /brands? page|category page/i.test(name)) name = titleFromUrl(e.url);
    name = tidy((fix.prefix && !name.startsWith(fix.prefix.trim()) ? fix.prefix : '') + name);
    const url = norm(e.url);
    if (seen.has(url)) continue;
    seen.add(url);
    let id = slug(issuer, url);
    if (cards.some((x) => x.id === id)) id = slug(issuer, url, true);
    const old = prevByUrl[e.url] || prevByUrl[url];
    cards.push({ id, issuer: ISSUER_NAMES[issuer] || issuer, name, url, business: /business|small-business|\/ink\//i.test(url) || /business/i.test(name), status: 'listed', firstSeen: old ? old.firstSeen : today, ...seenOn(issuer, old), details: detailed.has(url), ...(fix.program ? { program: true } : {}), ...(fix.storeOnly ? { storeOnly: true } : {}) });
    perIssuer[issuer] = (perIssuer[issuer] || 0) + 1;
  }
}
for (const c of JSON.parse(fs.readFileSync(path.join(__dirname, 'singles.json'), 'utf8')).cards) {
  const id = 'partner-' + c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '');
  cards.push({ id, issuer: c.issuer, name: c.name, url: c.url, business: false, status: 'listed', source: "card's own page", firstSeen: prevByUrl[c.url]?.firstSeen || today, ...loadedOn(id), details: detailed.has(norm(c.url)), ...(c.storeOnly ? { storeOnly: true } : {}) });
  perIssuer.partner = (perIssuer.partner || 0) + 1;
}
const CLOSED = [
  { issuer: 'Citi', name: 'Citi Custom Cash Card', closed: '2026-05-28', source: 'https://www.citi.com/credit-cards/citi-custom-cash-credit-card', note: "Citi's own page: no longer accepting applications; existing cardholders keep their benefits." },
  { issuer: 'Bank of America', name: 'Free Spirit Travel More World Elite Mastercard', closed: '2026-05-02', source: 'https://www.nerdwallet.com/credit-cards/news/spirit-airlines-cards-converted-to-bofa-customized-cash', note: 'Spirit Airlines stopped flying; cards are being converted to Customized Cash Rewards.' },
  { issuer: 'Bank of America', name: 'Free Spirit Travel Mastercard', closed: '2026-05-02', source: 'https://www.nerdwallet.com/credit-cards/news/spirit-airlines-cards-converted-to-bofa-customized-cash', note: 'Spirit Airlines stopped flying; cards are being converted to Customized Cash Rewards.' },
  { issuer: 'Barclays', name: 'AAdvantage Aviator cards', closed: '2025-10', source: 'https://www.nerdwallet.com/credit-cards/learn/best-barclays-credit-cards', note: "Closed to new applicants in October 2025; cardholders moved to Citi AAdvantage cards in 2026. No longer on Barclays' card list." },
];
for (const c of CLOSED) cards.push({ id: 'closed-' + c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, ''), issuer: c.issuer, name: c.name, url: c.source, business: false, status: 'closed', closed: c.closed, note: c.note, details: false });
for (const c of prev.cards) if (c.status !== 'closed' && !cards.some((x) => x.url === c.url)) cards.push({ ...c, status: 'not listed', details: detailed.has(norm(c.url)) });

fs.writeFileSync(path.join(root, 'data', 'catalog.json'), JSON.stringify({ checked: today, method: "Cards linked from each issuer's own 'all cards' pages today, rendered in headless Chrome. 'listed' means the issuer lists it now; 'not listed' means it was listed on an earlier run and has since disappeared.", cards }, null, 2) + '\n');
console.log(Object.entries(perIssuer).map(([k, v]) => `${k} ${v}`).join(', '), '| total', cards.length);
