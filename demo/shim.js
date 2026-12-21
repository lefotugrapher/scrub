// Demo-only: gives the extension scripts a fake chrome.storage so they run on a plain localhost page.
(() => {
  if (window.chrome && chrome.storage && chrome.runtime && chrome.runtime.id) return;
  const KEY = 'scrub-demo-settings';
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
  const listeners = [];
  const area = {
    get(defaults, cb) { const s = read(); const out = { ...defaults, ...s }; if (cb) cb(out); return Promise.resolve(out); },
    set(obj, cb) {
      const old = read(); const next = { ...old, ...obj }; localStorage.setItem(KEY, JSON.stringify(next));
      const changes = {}; for (const k in obj) changes[k] = { oldValue: old[k], newValue: obj[k] };
      listeners.forEach((l) => l(changes, 'sync')); if (cb) cb(); return Promise.resolve();
    },
  };
  window.addEventListener('storage', (e) => { if (e.key !== KEY) return; const o = JSON.parse(e.oldValue || '{}'), n = JSON.parse(e.newValue || '{}'); const ch = {}; for (const k of new Set([...Object.keys(o), ...Object.keys(n)])) if (o[k] !== n[k]) ch[k] = { oldValue: o[k], newValue: n[k] }; listeners.forEach((l) => l(ch, 'sync')); });
  window.chrome = window.chrome || {};
  chrome.storage = { sync: area, local: area, onChanged: { addListener: (f) => listeners.push(f) } };
  chrome.runtime = chrome.runtime || {};
  window.__SCRUB_DEMO = true;
})();
