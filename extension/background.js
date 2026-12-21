// Scrub — update check and anonymous active-install count. The extension is installed by hand, so the browser never updates it. At most once a day, while
// you use Instagram, ask GitHub for the newest release number. A plain public request: no account, no id, nothing about you.
const REPO = 'lefotugrapher/scrub';
const today = () => new Date().toISOString().slice(0, 10); // UTC day
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };

let running = Promise.resolve(); // one at a time, so several tabs opening together still count once
const checkForUpdate = (force) => (running = running.catch(() => {}).then(() => check(force)));
async function check(force) {
  const { updates = true, count = true } = await chrome.storage.sync.get({ updates: true, count: true });
  const { update = {}, skippedVersion = null } = await chrome.storage.local.get({ update: {}, skippedVersion: null });
  const mine = chrome.runtime.getManifest().version;
  if (updates && (force || update.day !== today())) {
    update.day = today(); // also after a failure, so a blocked network is not asked again and again
    try {
      const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' });
      const m = res.ok && String((await res.json()).tag_name).match(/^v?(\d+\.\d+\.\d+)$/); // only a version number is ever used
      if (m) update.latest = m[1];
    } catch (_) {}
    await chrome.storage.local.set({ update });
  }
  // Anonymous count of active installs: once a day, fetch a tiny file from the release. GitHub adds one to that file's
  // public download total. No id, no version, no account, and the answer is not even read. Off switch in the settings.
  if (count && update.counted !== today()) {
    update.counted = today(); await chrome.storage.local.set({ update });
    try { await fetch(`https://github.com/${REPO}/releases/latest/download/active.txt`, { mode: 'no-cors', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' }); } catch (_) {}
  }
  const found = updates && update.latest && newer(update.latest, mine) ? update.latest : null;
  await chrome.action.setBadgeText({ text: found ? 'NEW' : '' });
  if (found) await chrome.action.setBadgeBackgroundColor({ color: '#f29a1f' });
  return { version: found, mine, skipped: skippedVersion };
}
self.checkForUpdate = checkForUpdate;

chrome.runtime.onMessage.addListener((m, _sender, send) => {
  if (!m || m.scrub !== 'update-check') return;
  checkForUpdate(!!m.force).then(send, () => send({ version: null }));
  return true; // answers later
});
chrome.runtime.onInstalled.addListener(() => { checkForUpdate(false).catch(() => {}); });
