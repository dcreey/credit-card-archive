// Writes the weekly pull request's description from the data that passed tools/validate.js, compared with what
// is published (main). It uses only validated fields, never the reading job's own report, so the description
// can't carry anything the data checks would have refused.
// Usage: node tools/pr-summary.js <folder with the new data> [--run <url of the job run>]
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const dir = path.resolve(process.argv[2]);
const runUrl = process.argv.includes('--run') ? process.argv[process.argv.indexOf('--run') + 1] : '';
const readNew = (f) => (fs.existsSync(path.join(dir, f)) ? JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) : null);
const readBase = (f) => { try { return JSON.parse(execFileSync('git', ['show', `HEAD:${f}`], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 })); } catch { return null; } };

const cat = readNew('data/catalog.json') || { cards: [] };
const baseCat = readBase('data/catalog.json') || { cards: [] };
const health = readNew('data/health.json') || { cards: {} };
const changes = (readNew('data/changes.json') || { changes: [] }).changes;
const baseChanges = (readBase('data/changes.json') || { changes: [] }).changes;
const byId = Object.fromEntries(cat.cards.map((c) => [c.id, c]));
const label = (id) => { const k = byId[id]; return "`" + (k ? (k.name.startsWith(k.issuer) ? k.name : `${k.issuer} ${k.name}`) : id) + "`"; }; // as code, so nothing in it can render as a link or markup
const baseIds = new Set(baseCat.cards.map((c) => c.id));
const baseListed = new Set(baseCat.cards.filter((c) => c.status === 'listed').map((c) => c.id));

const added = cat.cards.filter((c) => !baseIds.has(c.id));
const dropped = cat.cards.filter((c) => baseListed.has(c.id) && c.status !== 'listed');
const fresh = changes.slice(baseChanges.length);
const failing = Object.entries(health.cards).filter(([, h]) => h.status !== 'ok');
const r = health.run || {};
// Leads for a person, not changes to the site: card pages in the issuers' sitemaps, and details that don't match.
const cand = (readNew('data/candidates.json') || { cards: [] }).cards;
const candNew = cand.filter((c) => c.firstSeen === (readNew('data/candidates.json') || {}).checked);
const checks = Object.entries((readNew('data/checks.json') || { cards: {} }).cards);
const cardsChecked = (readNew('data/checks.json') || {}).cardsChecked;

const out = [
  `Weekly check of every card's official page${r.date ? ` on ${r.date.slice(0, 10)}` : ''}. All files passed \`tools/validate.js\` (fixed shapes, ordinary text, links only to sites already in the catalog). Merging publishes them.`,
  '',
  `**Pages:** ${r.ok ?? '?'} of ${r.pages ?? '?'} read; ${r.blocked ?? 0} blocked, ${r.gone ?? 0} gone, ${r.degraded ?? 0} degraded, ${r.error ?? 0} errors.`,
  '',
  `### Benefit changes spotted (${fresh.length})`,
  ...(fresh.length ? fresh.map((c) => `- ${label(c.id)}: \`${c.what}\`${c.archive ? ` ([archived copy](${c.archive}))` : ''}`) : ['None.']),
  '',
  `### New cards on the banks' lists (${added.length})`,
  ...(added.length ? added.map((c) => `- ${label(c.id)}: \`${c.url}\``) : ['None.']),
  '',
  `### No longer listed (${dropped.length})`,
  ...(dropped.length ? dropped.map((c) => `- ${label(c.id)}`) : ['None.']),
  '',
  `### Details to re-check (${checks.length}${cardsChecked ? ` of ${cardsChecked} cards checked` : ''})`,
  'Card details whose numbers are not on the page today (tools/verify.js). Not proof of an error: look at the page and fix `data/cards.json` if needed.',
  ...(checks.length ? checks.slice(0, 40).map(([id, v]) => `- ${label(id)}: \`${v.join('; ')}\``) : ['None.']),
  '',
  `### Possible new cards in the issuers' sitemaps (${cand.length}, ${candNew.length} new this week)`,
  'Pages not in the catalog yet (tools/sitemaps.js). Merging does not add them; to add a real card, put it in `tools/singles.json` or fix its issuer\'s pattern in `tools/discover.js`.',
  ...(cand.length ? [...candNew, ...cand.filter((c) => !candNew.includes(c))].slice(0, 40).map((c) => `- ${c.issuer}: \`${c.url}\`${candNew.includes(c) ? ' (new)' : ''}`) : ['None.']),
  '',
  `### Pages not loading (${failing.length})`,
  ...(failing.length ? failing.map(([id, h]) => `- ${label(id)}: ${h.status}${h.failStreak > 1 ? `, ${h.failStreak} checks in a row` : ''}`) : ['None.']),
  '',
  'To review: open the archived copy of each change and each new card\'s address (shown as text) and check they look right. New cards and changes are the parts that alter what the site says.',
  runUrl ? `\n_Made by the weekly job: ${runUrl}_` : '',
];
process.stdout.write(out.join('\n') + '\n');
