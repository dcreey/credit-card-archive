// Shared by the pipeline tools: fetching a page (plain request or headless Chrome), turning it into text,
// keeping only the sentences about benefits, and deciding whether a fetch worked.
const fs = require('fs');
const crypto = require('crypto');
const { execFile } = require('child_process');

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const CHROME = process.env.CHROME_PATH || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium']
  .find((p) => fs.existsSync(p)) || 'google-chrome';

async function fetchPlain(url) {
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en-US,en;q=0.9' },
      signal: AbortSignal.timeout(30000),
    });
    return { method: 'plain', http: res.status, finalUrl: res.url, html: await res.text() };
  } catch (e) {
    return { method: 'plain', http: null, finalUrl: url, html: '', error: String(e.cause?.code || e.message || e).slice(0, 120) };
  }
}

function fetchChrome(url, budgetMs = 15000) {
  const args = ['--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage', `--user-agent=${UA}`, `--virtual-time-budget=${budgetMs}`, '--dump-dom', url];
  return new Promise((resolve) => {
    execFile(CHROME, args, { encoding: 'utf8', timeout: 120000, maxBuffer: 80 * 1024 * 1024 }, (err, stdout) => {
      // Chrome's --dump-dom gives no status code or final address.
      if (err && !stdout) resolve({ method: 'chrome', http: null, finalUrl: url, html: '', error: String(err.killed ? 'timeout' : err.message).slice(0, 120) });
      else resolve({ method: 'chrome', http: null, finalUrl: url, html: stdout || '' });
    });
  });
}

const toText = (html) => html
  .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&reg;|&#174;/g, '®').replace(/&trade;|&#8482;/g, '™').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;|&#8217;/g, '’').replace(/&[a-z#0-9]+;/g, ' ')
  .replace(/\s+/g, ' ').trim();

// The sentences that state benefits. Welcome offers, APRs and fine print change often and are left out,
// so the text (and its hash) only changes when a benefit changes.
const WANT = /(annual fee|\$\d+ (credit|statement|back|off)|statement credit|\d+(\.\d+)?\s?(x|%)\s|(miles|points|avios) (per|on|for every)|companion|checked bag|priority boarding|boarding|lounge|club pass|upgrade|anniversary|mqd|status|enroll|activat|per (calendar|cardmember|account|anniversary) year|each (calendar )?(year|month|quarter)|every (year|month|quarter)|cash back|rewards? (rate|on))/i;
const SKIP = /(apr\b|annual percentage rate|balance transfer|cash advance|penalty|late (payment|fee)|minimum interest|variable rate|offer may not be available|welcome (offer|bonus)|new cardmember (bonus|offer)|bonus (miles|points|avios|cash) after|after (you )?spend(ing)? \$[\d,]+ (on purchases )?in the first|in the first \d+ (days|months)|limited[- ]time|offer ends|expires on|copyright|©|cookie)/i;
function benefitText(text) {
  const seen = new Set(); const out = [];
  // Pages without sentence punctuation (Citi) come out as one long run: split those at footnote markers too.
  const parts = text.split(/(?<=[.!?‡*†])\s+(?=[A-Z$0-9])/).flatMap((s) => (s.length > 600 ? s.split(/\s\d{1,2}\s(?=[A-Z0-9$])|\s(?=\d{1,2}(\.\d)?x\s\d)/).filter(Boolean) : [s]));
  for (const s of parts) {
    const t = s.replace(/\s*\d{1,2}\s*$/, '').trim(); // drop trailing footnote numbers
    if (t.length < 25 || t.length > 600 || !WANT.test(t) || SKIP.test(t)) continue;
    const k = t.toLowerCase().replace(/[^a-z0-9$%]/g, '');
    if (seen.has(k)) continue;
    seen.add(k); out.push(t);
  }
  return out.join('\n');
}
// Annual fees the page states in dollars ("ANNUAL FEE $95", "Annual Fee* $150", "$395 annual fee"), smallest first.
// Kept apart from the benefit text so adding it doesn't change every page's fingerprint. Fees for employee,
// additional or authorized-user cards, intro or first-year fees and fees by credit tier are skipped.
function pageFees(text) {
  const out = new Set();
  const re = /annual fee[\s:*†‡]{0,6}\$(\d{1,3}(?:,\d{3})?)(?!\d)|\$(\d{1,3}(?:,\d{3})?) annual fee/gi;
  for (const m of text.matchAll(re)) {
    const near = text.slice(Math.max(0, m.index - 60), m.index + m[0].length + 30).toLowerCase();
    if (/employee|additional card|authorized user|companion|each card|intro|first year|credit\)/.test(near)) continue;
    out.add(+(m[1] || m[2]).replace(',', ''));
  }
  return [...out].sort((a, b) => a - b);
}
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);

// Words in a card's name that should appear on its own page ("Sapphire", "Delta", "Quest").
const GENERIC = new Set(['the', 'card', 'credit', 'visa', 'mastercard', 'signature', 'infinite', 'world', 'elite', 'business', 'american', 'express', 'from', 'for', 'and', 'with', 'rewards', 'cards', 'bank', 'of', 'by', 'on', 'new', 'good', 'student']);
const nameWords = (name) => [...new Set(name.toLowerCase().replace(/[®™℠()$]/g, ' ').split(/[^a-z0-9&+]+/).filter((w) => w.length > 2 && !GENERIC.has(w)))];

const BLOCKED = /(access denied|request unsuccessful|incapsula|are you a (human|robot)|verify you are (a )?human|pardon our interruption|unusual traffic|captcha|bot detection|attention required|just a moment\.\.\.|request blocked|forbidden)/i;
const NOT_FOUND = /(page (you('re| are) looking for )?(can('|’)?t|could not|cannot) be found|page not found|404 error|no longer available|this page (doesn('|’)?t|does not) exist)/i;

// Decide what a fetch tells us. ok: the card's page with its terms. blocked: the site refused us.
// gone: the page no longer exists. degraded: a page loaded but without the card or its terms.
function classify(r, card) {
  const text = toText(r.html);
  const words = nameWords(card.name);
  const lower = text.toLowerCase();
  const named = words.length === 0 || words.filter((w) => lower.includes(w)).length >= Math.ceil(words.length / 2);
  // A fee stated in dollars, or a page that says the card has no annual fee or no fees at all (Apple Card).
  const terms = (/annual fee|\$\d+ ?\/ ?(year|yr)/i.test(text) && /\$\d/.test(text)) || /\bno (annual )?fees\b|\bno annual fee\b/i.test(text);
  const benefits = benefitText(text);
  const base = { text, benefits, named, terms, fees: pageFees(text) };
  if (r.error) return { status: 'error', note: r.error, ...base };
  if (r.http === 404 || r.http === 410) return { status: 'gone', note: `HTTP ${r.http}`, ...base };
  if (r.http === 403 || r.http === 429 || r.http === 503 || (BLOCKED.test(text.slice(0, 3000)) && text.length < 20000)) return { status: 'blocked', note: r.http ? `HTTP ${r.http}` : 'challenge page', ...base };
  if (r.http && r.http >= 400) return { status: 'error', note: `HTTP ${r.http}`, ...base };
  if (text.length < 1500) return { status: 'blocked', note: `almost empty page (${text.length} characters)`, ...base };
  if (NOT_FOUND.test(text.slice(0, 4000)) && !named) return { status: 'gone', note: 'page says it was not found', ...base };
  const moved = r.finalUrl && new URL(r.finalUrl).pathname.replace(/\/$/, '') !== new URL(card.url).pathname.replace(/\/$/, '');
  if (!named) return { status: 'degraded', note: moved ? `redirected to ${r.finalUrl} without the card's name` : "the card's name is not on the page", ...base };
  if (!terms || benefits.length < 80) return { status: 'degraded', note: 'no annual fee or benefit text found', ...base };
  return { status: 'ok', note: moved ? `now at ${r.finalUrl}` : '', ...base };
}

module.exports = { UA, CHROME, fetchPlain, fetchChrome, toText, benefitText, pageFees, hash, classify, nameWords };
