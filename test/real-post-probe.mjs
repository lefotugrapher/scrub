// Probe: open a public logged-out post on real instagram.com with the extension and report what it sees.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { chromium, CHROME, ROOT } from './lib.mjs';
const EXT = fs.realpathSync(path.join(ROOT, 'extension'));
const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'scrubp-')), { executablePath: CHROME, headless: true, viewport: { width: 1280, height: 900 }, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--autoplay-policy=no-user-gesture-required'] });
const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
const profile = process.argv[2] || 'natgeo';
await page.goto(`https://www.instagram.com/${profile}/`, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch((e) => console.log('goto', e.message.slice(0, 80)));
await page.waitForTimeout(6000);
const links = await page.evaluate(() => [...document.querySelectorAll('a[href*="/reel/"], a[href*="/p/"]')].map((a) => a.getAttribute('href')).slice(0, 5));
console.log('profile links', links);
const target = process.argv[3] || links.find((l) => l.includes('/reel/')) || links[0];
if (!target) { console.log('no links; url', page.url(), await page.title()); process.exit(0); }
await page.goto('https://www.instagram.com' + target, { waitUntil: 'domcontentloaded', timeout: 45000 });
await page.waitForTimeout(5000);
const dec = page.getByText('Decline optional cookies'); if (await dec.count()) { await dec.first().click(); await page.waitForTimeout(3000); }
const cl = page.locator('[role=dialog] [aria-label="Close"], [role=dialog] svg[aria-label="Close"]'); if (await cl.count()) { await cl.first().click({ force: true }).catch(() => {}); await page.waitForTimeout(1500); }
await page.mouse.move(470, 400); await page.waitForTimeout(1500);
const rep = await page.evaluate(() => ({
  url: location.href, videos: [...document.querySelectorAll('video')].map((v) => { const r = v.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), inArticle: !!v.closest('article'), inDialog: !!v.closest('[role=dialog]'), inMain: !!v.closest('main'), src: (v.currentSrc || v.src || '').slice(0, 30), dur: v.duration }; }),
  articles: document.querySelectorAll('article').length, main: document.querySelectorAll('main').length, dialogs: document.querySelectorAll('[role=dialog]').length,
  dialogsNow: document.querySelectorAll('[role=dialog]').length, topAtCenter: (() => { const v = document.querySelector('video'); if (!v) return null; const r = v.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return t ? t.tagName + '.' + (t.className || '').toString().slice(0, 30) + ' inVideoParentChain=' + [v.parentElement, v.parentElement?.parentElement, v.parentElement?.parentElement?.parentElement].map((e) => e && e.contains(t)).join(',') : null; })(),
  dlg: [...document.querySelectorAll('[role=dialog]')].map((d) => { const r = d.getBoundingClientRect(); const v = document.querySelector('video'); const vr = v && v.getBoundingClientRect(); const t = vr && document.elementFromPoint(vr.left + vr.width / 2, vr.top + vr.height / 2); return { rect: [r.x, r.y, r.width, r.height].map(Math.round), hasT: !!(t && d.contains(t)), txt: d.textContent.slice(0, 60), hasVideo: !!(v && d.contains(v)) }; }),
  hosts: [...document.querySelectorAll('[data-scrub-host]')].map((h) => ({ disp: h.style.display, code: h.dataset.code, place: h.dataset.place, ctl: h.dataset.ctl })), hooked: !!window.__scrubHooked,
}));
console.log(JSON.stringify(rep, null, 1)); console.log('errs', errs);
await page.screenshot({ path: path.join(ROOT, 'test/shots/real-probe.png') });
await ctx.close();
