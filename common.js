// Shared by every page: loads the data files and knows how to describe a card's page status.
window.CW = (function () {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const money = (n) => (n == null ? '' : '$' + (Number.isInteger(n) ? n : n.toFixed(2)));
  const day = (iso) => (iso ? iso.slice(0, 10) : 'never');
  const norm = (u) => u.replace(/\/$/, '');
  // Every data file passes through clean() before any page uses it. The data is read automatically from banks'
  // pages, so nothing in it is trusted as markup: < and > are dropped and " becomes ” (no tags, no breaking out
  // of an attribute), control characters go, and a link that isn't http(s) (javascript:, data:) is emptied.
  // tools/validate.js refuses such data before it's published; this is the second guard.
  const clean = (v) => {
    // eslint-disable-next-line no-control-regex -- control characters are exactly what this removes
    if (typeof v === 'string') return /^\s*(javascript|data|vbscript|file):/i.test(v) ? '' : v.replace(/[<>\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/"/g, '”');
    if (Array.isArray(v)) return v.map(clean);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)]));
    return v;
  };
  const get = async (u, fallback) => { try { const r = await fetch(u); return r.ok ? clean(await r.json()) : fallback; } catch { return fallback; } };
  const toast = (t) => { const el = $('#toast'); el.textContent = t; el.style.display = 'block'; setTimeout(() => (el.style.display = 'none'), 2600); };

  async function load() {
    const [data, catalog, health, listings, history] = await Promise.all([
      get('data/cards.json'), get('data/catalog.json'), get('data/health.json', { cards: {} }), get('data/listings.json', { issuers: {} }), get('data/history.json', { cards: {} }),
    ]);
    const detailByUrl = Object.fromEntries(data.cards.map((c) => [norm(c.url), c]));
    // Every card the issuers list, each pointing at its detailed record (matched by URL) when there is one.
    const all = catalog.cards.map((k) => ({ ...k, detail: detailByUrl[norm(k.url)] || null }));
    const listed = all.filter((k) => k.status === 'listed');
    return { data, catalog, health, listings, history, all, listed, cards: data.cards };
  }

  const WHY = { blocked: 'the site refused the request', gone: 'the page no longer exists', degraded: "the page loaded without the card's terms", error: 'the page did not load' };
  // What we know about a card's page: is it loading, and do its details still match it?
  function pageState(health, k) {
    const h = health.cards[k.id];
    const d = k.detail;
    const out = [];
    if (h && h.status !== 'ok') out.push({ warn: true, text: `The issuer's page has not loaded since ${day(h.since)} (${WHY[h.status] || h.status}${h.note ? ': ' + h.note : ''}).${d ? ` These details are from ${h.lastOk ? day(h.lastOk) : 'an earlier read'}; check the source before relying on them.` : ''}` });
    else if (h && d && h.detailsStale) out.push({ warn: true, text: `The issuer's page changed on ${h.changed}, after these details were read. Check the source; an update is waiting for review.` });
    else if (h) out.push({ warn: false, text: `Page checked ${day(h.lastOk)}${h.changed && h.changed !== day(h.lastOk) ? `; benefits unchanged since ${h.changed}` : ''}.` });
    if (d && d.reviewed === false) out.push({ warn: false, text: `Details read by Claude from the issuer's page${d.checked ? ' on ' + d.checked : ''}.` });
    return out;
  }
  return { $, esc, money, day, norm, get, toast, load, pageState, WHY };
})();
