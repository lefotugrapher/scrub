const DEFAULTS = {
  controls: true, info: true, infoMode: 'auto', infoShow: 'always', infoMin: false, skip: 10, keys: true,
  rememberSpeed: true, rememberVolume: true, autoUnmute: false, autoNext: false, hideSponsored: true, quality: 'auto', dislike: true, updates: true, count: true, lookups: true,
};
const area = chrome.storage.sync;

function paint(s) {
  document.querySelectorAll('input[data-key]').forEach((el) => { el.checked = !!s[el.dataset.key]; });
  document.querySelectorAll('.seg').forEach((seg) => {
    const cur = String(s[seg.dataset.seg]);
    seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === cur));
  });
}

area.get(DEFAULTS, paint);
document.addEventListener('change', (e) => {
  const k = e.target.dataset && e.target.dataset.key;
  if (k) area.set({ [k]: e.target.checked });
});
document.querySelectorAll('.seg').forEach((seg) => seg.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const v = 'num' in seg.dataset ? +b.dataset.v : b.dataset.v;
  area.set({ [seg.dataset.seg]: v }, () => area.get(DEFAULTS, paint));
}));

// Status of the current tab: is the extension running there, and what does it see?
(function () {
  const box = document.getElementById('status'), txt = document.getElementById('statusText'), copy = document.getElementById('copyDiag');
  try { document.getElementById('ver').textContent = 'v' + chrome.runtime.getManifest().version; } catch (_) {}
  if (!chrome.tabs || !chrome.tabs.query) { box.hidden = true; return; }
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs && tabs[0]; if (!tab) { box.hidden = true; return; }
    chrome.tabs.sendMessage(tab.id, { scrub: 'status' }, (r) => {
      void chrome.runtime.lastError;
      if (!r) { txt.textContent = 'Not running on this tab. Open instagram.com and reload the tab once after installing or updating.'; box.classList.add('bad'); return; }
      const bad = r.units_detail.filter((u) => !u.visible).map((u) => u.reason);
      if (r.stories) txt.textContent = 'Running. Stories are skipped on purpose.';
      else if (r.showing) { txt.textContent = `Running: ${r.showing} post${r.showing > 1 ? 's' : ''} showing controls (${r.videos} videos on the page, ${r.posts} posts' data read).`; box.classList.add('good'); }
      else { txt.textContent = `Running, but nothing qualifies yet: ${r.videos} videos, ${r.units} posts found${bad.length ? ' (' + [...new Set(bad)].join(', ') + ')' : ''}.`; box.classList.add('bad'); }
      copy.hidden = false; copy.onclick = () => navigator.clipboard.writeText(JSON.stringify(r, null, 1)).then(() => { copy.textContent = 'Copied'; });
    });
  });
})();

// Newer version on GitHub? Unpacked extensions re-read their folder on reload, so the last step is one button.
(function () {
  const box = document.getElementById('update'); if (!chrome.runtime || !chrome.runtime.sendMessage) return;
  chrome.runtime.sendMessage({ scrub: 'update-check' }, (r) => {
    void chrome.runtime.lastError; if (!r || !r.version) return;
    document.getElementById('updateText').textContent = `Version ${r.version} is out. You have ${r.mine}.`; box.hidden = false;
  });
  document.getElementById('reload').addEventListener('click', () => chrome.runtime.reload());
})();
