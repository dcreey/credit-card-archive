// Usage: node tools/archive-save.js [--limit N]
const { execFile } = require('child_process');
const { opt, readJson, writeJson, sleep } = require('./lib.js');

const limit = +opt(process.argv.slice(2), '--limit', 6);
const file = 'data/changes.json';
const data = readJson(file);
if (!data) process.exit(0);
const UA = 'card-wallet-history/1.0 (+https://github.com/dcreey/credit-card-archive)';

const save = (url) => new Promise((resolve) => {
  execFile('curl', ['-s', '-o', '/dev/null', '-D', '-', '-A', UA, '--max-time', '120', `https://web.archive.org/save/${url}`], { maxBuffer: 1 << 20 }, (err, out) => {
    const m = /^(?:content-location|location):\s*(?:https:\/\/web\.archive\.org)?\/web\/(\d{14})\//im.exec(out || '');
    const status = +((/^HTTP\/[\d.]+ (\d+)/m.exec(out || '') || [])[1]) || null;
    resolve({ ts: m ? m[1] : null, status, error: err && !out ? String(err.message || err) : null });
  });
});

(async () => {
  let n = 0;
  for (const c of data.changes.filter((x) => !x.archive && !x.archiveFailed).slice(-limit)) {
    if (n++) await sleep(20000);
    const url = c.url.split('#')[0], r = await save(url);
    if (r.ts) {
      c.archive = `https://web.archive.org/web/${r.ts}/${url}`;
      console.log(`saved ${c.id}: ${c.archive}`);
    } else {
      c.archiveTries = (c.archiveTries || 0) + 1;
      if (c.archiveTries >= 3) c.archiveFailed = true;
      console.log(`not saved ${c.id}: ${r.status || r.error}`);
    }
    writeJson(file, data);
    if (r.status === 429) break;
  }
})();
