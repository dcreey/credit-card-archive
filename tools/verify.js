// Usage: node tools/verify.js
const fs = require('fs');
const path = require('path');
const { root, today, normUrl, readJson, writeJson, benefitFacts, toText } = require('./lib.js');

const catalog = readJson('data/catalog.json', { cards: [] }).cards;
const health = readJson('data/health.json', { cards: {} }).cards;
const byUrl = Object.fromEntries(readJson('data/cards.json', { cards: [] }).cards.map((c) => [normUrl(c.url), c]));
const money = (n) => '$' + n;

// Looser than benefitFacts: any earn rate stated anywhere on the page counts as present.
function pageRates(text) {
  const out = new Set();
  for (const m of text.matchAll(/(?<![\d$.,])(\d{1,2}(?:\.\d{1,3})?)\s?(x|%)(?![a-wyz])/gi)) out.add(`${+m[1]}${m[2].toLowerCase()}`);
  for (const m of text.matchAll(/(?<![\d$.,])(\d{1,2}(?:\.\d{1,2})?)\s+(?:[\w®™-]+\s+){0,4}?(?:points?|miles?|stars?|rewards?)\s+(?:per|for every|on every|for each)\s+(?:\$1|dollar|\$1\.00)/gi)) out.add(`${+m[1]}x`);
  for (const m of text.matchAll(/(?<![\d$.,])(\d{1,2}(?:\.\d{1,2})?)\s*(?:percent|% cash)/gi)) out.add(`${+m[1]}%`);
  return out;
}

const pageOf = (u) => normUrl(u.split('#')[0]), cardsOnPage = {};
for (const k of catalog) cardsOnPage[pageOf(k.url)] = (cardsOnPage[pageOf(k.url)] || 0) + 1;

const out = {}, seen = new Set();
let checked = 0;
for (const k of catalog) {
  const d = byUrl[normUrl(k.url)], h = health[k.id], snap = path.join(root, 'snapshots', `${k.id}.txt`);
  if (!d || d.closed || !h || h.status !== 'ok' || !fs.existsSync(snap) || seen.has(d.id)) continue;
  seen.add(d.id);
  const text = fs.readFileSync(snap, 'utf8').split('\n').slice(3).join('\n');
  const rawFile = path.join(root, 'sources', 'raw', `${k.id}.html`);
  const all = text + '\n' + (fs.existsSync(rawFile) ? toText(fs.readFileSync(rawFile, 'utf8')) : '');
  const facts = benefitFacts(text);
  const fees = h.fees !== undefined ? h.fees : facts.fees;
  const rates = new Set([...facts.rates, ...pageRates(all)]);
  const amounts = new Set([...facts.amounts, ...[...all.matchAll(/\$(\d{1,3}(?:,\d{3})*(?:\.\d\d)?)(?![\d,])/g)].map((m) => +m[1].replace(/,/g, ''))]);
  const issues = [];
  checked++;

  if (cardsOnPage[pageOf(k.url)] <= 1 && fees.length === 1) {
    if (d.annualFee != null && fees[0] !== d.annualFee) issues.push(`annual fee ${money(d.annualFee)} here; the page states ${money(fees[0])}`);
    else if (d.annualFee == null) issues.push(`no annual fee here; the page states ${money(fees[0])}`);
  }
  for (const e of d.earn || []) { const r = `${+e.rate}${e.unit}`; if (!rates.has(r)) issues.push(`the ${r} earn rate is not on the page`); }
  for (const c of d.credits || []) {
    const nums = [c.perYear, c.each].filter((n) => typeof n === 'number' && n > 0 && n <= 2000);
    if (nums.length && !nums.some((n) => amounts.has(n))) issues.push(`the ${money(nums[0])} credit amount is not on the page`);
  }
  if (issues.length) out[k.id] = issues.slice(0, 10);
}

writeJson('data/checks.json', { about: "Card details that may not match the card's page today, found by tools/verify.js by comparing numbers only (annual fee, earn rates, credit amounts). A mismatch says where to look; it is not proof of an error, since pages leave numbers out or show them as images.", checked: today(), cardsChecked: checked, cards: out });
console.log(`Checked ${checked} cards against their pages: ${Object.keys(out).length} with something to look at.`);
