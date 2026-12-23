// Checks the card details (data/cards.json) against the numbers on each card's page today, and lists what
// doesn't match, for a person to look at: data/checks.json, shown in the weekly pull request.
// The numbers come from the page's benefit text (snapshots/<id>.txt, written by tools/fetch-all.js on this run)
// and the annual fees the whole page states (data/health.json). Only numbers are compared, never wording:
//   - the annual fee in the details is not one the page states (or the page states one and the details have none)
//   - an earn rate in the details (3x, 2%) does not appear on the page
//   - a credit's amount (per year or per period) does not appear on the page
// A mismatch is not proof of an error (pages leave numbers out or show them as images), so nothing is changed;
// it says where to look. Cards whose page didn't load this run are skipped.
// Usage: node tools/verify.js
const fs = require('fs');
const path = require('path');
const { benefitFacts, toText } = require('./lib.js');

const root = path.join(__dirname, '..');
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')); } catch { return d; } };
const catalog = read('data/catalog.json', { cards: [] }).cards;
const health = read('data/health.json', { cards: {} }).cards;
const details = read('data/cards.json', { cards: [] }).cards;
const norm = (u) => u.replace(/\/$/, '');
const byUrl = Object.fromEntries(details.map((c) => [norm(c.url), c]));
const money = (n) => '$' + n;
// Every earn rate written on the page, in any of the usual forms: "3x", "3X points", "3%", "3 miles per $1",
// "3 points for every dollar". Looser than benefitFacts (which skips bonus lines to keep its fingerprint stable),
// because here a rate counts as present if the page says it anywhere.
function pageRates(text) {
  const out = new Set();
  for (const m of text.matchAll(/(?<![\d$.,])(\d{1,2}(?:\.\d{1,3})?)\s?(x|%)(?![a-wyz])/gi)) out.add(`${+m[1]}${m[2].toLowerCase()}`);
  for (const m of text.matchAll(/(?<![\d$.,])(\d{1,2}(?:\.\d{1,2})?)\s+(?:[\w®™-]+\s+){0,4}?(?:points?|miles?|stars?|rewards?)\s+(?:per|for every|on every|for each)\s+(?:\$1|dollar|\$1\.00)/gi)) out.add(`${+m[1]}x`);
  for (const m of text.matchAll(/(?<![\d$.,])(\d{1,2}(?:\.\d{1,2})?)\s*(?:percent|% cash)/gi)) out.add(`${+m[1]}%`);
  return out;
}

// Pages that show more than one card (the address without its #part): their fee may belong to another card.
const pageOf = (u) => norm(u.split('#')[0]);
const cardsOnPage = {};
for (const k of catalog) cardsOnPage[pageOf(k.url)] = (cardsOnPage[pageOf(k.url)] || 0) + 1;
const out = {}; // by catalog card id, like the other data files
const seen = new Set();
let checked = 0;
for (const k of catalog) {
  const d = byUrl[norm(k.url)];
  const h = health[k.id];
  const snap = path.join(root, 'snapshots', `${k.id}.txt`);
  if (!d || d.closed || !h || h.status !== 'ok' || !fs.existsSync(snap)) continue;
  // Several cards can share a page; check each detailed card once.
  if (seen.has(d.id)) continue;
  seen.add(d.id);
  const text = fs.readFileSync(snap, 'utf8').split('\n').slice(3).join('\n');
  // The whole page (saved by tools/fetch-all.js this run) has numbers the benefit sentences leave out.
  const rawFile = path.join(root, 'sources', 'raw', `${k.id}.html`);
  const page = fs.existsSync(rawFile) ? toText(fs.readFileSync(rawFile, 'utf8')) : '';
  const all = text + '\n' + page;
  const facts = benefitFacts(text);
  // Fees the whole page states, as tools/fetch-all.js recorded them this run (its own fee reader skips employee,
  // intro and first-year fees); the benefit sentences' fees only when the run recorded none.
  const fees = h.fees !== undefined ? h.fees : facts.fees;
  const rates = new Set([...facts.rates, ...pageRates(all)]);
  const amounts = new Set([...facts.amounts, ...[...all.matchAll(/\$(\d{1,3}(?:,\d{3})*(?:\.\d\d)?)(?![\d,])/g)].map((m) => +m[1].replace(/,/g, ''))]);
  const issues = [];
  checked++;

  const known = fees;
  // A page that states several fees usually shows other cards too, so only a single stated fee is compared.
  const shared = cardsOnPage[pageOf(k.url)] > 1;
  if (!shared && d.annualFee != null && known.length === 1 && !known.includes(d.annualFee)) issues.push(`annual fee ${money(d.annualFee)} here; the page states ${known.map(money).join(' or ')}`);
  if (!shared && d.annualFee == null && fees.length === 1) issues.push(`no annual fee here; the page states ${money(fees[0])}`);
  for (const e of d.earn || []) {
    const r = `${+e.rate}${e.unit}`;
    if (!rates.has(r)) issues.push(`the ${r} earn rate is not on the page`);
  }
  for (const c of d.credits || []) {
    const nums = [c.perYear, c.each].filter((n) => typeof n === 'number' && n > 0 && n <= 2000);
    if (nums.length && !nums.some((n) => amounts.has(n))) issues.push(`the ${money(nums[0])} credit amount is not on the page`);
  }
  if (issues.length) out[k.id] = issues.slice(0, 10);
}

const file = {
  about: "Card details that may not match the card's page today, found by tools/verify.js by comparing numbers only (annual fee, earn rates, credit amounts). A mismatch says where to look; it is not proof of an error, since pages leave numbers out or show them as images.",
  checked: new Date().toISOString().slice(0, 10),
  cardsChecked: checked,
  cards: out,
};
fs.writeFileSync(path.join(root, 'data', 'checks.json'), JSON.stringify(file, null, 1) + '\n');
console.log(`Checked ${checked} cards against their pages: ${Object.keys(out).length} with something to look at.`);
