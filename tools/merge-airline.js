// Adds the airline card details from tools/airline-data.js to data/cards.json (replacing entries with the same id),
// and adds airline-site cards (Qatar, Avianca, TAP) to tools/singles.json so the catalog lists them.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const data = require('./airline-data.js');
const cardsFile = path.join(root, 'data', 'cards.json');
const db = JSON.parse(fs.readFileSync(cardsFile, 'utf8'));
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'data', 'catalog.json'), 'utf8')).cards;
const singlesFile = path.join(__dirname, 'singles.json');
const singles = JSON.parse(fs.readFileSync(singlesFile, 'utf8'));
const chromeIssuers = /^(bofa|citi|cardless)/;
let added = 0;
for (const a of data) {
  if (a.same) continue;
  const base = a.new || catalog.find((k) => k.id === a.id);
  if (!base) { console.log('not in catalog:', a.id); continue; }
  const gaps = [...(a.gaps || [])];
  const earn = a.earn.filter((x) => !(x.source || '').startsWith('not stated'));
  if (earn.length < a.earn.length) gaps.push('The base earn rate on other purchases was not stated in the fetched text.');
  const card = {
    id: a.id, issuer: base.issuer, name: base.name, url: base.url, airline: a.airline,
    fetch: chromeIssuers.test(a.id) ? 'chrome' : 'plain',
    ...(a.business ? { business: true } : {}),
    annualFee: a.annualFee, ...(a.feeNote ? { feeNote: a.feeNote } : {}),
    earn: earn.map(({ source, ...x }) => x), credits: a.credits, perks: a.perks,
    ...(gaps.length ? { gaps } : {}),
  };
  const i = db.cards.findIndex((x) => x.id === a.id);
  if (i >= 0) db.cards[i] = card; else { db.cards.push(card); added++; }
  if (a.new && !singles.cards.some((s) => s.url === a.new.url)) singles.cards.push({ issuer: a.new.issuer, name: a.new.name, url: a.new.url });
}
db.cards.find((c) => c.id === 'amex-delta-reserve').airline = 'Delta';
fs.writeFileSync(cardsFile, JSON.stringify(db, null, 2) + '\n');
fs.writeFileSync(singlesFile, JSON.stringify(singles, null, 2) + '\n');
console.log(`${added} cards added; cards.json now has ${db.cards.length}`);
