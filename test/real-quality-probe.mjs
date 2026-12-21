// Real instagram.com, logged out: pick a quality in our menu, refresh, and see which version the player really plays.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { chromium, CHROME, ROOT } from './lib.mjs';
const EXT = fs.realpathSync(path.join(ROOT, 'extension')), url = 'https://www.instagram.com' + (process.argv[2] || '/reel/Dd8TBg3ucoq/');
const run = async (q) => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'scrubq-')), { executablePath: CHROME, headless: true, viewport: { width: 1280, height: 900 }, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
  const p = await ctx.newPage(); const ready = async () => { await p.waitForFunction(() => document.querySelector('video')?.videoWidth > 0, null, { timeout: 20000 }); await p.waitForTimeout(2500);
    const dec = p.getByText('Decline optional cookies'); if (await dec.count()) { await dec.first().click(); await p.waitForTimeout(1200); }
    const cl = p.locator('[role=dialog] svg[aria-label="Close"]'); if (await cl.count()) { await cl.first().click({ force: true }).catch(() => {}); await p.waitForTimeout(1200); } };
  await p.goto(url, { waitUntil: 'domcontentloaded' }); await ready();
  await p.evaluate((q) => { const h = [...document.querySelectorAll('[data-scrub-host]')].find((h) => h.style.display === 'block'); h.shadowRoot.querySelector('.btn.spd').click(); h.shadowRoot.querySelector(`[data-quality="${q}"]`).click(); }, q);
  await p.waitForTimeout(300); await p.reload({ waitUntil: 'domcontentloaded' }); await ready();
  const r = await p.evaluate(() => { const v = document.querySelector('video'); return { saved: localStorage.getItem('scrub-quality'), size: v.videoWidth + 'x' + v.videoHeight, t: +v.currentTime.toFixed(1), error: v.error && v.error.code }; });
  await ctx.close(); return JSON.stringify(r);
};
console.log((await Promise.all(['auto', 'best', 'saver'].map((q) => run(q).catch((e) => q + ' ' + e.message.split('\n')[0])))).join('\n'));
process.exit(0);
