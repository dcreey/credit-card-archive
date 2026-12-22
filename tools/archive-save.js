// Asks the Internet Archive to save a copy of each card page whose benefits just changed (data/changes.json), so
// there is a public copy of the page as it was, to cite and to read into the benefits history later.
// Usage: node tools/archive-save.js [--limit N]
// Uses the Wayback Machine's public "Save Page Now" address, which needs no account but allows only a few saves a
// minute: one at a time, 20 seconds apart, at most 6 a run. Pages it can't save now are tried again next run.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const limit = args.includes('--limit') ? +args[args.indexOf('--limit') + 1] : 6;
const file = path.join(root, 'data', 'changes.json');
if (!fs.existsSync(file)) process.exit(0);
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const UA = 'card-wallet-history/1.0 (+https://github.com/dcreey/credit-card-archive)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The saved copy's address comes back in a header: Content-Location or Location, "/web/<timestamp>/<url>".
const save = (url) => new Promise((resolve) => {
  execFile('curl', ['-s', '-o', '/dev/null', '-D', '-', '-A', UA, '--max-time', '120', `https://web.archive.org/save/${url}`], { maxBuffer: 1 << 20 }, (err, out) => {
    const m = /^(?:content-location|location):\s*(?:https:\/\/web\.archive\.org)?\/web\/(\d{14})\//im.exec(out || '');
    const status = +((/^HTTP\/[\d.]+ (\d+)/m.exec(out || '') || [])[1]) || null;
    resolve({ ts: m ? m[1] : null, status, error: err && !out ? String(err.message || err) : null });
  });
});

(async () => {
  const todo = data.changes.filter((c) => !c.archive && !c.archiveFailed).slice(-limit);
  // Written after every save, so a run cut short by the job's time limit keeps what it saved.
  const write = () => fs.writeFileSync(file, JSON.stringify(data, null, 1) + '\n');
  let n = 0;
  for (const c of todo) {
    if (n++) await sleep(20000);
    const r = await save(c.url.split('#')[0]);
    if (r.ts) {
      c.archive = `https://web.archive.org/web/${r.ts}/${c.url.split('#')[0]}`;
      console.log(`saved ${c.id}: ${c.archive}`);
      write();
    } else {
      // Give up after three runs; the weekly Internet Archive history still picks up whatever copies exist.
      c.archiveTries = (c.archiveTries || 0) + 1;
      if (c.archiveTries >= 3) c.archiveFailed = true;
      console.log(`not saved ${c.id}: ${r.status || r.error}`);
      write();
      if (r.status === 429) break;
    }
  }
})();
