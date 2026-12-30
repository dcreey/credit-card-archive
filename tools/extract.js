// Reads card details from the saved benefit text (snapshots/<id>.txt) with Claude, for the cards that need it:
// cards the catalog lists with no details yet, and cards whose page changed after their details were read.
// Usage: node tools/extract.js [--limit N] [--only id,id] [--dry] [--from folder]
//
// --from folder: take the details from <folder>/<id>.json (one object in the SCHEMA shape below) instead of
// calling the API, for example when they were read in a Claude Code session with the same rules.
//
// Without ANTHROPIC_API_KEY (or with --dry) it only lists the queue. With a key, it writes the new details into
// data/cards.json marked "reviewed": false; the scheduled job puts them in a pull request for a person to check.
// The model can be changed with EXTRACT_MODEL. Cost: about 2,000 tokens in and 1,500 out per card.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const opt = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
const limit = +(opt('--limit') || Infinity);
const only = opt('--only') ? opt('--only').split(',') : null;
const MODEL = process.env.EXTRACT_MODEL || 'claude-opus-5-5';
const from = opt('--from');
const today = new Date().toISOString().slice(0, 10);

const cardsFile = path.join(root, 'data', 'cards.json');
const db = JSON.parse(fs.readFileSync(cardsFile, 'utf8'));
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'data', 'catalog.json'), 'utf8')).cards;
const health = JSON.parse(fs.readFileSync(path.join(root, 'data', 'health.json'), 'utf8')).cards;
const byUrl = Object.fromEntries(db.cards.map((c) => [c.url.replace(/\/$/, ''), c]));

// The queue: pages read successfully whose details are missing or out of date.
const queue = catalog.filter((k) => {
  const h = health[k.id];
  if (!h || !h.textHash || k.status !== 'listed' || k.program) return false;
  if (only) return only.includes(k.id);
  const d = byUrl[k.url.replace(/\/$/, '')];
  return !d || (d.sourceHash && d.sourceHash !== h.textHash);
}).slice(0, limit);

const num = { type: ['number', 'null'] };
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['annualFee', 'feeNote', 'earn', 'rotating', 'credits', 'perks', 'gaps'],
  properties: {
    annualFee: { ...num, description: 'Annual fee in US dollars after any intro period; null if the text does not say.' },
    feeNote: { type: 'string', description: 'For example "$0 the first year". Empty if none.' },
    earn: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['rate', 'unit', 'on'], properties: {
      rate: { type: 'number' }, unit: { type: 'string', enum: ['x', '%'] }, on: { type: 'string', description: 'Category, with any cap, e.g. "Grocery stores (first $6,000 a year)".' } } } },
    rotating: { type: 'array', items: { type: 'string' }, description: 'Rotating or chosen bonus categories, if any.' },
    credits: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'perYear', 'each', 'period', 'activation', 'ends', 'note'], properties: {
      name: { type: 'string' }, perYear: num, each: num,
      period: { type: 'string', enum: ['monthly', 'quarterly', 'semiannual', 'calendar-year', 'cardmember-year', 'every-4-years', 'once', 'unknown'] },
      activation: { type: ['boolean', 'null'], description: 'true if the text says to enroll, activate, link or add the card; false if it says the credit is automatic; null if it does not say.' },
      ends: { type: ['string', 'null'], description: 'End date (YYYY-MM-DD) if the text gives one.' },
      note: { type: 'string', description: 'Conditions, e.g. "After $10,000 spend in a calendar year." Empty if none.' } } } },
    perks: { type: 'array', items: { type: 'string' }, description: 'Other ongoing benefits: checked bags, lounge access, status, companion tickets, insurance worth noting, etc. Short phrases.' },
    gaps: { type: 'array', items: { type: 'string' }, description: 'What a cardholder would want to know that the text does not state (e.g. the base earn rate, whether a credit needs enrolling).' },
  },
};

const PROMPT = `Below is the benefit text from a US credit card's official page, collected automatically.
Extract the card's ongoing benefits into the given JSON structure.

Rules:
- Use only what the text states. Never fill in from your own knowledge of the card; if something is missing, leave it out and list it in gaps.
- Ignore welcome offers, sign-up bonuses, introductory APRs, and interest rates.
- Rates: "3X points" or "3 miles per $1" is rate 3, unit "x"; "3% cash back" is rate 3, unit "%". Put the base rate on other purchases last.
- Credits are statement credits or dollar amounts back for specific spending. perYear is the yearly total; each is the amount per period for monthly, quarterly or semiannual credits.
- Keep names and phrases short and plain.`;

(async () => {
  console.log(`${queue.length} cards need details${only ? ' (selected)' : ''}.`);
  for (const k of queue) console.log(`- ${k.id}${byUrl[k.url.replace(/\/$/, '')] ? ' (page changed)' : ' (no details yet)'}`);
  if (from) return mergeFrom(from);
  if (args.includes('--dry') || !process.env.ANTHROPIC_API_KEY) {
    if (!args.includes('--dry')) console.log('\nANTHROPIC_API_KEY is not set: nothing was read. Set it to read these cards automatically.');
    return;
  }
  const Anthropic = require('@anthropic-ai/sdk').default;
  const client = new Anthropic();
  let ok = 0;
  for (const k of queue) {
    const snap = path.join(root, 'snapshots', `${k.id}.txt`);
    if (!fs.existsSync(snap)) { console.log(`  ${k.id}: no page text from this run; skipped`); continue; }
    const text = fs.readFileSync(snap, 'utf8');
    let out;
    try {
      const res = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
        messages: [{ role: 'user', content: `${PROMPT}\n\nCard: ${k.issuer} ${k.name}\n\n<page_text>\n${text}\n</page_text>` }],
      });
      if (res.stop_reason !== 'end_turn') throw new Error(`stopped: ${res.stop_reason}`);
      out = JSON.parse(res.content.find((b) => b.type === 'text').text);
    } catch (e) {
      console.log(`  ${k.id}: failed (${String(e.message || e).slice(0, 140)})`);
      continue;
    }
    save(k, out, MODEL);
    ok++;
    console.log(`  ${k.id}: read (${out.earn.length} earn rates, ${out.credits.length} credits)`);
  }
  console.log(`\nRead ${ok} of ${queue.length}. New details are marked "reviewed": false until a person checks them (node tools/mark-reviewed.js <id>).`);
})();

function save(k, out, by) {
    // The benefit text often leaves out the fee line ("ANNUAL FEE $95"); fetch-all records the fees the whole
    // page states. Use that when it is a single amount.
    const fees = health[k.id].fees || [];
    if (out.annualFee === null && fees.length === 1) {
      out = { ...out, annualFee: fees[0], gaps: out.gaps.filter((g) => !/annual fee/i.test(g)) };
    }
    const prev = byUrl[k.url.replace(/\/$/, '')];
    const card = {
      ...(prev || {}),
      id: prev ? prev.id : k.id, issuer: k.issuer, name: prev ? prev.name : k.name, url: k.url,
      fetch: health[k.id].method,
      ...(k.business ? { business: true } : {}),
      annualFee: out.annualFee,
      ...(out.feeNote ? { feeNote: out.feeNote } : {}),
      earn: out.earn, rotating: out.rotating, perks: out.perks,
      // Keep activation and perYear even when null (null means "not stated"); drop other empty fields.
      credits: out.credits.map((c) => Object.fromEntries(Object.entries(c).filter(([key, v]) => ['activation', 'perYear'].includes(key) || (v !== '' && v !== null)))),
      gaps: out.gaps,
      sourceHash: health[k.id].textHash, checked: today,
      reviewed: false, extractedBy: by,
    };
    delete card.checkedBy; // the new reading is Claude's, whoever checked the last one
    if (!card.feeNote) delete card.feeNote;
    if (!card.gaps.length) delete card.gaps;
    const i = db.cards.findIndex((c) => c.id === card.id);
    if (i >= 0) db.cards[i] = card; else db.cards.push(card);
    byUrl[k.url.replace(/\/$/, '')] = card;
    fs.writeFileSync(cardsFile, JSON.stringify(db, null, 2) + '\n'); // save as it goes
}

// Checks one result against SCHEMA (types, required keys, allowed values); returns a list of problems.
function problems(v, sch = SCHEMA, at = '') {
  const types = [].concat(sch.type || []);
  const t = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
  if (types.length && !types.includes(t)) return [`${at || 'value'}: ${t}, expected ${types.join('|')}`];
  if (sch.enum && !sch.enum.includes(v)) return [`${at}: "${v}" not allowed`];
  if (t === 'array') return v.flatMap((x, i) => problems(x, sch.items, `${at}[${i}]`));
  if (t === 'object' && sch.properties) {
    const out = (sch.required || []).filter((key) => !(key in v)).map((key) => `${at}.${key}: missing`);
    for (const [key, x] of Object.entries(v)) out.push(...(sch.properties[key] ? problems(x, sch.properties[key], `${at}.${key}`) : [`${at}.${key}: unexpected`]));
    return out;
  }
  return [];
}

function mergeFrom(dir) {
  let ok = 0;
  for (const k of queue) {
    const file = path.join(dir, `${k.id}.json`);
    if (!fs.existsSync(file)) { console.log(`  ${k.id}: no file; skipped`); continue; }
    let out;
    try { out = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { console.log(`  ${k.id}: not JSON; skipped`); continue; }
    const bad = problems(out);
    if (bad.length) { console.log(`  ${k.id}: skipped (${bad.slice(0, 3).join('; ')})`); continue; }
    save(k, out, process.env.EXTRACT_BY || 'Claude (Claude Code session)');
    ok++;
  }
  console.log(`\nMerged ${ok} of ${queue.length}, marked "reviewed": false.`);
}
