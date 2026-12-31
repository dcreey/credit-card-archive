// Usage: node tools/intake.js check|add <event.json>
const fs = require('fs');
const path = require('path');
const { root, readJson, writeJson, fetchPlain, classify, benefitFacts, cardLabel } = require('./lib.js');

const [cmd, eventFile] = process.argv.slice(2);
const issue = JSON.parse(fs.readFileSync(eventFile, 'utf8')).issue;
const outDir = path.join(root, 'sources');
fs.mkdirSync(outDir, { recursive: true });
const reply = (text, label) => {
  fs.writeFileSync(path.join(outDir, 'intake-reply.md'), text + '\n');
  if (label) fs.writeFileSync(path.join(outDir, 'intake-label'), label);
};

const fields = Object.fromEntries((issue.body || '').split(/^### /m).slice(1).map((part) => {
  const [label, ...rest] = part.split('\n'), v = rest.join('\n').trim();
  return [label.trim().toLowerCase(), v === '_No response_' ? '' : v];
}));
// Strip mentions, markup and URLs before echoing untrusted issue text.
const clean = (v, n) => v.replace(/[\r\n]+/g, ' ').replace(/[@<>[\]()`*_#|\\]/g, '').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').slice(0, n).trim();
const name = clean(fields['card name'] || '', 120);
const issuer = clean(fields.issuer || '', 80);
const rawUrl = (fields["the card's official page"] || '').trim().split(/\s/)[0];
const catalog = readJson('data/catalog.json').cards;
const norm = (u) => u.replace(/[?#].*$/, '').replace(/\/$/, '').toLowerCase();

function checkUrl(u) {
  let x;
  try { x = new URL(u); } catch { return 'is not a web address'; }
  if (x.protocol !== 'https:') return 'is not an https address';
  if (!x.hostname.includes('.') || /^(.*\.local|.*\.internal|\d+\.\d+\.\d+\.\d+|\[.*\])$/i.test(x.hostname)) return 'is not a public web address';
  return '';
}

(async () => {
  if (cmd === 'check') {
    const urlErr = rawUrl ? checkUrl(rawUrl) : '';
    const bad = !name ? 'The form has no card name.' : !rawUrl ? "The form has no address for the card's page." : urlErr ? `The address ${urlErr}.` : '';
    if (bad) return reply(`Thanks! ${bad} Please edit the issue to fix it, and the check runs again.`, 'needs info');
    const known = catalog.find((c) => norm(c.url) === norm(rawUrl));
    if (known) return reply(`Thanks! This page is already in the wallet as **${cardLabel(known.issuer, known.name)}** (${known.status}). If its details are wrong, please use the "Fix a card's details" form instead.`, 'already listed');
    // Plain fetch only so untrusted pages never run scripts.
    const c = classify(await fetchPlain(rawUrl), { name, url: rawUrl });
    const facts = benefitFacts(c.benefits);
    reply([
      `Thanks for suggesting **${cardLabel(issuer, name)}**. Here's what an automatic check of \`${rawUrl.replace(/`/g, '')}\` found (the address is shown as text, not a link):`, '',
      `- Page: ${c.status === 'ok' ? "loads, with the card's terms" : `${c.status}${c.note ? ` (${c.note.replace(/https?:\/\/\S+/g, 'another address')})` : ''}`}`,
      `- Card's name on the page: ${c.named ? 'yes' : 'no'}`,
      `- Annual fee stated: ${c.fees.length ? c.fees.map((x) => '$' + x).join(', ') : 'none found'}`,
      `- Earn rates found: ${facts.rates.length ? facts.rates.join(', ') : 'none'}`, '',
      c.status === 'ok' ? 'It looks readable. A maintainer will confirm it\'s an official page for a card open to new applicants, then label this issue "add card" to add it. Its details are read after that.'
        : "The page couldn't be read automatically, which happens when a site blocks automated visits or builds its page with scripts. A maintainer will take a look.",
    ].join('\n'), c.status === 'ok' ? 'checked' : 'needs a look');
  } else if (cmd === 'add') {
    if (!name || !rawUrl || checkUrl(rawUrl)) throw new Error('The issue form is missing the card name or a valid https address.');
    const file = path.join(__dirname, 'singles.json'), singles = readJson(file);
    if (singles.cards.some((c) => norm(c.url) === norm(rawUrl)) || catalog.some((c) => norm(c.url) === norm(rawUrl))) return reply('This page is already in the list, so nothing was added.');
    singles.cards.push({ issuer: issuer || new URL(rawUrl).hostname.replace(/^www\./, ''), name, url: rawUrl, addedFrom: `issue #${issue.number}` });
    writeJson(file, singles, 2);
    reply(`Added **${name}** to \`tools/singles.json\`. The next weekly run reads its page, and its details are read after that.`);
  } else {
    console.log('Usage: node tools/intake.js check|add <event.json>');
    process.exit(1);
  }
})();
