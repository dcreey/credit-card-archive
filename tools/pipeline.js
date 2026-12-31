// Usage: node tools/pipeline.js [--discover] [--no-extract] [--reads N]
const { execFileSync } = require('child_process');
const path = require('path');
const { root, opt, readJson } = require('./lib.js');

const args = process.argv.slice(2);
const run = (script, extra = []) => {
  console.log(`\n=== ${script} ${extra.join(' ')}`);
  execFileSync(process.execPath, [path.join(__dirname, script), ...extra], { stdio: 'inherit', cwd: root });
};
// Advisory reports must not abort the main update.
const report = (script) => { try { run(script); } catch (e) { console.error(`${script} failed: ${e.message}`); } };

if (args.includes('--discover')) { run('discover.js'); run('build-catalog.js'); report('sitemaps.js'); }
const reads = opt(args, '--reads');
run('fetch-all.js', reads ? ['--reads', reads] : []);
if (!args.includes('--no-extract')) run('extract.js');
report('verify.js');
const r = readJson('sources/report.json');
if (r.failRate > 0.2) { console.error(`\n${Math.round(r.failRate * 100)}% of card pages failed.`); process.exit(2); }
