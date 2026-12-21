// Scrub — content script (isolated world). Draws the video controls and the post-info card.
//
// Everything we draw lives in our own shadow-DOM hosts appended to <body>, positioned over each post's
// media with position:fixed. Nothing is injected into Instagram's React tree, so React never fights us.
// DOM built with createElement only: Instagram runs under Trusted Types, innerHTML would throw.
(() => {
  'use strict';
  if (window.__scrubLoaded) return;
  window.__scrubLoaded = true;

  // ------------------------------------------------------------------ settings
  const DEFAULTS = {
    controls: true,        // seek bar, skip buttons, speed, volume, PiP, frame grab
    info: true,            // date / caption / counts card
    infoShow: 'always',    // always | hover (card only while the pointer is over the post)
    infoMin: false,        // card shrunk to a small pill
    infoMode: 'auto',      // auto | side | overlay
    skip: 10,              // seconds for the ± buttons and J / L
    keys: true,            // keyboard shortcuts
    rememberSpeed: true, speed: 1,
    rememberVolume: true, volume: null,
    autoUnmute: false,     // start every video with sound
    autoNext: false,       // when a video loops back to 0:00, scroll to the next one
    hideSponsored: true,   // ad blocker: hide ads in the feed
    dislike: true,         // thumbs-down button that presses Instagram's "Not interested"
    count: true,           // anonymous active-install count (background.js)
    updates: true,         // say when a new version is out (checked by background.js)
    quality: 'auto',       // auto | best | saver (applied by injected.js)
    lookups: true,         // ask Instagram for date/caption when the feed didn't carry it
  };
  const S = { ...DEFAULTS };
  const V = { speed: 1 };                      // live state shared by every video
  const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];

  const store = (typeof chrome !== 'undefined' && chrome.storage && (chrome.storage.sync || chrome.storage.local)) || null;
  const QUALITIES = [['auto', 'Auto'], ['best', 'Best'], ['saver', 'Data saver']];
  const mirrorQuality = () => { try { localStorage.setItem('scrub-quality', S.quality); } catch (_) {} };
  const save = (obj) => { Object.assign(S, obj); if ('quality' in obj) mirrorQuality(); try { store && store.set(obj); } catch (_) {} };

  // ------------------------------------------------------------------ tiny helpers
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  const NS = 'http://www.w3.org/2000/svg';
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) for (const k in props) {
      const v = props[k];
      if (k === 'class') el.className = v; else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids) if (kid != null) el.append(kid);
    return el;
  }
  function icon(d, size = 16) {
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('aria-hidden', 'true');
    for (const part of d.split('|')) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', part); s.appendChild(p); }
    return s;
  }
  const ICON = {
    play: 'M8 5.5v13l11-6.5z', pause: 'M7 5h3.6v14H7zM13.4 5H17v14h-3.6z',
    back: 'M12 5V2L7 6.5 12 11V8a5 5 0 1 1-5 5H5a7 7 0 1 0 7-8z', fwd: 'M12 5V2l5 4.5L12 11V8a5 5 0 1 0 5 5h2a7 7 0 1 1-7-8z',
    vol: 'M4 9.5v5h3.5l4.5 4v-13l-4.5 4zM15 8.5a5 5 0 0 1 0 7M17.5 6a8.5 8.5 0 0 1 0 12',
    mute: 'M4 9.5v5h3.5l4.5 4v-13l-4.5 4zM15.5 9.5l5 5M20.5 9.5l-5 5',
    pip: 'M4 5h16a1 1 0 0 1 1 1v6h-2V7H5v10h6v2H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM13 14h8v6h-8z',
    cam: 'M9 4 7.5 6H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1h-3.5L15 4zM12 9a4 4 0 1 1 0 8 4 4 0 0 1 0-8z',
    copy: 'M8 7V4h12v13h-3|M4 7h12v13H4z', link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1|M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
    pin: 'M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z',
    down: 'M7 3.5v11|M7 14.5H4.2A1.2 1.2 0 0 1 3 13.3V4.7a1.2 1.2 0 0 1 1.2-1.2H17a2 2 0 0 1 2 1.6l1.4 7a2 2 0 0 1-2 2.4H13.5l.9 4a1.8 1.8 0 0 1-3.3 1.3L7 14.5',
    min: 'M6 12h12', info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z|M12 11v5|M12 8v.01',
  };
  const fmt = (t) => { if (!isFinite(t)) return '0:00'; t = Math.max(0, Math.floor(t)); const m = Math.floor(t / 60), s = t % 60; return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`; };
  const compact = (n) => (n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'K' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n)).replace('.0', '');
  const fullDate = (sec) => { const d = new Date(sec * 1000); return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) + ', ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }); };
  function ago(sec) {
    const d = Math.max(0, Date.now() / 1000 - sec);
    if (d < 60) return 'just now';
    const u = [[60, 'm'], [3600, 'h'], [86400, 'd'], [604800, 'w'], [2629800, 'mo'], [31557600, 'y']];
    let out = ['', 0];
    for (let i = 0; i < u.length; i++) { if (d >= u[i][0]) out = [u[i][1], Math.floor(d / u[i][0])]; }
    return out[1] + out[0] + ' ago';
  }
  // Instagram often makes the <video>/<img> bigger than the frame that crops it (object-fit, scaled slides, carousels).
  // What the person sees is the element's box intersected with every ancestor that clips (overflow hidden/auto/clip).
  const CLIPS = /(hidden|clip|auto|scroll)/;
  function clipChain(node) {
    const now = performance.now();
    if (node.__scrubChain && node.__scrubChainIn === node.parentElement && now - node.__scrubChainAt < 1500) return node.__scrubChain;
    const out = []; let p = node.parentElement, n = 0;
    while (p && p !== document.documentElement && n++ < 20) { const cs = getComputedStyle(p); if (CLIPS.test(cs.overflowX + ' ' + cs.overflowY)) out.push(p); p = p.parentElement; }
    node.__scrubChain = out; node.__scrubChainAt = now; node.__scrubChainIn = node.parentElement; return out;
  }
  function effRect(node) {
    const b = node.getBoundingClientRect();
    let l = b.left, t = b.top, r = b.right, bt = b.bottom;
    for (const c of clipChain(node)) {
      const cr = c.getBoundingClientRect(); if (cr.width === 0 && cr.height === 0) continue;
      l = Math.max(l, cr.left); t = Math.max(t, cr.top); r = Math.min(r, cr.right); bt = Math.min(bt, cr.bottom);
    }
    if (r <= l || bt <= t) return null;
    return { left: l, top: t, right: r, bottom: bt, width: r - l, height: bt - t };
  }
  const iou = (a, b) => { const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); if (w <= 0 || h <= 0) return 0; const i = w * h; return i / (a.width * a.height + b.width * b.height - i); };
  const visArea = (r) => Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));

  const topAt = (x, y) => document.elementsFromPoint(clamp(x, 1, innerWidth - 1), clamp(y, 1, innerHeight - 1)).find((e) => !e.hasAttribute('data-scrub-host'));
  // A panel floating over the page (notifications, search) as opposed to the page itself.
  function floating(t, node) {
    for (let p = t; p && p !== document.body && !p.contains(node); p = p.parentElement) if (getComputedStyle(p).position === 'fixed') return true;
    return false;
  }

  // ------------------------------------------------------------------ post data from the page hook
  const media = new Map(); // shortcode -> {taken, caption, user, likes, ...}
  const failed = new Map(); // shortcode -> reason
  let dataVersion = 0;
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || typeof e.data !== 'object' || !('__scrub' in e.data)) return;
    const d = e.data;
    if (d.__scrub === 'media' && Array.isArray(d.items)) {
      for (const it of d.items) {
        const old = media.get(it.code) || {};
        for (const k in it) if (it[k] !== undefined) old[k] = it[k];
        media.set(it.code, old); failed.delete(it.code);
      }
      dataVersion++;
    } else if (d.__scrub === 'lookup-failed') { failed.set(d.code, d.reason); dataVersion++; }
  });
  const askPage = (msg) => window.postMessage({ __scrub: msg.type, ...msg }, location.origin);

  // ------------------------------------------------------------------ finding a post's shortcode
  const POST_RE = /\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]{6,})/;
  const codeFromHref = (href) => { const m = (href || '').match(POST_RE); return m ? m[1] : null; };
  const LINKS = 'a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"], a[href*="/tv/"]';
  const NOT_USERS = new Set(['explore', 'reels', 'reel', 'direct', 'accounts', 'stories', 'p', 'tv', 'about', 'legal', 'privacy', 'web', 'directory']);

  function soloScope(video) { // biggest ancestor that holds only this one video
    let p = video;
    while (p.parentElement && p.parentElement !== document.body && !p.matches('[role="dialog"], main, article') && p.parentElement.querySelectorAll('video').length === 1) p = p.parentElement;
    return p;
  }

  // Explore, search and profile grids: every tile is a bare <video> inside a link to its post. Those are previews,
  // not players, so they get no bar, no speed change and no sound. The link alone proves nothing: the logged-in feed
  // wraps its real players in one too, but those sit in an <article> and have a mute button.
  const isTile = (v) => { const a = v.closest('a[href]'); return !!a && POST_RE.test(a.getAttribute('href')) && !v.closest('article') && !nativeMute(v); };

  // ------------------------------------------------------------------ Instagram's own mute button
  // Instagram keeps its own mute state and writes it back to the <video> when its player re-renders, so setting
  // video.muted ourselves gets undone seconds later. Pressing its button changes the real state (for every video).
  // The button sits inside a role=slider volume control on posts, reels and the feed; the label is a fallback.
  const NATIVE_MUTE = '[role="slider"] [role="button"], [role="slider"] button';
  function nativeMute(v) {
    // Instagram moves one <video> between the feed and the reels page, so a remembered button must still share a player with it.
    if (v.__scrubNative && v.__scrubPlayer.contains(v) && v.__scrubPlayer.contains(v.__scrubNative)) return v.__scrubNative;
    v.__scrubNative = null;
    for (let p = v.parentElement, n = 0; p && p !== document.body && n < 20; p = p.parentElement, n++) {
      if (p.querySelectorAll('video').length > 1) break; // now it could be another video's button
      const icon = p.querySelector('svg[aria-label^="Audio"]');
      const b = p.querySelector(NATIVE_MUTE) || (icon && icon.closest('button, [role="button"]'));
      if (b) { v.__scrubPlayer = p; return (v.__scrubNative = b); }
    }
    return null;
  }
  async function setMuted(v, want) {
    if (v.muted === want || v.__scrubMuting) return;
    v.__scrubMuting = true;
    try {
      // Twice at most: if the element and Instagram disagreed, the first press only brings them back in step.
      for (let i = 0; i < 2 && v.muted !== want; i++) {
        const b = nativeMute(v); if (!b) break;
        b.click(); await new Promise((r) => setTimeout(r, 120));
      }
      if (v.muted !== want) v.muted = want; // no button on this layout
    } catch (_) {} finally { v.__scrubMuting = false; }
  }

  // ------------------------------------------------------------------ dislike
  // Instagram has no dislike. Ours opens the post's own menu out of sight and presses "Not interested". Instagram offers
  // that only on posts from people you do not follow. One press by the person, one press by us, never on its own.
  const LOCAL = (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) || null;
  let disliked = {}; // shortcode -> when
  if (LOCAL) LOCAL.get({ disliked: {} }, (v) => { disliked = v.disliked || {}; });
  function rememberDislike(code) {
    disliked[code] = Date.now();
    const keys = Object.keys(disliked); if (keys.length > 3000) for (const k of keys.sort((a, b) => disliked[a] - disliked[b]).slice(0, 500)) delete disliked[k];
    try { LOCAL && LOCAL.set({ disliked }); } catch (_) {}
  }
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const BTN = 'button, [role="button"], [role="menuitem"]';
  function labelled(root, re, minSize = 0) { // the button around an icon with this label
    for (const s of root.querySelectorAll('svg[aria-label]')) if (re.test(s.getAttribute('aria-label')) && s.getBoundingClientRect().width >= minSize) return s.closest('button, [role="button"]') || s;
    return null;
  }
  const MORE = /^more( options)?$/i, LIKE = /^(like|unlike)$/i, SAVE = /^(save|remove)$/i;
  function actionScope(u) { // the post, or on the reels page the smallest box holding this one video and its buttons
    if (u.el.tagName !== 'VIDEO') return u.el;
    for (let p = u.el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (p.querySelectorAll('video').length > 1) return null;
      if (labelled(p, LIKE, 20)) return p;
    }
    return null;
  }
  let disliking = false;
  async function notInterested(more) { // 'sent' | 'following' | 'unavailable' | 'failed'
    const before = new Set(document.querySelectorAll('[role="dialog"], [role="menu"]'));
    const quiet = h('style', { text: '[role="dialog"]:not(:has(article, video)), [role="menu"] { opacity: 0 !important; transition: none !important; animation: none !important; }' });
    document.head.append(quiet);
    const menu = () => [...document.querySelectorAll('[role="dialog"], [role="menu"]')].find((d) => !before.has(d));
    const find = (re) => { const m = menu(); return m ? [...m.querySelectorAll(BTN)].find((b) => re.test(b.textContent.trim())) : null; };
    try {
      more.click();
      let item = null;
      for (let i = 0, settled = 0; i < 60 && !item && settled < 5; i++) { await pause(50); item = find(/^not interested$/i); if (!item && find(/^(report|copy link|unfollow)/i)) settled++; }
      if (item) { item.click(); for (let i = 0; i < 40; i++) { await pause(50); if (!item.isConnected) return 'sent'; } return 'failed'; }
      return !menu() ? 'failed' : find(/^unfollow$/i) ? 'following' : 'unavailable';
    } finally {
      if (menu()) { more.click(); for (let i = 0; i < 20 && menu(); i++) await pause(50); } // pressing "More" again closes the menu
      quiet.remove();
    }
  }

  // ------------------------------------------------------------------ per-post unit
  const units = new Map(); // root element (article or lone video) -> Unit
  const hooked = new WeakSet();
  let mouse = { x: -1, y: -1 };

  class Unit {
    constructor(el) {
      this.el = el; this.node = null; this.video = null; this.rect = null; this.visible = false; this.area = 0;
      this.code = null; this.codeAt = 0; this.panel = null; this.lastSeen = 0; this.lookupFor = null; this.domTaken = null;
      this.inDialog = !!el.closest('[role="dialog"]');
    }
    pick() {
      const el = this.el; let best = null, bestA = 0;
      const consider = (n) => { const r = effRect(n); if (!r) return; const a = visArea(r); if (a > bestA) { best = n; bestA = a; } };
      if (el.tagName === 'VIDEO') { this.video = el; this.node = el; return; }
      for (const v of el.querySelectorAll('video')) consider(v);
      if (best) { this.video = best; this.node = best; return; }
      this.video = null;
      for (const im of el.querySelectorAll('img')) { const b = im.getBoundingClientRect(); if (b.width >= 200 && b.height >= 200) consider(im); }
      this.node = best;
    }
    measure() {
      this.pick(); this.reason = 'no-media'; this.visible = false;
      if (!this.node || !this.node.isConnected) return;
      const r = effRect(this.node);
      if (!r) { this.reason = 'clipped-away'; return; }
      this.rect = r; this.area = visArea(r);
      if (r.width < 150 || r.height < 150) this.reason = 'too-small';
      else if (!(this.area > 0 && (this.area >= r.width * r.height * 0.3 || Math.min(r.bottom, innerHeight) - Math.max(r.top, 0) >= 300))) this.reason = 'off-screen';
      else if (this.covered(r)) this.reason = 'covered-by-popup';
      else if (this.buried(r)) this.reason = 'behind-something';
      else this.reason = 'ok';
      this.visible = this.reason === 'ok';
      if (this.visible) this.lastSeen = performance.now();
    }
    covered(r) { // only a modal dialog that does not contain this post counts (cookie banner, other pop-up)
      const x = clamp((Math.max(r.left, 0) + Math.min(r.right, innerWidth)) / 2, 1, innerWidth - 1);
      const y = clamp((Math.max(r.top, 0) + Math.min(r.bottom, innerHeight)) / 2, 1, innerHeight - 1);
      const t = document.elementFromPoint(x, y);
      if (!t || t.hasAttribute('data-scrub-host')) return false;
      for (const d of document.querySelectorAll('[role="dialog"]')) if (d.contains(t) && !d.contains(this.el)) return true;
      return false;
    }
    // Instagram keeps old pages and idle slides in the DOM under what is on screen. If every sampled point of this media
    // hits something that is not part of its own player, the person cannot see it.
    buried(r) {
      const top = Math.max(r.top, 0), h = Math.min(r.bottom, innerHeight) - top, x = r.left + r.width / 2;
      return [0.3, 0.5, 0.7].every((f) => this.foreign(x, top + h * f, r));
    }
    foreign(px, py, r) { // is the topmost thing at this point (ours aside) not part of this media's player?
      const node = this.node, art = node.closest('article'), li = node.closest('li'), size = r.width * r.height;
      const t = topAt(px, py); if (!t || t === node) return false;
      if (art && !art.contains(t)) return true;
      if (li && !li.contains(t) && t.closest('li')) return true;
      if (/^(IMG|VIDEO)$/.test(t.tagName)) { const b = t.getBoundingClientRect(); if (b.width * b.height > size * 0.6) return true; }
      if (art) return false;
      let p = node; while (p && !p.contains(t)) p = p.parentElement;
      const b = p && p.getBoundingClientRect(); return !b || b.width * b.height > size * 1.6;
    }
    findCode() {
      const now = performance.now();
      if (this.code && now - this.codeAt < 4000) return this.code;
      this.codeAt = now;
      const scope = this.el.tagName === 'VIDEO' ? soloScope(this.el) : this.el;
      let code = null;
      for (const a of scope.querySelectorAll(LINKS)) { code = codeFromHref(a.getAttribute('href')); if (code) break; }
      if (!code && (this.el.tagName === 'VIDEO' || document.querySelectorAll('article').length <= 1)) code = codeFromHref(location.pathname);
      if (!code && this.video && isFinite(this.video.duration)) { // last resort: same author + same running time
        let best = null;
        for (const a of scope.querySelectorAll('a[href^="/"]')) {
          const m = (a.getAttribute('href') || '').match(/^\/([A-Za-z0-9._]{1,30})\/?$/); if (!m || NOT_USERS.has(m[1])) continue;
          for (const rec of media.values()) if (rec.user === m[1] && rec.duration && Math.abs(rec.duration - this.video.duration) < 0.6 && (!best || rec.taken > best.taken)) best = rec;
        }
        if (best) code = best.code;
      }
      const t = this.el.querySelector && this.el.querySelector('time[datetime]');
      this.domTaken = t ? Date.parse(t.getAttribute('datetime')) / 1000 || null : null;
      this.code = code;
      return code;
    }
    get compact() { return this.inDialog || /^\/p\//.test(location.pathname); } // Instagram already shows the caption beside the video
    get onReels() { return /^\/reels?\//.test(location.pathname); }
    destroy() { this.panel && this.panel.destroy(); this.panel = null; }
  }

  // ------------------------------------------------------------------ discovery
  const stories = () => /^\/stories\//.test(location.pathname);
  function discover() {
    for (const [el, u] of units) if (!el.isConnected || (el.tagName === 'VIDEO' && el.closest('article'))) { u.destroy(); units.delete(el); } // gone, or moved back into a feed post
    if (stories()) { for (const u of units.values()) u.visible = false; return; }
    for (const a of document.querySelectorAll('article')) if (!units.has(a)) units.set(a, new Unit(a));
    for (const v of document.querySelectorAll('video')) if (!v.closest('article') && !units.has(v) && !isTile(v)) units.set(v, new Unit(v));
    for (const v of document.querySelectorAll('video')) hookVideo(v);
  }

  // ------------------------------------------------------------------ video state shared across videos
  function setRate(v) {
    if (Math.abs(v.playbackRate - V.speed) < 0.001) return;
    v.__scrubSet = true; try { v.playbackRate = V.speed; } catch (_) {} v.__scrubSet = false;
  }
  let volTimer = 0;
  function hookVideo(v) {
    if (hooked.has(v) || stories() || isTile(v)) return; hooked.add(v);
    const apply = () => {
      setRate(v);
      if (S.rememberVolume && typeof S.volume === 'number' && Math.abs(v.volume - S.volume) > 0.005) { try { v.volume = S.volume; } catch (_) {} }
      if (S.autoUnmute && v.muted && !v.paused && !v.__scrubUnmuted) { v.__scrubUnmuted = !!nativeMute(v); setMuted(v, false); }
    };
    v.addEventListener('loadedmetadata', apply); v.addEventListener('play', apply); v.addEventListener('playing', apply);
    v.addEventListener('ratechange', () => { if (!v.__scrubSet && Math.abs(v.playbackRate - V.speed) > 0.001) setRate(v); });
    v.addEventListener('volumechange', () => {
      if (!S.rememberVolume || v.muted) return;
      clearTimeout(volTimer); volTimer = setTimeout(() => { if (Math.abs((S.volume ?? -1) - v.volume) > 0.005) save({ volume: +v.volume.toFixed(2) }); }, 500);
    });
    v.addEventListener('timeupdate', () => {
      const last = v.__scrubLast ?? 0, t = v.currentTime, d = v.duration;
      v.__scrubLast = t;
      if (S.autoNext && isFinite(d) && d > 3 && last > d - 1.3 && t < 1.3 && last > t) nextPost(v);
    });
    apply();
  }
  function setSpeed(sp) {
    V.speed = +clamp(sp, 0.25, 4).toFixed(2);
    document.querySelectorAll('video').forEach((v) => hooked.has(v) && setRate(v));
    if (S.rememberSpeed) save({ speed: V.speed });
  }
  function nextPost(video) {
    const list = [...units.values()].filter((u) => u.visible && u.rect).sort((a, b) => a.rect.top - b.rect.top);
    const cur = list.find((u) => u.video === video); if (!cur) return;
    const nxt = [...units.values()].filter((u) => u.node && u.node.getBoundingClientRect().top > cur.rect.top + 40).sort((a, b) => a.node.getBoundingClientRect().top - b.node.getBoundingClientRect().top)[0];
    if (nxt) nxt.node.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  // ------------------------------------------------------------------ look
  const CSS = `
:host { all: initial; }
*, *::before, *::after { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif; }
button { all: unset; box-sizing: border-box; cursor: pointer; }
svg { fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; display: block; flex: none; }
svg.solid { fill: currentColor; stroke: none; }
.ctl, .info, .menu, .toast, .line { position: fixed; }
.ctl { display: flex; align-items: center; gap: 1px; height: 32px; padding: 0 5px; border-radius: 10px; color: #f3f5f7; font-size: 11px; line-height: 1;
  background: rgba(14,16,20,.80); -webkit-backdrop-filter: blur(16px) saturate(1.4); backdrop-filter: blur(16px) saturate(1.4);
  border: 1px solid rgba(255,255,255,.09); box-shadow: 0 6px 24px rgba(0,0,0,.35);
  opacity: 0; visibility: hidden; transform: translateY(6px); pointer-events: none; transition: opacity .16s, transform .16s, visibility .16s; user-select: none; }
.ctl.on { opacity: 1; visibility: visible; transform: none; pointer-events: auto; }
.seek { position: relative; flex: 1 1 0; min-width: 40px; margin: 0 7px; height: 16px; cursor: pointer; touch-action: none; }
.rail { position: absolute; left: 0; right: 0; top: 6px; height: 4px; border-radius: 99px; background: rgba(255,255,255,.22); transition: top .1s, height .1s; overflow: hidden; }
.seek:hover .rail, .seek.drag .rail { top: 5px; height: 6px; }
.buf, .played { position: absolute; left: 0; top: 0; bottom: 0; width: 0; }
.buf { background: rgba(255,255,255,.28); } .played { background: #ffb23e; }
.knob { position: absolute; top: 2px; left: 0; width: 12px; height: 12px; margin-left: -6px; border-radius: 50%; background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,.5); transform: scale(0); transition: transform .1s; pointer-events: none; }
.seek:hover .knob, .seek.drag .knob { transform: scale(1); }
.tip { position: absolute; bottom: 20px; left: 0; transform: translateX(-50%); padding: 3px 6px; border-radius: 6px; background: rgba(0,0,0,.85); font-size: 11px; font-variant-numeric: tabular-nums; opacity: 0; pointer-events: none; white-space: nowrap; }
.seek:hover .tip, .seek.drag .tip { opacity: 1; }
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 2px; height: 24px; min-width: 24px; padding: 0 4px; border-radius: 7px; color: #f3f5f7; font-weight: 600; font-size: 11px; flex: none; }
.btn:hover { background: rgba(255,255,255,.15); } .btn:active { background: rgba(255,255,255,.24); }
.btn.spd { min-width: 30px; font-variant-numeric: tabular-nums; }
.btn.spd.off { color: #ffb23e; }
.time { margin: 0 4px 0 0; color: #d4dae1; font-variant-numeric: tabular-nums; font-size: 11px; white-space: nowrap; flex: none; }
.ctl.mid .extra, .ctl.slim .extra, .ctl.slim .skip { display: none; }
.volwrap { display: flex; align-items: center; flex: none; }
.vol { -webkit-appearance: none; appearance: none; width: 0; opacity: 0; height: 4px; margin: 0; border-radius: 99px; background: rgba(255,255,255,.3); transition: width .15s, opacity .15s, margin .15s; cursor: pointer; }
.volwrap:hover .vol, .vol:focus-visible { width: 48px; opacity: 1; margin: 0 6px 0 2px; }
.vol::-webkit-slider-thumb { -webkit-appearance: none; width: 11px; height: 11px; border-radius: 50%; background: #fff; }
.line { height: 3px; background: rgba(255,255,255,.16); pointer-events: none; display: none; border-radius: 0 0 6px 6px; overflow: hidden; }
.line.on { display: block; } .line i { display: block; height: 100%; width: 0; background: #ffb23e; }
.menu { padding: 5px; border-radius: 12px; min-width: 96px; background: rgba(14,16,20,.94); -webkit-backdrop-filter: blur(16px); backdrop-filter: blur(16px);
  border: 1px solid rgba(255,255,255,.1); box-shadow: 0 10px 30px rgba(0,0,0,.45); color: #f3f5f7; font-size: 13px; display: none; transform: translateX(-50%); pointer-events: auto; }
.menu.on { display: block; }
.menu button { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; padding: 6px 10px; border-radius: 8px; font-variant-numeric: tabular-nums; }
.menu button:hover { background: rgba(255,255,255,.12); } .menu button.cur { color: #ffb23e; font-weight: 700; }
.menu button.cur::after { content: "\\2713"; }
.menu .more { border-top: 1px solid rgba(255,255,255,.1); margin-top: 4px; padding-top: 4px; }
.dis { position: fixed; width: 40px; height: 40px; display: grid; place-items: center; border-radius: 50%; opacity: 0; visibility: hidden; pointer-events: none; }
.dis.on { opacity: 1; visibility: visible; pointer-events: auto; } .dis svg { stroke-width: 1.8; transition: transform .12s; } .dis:hover svg { opacity: .6; } .dis:active svg { transform: scale(.86); }
.dis:focus-visible { outline: 2px solid #ffb23e; } .dis[aria-pressed="true"] svg { fill: currentColor; } .dis.busy { opacity: .45; }
.note { position: fixed; width: max-content; max-width: 250px; padding: 10px 13px; border-radius: 12px; background: rgba(14,16,20,.96); border: 1px solid rgba(255,255,255,.12); box-shadow: 0 10px 30px rgba(0,0,0,.45); color: #f3f5f7; font-size: 13px; line-height: 1.35; opacity: 0; visibility: hidden; transition: opacity .16s, visibility .16s; pointer-events: none; }
.note.on { opacity: 1; visibility: visible; }
.upd { position: fixed; left: 20px; bottom: 20px; width: 290px; display: grid; gap: 4px; padding: 14px 15px; border-radius: 14px; background: rgba(14,16,20,.97); border: 1px solid rgba(255,255,255,.14); box-shadow: 0 10px 34px rgba(0,0,0,.5); color: #f3f5f7; font-size: 13px; line-height: 1.4; }
.upd b { font-size: 14px; } .upd span { color: #b6bec8; } .upd a { text-decoration: none; }
.menu .head { padding: 4px 10px 2px; font-size: 11px; color: #9ca6b1; }
.toast { padding: 7px 13px; border-radius: 99px; background: rgba(0,0,0,.72); color: #fff; font-size: 14px; font-weight: 600; font-variant-numeric: tabular-nums; opacity: 0; transform: translate(-50%, -50%) scale(.96); transition: opacity .18s, transform .18s; pointer-events: none; }
.toast.on { opacity: 1; transform: translate(-50%, -50%); }
.info { opacity: 0; visibility: hidden; pointer-events: none; transition: opacity .16s, visibility .16s; color: #f3f5f7; font-size: 13px; line-height: 1.38; padding: 11px 13px 10px; border-radius: 14px; pointer-events: auto;
  background: rgba(14,16,20,.84); -webkit-backdrop-filter: blur(16px) saturate(1.4); backdrop-filter: blur(16px) saturate(1.4);
  border: 1px solid rgba(255,255,255,.09); box-shadow: 0 6px 24px rgba(0,0,0,.3); }
.info.on { opacity: 1; visibility: visible; pointer-events: auto; }
.min { all: unset; box-sizing: border-box; cursor: pointer; position: absolute; top: 8px; right: 8px; width: 22px; height: 22px; border-radius: 7px; display: inline-flex; align-items: center; justify-content: center; color: #9ca6b1; }
.min:hover { background: rgba(255,255,255,.14); color: #fff; }
.info.mini { padding: 6px 11px 6px 9px; border-radius: 99px; cursor: pointer; white-space: nowrap; }
.pill { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; } .pill svg { color: #9ca6b1; }
.meta { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; padding-right: 26px; }
.who { font-weight: 700; } .date { color: #f3f5f7; font-variant-numeric: tabular-nums; } .ago { color: #ffb23e; font-weight: 600; font-size: 12px; }
.stats { margin-top: 3px; color: #9ca6b1; font-size: 12px; } .muted { color: #9ca6b1; font-size: 12px; }
.cap { margin-top: 7px; white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere; }
.cap .tag { color: #8cc4ff; } .cap .none { color: #9ca6b1; font-style: italic; }
.info.side .cap { max-height: min(56vh, 460px); overflow: auto; overscroll-behavior: contain; padding-right: 4px; }
.info.over .cap { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; cursor: pointer; }
.info.over.open .cap { display: block; max-height: min(40vh, 340px); overflow: auto; overscroll-behavior: contain; }
.acts { display: flex; gap: 4px; margin-top: 8px; }
.info.over .acts { display: none; } .info.over.open .acts { display: flex; }
.act { display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 9px; border-radius: 8px; background: rgba(255,255,255,.09); font-size: 12px; font-weight: 600; color: #e6eaee; }
.act:hover { background: rgba(255,255,255,.17); } .act.done { background: #ffb23e; color: #1a1205; }
`;
  let SHEET = null;
  try { SHEET = new CSSStyleSheet(); SHEET.replaceSync(CSS); } catch (_) { SHEET = null; }
  const STOP = ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'contextmenu'];

  function captionNode(text) {
    const box = h('div', { class: 'cap' });
    if (!text || !text.trim()) { box.append(h('span', { class: 'none', text: 'No caption' })); return box; }
    const lines = text.replace(/\r/g, '').split('\n'); const out = []; let dots = false;
    for (const ln of lines) { if (/^\s*[.•·․]+\s*$/.test(ln)) { if (!dots) out.push(''); dots = true; } else { dots = false; out.push(ln); } }
    const body = out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    const re = /([#@][\p{L}\p{N}_.]*[\p{L}\p{N}_])/gu; let last = 0, m;
    while ((m = re.exec(body))) { if (m.index > last) box.append(body.slice(last, m.index)); box.append(h('span', { class: 'tag', text: m[1] })); last = m.index + m[1].length; }
    if (last < body.length) box.append(body.slice(last));
    return box;
  }
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; } catch (_) {
      const ta = h('textarea', { style: 'position:fixed;opacity:0' }); ta.value = t; document.body.append(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (_) {} ta.remove(); return ok;
    }
  }

  // ------------------------------------------------------------------ the overlay for one post
  class Panel {
    constructor(u) {
      this.u = u; this.c = {}; this.lastInteract = 0; this.drag = false; this.menuOpen = false; this.sig = ''; this.cardH = 120; this.ctlH = 32; this.dock = null; this.frames = 0; this.agoAt = 0; this.taken = 0; this.shown = false;
      this.host = h('div', { 'data-scrub-host': '' });
      this.host.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;z-index:2147483000;pointer-events:none;display:none';
      this.root = this.host.attachShadow({ mode: 'open' });
      if (SHEET) this.root.adoptedStyleSheets = [SHEET]; else this.root.append(h('style', { text: CSS }));
      this.buildControls();
      this.info = h('div', { class: 'info' });
      this.toastEl = h('div', { class: 'toast' }); this.infoHover = false; this.hoverUntil = 0; this.cardW = 120;
      this.info.addEventListener('pointerenter', () => { this.infoHover = true; }); this.info.addEventListener('pointerleave', () => { this.infoHover = false; });
      this.line = h('div', { class: 'line' }, (this.lineFill = h('i')));
      this.dis = h('button', { class: 'dis', title: 'Dislike (D)', 'aria-label': 'Dislike', 'aria-pressed': 'false', onclick: () => this.dislike() }, icon(ICON.down, 24));
      this.note = h('div', { class: 'note', role: 'status' });
      this.root.append(this.dis, this.line, this.ctl, this.info, this.menu, this.toastEl, this.note); // the pop-up goes on top of the bar
      for (const el of [this.ctl, this.info, this.menu, this.dis]) for (const ev of STOP) el.addEventListener(ev, (e) => e.stopPropagation());
      document.body.append(this.host);
    }
    get v() { return this.u.video; }
    destroy() { this.closeMenu(); this.host.remove(); }
    touch() { this.lastInteract = performance.now(); }
    put(el, prop, val) { const k = prop + (el.__id || (el.__id = ++Panel.n)); if (this.c[k] !== val) { this.c[k] = val; el.style[prop] = val; } }
    cls(el, name, on) { const k = 'c:' + name + (el.__id || (el.__id = ++Panel.n)); if (this.c[k] !== !!on) { this.c[k] = !!on; el.classList.toggle(name, !!on); } }
    txt(el, t) { const k = 't' + (el.__id || (el.__id = ++Panel.n)); if (this.c[k] !== t) { this.c[k] = t; el.textContent = t; } }

    buildControls() {
      const btn = (ic, title, fn, extra) => h('button', { class: 'btn', title, 'aria-label': title, onclick: () => { this.touch(); fn(); } }, icon(ic), extra);
      this.rail = h('div', { class: 'rail' }, (this.buf = h('i', { class: 'buf' })), (this.played = h('i', { class: 'played' })));
      this.knob = h('i', { class: 'knob' }); this.tip = h('span', { class: 'tip', text: '0:00' });
      this.seek = h('div', { class: 'seek' }, this.rail, this.knob, this.tip);
      const frac = (e) => { const r = this.seek.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1); };
      const go = (e) => { const v = this.v; if (!v || !isFinite(v.duration)) return; v.currentTime = frac(e) * v.duration; };
      this.seek.addEventListener('pointerdown', (e) => { e.preventDefault(); this.seek.setPointerCapture(e.pointerId); this.drag = true; this.touch(); go(e); });
      this.seek.addEventListener('pointermove', (e) => {
        const v = this.v, f = frac(e); const r = this.seek.getBoundingClientRect();
        this.tip.style.left = clamp(f * r.width, 22, r.width - 22) + 'px'; this.tip.textContent = fmt(f * (v && isFinite(v.duration) ? v.duration : 0));
        if (this.drag) { go(e); this.touch(); }
      });
      const end = () => { this.drag = false; this.touch(); };
      this.seek.addEventListener('pointerup', end); this.seek.addEventListener('pointercancel', end);

      this.backNum = h('span', { text: String(S.skip) }); this.fwdNum = h('span', { text: String(S.skip) });
      this.bBack = h('button', { class: 'btn skip', title: 'Back (J)', 'aria-label': 'Back', onclick: () => this.skip(-S.skip) }, icon(ICON.back), this.backNum);
      this.bFwd = h('button', { class: 'btn skip', title: 'Forward (L)', 'aria-label': 'Forward', onclick: () => this.skip(S.skip) }, this.fwdNum, icon(ICON.fwd));
      this.playIcon = icon(ICON.pause); this.playIcon.classList.add('solid');
      this.bPlay = h('button', { class: 'btn', title: 'Play / pause (K)', 'aria-label': 'Play or pause', onclick: () => { this.touch(); this.toggle(); } }, this.playIcon);
      this.time = h('span', { class: 'time', text: '0:00 / 0:00' });
      this.bSpeed = h('button', { class: 'btn spd', title: 'Speed (< and >)', 'aria-label': 'Playback speed', onclick: () => { this.touch(); this.menuOpen ? this.closeMenu() : this.openMenu(); } }, '1×');
      this.muteIcon = icon(ICON.vol);
      this.bMute = h('button', { class: 'btn', title: 'Mute (M)', 'aria-label': 'Mute', onclick: () => { const v = this.v; if (v) { setMuted(v, !v.muted); this.touch(); } } }, this.muteIcon);
      this.vol = h('input', { class: 'vol', type: 'range', min: '0', max: '1', step: '0.02', 'aria-label': 'Volume' });
      this.vol.addEventListener('input', () => { const v = this.v; if (!v) return; const x = +this.vol.value; if (x > 0) v.volume = x; setMuted(v, x === 0); this.touch(); });
      this.bPip = btn(ICON.pip, 'Picture in picture (P)', () => this.pip());
      this.bCam = btn(ICON.cam, 'Save this frame as PNG', () => this.grab());
      this.bPip.classList.add('extra'); this.bCam.classList.add('extra');
      this.ctl = h('div', { class: 'ctl' }, this.bBack, this.bPlay, this.bFwd, this.seek, this.time, this.bSpeed,
        h('div', { class: 'volwrap' }, this.bMute, this.vol), this.bPip, this.bCam);
      this.menu = h('div', { class: 'menu' });
    }
    skip(dt) { const v = this.v; if (!v || !isFinite(v.duration)) return; v.currentTime = clamp(v.currentTime + dt, 0, Math.max(0, v.duration - 0.05)); this.toast((dt > 0 ? '+' : '−') + Math.abs(dt) + 's'); this.touch(); }
    toggle() { const v = this.v; if (!v) return; if (v.paused) v.play().catch(() => {}); else v.pause(); }
    step(dir) { const v = this.v; if (!v) return; v.pause(); v.currentTime = clamp(v.currentTime + dir / 30, 0, Math.max(0, v.duration - 0.01)); this.toast(dir > 0 ? 'Next frame' : 'Previous frame'); this.touch(); }
    toast(t) { this.toastEl.textContent = t; this.toastEl.classList.add('on'); clearTimeout(this.toastT); this.toastT = setTimeout(() => this.toastEl.classList.remove('on'), 750); }
    openMenu() {
      this.menu.replaceChildren();
      for (const sp of SPEEDS) {
        const b = h('button', { class: Math.abs(sp - V.speed) < 0.01 ? 'cur' : '', 'data-speed': sp, onclick: () => { setSpeed(sp); this.closeMenu(); this.toast(sp + '×'); } }, h('span', { text: sp === 1 ? 'Normal' : sp + '×' }));
        this.menu.append(b);
      }
      const q = h('div', { class: 'more' }, h('div', { class: 'head', text: 'Quality' }));
      for (const [k, label] of QUALITIES) q.append(h('button', { class: S.quality === k ? 'cur' : '', 'data-quality': k, onclick: () => { save({ quality: k }); this.closeMenu(); this.toast(label + ' quality. Refresh to apply here'); } }, h('span', { text: label })));
      this.menu.append(q);
      if (this.size !== 'full') { // buttons that did not fit in the bar
        const more = h('div', { class: 'more' });
        for (const [label, fn] of [['Picture in picture', () => this.pip()], ['Save frame', () => this.grab()]]) more.append(h('button', { onclick: () => { this.closeMenu(); fn(); } }, h('span', { text: label })));
        this.menu.append(more);
      }
      const r = this.bSpeed.getBoundingClientRect();
      this.menu.style.left = r.left + r.width / 2 + 'px'; this.menu.style.bottom = innerHeight - r.top + 8 + 'px'; this.menu.style.top = 'auto'; this.menu.style.maxHeight = Math.max(120, r.top - 16) + 'px'; this.menu.style.overflowY = 'auto';
      this.menu.classList.add('on'); this.menuOpen = true;
      this.outside = (e) => { const p = e.composedPath(); if (!p.includes(this.menu) && !p.includes(this.bSpeed)) this.closeMenu(); };
      window.addEventListener('pointerdown', this.outside, true);
    }
    closeMenu() { this.menu.classList.remove('on'); this.menuOpen = false; if (this.outside) { window.removeEventListener('pointerdown', this.outside, true); this.outside = null; } }
    async pip() {
      const v = this.v; if (!v) return;
      try { if (document.pictureInPictureElement === v) await document.exitPictureInPicture(); else { v.disablePictureInPicture = false; await v.requestPictureInPicture(); } }
      catch (_) { this.toast('Picture in picture not available'); }
    }
    grab() {
      const v = this.v; if (!v || !v.videoWidth) return this.toast('Nothing to capture yet');
      try {
        const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
        c.toBlob((b) => {
          if (!b) return this.toast('Could not grab this frame');
          const a = h('a', { href: URL.createObjectURL(b), download: `scrub-${this.u.code || 'frame'}-${Math.floor(v.currentTime)}s.png` });
          document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); this.toast('Frame saved');
        }, 'image/png');
      } catch (_) { this.toast('Could not grab this frame'); }
    }

    // ---------------- dislike
    say(t) { this.note.textContent = t; this.note.classList.add('on'); clearTimeout(this.noteT); this.noteT = setTimeout(() => this.note.classList.remove('on'), 3500); }
    async dislike() {
      const u = this.u, code = u.findCode(); if (disliking) return;
      if (code && disliked[code]) return this.say('You already disliked this post.');
      const scope = actionScope(u), more = scope && labelled(scope, MORE);
      if (!more) return this.say("Couldn't find Instagram's menu for this post.");
      disliking = true; this.dis.classList.add('busy');
      let r = 'failed'; try { r = await notInterested(more); } catch (_) {}
      // Joint posts and Reels don't list "Unfollow", but a post from someone you don't follow has a Follow button.
      if (r === 'unavailable' && ![...scope.querySelectorAll(BTN)].some((b) => /^follow$/i.test(b.textContent.trim()))) r = 'following';
      disliking = false; this.dis.classList.remove('busy');
      if (r === 'sent') { if (code) rememberDislike(code); this.say('Disliked. Instagram was told you\u2019re not interested.'); }
      else if (r === 'following') this.say("Dislike doesn't work for people you follow.");
      else if (r === 'unavailable') this.say("Dislike doesn't work here. Instagram doesn't offer it on this post.");
      else this.say("That didn't go through. Try again.");
    }
    findRow() { // where Instagram's own like and save buttons are: a row under a post, a column beside a reel
      const s = S.dislike && actionScope(this.u); this.row = null; if (!s) return;
      this.rowLike = labelled(s, LIKE, 20); this.rowSave = labelled(s, SAVE, 20);
      if (this.rowLike && labelled(s, MORE)) { this.row = true; this.put(this.dis, 'color', getComputedStyle(this.rowLike).color); }
    }
    placeDislike() {
      if (this.frames % 15 === 1) this.findRow();
      let on = !!this.row && S.dislike && this.rowLike.isConnected && !this.disCovered;
      if (on) {
        const a = this.rowLike.getBoundingClientRect(), b = this.rowSave && this.rowSave.getBoundingClientRect();
        const flat = b && b.left - a.right > 80; // row: just left of Save. column: just above Like
        const x = flat ? b.left + b.width / 2 - 44 : a.left + a.width / 2, y = flat ? b.top + b.height / 2 : a.top + a.height / 2 - 46;
        on = a.width > 0 && y > 20 && y < innerHeight - 10;
        this.disAt = { x, y };
        this.put(this.dis, 'left', x - 20 + 'px'); this.put(this.dis, 'top', y - 20 + 'px');
        this.put(this.note, 'right', Math.max(12, innerWidth - x - 40) + 'px'); this.put(this.note, 'bottom', innerHeight - y + 26 + 'px');
      }
      this.cls(this.dis, 'on', on);
      const down = !!(this.u.code && disliked[this.u.code]);
      if (this.c.down !== down) { this.c.down = down; this.dis.setAttribute('aria-pressed', String(down)); }
    }

    // ---------------- info card
    infoData() {
      const u = this.u, code = u.findCode(), rec = code ? media.get(code) : null;
      const haveCaption = !!rec && rec.caption !== undefined;
      if (code && S.lookups && !haveCaption && u.lookupFor !== code) { u.lookupFor = code; askPage({ type: 'lookup', code }); }
      return { code, rec, taken: (rec && rec.taken) || u.domTaken || 0, loading: !!(code && S.lookups && !haveCaption && !failed.has(code)), failed: code ? failed.get(code) : null, haveCaption };
    }
    refreshInfo(now) {
      const d = this.infoData(), r = d.rec || {}, u = this.u;
      const sig = [d.code, d.taken, r.caption, r.likes, r.comments, r.plays, r.user, r.location, r.duration, d.loading, d.failed, u.compact, u.onReels, S.infoMin, this.v && this.v.duration | 0].join('\u0001');
      this.hasInfo = !!(d.taken || d.haveCaption || d.loading);
      if (sig !== this.sig) {
        this.sig = sig; this.taken = d.taken; this.dirtyH = true;
        const el = this.info; el.replaceChildren();
        if (S.infoMin) {
          this.agoEl = h('span', { class: 'ago', text: d.taken ? ago(d.taken) : 'Info' });
          const pill = h('div', { class: 'pill', title: 'Show post info (I)' }, icon(ICON.info, 14), this.agoEl);
          el.append(pill); pill.addEventListener('click', () => save({ infoMin: false }));
          this.host.setAttribute('data-code', d.code || ''); return;
        }
        const meta = h('div', { class: 'meta' });
        if (r.user) meta.append(h('span', { class: 'who', text: '@' + r.user }));
        if (d.taken) { meta.append(h('span', { class: 'date', text: fullDate(d.taken) })); this.agoEl = h('span', { class: 'ago', text: ago(d.taken) }); meta.append(this.agoEl); } else this.agoEl = null;
        meta.append(h('button', { class: 'min', title: 'Minimise (I)', 'aria-label': 'Minimise', onclick: () => save({ infoMin: true }) }, icon(ICON.min, 14)));
        el.append(meta);
        const parts = [];
        if (r.plays != null) parts.push(compact(r.plays) + ' plays');
        if (r.likes != null) parts.push(compact(r.likes) + ' likes');
        if (r.comments != null) parts.push(compact(r.comments) + ' comments');
        const dur = (this.v && isFinite(this.v.duration) && this.v.duration) || r.duration; if (dur) parts.push(fmt(dur));
        if (r.location) parts.push(r.location);
        if (parts.length) el.append(h('div', { class: 'stats', text: parts.join(' · ') }));
        if (d.loading) el.append(h('div', { class: 'muted', style: 'margin-top:6px', text: 'Loading caption…' }));
        else if (!d.haveCaption && !d.taken) el.append(h('div', { class: 'muted', text: 'No date or caption available' }));
        if (!u.compact && d.haveCaption) {
          const cap = captionNode(r.caption); el.append(cap);
          const acts = h('div', { class: 'acts' });
          const mk = (ic, label, fn) => { const b = h('button', { class: 'act' }, icon(ic, 14), h('span', { text: label })); b.addEventListener('click', async () => { const ok = await fn(); if (ok) { b.classList.add('done'); b.lastChild.textContent = 'Copied'; setTimeout(() => { b.classList.remove('done'); b.lastChild.textContent = label; }, 1400); } }); return b; };
          if (r.caption) acts.append(mk(ICON.copy, 'Copy caption', () => copyText(r.caption)));
          if (d.code) acts.append(mk(ICON.link, 'Copy link', () => copyText(`https://www.instagram.com/p/${d.code}/`)));
          if (acts.children.length) el.append(acts);
          cap.addEventListener('click', () => this.info.classList.toggle('open'));
        }
      } else if (this.agoEl && now - this.agoAt > 15000) { this.agoAt = now; this.agoEl.textContent = ago(this.taken); }
      this.host.setAttribute('data-code', d.code || '');
    }

    // ---------------- where the bar may sit: level with Instagram's own corner buttons (mute, tagged people), between them
    findDock() {
      const u = this.u, v = u.video, r = u.rect; this.dock = null; if (!v || !r) return;
      const nat = nativeMute(v); let scope = u.el;
      if (scope === v) { scope = nat || v; while (scope.parentElement && !scope.contains(v)) scope = scope.parentElement; if (scope === v) scope = soloScope(v); }
      const bottom = Math.min(r.bottom, innerHeight), mid = r.left + r.width / 2; let l = 0, rt = 0, cy = null;
      for (const b of scope.querySelectorAll('button, [role="button"]')) {
        const q = b.getBoundingClientRect();
        if (!q.width || !q.height || q.width > 48 || q.height > 48 || q.left < r.left - 1 || q.right > r.right + 1 || q.bottom > bottom + 1 || q.top + q.height / 2 < bottom - 56) continue;
        const c = q.top + q.height / 2; if (cy === null || b === nat) cy = c;
        if (q.left + q.width / 2 > mid) rt = Math.max(rt, r.right - q.left); else l = Math.max(l, q.right - r.left);
      }
      if (cy !== null) this.dock = { l, r: rt, up: bottom - cy };
    }

    // A side panel can cover part of the post: whatever we would draw over it stays hidden until it closes.
    checkCover() {
      const u = this.u, r = u.rect; if (!r || !u.node) return;
      const under = this.disAt && !disliking && topAt(this.disAt.x, this.disAt.y); this.disCovered = !!under && floating(under, u.node);
      const c = this.ctl.getBoundingClientRect(), i = this.info.getBoundingClientRect();
      this.ctlCovered = !!u.video && c.width > 0 && [0.02, 0.25, 0.5, 0.75, 0.98].some((f) => u.foreign(c.left + c.width * f, c.top + c.height / 2, r));
      this.infoCovered = i.width > 0 && [0.05, 0.5, 0.95].some((f) => { const t = topAt(i.left + i.width * f, i.top + 12); return !!t && floating(t, u.node); });
    }

    // ---------------- per-frame placement
    update(now) {
      const u = this.u, v = u.video, r = u.rect; if (!r) return;
      this.frames++; this.placeDislike();
      const visTop = Math.max(r.top, 0), visBottom = Math.min(r.bottom, innerHeight);
      const hover = mouse.x >= r.left && mouse.x <= r.right && mouse.y >= visTop && mouse.y <= visBottom;
      const showCtl = S.controls && !!v && !this.ctlCovered && (hover || (v.paused && v.currentTime > 0) || this.drag || this.menuOpen || now - this.lastInteract < 2200);
      if (this.frames % 15 === 1) this.findDock();
      const dk = this.dock, padL = dk && dk.l ? dk.l + 6 : 10, padR = dk && dk.r ? dk.r + 6 : 10;
      const cw = clamp(r.width - padL - padR, 120, 560), ctlTop = visBottom - (dk ? dk.up + this.ctlH / 2 : this.ctlH + 10);
      this.size = cw >= 370 ? 'full' : cw >= 290 ? 'mid' : 'slim';
      this.cls(this.ctl, 'mid', this.size === 'mid'); this.cls(this.ctl, 'slim', this.size === 'slim');
      this.put(this.ctl, 'width', cw + 'px');
      this.put(this.ctl, 'left', r.left + padL + (r.width - padL - padR - cw) / 2 + 'px');
      this.put(this.ctl, 'top', ctlTop + 'px');
      this.cls(this.ctl, 'on', showCtl);
      if (this.frames % 30 === 1) this.ctlH = this.ctl.offsetHeight || 32;
      if (!showCtl && this.menuOpen) this.closeMenu();
      this.host.setAttribute('data-ctl', showCtl ? 'on' : 'off');

      if (v) {
        const dur = v.duration, ok = isFinite(dur) && dur > 0, pct = ok ? clamp(v.currentTime / dur, 0, 1) * 100 : 0;
        this.put(this.played, 'width', pct + '%'); this.put(this.knob, 'left', pct + '%');
        let bufEnd = 0; try { const b = v.buffered; if (b.length) bufEnd = b.end(b.length - 1); } catch (_) {}
        this.put(this.buf, 'width', ok ? clamp(bufEnd / dur, 0, 1) * 100 + '%' : '0%');
        this.txt(this.time, this.size === 'slim' ? fmt(v.currentTime) : `${fmt(v.currentTime)} / ${fmt(ok ? dur : 0)}`);
        if (this.c.paused !== v.paused) { this.c.paused = v.paused; this.playIcon.firstChild.setAttribute('d', v.paused ? ICON.play : ICON.pause); }
        this.txt(this.bSpeed.firstChild, V.speed === 1 ? '1×' : V.speed + '×'); this.cls(this.bSpeed, 'off', V.speed !== 1);
        const muted = v.muted || v.volume === 0;
        if (this.c.muted !== muted) { this.c.muted = muted; this.muteIcon.replaceChildren(...ICON[muted ? 'mute' : 'vol'].split('|').map((d) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); return p; })); }
        if (this.root.activeElement !== this.vol) this.vol.value = muted ? 0 : v.volume;
        this.txt(this.backNum, String(S.skip)); this.txt(this.fwdNum, String(S.skip));
        this.put(this.line, 'left', r.left + 'px'); this.put(this.line, 'width', r.width + 'px'); this.put(this.line, 'top', visBottom - 3 + 'px');
        this.put(this.lineFill, 'width', pct + '%');
      }
      this.cls(this.line, 'on', S.controls && !!v && !showCtl && !this.ctlCovered);

      // info card: right of the post if there is room, else left, else over the bottom of the media
      if (hover || this.infoHover) this.hoverUntil = now + 450;
      const on = S.info && this.hasInfo && !this.infoCovered && (S.infoShow !== 'hover' || now < this.hoverUntil);
      const mini = !!S.infoMin;
      this.cls(this.info, 'on', on); this.cls(this.info, 'mini', mini);
      if (on) {
        const gap = u.onReels ? 96 : 16, roomR = innerWidth - r.right - gap - 12, roomL = r.left - gap - 12;
        let place = 'over';
        if (!u.compact && S.infoMode !== 'overlay') { if (roomR >= 270) place = 'right'; else if (roomL >= 270) place = 'left'; }
        const side = place !== 'over';
        let w = side ? clamp(side && place === 'right' ? roomR : roomL, 270, 360) : clamp(r.width - 20, 220, 460);
        this.cls(this.info, 'side', side); this.cls(this.info, 'over', !side);
        this.put(this.info, 'width', mini ? 'auto' : w + 'px');
        if (this.dirtyH || this.frames % 20 === 0) { this.cardH = this.info.offsetHeight || this.cardH; this.cardW = this.info.offsetWidth || this.cardW; this.dirtyH = false; }
        if (mini) w = this.cardW;
        if (side) {
          const x = place === 'right' ? r.right + gap : r.left - gap - w;
          const y = Math.min(Math.min(Math.max(r.top, 12), Math.max(12, r.bottom - this.cardH)), Math.max(12, innerHeight - 12 - this.cardH));
          this.put(this.info, 'left', x + 'px'); this.put(this.info, 'top', y + 'px'); this.put(this.info, 'bottom', 'auto');
        } else {
          const anchor = v && (showCtl || dk) ? ctlTop - 8 : visBottom - 12; // never over Instagram's corner buttons either
          this.put(this.info, 'left', r.left + 10 + 'px'); this.put(this.info, 'top', 'auto'); this.put(this.info, 'bottom', innerHeight - anchor + 'px');
        }
        this.host.setAttribute('data-place', place);
      } else this.host.setAttribute('data-place', 'none');
      this.put(this.toastEl, 'left', r.left + r.width / 2 + 'px'); this.put(this.toastEl, 'top', (visTop + visBottom) / 2 + 'px');
    }
    show(on) { if (on !== this.shown) { this.shown = on; this.host.style.display = on ? 'block' : 'none'; if (!on) this.closeMenu(); } }
  }
  Panel.n = 0;

  // ------------------------------------------------------------------ main loop
  let primary = null, rafOn = false, ticks = 0;
  const frame = (now) => {
    rafOn = false;
    const live = [...units.values()].filter((u) => u.visible && u.panel);
    if (live.length) { rafOn = true; requestAnimationFrame(frame); } // booked first, so one bad post cannot freeze every bar
    for (const u of live) {
      const r = u.node && u.node.isConnected ? effRect(u.node) : null;
      if (r) { u.rect = r; u.panel.update(now); } else { u.visible = false; u.panel.show(false); }
    }
  };
  // Real ads link out through facebook.com/ads and carry a small "Ad" label. Paid partnerships by people you follow are posts, not ads.
  function isSponsored(a) {
    if (a.querySelector('a[href*="facebook.com/ads/"]')) return true;
    for (const n of a.querySelectorAll('span')) if (!n.firstElementChild && /^(Ad|Sponsored)$/.test(n.textContent.trim())) return true;
    return false;
  }
  function hideAds(now) {
    for (const el of units.keys()) {
      if (el.tagName !== 'ARTICLE') continue;
      if (el.__scrubAd !== true && (!el.__scrubAdAt || now - el.__scrubAdAt > 700)) { el.__scrubAdAt = now; if (isSponsored(el)) el.__scrubAd = true; }
      if (el.__scrubAd) {
        if (S.hideSponsored) { if (el.style.display !== 'none') { el.style.display = 'none'; el.setAttribute('data-scrub-hid', '1'); } }
        else if (el.hasAttribute('data-scrub-hid')) { el.style.display = ''; el.removeAttribute('data-scrub-hid'); }
      }
    }
  }
  function tick() {
    const now = performance.now(); ticks++;
    discover(); hideAds(now);
    let best = null, bestScore = 0;
    for (const u of units.values()) {
      if (stories()) { u.visible = false; continue; }
      u.measure();
      if (u.visible) { const sc = u.area * (u.video && !u.video.paused ? 1.5 : 1); if (sc > bestScore) { bestScore = sc; best = u; } }
    }
    // one overlay per piece of media: nested articles / duplicate containers must not stack two bars
    const vis = [...units.values()].filter((u) => u.visible).sort((a, b) => (b.el.tagName === 'ARTICLE') - (a.el.tagName === 'ARTICLE') || b.area - a.area);
    const kept = [];
    for (const u of vis) {
      if (kept.some((k) => k.node === u.node || k.node.contains(u.node) || u.node.contains(k.node) || iou(k.rect, u.rect) > 0.35)) { u.visible = false; u.reason = 'duplicate'; }
      else kept.push(u);
    }
    best = null; bestScore = 0;
    for (const u of kept) { const sc = u.area * (u.video && !u.video.paused ? 1.5 : 1); if (sc > bestScore) { bestScore = sc; best = u; } }
    primary = best;
    for (const [el, u] of units) {
      if (u.visible) {
        if (!u.panel) u.panel = new Panel(u);
        u.panel.show(true); u.panel.refreshInfo(now); u.panel.checkCover();
      } else if (u.panel) { u.panel.show(false); if (now - u.lastSeen > 3000) u.destroy(); }
    }
    if (!rafOn && [...units.values()].some((u) => u.visible && u.panel)) { rafOn = true; requestAnimationFrame(frame); }
  }

  // ------------------------------------------------------------------ keyboard
  window.addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; }, { capture: true, passive: true });
  const typing = (e) => { const t = (e.composedPath && e.composedPath()[0]) || e.target; if (!t || !t.tagName) return false; const g = t.tagName; return (g === 'INPUT' && t.type !== 'range') || g === 'TEXTAREA' || g === 'SELECT' || t.isContentEditable; };
  function targetUnit() {
    let best = null;
    for (const u of units.values()) if (u.visible && u.rect && mouse.x >= u.rect.left && mouse.x <= u.rect.right && mouse.y >= Math.max(u.rect.top, 0) && mouse.y <= Math.min(u.rect.bottom, innerHeight)) best = u;
    return best || primary;
  }
  window.addEventListener('keydown', (e) => {
    if (!S.keys || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || stories() || typing(e)) return;
    const k = e.key;
    if (k === 'i' || k === 'I') { if (!primary) return; save({ infoMin: !S.infoMin }); e.preventDefault(); e.stopImmediatePropagation(); return; }
    const u = targetUnit();
    if ((k === 'd' || k === 'D') && S.dislike && u && u.panel && u.panel.row) { u.panel.dislike(); e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (!u || !u.video || !u.panel) return;
    const p = u.panel, v = u.video; let handled = true;
    if (k === 'j' || k === 'J') p.skip(-S.skip);
    else if (k === 'l' || k === 'L') p.skip(S.skip);
    else if (k === 'ArrowLeft' && e.shiftKey) p.skip(-5);
    else if (k === 'ArrowRight' && e.shiftKey) p.skip(5);
    else if (k === 'k' || k === 'K') { p.toggle(); p.touch(); }
    else if (k === ',') p.step(-1);
    else if (k === '.') p.step(1);
    else if (k === '<' || k === '[') { const i = SPEEDS.findIndex((s) => s >= V.speed - 0.001); const sp = SPEEDS[Math.max(0, (i < 0 ? SPEEDS.length : i) - 1)]; setSpeed(sp); p.toast(sp + '×'); }
    else if (k === '>' || k === ']') { const i = SPEEDS.findIndex((s) => s > V.speed + 0.001); const sp = SPEEDS[i < 0 ? SPEEDS.length - 1 : i]; setSpeed(sp); p.toast(sp + '×'); }
    else if (/^[0-9]$/.test(k) && !e.shiftKey && isFinite(v.duration)) { v.currentTime = v.duration * (+k / 10); p.toast(k === '0' ? 'Start' : k + '0%'); p.touch(); }
    else if (k === 'm' || k === 'M') { const want = !v.muted; setMuted(v, want); p.toast(want ? 'Muted' : 'Sound on'); p.touch(); }
    else if (k === 'p' || k === 'P') p.pip();
    else handled = false;
    if (handled) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  // ------------------------------------------------------------------ settings live-update + boot
  if (store && chrome.storage.onChanged) chrome.storage.onChanged.addListener((ch) => {
    for (const k in ch) if (k in DEFAULTS) S[k] = ch[k].newValue === undefined ? DEFAULTS[k] : ch[k].newValue;
    if ('quality' in ch) mirrorQuality();
    if ('speed' in ch || 'rememberSpeed' in ch) { if (S.rememberSpeed) { V.speed = +S.speed || 1; document.querySelectorAll('video').forEach((v) => hooked.has(v) && setRate(v)); } }
    dataVersion++;
  });
  function status() {
    const list = [];
    for (const u of units.values()) { const r = u.rect; list.push({ tag: u.el.tagName.toLowerCase(), video: !!u.video, w: r ? Math.round(r.width) : 0, h: r ? Math.round(r.height) : 0, visible: u.visible, reason: u.reason || '?', code: u.code || null, panel: !!u.panel }); }
    return { ok: true, path: location.pathname, videos: document.querySelectorAll('video').length, articles: document.querySelectorAll('article').length, units: units.size,
      showing: [...units.values()].filter((u) => u.visible && u.panel).length, posts: media.size, stories: stories(), units_detail: list.slice(0, 12), settings: S };
  }
  try { chrome.runtime.onMessage.addListener((m, _s, send) => { if (m && m.scrub === 'status') { send(status()); } }); } catch (_) {}
  // ------------------------------------------------------------------ "a new version is out"
  const GUIDE = 'https://lefotugrapher.github.io/scrub/';
  function updateNotice(version) {
    const host = h('div', { 'data-scrub-host': '', 'data-scrub-update': version }); host.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;z-index:2147483001';
    const root = host.attachShadow({ mode: 'open' }); if (SHEET) root.adoptedStyleSheets = [SHEET]; else root.append(h('style', { text: CSS }));
    root.append(h('div', { class: 'upd', role: 'status' }, h('b', { text: `Scrub ${version} is out` }), h('span', { text: 'You have ' + chrome.runtime.getManifest().version + '. Updating takes a minute.' }),
      h('div', { class: 'acts' }, h('a', { class: 'act done', href: GUIDE + '#update', target: '_blank', rel: 'noopener noreferrer', text: 'Get the update', onclick: () => host.remove() }),
        h('button', { class: 'act', text: 'Skip this version', onclick: () => { host.remove(); LOCAL.set({ skippedVersion: version }); } }))));
    document.body.append(host);
  }
  function askForUpdate() {
    try { chrome.runtime.sendMessage({ scrub: 'update-check' }, (r) => { void chrome.runtime.lastError; if (r && r.version && r.version !== r.skipped && !document.querySelector('[data-scrub-update]')) updateNotice(r.version); }); } catch (_) {}
  }

  function boot() {
    askForUpdate();
    discover(); tick(); setInterval(tick, 250);
    window.postMessage({ __scrub: 'sync' }, location.origin);
  }
  if (store) store.get(DEFAULTS, (v) => { Object.assign(S, v); mirrorQuality(); V.speed = S.rememberSpeed ? +S.speed || 1 : 1; boot(); }); else boot();
})();
