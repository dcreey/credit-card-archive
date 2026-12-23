// Fetches the official page of every card the catalog lists, checks that it worked, and keeps the benefit text.
// Usage: node tools/fetch-all.js [--only id,id] [--limit N] [--reads N]
//
// For each card:
//   - a plain request first; headless Chrome if that fails or the card needed Chrome last time
//   - classify the result (tools/lib.js): ok, blocked, gone, degraded or error
//   - if ok: write snapshots/<id>.txt (benefit sentences only) and note whether it changed
//   - if not ok: keep the last good snapshot, count the failure streak
//   - compare the numbers in the benefit text (fees, earn rates, credit amounts) with the last read: when they
//     are new and the old numbers are gone, log a benefit change in data/changes.json (see observe/settle below)
// Writes data/health.json (shown on the site), data/changes.json and sources/report.md (the alert text).
const fs = require('fs');
const path = require('path');
const { fetchPlain, fetchChrome, classify, hash, benefitFacts, factChanges } = require('./lib.js');

const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
const limit = args.includes('--limit') ? +args[args.indexOf('--limit') + 1] : Infinity;
// How many times to read each page this run. The page's status comes from the first read; the later reads only
// add to what's known about its numbers, so a page served in several versions is learned, and a change is
// confirmed in the same run (the weekly job uses 4).
const reads = args.includes('--reads') ? +args[args.indexOf('--reads') + 1] : 1;
const now = new Date().toISOString();
const today = now.slice(0, 10);
const FROM = process.env.FETCH_FROM || (process.env.GITHUB_ACTIONS ? 'GitHub Actions (data-center address)' : 'a home internet connection');

const catalog = JSON.parse(fs.readFileSync(path.join(root, 'data', 'catalog.json'), 'utf8')).cards;
const healthFile = path.join(root, 'data', 'health.json');
const prev = fs.existsSync(healthFile) ? JSON.parse(fs.readFileSync(healthFile, 'utf8')) : { cards: {} };
const details = JSON.parse(fs.readFileSync(path.join(root, 'data', 'cards.json'), 'utf8')).cards;
// Benefit changes spotted by the weekly read, newest last. Each is later read into data/benefits-history.json.
const changesFile = path.join(root, 'data', 'changes.json');
const changes = fs.existsSync(changesFile) ? JSON.parse(fs.readFileSync(changesFile, 'utf8')) : { changes: [] };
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

// The numbers in a page's benefit text (fees, earn rates, credit amounts), compared with what earlier runs saw.
// Some sites serve two or more versions of a page at random (Chase: one about a third shorter), so each card keeps
// the versions of its numbers it has seen (factVariants), and a run may read each page several times (--reads).
// A change is logged only when new numbers show up on at least two reads AND none of the run's reads showed a
// version seen before: a page that changed no longer shows its old numbers, while a page with versions still
// shows the old ones on some reads, and the new numbers are then kept as one more version. With one read a run,
// new numbers seen once wait for the next run (factsNew). The first READS_TO_LEARN reads only learn versions.
// A version not seen for 120 days is forgotten. Fees come from the whole page; a read with no fee, or several
// (other cards on the page), keeps the last fee.
const READS_TO_LEARN = 4;
const seenThisRun = {}; // card id -> { knownSeen, fresh: { key: { facts, n } } }
function observe(card, best, h) {
  const run = (seenThisRun[card.id] ||= { knownSeen: false, fresh: {} });
  const lastV = (h.factVariants || []).slice().sort((a, b) => (a.last < b.last ? 1 : -1))[0];
  const fees = best.fees && best.fees.length === 1 ? best.fees : lastV ? lastV.facts.fees : [];
  const facts = { ...benefitFacts(best.benefits), fees };
  const key = JSON.stringify(facts);
  // A page read a different way than before (plain request vs Chrome) gives different text: start learning again.
  if (!h.factVariants || h.factsMethod !== best.method) Object.assign(h, { factVariants: [], factsReads: 0, factsMethod: best.method }), delete h.factsNew, run.fresh = {};
  h.factsReads = (h.factsReads || 0) + 1;
  const known = h.factVariants.find((v) => JSON.stringify(v.facts) === key);
  if (known) { known.last = today; run.knownSeen = true; }
  else if (h.factsReads <= READS_TO_LEARN) h.factVariants.push({ facts, first: today, last: today });
  else (run.fresh[key] ||= { facts, n: 0 }).n++;
}
// After all of a run's reads: decide what the new numbers were. Returns the change in words, 'pending', or ''.
function settle(card, h) {
  const run = seenThisRun[card.id];
  if (!run || !h.factVariants) return '';
  h.factVariants = h.factVariants.filter((v) => Date.parse(today) - Date.parse(v.last) < 120 * 864e5);
  const fresh = Object.values(run.fresh);
  const prevNew = h.factsNew;
  delete h.factsNew;
  if (!fresh.length) return '';
  const add = (f, first) => h.factVariants.push({ facts: f.facts, first, last: today });
  if (run.knownSeen) { fresh.forEach((f) => add(f, today)); return ''; } // one more version of the page
  // Only new numbers this run: the most frequent counts if read twice now, or once now and once last run.
  const top = fresh.sort((a, b) => b.n - a.n)[0];
  const again = prevNew && JSON.stringify(prevNew.facts) === JSON.stringify(top.facts);
  if (top.n < 2 && !again) { h.factsNew = { seen: today, facts: top.facts }; return 'pending'; }
  const lastV = h.factVariants.slice().sort((a, b) => (a.last < b.last ? 1 : -1))[0];
  const moved = lastV ? factChanges(lastV.facts, top.facts) : '';
  if (moved) changes.changes.push({ id: card.id, seen: again ? prevNew.seen : today, confirmed: today, what: moved, before: lastV.facts, after: top.facts, url: card.url, read: false });
  fresh.forEach((f) => add(f, again && f === top ? prevNew.seen : today));
  h.factVariants = h.factVariants.slice(-6);
  return moved;
}

(async () => {
  const health = { cards: { ...prev.cards } };
  const events = { failing: [], recovered: [], changed: [], first: [], still: [], benefits: [] };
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
          fs.mkdirSync(path.join(root, 'snapshots'), { recursive: true }); // not in the repository, so absent on a fresh checkout
          fs.writeFileSync(path.join(root, 'snapshots', `${card.id}.txt`), `${card.name}\n${card.url}\n\n${best.benefits}\n`);
          Object.assign(h, { lastOk: now, failStreak: 0, since: before.status === 'ok' ? before.since : today, textHash, changed: before.textHash && before.textHash !== textHash ? today : (before.changed || today), chars: best.benefits.length, fees: best.fees });
          for (const k of ['factVariants', 'factsMethod', 'factsReads', 'factsNew']) if (before[k] !== undefined) h[k] = JSON.parse(JSON.stringify(before[k]));
          observe(card, best, h);
          if (!before.textHash) events.first.push(card);
          else if (before.textHash !== textHash) events.changed.push(card);
          if (before.status && before.status !== 'ok') events.recovered.push(card);
        } else {
          for (const k of ['factVariants', 'factsMethod', 'factsReads', 'factsNew']) if (before[k] !== undefined) h[k] = before[k];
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

  // Later reads of the pages that loaded: only the numbers are compared.
  for (let pass = 2; pass <= reads; pass++) {
    const again = [...pages.entries()].filter(([, cards]) => cards.every((c) => health.cards[c.id] && health.cards[c.id].checked === now && health.cards[c.id].status === 'ok'));
    console.log(`\nRead ${pass} of ${reads}: ${again.length} pages`);
    const left = [...again];
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (left.length) {
        const [url, cards] = left.shift();
        const best = await fetchCard(url, cards[0]);
        if (best.status !== 'ok') continue;
        for (const card of cards) observe(card, best, health.cards[card.id]);
      }
    }));
  }
  for (const id of Object.keys(seenThisRun)) {
    const k = todo.find((c) => c.id === id);
    const moved = settle(k, health.cards[id]);
    if (moved && moved !== 'pending') console.log(`changed ${id}: ${moved}`);
  }
  // Pages whose wording changed: those with new numbers are listed under Benefits changed instead.
  events.changed = events.changed.filter((c) => !changes.changes.some((x) => x.id === c.id && x.confirmed === today));
  events.benefits = changes.changes.filter((c) => c.confirmed === today && todo.some((k) => k.id === c.id)).map((c) => ({ card: todo.find((k) => k.id === c.id), what: c.what }));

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
  health.about = "One entry per card the issuer lists. status: ok (the card's page loaded with its terms), blocked (the site refused the request), gone (the page no longer exists), degraded (a page loaded without the card or its terms), error (timeout or other failure). lastOk is the last time the page was read; textHash identifies the benefit text, and changed is the date it last changed. fees lists the annual fees the page states in dollars (more than one when the page also shows other cards or a fee after the first year). detailsStale means the page changed after the card's details were read. factVariants: the versions of the numbers in the benefit text (annual fees, earn rates, credit amounts) seen recently, since some sites serve more than one version of a page; factsReads: reads so far (the first 4 only learn the versions); factsNew: new numbers seen on only one read, waiting for the next run to confirm them.";
  changes.about = "Benefit changes spotted by the weekly read of each card's official page (4 reads a run): new numbers in its benefit text (annual fees, earn rates like 3x or 2%, credit amounts) appeared on at least two reads and the old numbers on none. seen: the first day the new numbers appeared; confirmed: the day the change was logged. what: the difference in words. Changes without numbers (a lounge or status perk) are not caught here; the Internet Archive history catches those later. read: whether it has been read into data/benefits-history.json. archive: an Internet Archive copy of the page saved when the change was spotted.";
  changes.updated = today;
  fs.writeFileSync(changesFile, JSON.stringify(changes, null, 1) + '\n');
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
    events.benefits.length ? `\n### Benefits changed (${events.benefits.length})\nNew numbers appeared on these pages and were still there on the next read. Logged in data/changes.json; read them into the benefits history (docs/benefit-history.md).\n${events.benefits.map((e) => `- ${e.card.name.startsWith(e.card.issuer) ? '' : e.card.issuer + ' '}${e.card.name}: ${e.what} (${e.card.url})`).join('\n')}` : '',
    events.changed.length ? `\n${events.changed.length} pages changed their wording without changing any numbers.` : '',
    events.recovered.length ? `\n### Working again (${events.recovered.length})\n${events.recovered.map((c) => `- ${c.issuer} ${c.name}`).join('\n')}` : '',
    events.still.length ? `\n### Still failing (${events.still.length})\n${events.still.map((c) => line(c) + `, ${health.cards[c.id].failStreak} runs in a row`).join('\n')}` : '',
    events.first.length ? `\n${events.first.length} pages were read for the first time.` : '',
  ].filter(Boolean).join('\n');
  fs.writeFileSync(path.join(root, 'sources', 'report.md'), md + '\n');
  fs.writeFileSync(path.join(root, 'sources', 'report.json'), JSON.stringify({ failRate, failing: events.failing.length, changed: events.changed.length, benefits: events.benefits.length, recovered: events.recovered.length }) + '\n');
  console.log('\n' + md);
})();
