// Runs a page's own script against test data, with just enough of a browser for it: elements that remember what was
// put in them, a pretend address bar, storage, clipboard and window.open. No packages needed.
// SITE_DIR runs the same tests on another copy of the site (for example an older version).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const site = process.env.SITE_DIR || path.join(__dirname, '..');

async function open(page, files, { search = '', hash = '', picked = [], now = '2026-12-30T12:00:00' } = {}) {
  const els = new Map();
  const el = (sel) => {
    if (!els.has(sel)) els.set(sel, { value: sel === '#question' ? 'credits' : '', checked: false, innerHTML: '', textContent: '', style: {}, dataset: {}, on: {},
      addEventListener(type, f) { this.on[type] = f; }, setAttribute() {}, scrollIntoView() {}, focus() {}, select() {} });
    return els.get(sel);
  };
  const store = { 'cards.selected.v2': JSON.stringify(picked) };
  const location = { pathname: '/', search, hash };
  const out = { opened: [], copied: [], addresses: [] };
  const history = { replaceState: (a, b, url) => out.addresses.push(url), pushState: (a, b, url) => out.addresses.push(url) };
  class FakeDate extends Date { constructor(...a) { super(...(a.length ? a : [now])); } }
  const win = {
    document: { querySelector: el, querySelectorAll: () => [] },
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
    location, history, URLSearchParams, Date: FakeDate, setTimeout: () => 0, CSS: { escape: (s) => s },
    navigator: { clipboard: { writeText: async (t) => { out.copied.push(t); } } },
    open: (url) => { out.opened.push(url); },
    fetch: async (u) => ({ ok: files[u] !== undefined, json: async () => JSON.parse(JSON.stringify(files[u])) }),
  };
  win.window = win;
  const ctx = vm.createContext(win);
  vm.runInContext(fs.readFileSync(path.join(site, 'common.js'), 'utf8'), ctx);
  const html = fs.readFileSync(path.join(site, page), 'utf8');
  await vm.runInContext(/<script>([\s\S]*?)<\/script>/.exec(html)[1].trim(), ctx);
  const fire = (sel, type, target = el(sel)) => el(sel).on[type]({ target, preventDefault() {} });
  return {
    ...out, el, html: (s) => el(s).innerHTML, CW: win.CW,
    type: (sel, value) => { el(sel).value = value; return fire(sel, 'input'); },
    tick: (sel, on = true) => { el(sel).checked = on; return fire(sel, 'input'); },
    pick: (id, on = true) => fire('#picker', 'change', { value: id, checked: on }),
    search: (q) => { el('#find').value = q; return fire('#find', 'input'); },
    ask: async (question, llm = 'copy') => {
      el('#question').value = question;
      await fire('#question', 'change');
      await fire('.ask', 'click', { dataset: { llm } });
      return out.copied.at(-1);
    },
  };
}
module.exports = { open, site };
