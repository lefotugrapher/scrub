// Real instagram.com, logged out: does unmuting from our bar survive a loop, and is Instagram's button left uncovered?
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { chromium, CHROME, ROOT } from './lib.mjs';
const EXT = fs.realpathSync(path.join(ROOT, 'extension'));
const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'scrubm-')), { executablePath: CHROME, headless: true, viewport: { width: 1280, height: 900 }, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
const page = await ctx.newPage();
await page.goto('https://www.instagram.com' + (process.argv[2] || '/p/Df4F0s3yuDM/'), { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForSelector('video', { timeout: 12000 }).catch(() => {}); await page.waitForTimeout(2500);
const dec = page.getByText('Decline optional cookies'); if (await dec.count()) { await dec.first().click(); await page.waitForTimeout(1500); }
const cl = page.locator('[role=dialog] svg[aria-label="Close"]'); if (await cl.count()) { await cl.first().click({ force: true }).catch(() => {}); await page.waitForTimeout(1000); }
const state = () => page.evaluate(() => {
  const v = document.querySelector('video'); if (!v) return { url: location.href, video: false };
  const R = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
  const b = document.querySelector('[role=slider] [role=button]'), c = [...document.querySelectorAll('[data-scrub-host]')].filter((h) => h.style.display === 'block').map((h) => h.shadowRoot.querySelector('.ctl'))[0], m = c && c.querySelector('[aria-label="Mute"]');
  return { video: R(v), muted: v.muted, paused: v.paused, t: +v.currentTime.toFixed(1), icon: document.querySelector('svg[aria-label^="Audio"]')?.getAttribute('aria-label'), native: b && R(b), bar: c && [...R(c), c.className], mute: m && R(m) };
});
let s = await state(); console.log('before', JSON.stringify(s));
if (s.video) {
  await page.mouse.move((s.video[0] + s.video[2]) / 2, (s.video[1] + s.video[3]) / 2); await page.waitForTimeout(700); s = await state(); console.log('hover', JSON.stringify(s));
  if (s.mute) { await page.mouse.click((s.mute[0] + s.mute[2]) / 2, (s.mute[1] + s.mute[3]) / 2); await page.waitForTimeout(500); console.log('unmuted', JSON.stringify(await state()));
    await page.evaluate(() => { const v = document.querySelector('video'); v.currentTime = Math.max(0, v.duration - 0.5); }); await page.waitForTimeout(4000); console.log('after loop', JSON.stringify(await state())); }
}
await page.screenshot({ path: path.join(ROOT, 'test/shots/real-mute.png') }); await ctx.close();
