window.CW = (function () {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const money = (n) => (n == null ? '' : '$' + (Number.isInteger(n) ? n : n.toFixed(2)));
  const day = (iso) => (iso ? iso.slice(0, 10) : 'never');
  const norm = (u) => u.replace(/\/$/, '');
  // Second guard (after tools/validate.js) against untrusted bank-page text or non-http(s) URIs.
  const clean = (v) => {
    // eslint-disable-next-line no-control-regex -- strips control chars from untrusted data
    if (typeof v === 'string') return /^\s*(javascript|data|vbscript|file):/i.test(v) ? '' : v.replace(/[<>\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/"/g, '”');
    if (Array.isArray(v)) return v.map(clean);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)]));
    return v;
  };
  const get = async (u, fallback) => { try { const r = await fetch(u); return r.ok ? clean(await r.json()) : fallback; } catch { return fallback; } };
  let toastTimer;
  const toast = (t) => {
    const el = $('#toast');
    el.textContent = t;
    el.style.display = 'block';
    if (typeof clearTimeout === 'function') clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.style.display = 'none'), 2600);
  };
  async function load() {
    const [data, catalog, health, listings, history] = await Promise.all([
      get('data/cards.json', { cards: [], periods: {} }), get('data/catalog.json', { cards: [] }), get('data/health.json', { cards: {} }), get('data/listings.json', { issuers: {} }), get('data/history.json', { cards: {} }),
    ]);
    const detailByUrl = Object.fromEntries(data.cards.map((c) => [norm(c.url), c]));
    const all = catalog.cards.map((k) => ({ ...k, detail: detailByUrl[norm(k.url)] || null }));
    return { data, catalog, health, listings, history, all, listed: all.filter((k) => k.status === 'listed'), cards: data.cards };
  }
  const isDay = (d) => typeof d === 'string' && /^20\d\d-\d\d-\d\d$/.test(d);
  // Rule 38: only a card's own checked date counts; never substitute file or weekly-run dates.
  const checkedText = (d) => (d && isDay(d.checked) ? `Checked ${d.checked} by ${d.checkedBy === 'person' ? 'a person' : 'Claude (AI)'}` : 'Not checked yet');
  const feeRange = (c) => (/^\$\d[\d,]* to \$\d/.test(c.feeNote || '') ? c.feeNote : '');
  const feeKnown = (c) => c.annualFee != null || !!feeRange(c);
  const feeText = (c) => (c.annualFee != null ? money(c.annualFee) : feeRange(c) || 'not known');
  const today = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); };
  const ended = (x) => !!x.ends && x.ends < today();
  const WHY = { blocked: 'the site refused the request', gone: 'the page no longer exists', degraded: "the page loaded without the card's terms", error: 'the page did not load' };
  function pageState(health, k) {
    const h = health.cards[k.id], d = k.detail, out = [];
    if (h && h.status !== 'ok') out.push({ warn: true, text: `The issuer's page has not loaded since ${day(h.since)} (${WHY[h.status] || h.status}${h.note ? ': ' + h.note : ''}).${d ? ' Check the source before relying on these details.' : ''}` });
    else if (h && d && h.detailsStale) out.push({ warn: true, text: `The issuer's page changed on ${h.changed}, after these details were read. Check the source; an update is waiting for review.` });
    else if (h) out.push({ warn: false, text: `Page last loaded ${day(h.lastOk)}${h.changed && h.changed !== day(h.lastOk) ? `; benefits unchanged since ${h.changed}` : ''}.` });
    out.push({ warn: false, text: `${checkedText(d)}${d && isDay(d.checked) ? ", from the issuer's page" : ''}.` });
    return out;
  }
  return { $, esc, money, day, norm, get, toast, load, pageState, checkedText, feeKnown, feeText, ended };
})();
