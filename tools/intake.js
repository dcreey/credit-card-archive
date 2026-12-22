// Handles the "Add a card" issue form (.github/ISSUE_TEMPLATE/new-card.yml), run by .github/workflows/intake.yml.
// Usage: node tools/intake.js check <event.json>   check the suggested page and write the reply to sources/intake-reply.md
//        node tools/intake.js add <event.json>     add the card to tools/singles.json (after a maintainer labels it "add card")
//
// The issue text comes from anyone, so it is only read as data: the card's name, issuer and page address are taken
// from the form's fields, the address must be a public https page, and nothing from the issue is run. The reply
// quotes no page text, only what the check found (loads or not, the card's name on it, the fee and earn rates).
const fs = require('fs');
const path = require('path');
const { fetchPlain, classify, benefitFacts } = require('./lib.js');

const root = path.join(__dirname, '..');
const [cmd, eventFile] = process.argv.slice(2);
const issue = JSON.parse(fs.readFileSync(eventFile, 'utf8')).issue;
const out = path.join(root, 'sources', 'intake-reply.md');
fs.mkdirSync(path.dirname(out), { recursive: true });

// An issue form's body: "### <label>\n\n<answer>" for each field.
function fields(body) {
  const f = {};
  for (const part of (body || '').split(/^### /m).slice(1)) {
    const [label, ...rest] = part.split('\n');
    const v = rest.join('\n').trim();
    f[label.trim().toLowerCase()] = v === '_No response_' ? '' : v;
  }
  return f;
}
const f = fields(issue.body);
// Plain text only: no @mentions, links or markup end up in the bot's reply or in tools/singles.json.
const clean = (v, n) => v.replace(/[\r\n]+/g, ' ').replace(/[@<>[\]()`*_#|\\]/g, '').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').slice(0, n).trim();
const name = clean(f['card name'] || '', 120);
const issuer = clean(f['issuer'] || '', 80);
const rawUrl = (f["the card's official page"] || '').trim().split(/\s/)[0];
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'data', 'catalog.json'), 'utf8')).cards;

// A public https page: no addresses on this machine or a private network.
function checkUrl(u) {
  let x;
  try { x = new URL(u); } catch { return 'is not a web address'; }
  if (x.protocol !== 'https:') return 'is not an https address';
  if (/^(localhost|.*\.local|.*\.internal|\d+\.\d+\.\d+\.\d+|\[.*\])$/i.test(x.hostname)) return 'is not a public web address';
  return '';
}
const norm = (u) => u.replace(/[?#].*$/, '').replace(/\/$/, '').toLowerCase();

(async () => {
  if (cmd === 'check') {
    const lines = [];
    const bad = !name ? 'The form has no card name.' : !rawUrl ? "The form has no address for the card's page." : checkUrl(rawUrl) ? `The address ${checkUrl(rawUrl)}.` : '';
    if (bad) {
      fs.writeFileSync(out, `Thanks! ${bad} Please edit the issue to fix it, and the check runs again.\n`);
      fs.writeFileSync(path.join(root, 'sources', 'intake-label'), 'needs info');
      return;
    }
    const known = catalog.find((c) => norm(c.url) === norm(rawUrl));
    if (known) {
      fs.writeFileSync(out, `Thanks! This page is already in the wallet as **${known.name.startsWith(known.issuer) ? "" : known.issuer + " "}${known.name}** (${known.status}). If its details are wrong, please use the "Fix a card's details" form instead.\n`);
      fs.writeFileSync(path.join(root, 'sources', 'intake-label'), 'already listed');
      return;
    }
    const card = { name, url: rawUrl };
    const r = await fetchPlain(rawUrl);
    let c = classify(r, card);
    // A plain download only: the page's scripts never run here, since anyone can suggest any page.
    const facts = benefitFacts(c.benefits);
    const label = issuer && !name.toLowerCase().startsWith(issuer.toLowerCase()) ? `${issuer} ${name}` : name;
    lines.push(`Thanks for suggesting **${label}**. Here's what an automatic check of \`${rawUrl.replace(/`/g, '')}\` found (the address is shown as text, not a link):`, '');
    lines.push(`- Page: ${c.status === 'ok' ? 'loads, with the card\'s terms' : `${c.status}${c.note ? ` (${c.note.replace(/https?:\/\/\S+/g, 'another address')})` : ''}`}`);
    lines.push(`- Card's name on the page: ${c.named ? 'yes' : 'no'}`);
    lines.push(`- Annual fee stated: ${c.fees.length ? c.fees.map((x) => '$' + x).join(', ') : 'none found'}`);
    lines.push(`- Earn rates found: ${facts.rates.length ? facts.rates.join(', ') : 'none'}`);
    lines.push('');
    lines.push(c.status === 'ok'
      ? 'It looks readable. A maintainer will confirm it\'s an official page for a card open to new applicants, then label this issue "add card" to add it. Its details are read after that.'
      : "The page couldn't be read automatically, which happens when a site blocks automated visits or builds its page with scripts. A maintainer will take a look.");
    fs.writeFileSync(out, lines.join('\n') + '\n');
    fs.writeFileSync(path.join(root, 'sources', 'intake-label'), c.status === 'ok' ? 'checked' : 'needs a look');
  } else if (cmd === 'add') {
    if (!name || !rawUrl || checkUrl(rawUrl)) throw new Error('The issue form is missing the card name or a valid https address.');
    const file = path.join(__dirname, 'singles.json');
    const singles = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (singles.cards.some((c) => norm(c.url) === norm(rawUrl)) || catalog.some((c) => norm(c.url) === norm(rawUrl))) {
      fs.writeFileSync(out, 'This page is already in the list, so nothing was added.\n');
      return;
    }
    singles.cards.push({ issuer: issuer || new URL(rawUrl).hostname.replace(/^www\./, ''), name, url: rawUrl, addedFrom: `issue #${issue.number}` });
    fs.writeFileSync(file, JSON.stringify(singles, null, 2) + '\n');
    fs.writeFileSync(out, `Added **${name}** to \`tools/singles.json\`. The next weekly run reads its page, and its details are read after that.\n`);
  } else {
    console.log('Usage: node tools/intake.js check|add <event.json>');
    process.exit(1);
  }
})();
