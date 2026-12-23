// The whole update, in order. The scheduled job runs this; it also runs on a Mac or any machine with Node and Chrome.
// Usage: node tools/pipeline.js [--discover] [--no-extract] [--reads N]
//   --discover    also re-read each issuer's all-cards page for new and removed cards, and look in their sitemaps
//                 for card pages not in the catalog (data/candidates.json; weekly is enough)
// Every run also compares the card details with the numbers on each page (tools/verify.js, data/checks.json).
//   --no-extract  skip reading details with Claude even if ANTHROPIC_API_KEY is set
//   --reads N     read each card page N times (tools/fetch-all.js): pages served in several versions are learned
// Exit code 2 when more than 20% of card pages failed: a sign the site is blocking this machine.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const run = (script, extra = []) => {
  console.log(`\n=== ${script} ${extra.join(' ')}`);
  execFileSync(process.execPath, [path.join(__dirname, script), ...extra], { stdio: 'inherit', cwd: root });
};
// Reports for a person (possible new cards, details to re-check): a failure there doesn't stop the update.
const report = (script) => { try { run(script); } catch (e) { console.error(`${script} failed: ${e.message}`); } };

if (args.includes('--discover')) { run('discover.js'); run('build-catalog.js'); report('sitemaps.js'); }
run('fetch-all.js', args.includes('--reads') ? ['--reads', args[args.indexOf('--reads') + 1]] : []);
if (!args.includes('--no-extract')) run('extract.js');
report('verify.js');
const r = JSON.parse(fs.readFileSync(path.join(root, 'sources', 'report.json'), 'utf8'));
if (r.failRate > 0.2) { console.error(`\n${Math.round(r.failRate * 100)}% of card pages failed.`); process.exit(2); }
