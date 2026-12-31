// Usage: node tools/fetch-all.js [--only id,id] [--limit N] [--reads N]
const fs = require('fs');
const path = require('path');
const { root, sleep, normUrl, readJson, writeJson, fetchPlain, fetchChrome, classify, hash, benefitFacts, factChanges, opt, cardLabel } = require('./lib.js');

const args = process.argv.slice(2);
const only = opt(args, '--only') ? opt(args, '--only').split(',') : null;
const limit = +(opt(args, '--limit') || Infinity);
const reads = +(opt(args, '--reads') || 1);
const now = new Date().toISOString(), today = now.slice(0, 10);
const FROM = process.env.FETCH_FROM || (process.env.GITHUB_ACTIONS ? 'GitHub Actions (data-center address)' : 'a home internet connection');

const catalog = readJson('data/catalog.json').cards;
const prev = readJson('data/health.json', { cards: {} });
const detailsByUrl = Object.fromEntries(readJson('data/cards.json').cards.map((c) => [normUrl(c.url), c]));
const changes = readJson('data/changes.json', { changes: [] });

let todo = catalog.filter((c) => c.status === 'listed' && !c.program);
if (only) todo = todo.filter((c) => only.includes(c.id));
todo = todo.slice(0, limit);
const pages = new Map();
for (const c of todo) { const u = c.url.split('#')[0]; (pages.get(u) || pages.set(u, []).get(u)).push(c); }

const lastByHost = {};
async function politely(url, fn) {
  const host = new URL(url).host;
  while (lastByHost[host] && Date.now() - lastByHost[host] < 2000) await sleep(250);
  lastByHost[host] = Date.now();
  return fn();
}

async function fetchCard(url, card) {
  const before = prev.cards[card.id] || {}, tries = [];
  const order = before.method === 'chrome' ? ['chrome'] : ['plain', 'chrome'];
  for (const m of order) {
    const r = await politely(url, () => (m === 'plain' ? fetchPlain(url) : fetchChrome(url)));
    const c = classify(r, card);
    tries.push({ ...r, ...c });
    // Short plain pages (e.g. Citi) may omit JS-rendered numbers: fall through to Chrome.
    if (c.status === 'ok' && (m === 'chrome' || c.benefits.length >= 1500)) break;
    if (m === 'plain' && c.status === 'gone' && r.http === 404) break;
  }
  if (before.method === 'chrome' && tries[0].status !== 'ok') {
    const r = await politely(url, () => fetchPlain(url));
    tries.push({ ...r, ...classify(r, card) });
  }
  const rank = { ok: 0, degraded: 1, blocked: 2, gone: 3, error: 4 };
  return tries.sort((a, b) => rank[a.status] - rank[b.status] || b.benefits.length - a.benefits.length)[0];
}

// Track A/B page variants in factVariants; log a change only when new numbers appear >=2x and no known variant appears.
const READS_TO_LEARN = 4, FACT_KEYS = ['factVariants', 'factsMethod', 'factsReads', 'factsNew'];
const latestVariant = (vs) => (vs || []).slice().sort((a, b) => b.last.localeCompare(a.last))[0];
const seenThisRun = {};
function observe(card, best, h) {
  const run = (seenThisRun[card.id] ||= { knownSeen: false, fresh: {} });
  const lastV = latestVariant(h.factVariants);
  const fees = best.fees?.length === 1 ? best.fees : lastV ? lastV.facts.fees : [];
  const facts = { ...benefitFacts(best.benefits), fees }, key = JSON.stringify(facts);
  if (!h.factVariants || h.factsMethod !== best.method) {
    Object.assign(h, { factVariants: [], factsReads: 0, factsMethod: best.method });
    delete h.factsNew; run.fresh = {};
  }
  h.factsReads = (h.factsReads || 0) + 1;
  const known = h.factVariants.find((v) => JSON.stringify(v.facts) === key);
  if (known) { known.last = today; run.knownSeen = true; }
  else if (h.factsReads <= READS_TO_LEARN) h.factVariants.push({ facts, first: today, last: today });
  else (run.fresh[key] ||= { facts, n: 0 }).n++;
}

function settle(card, h) {
  const run = seenThisRun[card.id];
  if (!run || !h.factVariants) return '';
  h.factVariants = h.factVariants.filter((v) => Date.parse(today) - Date.parse(v.last) < 120 * 864e5);
  const fresh = Object.values(run.fresh), prevNew = h.factsNew;
  delete h.factsNew;
  if (!fresh.length) return '';
  const add = (f, first) => h.factVariants.push({ facts: f.facts, first, last: today });
  if (run.knownSeen) { fresh.forEach((f) => add(f, today)); return ''; }
  const top = fresh.sort((a, b) => b.n - a.n)[0];
  const again = prevNew && JSON.stringify(prevNew.facts) === JSON.stringify(top.facts);
  if (top.n < 2 && !again) { h.factsNew = { seen: today, facts: top.facts }; return 'pending'; }
  const lastV = latestVariant(h.factVariants);
  const moved = lastV ? factChanges(lastV.facts, top.facts) : '';
  if (moved) changes.changes.push({ id: card.id, seen: again ? prevNew.seen : today, confirmed: today, what: moved, before: lastV.facts, after: top.facts, url: card.url, read: false });
  fresh.forEach((f) => add(f, again && f === top ? prevNew.seen : today));
  h.factVariants = h.factVariants.slice(-6);
  return moved;
}

// Interleave hosts so 6 workers don't serialize on one issuer's rate limit.
function runPool(entries, fn) {
  const byHost = {}, queue = [];
  for (const e of entries) (byHost[new URL(e[0]).host] ||= []).push(e);
  for (let i = 0; queue.length < entries.length; i++) for (const list of Object.values(byHost)) if (list[i]) queue.push(list[i]);
  return Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) await fn(queue.shift()); }));
}

(async () => {
  const health = { cards: { ...prev.cards } };
  const events = { failing: [], recovered: [], changed: [], first: [], still: [], benefits: [] };
  const rawDir = path.join(root, 'sources', 'raw'), snapDir = path.join(root, 'snapshots');
  if (pages.size) { fs.mkdirSync(rawDir, { recursive: true }); fs.mkdirSync(snapDir, { recursive: true }); }
  let done = 0;
  await runPool([...pages.entries()], async ([url, cards]) => {
    const best = await fetchCard(url, cards[0]);
    fs.writeFileSync(path.join(rawDir, `${cards[0].id}.html`), best.html || '');
    for (const card of cards) {
      const before = prev.cards[card.id] || {};
      const h = { url: card.url, checked: now, status: best.status, method: best.method, http: best.http ?? null, note: best.note || '' };
      if (best.status === 'ok') {
        const textHash = hash(best.benefits);
        fs.writeFileSync(path.join(snapDir, `${card.id}.txt`), `${card.name}\n${card.url}\n\n${best.benefits}\n`);
        Object.assign(h, { lastOk: now, failStreak: 0, since: before.status === 'ok' ? before.since : today, textHash, changed: before.textHash && before.textHash !== textHash ? today : (before.changed || today), chars: best.benefits.length, fees: best.fees });
        for (const k of FACT_KEYS) if (before[k] !== undefined) h[k] = JSON.parse(JSON.stringify(before[k]));
        observe(card, best, h);
        if (!before.textHash) events.first.push(card);
        else if (before.textHash !== textHash) events.changed.push(card);
        if (before.status && before.status !== 'ok') events.recovered.push(card);
      } else {
        for (const k of FACT_KEYS) if (before[k] !== undefined) h[k] = before[k];
        Object.assign(h, { lastOk: before.lastOk || null, failStreak: (before.failStreak || 0) + 1, since: before.status === best.status ? before.since : today, textHash: before.textHash || null, changed: before.changed || null, chars: before.chars || 0 });
        (before.status === 'ok' || !before.status ? events.failing : events.still).push(card);
      }
      const d = detailsByUrl[normUrl(card.url)];
      if (d) h.detailsStale = Boolean(d.sourceHash && h.textHash && d.sourceHash !== h.textHash);
      health.cards[card.id] = h;
    }
    console.log(`[${++done}/${pages.size}] ${(best.status === 'ok' ? 'ok' : best.status.toUpperCase()).padEnd(8)} ${best.method.padEnd(6)} ${cards[0].id}${best.note ? '  ' + best.note : ''}`);
  });

  for (let pass = 2; pass <= reads; pass++) {
    const again = [...pages.entries()].filter(([, cards]) => cards.every((c) => health.cards[c.id]?.checked === now && health.cards[c.id].status === 'ok'));
    console.log(`\nRead ${pass} of ${reads}: ${again.length} pages`);
    await runPool(again, async ([url, cards]) => {
      const best = await fetchCard(url, cards[0]);
      if (best.status === 'ok') for (const card of cards) observe(card, best, health.cards[card.id]);
    });
  }
  const todoById = Object.fromEntries(todo.map((c) => [c.id, c]));
  for (const id of Object.keys(seenThisRun)) {
    const moved = settle(todoById[id], health.cards[id]);
    if (moved && moved !== 'pending') console.log(`changed ${id}: ${moved}`);
  }
  events.changed = events.changed.filter((c) => !changes.changes.some((x) => x.id === c.id && x.confirmed === today));
  events.benefits = changes.changes.filter((c) => c.confirmed === today && todoById[c.id]).map((c) => ({ card: todoById[c.id], what: c.what }));

  const listed = new Set(catalog.filter((c) => c.status === 'listed').map((c) => c.id));
  for (const id of Object.keys(health.cards)) if (!listed.has(id)) delete health.cards[id];

  const all = Object.values(health.cards), count = (s) => all.filter((h) => h.status === s).length;
  health.run = {
    date: now, from: FROM, pages: all.length, ok: count('ok'), blocked: count('blocked'), gone: count('gone'), degraded: count('degraded'), error: count('error'),
    plain: all.filter((h) => h.status === 'ok' && h.method === 'plain').length, chrome: all.filter((h) => h.status === 'ok' && h.method === 'chrome').length,
    stale: all.filter((h) => h.detailsStale).length,
  };
  health.about = "One entry per card the issuer lists. status: ok (the card's page loaded with its terms), blocked (the site refused the request), gone (the page no longer exists), degraded (a page loaded without the card or its terms), error (timeout or other failure). lastOk is the last time the page was read; textHash identifies the benefit text, and changed is the date it last changed. fees lists the annual fees the page states in dollars (more than one when the page also shows other cards or a fee after the first year). detailsStale means the page changed after the card's details were read. factVariants: the versions of the numbers in the benefit text (annual fees, earn rates, credit amounts) seen recently, since some sites serve more than one version of a page; factsReads: reads so far (the first 4 only learn the versions); factsNew: new numbers seen on only one read, waiting for the next run to confirm them.";
  changes.about = "Benefit changes spotted by the weekly read of each card's official page (4 reads a run): new numbers in its benefit text (annual fees, earn rates like 3x or 2%, credit amounts) appeared on at least two reads and the old numbers on none. seen: the first day the new numbers appeared; confirmed: the day the change was logged. what: the difference in words. Changes without numbers (a lounge or status perk) are not caught here; the Internet Archive history catches those later. read: whether it has been read into data/benefits-history.json. archive: an Internet Archive copy of the page saved when the change was spotted.";
  changes.updated = today;
  writeJson('data/changes.json', changes);
  writeJson('data/health.json', only ? { ...prev, cards: { ...prev.cards, ...Object.fromEntries(todo.map((c) => [c.id, health.cards[c.id]])) } } : health);

  const line = (c) => `- ${c.issuer} ${c.name} — ${health.cards[c.id].status}${health.cards[c.id].note ? ': ' + health.cards[c.id].note : ''} (${c.url})`;
  const failRate = (all.length - health.run.ok) / Math.max(all.length, 1), r = health.run;
  const md = [
    `Run on ${today} from ${FROM}: ${r.ok} of ${r.pages} card pages read (${r.plain} plain, ${r.chrome} with headless Chrome); ${r.blocked} blocked, ${r.gone} gone, ${r.degraded} degraded, ${r.error} errors.`,
    failRate > 0.2 && '\n**More than 20% of pages failed. The site may be blocking this runner, rather than the pages changing.**',
    events.failing.length && `\n### Newly failing (${events.failing.length})\n${events.failing.map(line).join('\n')}`,
    events.benefits.length && `\n### Benefits changed (${events.benefits.length})\nNew numbers appeared on these pages and were still there on the next read. Logged in data/changes.json; read them into the benefits history (docs/benefit-history.md).\n${events.benefits.map((e) => `- ${cardLabel(e.card.issuer, e.card.name)}: ${e.what} (${e.card.url})`).join('\n')}`,
    events.changed.length && `\n${events.changed.length} pages changed their wording without changing any numbers.`,
    events.recovered.length && `\n### Working again (${events.recovered.length})\n${events.recovered.map((c) => `- ${c.issuer} ${c.name}`).join('\n')}`,
    events.still.length && `\n### Still failing (${events.still.length})\n${events.still.map((c) => line(c) + `, ${health.cards[c.id].failStreak} runs in a row`).join('\n')}`,
    events.first.length && `\n${events.first.length} pages were read for the first time.`,
  ].filter(Boolean).join('\n');
  fs.writeFileSync(path.join(root, 'sources', 'report.md'), md + '\n');
  fs.writeFileSync(path.join(root, 'sources', 'report.json'), JSON.stringify({ failRate, failing: events.failing.length, changed: events.changed.length, benefits: events.benefits.length, recovered: events.recovered.length }) + '\n');
  console.log('\n' + md);
})();
