// Fetches the official page of every card the catalog lists, checks that it worked, and keeps the benefit text.
// Usage: node tools/fetch-all.js [--only id,id] [--limit N]
//
// For each card:
//   - a plain request first; headless Chrome if that fails or the card needed Chrome last time
//   - classify the result (tools/lib.js): ok, blocked, gone, degraded or error
//   - if ok: write snapshots/<id>.txt (benefit sentences only) and note whether it changed
//   - if not ok: keep the last good snapshot, count the failure streak
// Writes data/health.json (shown on the site) and sources/report.md (the alert text).
const fs = require('fs');
const path = require('path');
const { fetchPlain, fetchChrome, classify, hash } = require('./lib.js');

const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
const limit = args.includes('--limit') ? +args[args.indexOf('--limit') + 1] : Infinity;
const now = new Date().toISOString();
const today = now.slice(0, 10);
const FROM = process.env.FETCH_FROM || (process.env.GITHUB_ACTIONS ? 'GitHub Actions (data-center address)' : 'a home internet connection');

const catalog = JSON.parse(fs.readFileSync(path.join(root, 'data', 'catalog.json'), 'utf8')).cards;
const healthFile = path.join(root, 'data', 'health.json');
const prev = fs.existsSync(healthFile) ? JSON.parse(fs.readFileSync(healthFile, 'utf8')) : { cards: {} };
const details = JSON.parse(fs.readFileSync(path.join(root, 'data', 'cards.json'), 'utf8')).cards;
const detailsByUrl = Object.fromEntries(details.map((c) => [c.url.replace(/\/$/, ''), c]));

// Cards the issuer lists now. Several cards can share one page (Bilt): fetch each page once.
let todo = catalog.filter((c) => c.status === 'listed' && !c.program);
if (only) todo = todo.filter((c) => only.includes(c.id));
todo = todo.slice(0, limit);
const pages = new Map();
for (const c of todo) {
  const u = c.url.split('#')[0];
  if (!pages.has(u)) pages.set(u, []);
  pages.get(u).push(c);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lastByHost = {};
async function politely(url, fn) {
  // At most one request per site every 2 seconds.
  const host = new URL(url).host;
  while (lastByHost[host] && Date.now() - lastByHost[host] < 2000) await sleep(250);
  lastByHost[host] = Date.now();
  return fn();
}

async function fetchCard(url, card) {
  const before = prev.cards[card.id] || {};
  const tries = [];
  // Go straight to Chrome when the plain request didn't work last time.
  const order = before.method === 'chrome' ? ['chrome'] : ['plain', 'chrome'];
  for (const m of order) {
    const r = await politely(url, () => (m === 'plain' ? fetchPlain(url) : fetchChrome(url)));
    const c = classify(r, card);
    tries.push({ ...r, ...c });
    // A short plain page may be missing what its scripts fill in (Citi leaves the numbers blank): try Chrome too.
    if (c.status === 'ok' && (m === 'chrome' || c.benefits.length >= 1500)) break;
    if (m === 'plain' && c.status === 'gone' && r.http === 404) break; // a real 404 won't render differently
  }
  if (before.method === 'chrome' && tries[0].status !== 'ok') {
    // Chrome failed where it worked before: see whether a plain request works now.
    const r = await politely(url, () => fetchPlain(url));
    tries.push({ ...r, ...classify(r, card) });
  }
  const rank = { ok: 0, degraded: 1, blocked: 2, gone: 3, error: 4 };
  return tries.sort((a, b) => rank[a.status] - rank[b.status] || b.benefits.length - a.benefits.length)[0];
}

(async () => {
  const health = { cards: { ...prev.cards } };
  const events = { failing: [], recovered: [], changed: [], first: [], still: [] };
  // Interleave sites so the six workers aren't all waiting on the same issuer.
  const byHost = {};
  for (const e of pages.entries()) (byHost[new URL(e[0]).host] ||= []).push(e);
  const queue = [];
  for (let i = 0; queue.length < pages.size; i++) for (const list of Object.values(byHost)) if (list[i]) queue.push(list[i]);
  let done = 0;
  async function worker() {
    while (queue.length) {
      const [url, cards] = queue.shift();
      const best = await fetchCard(url, cards[0]);
      fs.mkdirSync(path.join(root, 'sources', 'raw'), { recursive: true });
      fs.writeFileSync(path.join(root, 'sources', 'raw', `${cards[0].id}.html`), best.html || '');
      for (const card of cards) {
        const before = prev.cards[card.id] || {};
        const h = { url: card.url, checked: now, status: best.status, method: best.method, http: best.http ?? null, note: best.note || '' };
        const d = detailsByUrl[card.url.replace(/\/$/, '')];
        if (best.status === 'ok') {
          const textHash = hash(best.benefits);
          fs.writeFileSync(path.join(root, 'snapshots', `${card.id}.txt`), `${card.name}\n${card.url}\n\n${best.benefits}\n`);
          Object.assign(h, { lastOk: now, failStreak: 0, since: before.status === 'ok' ? before.since : today, textHash, changed: before.textHash && before.textHash !== textHash ? today : (before.changed || today), chars: best.benefits.length, fees: best.fees });
          if (!before.textHash) events.first.push(card);
          else if (before.textHash !== textHash) events.changed.push(card);
          if (before.status && before.status !== 'ok') events.recovered.push(card);
        } else {
          Object.assign(h, { lastOk: before.lastOk || null, failStreak: (before.failStreak || 0) + 1, since: before.status === best.status ? before.since : today, textHash: before.textHash || null, changed: before.changed || null, chars: before.chars || 0 });
          (before.status === 'ok' || !before.status ? events.failing : events.still).push(card);
        }
        // Details were read from a page with this hash; if the page has changed since, they need re-reading.
        if (d) h.detailsStale = Boolean(d.sourceHash && h.textHash && d.sourceHash !== h.textHash);
        health.cards[card.id] = h;
      }
      done++;
      const tag = best.status === 'ok' ? 'ok' : best.status.toUpperCase();
      console.log(`[${done}/${pages.size}] ${tag.padEnd(8)} ${best.method.padEnd(6)} ${cards[0].id}${best.note ? '  ' + best.note : ''}`);
    }
  }
  // Six at a time; politely() keeps it to one request per site at once.
  await Promise.all(Array.from({ length: 6 }, worker));

  // Cards no longer listed by the issuer drop out of the health file.
  const listed = new Set(catalog.filter((c) => c.status === 'listed').map((c) => c.id));
  for (const id of Object.keys(health.cards)) if (!listed.has(id)) delete health.cards[id];

  const all = Object.values(health.cards);
  const count = (s) => all.filter((h) => h.status === s).length;
  health.run = {
    date: now, from: FROM,
    pages: all.length, ok: count('ok'), blocked: count('blocked'), gone: count('gone'), degraded: count('degraded'), error: count('error'),
    plain: all.filter((h) => h.status === 'ok' && h.method === 'plain').length,
    chrome: all.filter((h) => h.status === 'ok' && h.method === 'chrome').length,
    stale: all.filter((h) => h.detailsStale).length,
  };
  health.about = "One entry per card the issuer lists. status: ok (the card's page loaded with its terms), blocked (the site refused the request), gone (the page no longer exists), degraded (a page loaded without the card or its terms), error (timeout or other failure). lastOk is the last time the page was read; textHash identifies the benefit text, and changed is the date it last changed. fees lists the annual fees the page states in dollars (more than one when the page also shows other cards or a fee after the first year). detailsStale means the page changed after the card's details were read.";
  if (!only) fs.writeFileSync(healthFile, JSON.stringify(health, null, 1) + '\n');
  else {
    // A partial run updates only the cards it fetched.
    const merged = { ...prev, cards: { ...prev.cards, ...Object.fromEntries(todo.map((c) => [c.id, health.cards[c.id]])) } };
    fs.writeFileSync(healthFile, JSON.stringify(merged, null, 1) + '\n');
  }

  // The alert text: what needs a person's attention.
  const line = (c) => `- ${c.issuer} ${c.name} — ${health.cards[c.id].status}${health.cards[c.id].note ? ': ' + health.cards[c.id].note : ''} (${c.url})`;
  const failRate = (all.length - health.run.ok) / Math.max(all.length, 1);
  const r = health.run;
  const md = [
    `Run on ${today} from ${FROM}: ${r.ok} of ${r.pages} card pages read (${r.plain} plain, ${r.chrome} with headless Chrome); ${r.blocked} blocked, ${r.gone} gone, ${r.degraded} degraded, ${r.error} errors.`,
    failRate > 0.2 ? `\n**More than 20% of pages failed. The site may be blocking this runner, rather than the pages changing.**` : '',
    events.failing.length ? `\n### Newly failing (${events.failing.length})\n${events.failing.map(line).join('\n')}` : '',
    events.changed.length ? `\n### Benefit text changed (${events.changed.length}): details need checking\n${events.changed.map((c) => `- ${c.issuer} ${c.name}: snapshots/${c.id}.txt`).join('\n')}` : '',
    events.recovered.length ? `\n### Working again (${events.recovered.length})\n${events.recovered.map((c) => `- ${c.issuer} ${c.name}`).join('\n')}` : '',
    events.still.length ? `\n### Still failing (${events.still.length})\n${events.still.map((c) => line(c) + `, ${health.cards[c.id].failStreak} runs in a row`).join('\n')}` : '',
    events.first.length ? `\n${events.first.length} pages were read for the first time.` : '',
  ].filter(Boolean).join('\n');
  fs.writeFileSync(path.join(root, 'sources', 'report.md'), md + '\n');
  fs.writeFileSync(path.join(root, 'sources', 'report.json'), JSON.stringify({ failRate, failing: events.failing.length, changed: events.changed.length, recovered: events.recovered.length }) + '\n');
  console.log('\n' + md);
})();
