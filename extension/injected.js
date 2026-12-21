// Scrub — page-world half. Runs inside instagram.com's own JS context at document_start.
//
// Job: Instagram already downloads every post's date, caption, author and counts to render the feed,
// then throws most of it away. We read those responses as they pass by (no extra requests) and hand
// the useful fields to content.js. If a post's data never went past (some feed layouts), we can ask
// Instagram's media-info endpoint for it, the same call the web app itself makes.
(() => {
  if (window.__scrubHooked) return;
  window.__scrubHooked = true;

  const TAG = '__scrub';
  const store = new Map(); // shortcode -> record
  const MAX = 4000;
  const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

  const num = (v) => (typeof v === 'number' && v >= 0 ? v : undefined);
  const str = (v) => (typeof v === 'string' ? v : undefined);

  function toRecord(o, code) {
    const taken = typeof o.taken_at === 'number' ? o.taken_at : typeof o.taken_at_timestamp === 'number' ? o.taken_at_timestamp : undefined;
    if (!taken) return null;
    let caption; // undefined = not in this payload; null = post has no caption
    if ('caption' in o) caption = o.caption && typeof o.caption === 'object' ? str(o.caption.text) ?? null : str(o.caption) ?? null;
    else if (o.edge_media_to_caption) caption = str(o.edge_media_to_caption.edges?.[0]?.node?.text) ?? null;
    const user = str(o.user?.username) ?? str(o.owner?.username);
    return {
      code,
      id: str(o.pk) ?? str(o.id)?.split('_')[0],
      taken,
      caption,
      user,
      likes: num(o.like_count) ?? num(o.edge_media_preview_like?.count) ?? num(o.edge_liked_by?.count),
      comments: num(o.comment_count) ?? num(o.edge_media_to_comment?.count) ?? num(o.edge_media_to_parent_comment?.count),
      plays: num(o.play_count) ?? num(o.view_count) ?? num(o.video_view_count) ?? num(o.ig_play_count),
      duration: num(o.video_duration),
      type: o.media_type ?? undefined,
      location: str(o.location?.name),
    };
  }

  const fresh = new Set();
  function keep(rec) {
    const old = store.get(rec.code);
    if (old) {
      // merge; never erase a known value with "unknown", never replace real caption text with null
      for (const k in rec) {
        if (rec[k] === undefined) continue;
        if (k === 'caption' && rec[k] === null && typeof old.caption === 'string') continue;
        old[k] = rec[k];
      }
    } else store.set(rec.code, rec);
    fresh.add(rec.code);
    if (store.size > MAX) store.delete(store.keys().next().value);
  }

  function walk(o, depth) {
    if (!o || typeof o !== 'object' || depth > 40) return;
    if (Array.isArray(o)) { for (let i = 0; i < o.length; i++) walk(o[i], depth + 1); return; }
    const code = typeof o.code === 'string' ? o.code : typeof o.shortcode === 'string' ? o.shortcode : null;
    if (code && /^[\w-]{5,}$/.test(code)) { const r = toRecord(o, code); if (r) keep(r); }
    for (const k in o) { const v = o[k]; if (v && typeof v === 'object') walk(v, depth + 1); }
  }

  let flushTimer = 0;
  function scheduleFlush() {
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      flushTimer = 0;
      const items = [...fresh].map((c) => store.get(c)); fresh.clear();
      if (items.length) window.postMessage({ [TAG]: 'media', items }, location.origin);
    }, 60);
  }

  function ingest(text) {
    if (!text || text.length < 20) return;
    try {
      if (text.startsWith('for (;;);')) text = text.slice(9);
      const c = text.charCodeAt(0);
      if (c !== 123 && c !== 91) return; // not JSON ({ or [)
      walk(origParse(text), 0);
      scheduleFlush();
    } catch (_) { /* not for us */ }
  }

  const interesting = (url) => /graphql|\/api\/v1\/|\/ajax\//.test(String(url || ''));

  // --- video quality ------------------------------------------------------------------------
  // Instagram ships every version of a video in one DASH manifest and its player picks. Leave one version in and the
  // player has no choice. Done on JSON.parse so it covers both the page's embedded data and later responses.
  // content.js mirrors the setting into localStorage, because it is needed before any extension API could answer.
  const quality = () => { try { return localStorage.getItem('scrub-quality') || 'auto'; } catch (_) { return 'auto'; } };
  const canPlay = (type) => { try { return MediaSource.isTypeSupported(type); } catch (_) { return false; } };
  function trimManifest(xml, mode) {
    const attr = (s, k) => (s.match(new RegExp('\\s' + k + '="([^"]*)"')) || [])[1] || '';
    const all = (xml.match(/<Representation\b[\s\S]*?<\/Representation>/g) || []).filter((s) => attr(s, 'width'));
    const list = all.filter((s) => canPlay(`video/mp4; codecs="${attr(s, 'codecs')}"`))
      .map((s) => ({ s, p: parseInt(attr(s, 'FBQualityLabel'), 10) || Math.min(+attr(s, 'width'), +attr(s, 'height')), b: +attr(s, 'bandwidth') }))
      .sort((a, b) => a.p - b.p || a.b - b.b);
    if (all.length < 2 || !list.length) return xml;
    const keep = mode === 'best' ? list[list.length - 1] : list.filter((r) => r.p <= 480).pop() || list[0];
    for (const s of all) if (s !== keep.s) xml = xml.replace(s, () => '');
    return xml.replace(/<AdaptationSet\b[^>]*>\s*<\/AdaptationSet>/g, '');
  }
  function trimAll(o, mode, depth) {
    if (!o || typeof o !== 'object' || depth > 45) return;
    if (typeof o.video_dash_manifest === 'string') { try { o.video_dash_manifest = trimManifest(o.video_dash_manifest, mode); } catch (_) {} }
    for (const k in o) { const v = o[k]; if (v && typeof v === 'object') trimAll(v, mode, depth + 1); }
  }
  const origParse = JSON.parse;
  JSON.parse = function (text, ...rest) {
    const out = origParse.call(this, text, ...rest);
    if (typeof text === 'string' && text.includes('video_dash_manifest')) { const mode = quality(); if (mode === 'best' || mode === 'saver') { try { trimAll(out, mode, 0); } catch (_) {} } }
    return out;
  };

  // --- passive hooks -------------------------------------------------------------------------
  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function (...args) {
      const p = origFetch.apply(this, args);
      try {
        const url = typeof args[0] === 'string' ? args[0] : args[0]?.url;
        if (interesting(url)) p.then((res) => { try { res.clone().text().then(ingest, () => {}); } catch (_) {} }, () => {});
      } catch (_) {}
      return p;
    };
  }
  const XO = XMLHttpRequest.prototype.open, XS = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, url, ...rest) { this.__scrubUrl = url; return XO.call(this, m, url, ...rest); };
  XMLHttpRequest.prototype.send = function (...a) {
    if (interesting(this.__scrubUrl)) {
      this.addEventListener('load', () => { try { if (this.responseType === '' || this.responseType === 'text') ingest(this.responseText); } catch (_) {} });
    }
    return XS.apply(this, a);
  };

  // First screenful of the feed is embedded in the HTML as JSON script tags.
  function scanEmbedded() {
    document.querySelectorAll('script[type="application/json"]').forEach((s) => {
      if (s.__scrubSeen) return; s.__scrubSeen = true;
      const t = s.textContent; if (t && t.length > 200 && /taken_at|shortcode/.test(t)) ingest(t);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scanEmbedded); else scanEmbedded();
  window.addEventListener('load', scanEmbedded);

  // --- on-demand lookup ----------------------------------------------------------------------
  const codeToId = (code) => { let n = 0n; for (const ch of code.slice(0, 11)) { const i = ALPHA.indexOf(ch); if (i < 0) return null; n = n * 64n + BigInt(i); } return n.toString(); };
  const cookie = (n) => (document.cookie.match(new RegExp('(?:^|; )' + n + '=([^;]*)')) || [])[1];

  const queue = []; const queued = new Set(); const failedAt = new Map();
  let busy = false, pausedUntil = 0;

  async function pump() {
    if (busy) return; busy = true;
    while (queue.length) {
      const code = queue.shift(); queued.delete(code);
      if (store.get(code)?.caption !== undefined) continue;
      if (Date.now() < pausedUntil) { window.postMessage({ [TAG]: 'lookup-failed', code, reason: 'paused' }, location.origin); continue; }
      const id = codeToId(code);
      if (!id) { failedAt.set(code, Date.now()); window.postMessage({ [TAG]: 'lookup-failed', code, reason: 'bad-code' }, location.origin); continue; }
      let status = 0;
      try {
        const res = await origFetch.call(window, `/api/v1/media/${id}/info/`, {
          credentials: 'include',
          headers: { 'x-ig-app-id': '936619743392459', 'x-asbd-id': '129477', 'x-requested-with': 'XMLHttpRequest', 'x-csrftoken': cookie('csrftoken') || '' },
        });
        status = res.status;
        if (res.ok) { ingest(await res.text()); if (store.get(code)) { scheduleFlush(); } else status = -1; }
      } catch (_) { status = -2; }
      if (status === 429 || status === 401 || status === 403) pausedUntil = Date.now() + 10 * 60 * 1000; // be polite: back off 10 min
      if (status !== 200) { failedAt.set(code, Date.now()); window.postMessage({ [TAG]: 'lookup-failed', code, reason: String(status) }, location.origin); }
      await new Promise((r) => setTimeout(r, 900)); // never faster than ~1 request/second
    }
    busy = false;
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || typeof e.data !== 'object' || !(TAG in e.data)) return;
    const d = e.data;
    if (d[TAG] === 'sync') {
      window.postMessage({ [TAG]: 'media', items: [...store.values()] }, location.origin);
    } else if (d[TAG] === 'lookup' && typeof d.code === 'string') {
      const code = d.code;
      if (store.get(code)?.caption !== undefined || queued.has(code)) return;
      if (Date.now() - (failedAt.get(code) || 0) < 60000) return;
      queued.add(code); queue.push(code); pump();
    }
  });
})();
