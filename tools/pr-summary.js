// Usage: node tools/pr-summary.js <new-data-dir> [--run <url>]
const path = require('path');
const { readJson, readGitJson, opt, cardLabel } = require('./lib.js');

const dir = path.resolve(process.argv[2]);
const runUrl = opt(process.argv.slice(2), '--run', '');
const readNew = (f, fallback) => readJson(path.join(dir, f), fallback);

const cat = readNew('data/catalog.json', { cards: [] }), baseCat = readGitJson('HEAD', 'data/catalog.json', { cards: [] });
const health = readNew('data/health.json', { cards: {} });
const changes = readNew('data/changes.json', { changes: [] }).changes, baseChanges = readGitJson('HEAD', 'data/changes.json', { changes: [] }).changes;
const byId = Object.fromEntries(cat.cards.map((c) => [c.id, c]));
// Backticks prevent untrusted card names from rendering as links or markup.
const label = (id) => '`' + (byId[id] ? cardLabel(byId[id].issuer, byId[id].name) : id) + '`';
const baseIds = new Set(baseCat.cards.map((c) => c.id));
const baseListed = new Set(baseCat.cards.filter((c) => c.status === 'listed').map((c) => c.id));

const added = cat.cards.filter((c) => !baseIds.has(c.id));
const dropped = cat.cards.filter((c) => baseListed.has(c.id) && c.status !== 'listed');
const fresh = changes.slice(baseChanges.length);
const failing = Object.entries(health.cards).filter(([, h]) => h.status !== 'ok');
const r = health.run || {};
const candData = readNew('data/candidates.json', {}), cand = candData.cards || [];
const candNew = cand.filter((c) => c.firstSeen === candData.checked), candNewSet = new Set(candNew);
const checkData = readNew('data/checks.json', {}), checks = Object.entries(checkData.cards || {});

const section = (heading, items, fmt, intro) => [heading, ...(intro ? [intro] : []), ...(items.length ? items.map(fmt) : ['None.']), ''];
const out = [
  `Weekly check of every card's official page${r.date ? ` on ${r.date.slice(0, 10)}` : ''}. All files passed \`tools/validate.js\` (fixed shapes, ordinary text, links only to sites already in the catalog). Merging publishes them.`, '',
  `**Pages:** ${r.ok ?? '?'} of ${r.pages ?? '?'} read; ${r.blocked ?? 0} blocked, ${r.gone ?? 0} gone, ${r.degraded ?? 0} degraded, ${r.error ?? 0} errors.`, '',
  ...section(`### Benefit changes spotted (${fresh.length})`, fresh, (c) => `- ${label(c.id)}: \`${c.what}\`${c.archive ? ` ([archived copy](${c.archive}))` : ''}`),
  ...section(`### New cards on the banks' lists (${added.length})`, added, (c) => `- ${label(c.id)}: \`${c.url}\``),
  ...section(`### No longer listed (${dropped.length})`, dropped, (c) => `- ${label(c.id)}`),
  ...section(`### Details to re-check (${checks.length}${checkData.cardsChecked ? ` of ${checkData.cardsChecked} cards checked` : ''})`, checks.slice(0, 40), ([id, v]) => `- ${label(id)}: \`${v.join('; ')}\``, 'Card details whose numbers are not on the page today (tools/verify.js). Not proof of an error: look at the page and fix `data/cards.json` if needed.'),
  ...section(`### Possible new cards in the issuers' sitemaps (${cand.length}, ${candNew.length} new this week)`, [...candNew, ...cand.filter((c) => !candNewSet.has(c))].slice(0, 40), (c) => `- ${c.issuer}: \`${c.url}\`${candNewSet.has(c) ? ' (new)' : ''}`, 'Pages not in the catalog yet (tools/sitemaps.js). Merging does not add them; to add a real card, put it in `tools/singles.json` or fix its issuer\'s pattern in `tools/discover.js`.'),
  ...section(`### Pages not loading (${failing.length})`, failing, ([id, h]) => `- ${label(id)}: ${h.status}${h.failStreak > 1 ? `, ${h.failStreak} checks in a row` : ''}`),
  "To review: open the archived copy of each change and each new card's address (shown as text) and check they look right. New cards and changes are the parts that alter what the site says.",
  runUrl ? `\n_Made by the weekly job: ${runUrl}_` : '',
];
process.stdout.write(out.join('\n') + '\n');
