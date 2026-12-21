// Takes the README photos from the demo feed: PLAYWRIGHT_CORE=... node test/readme-photos.mjs [folder with nicer demo videos]
import fs from 'node:fs'; import path from 'node:path';
import { chromium, CHROME, ROOT } from './lib.mjs'; import { start } from '../demo/server.mjs';
const PORT = 7620, media = process.argv[2]; await start(PORT);
const b = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const c = await b.newContext({ viewport: { width: 1100, height: 900 }, deviceScaleFactor: 2 });
if (media) await c.route('**/media/*.mp4', (r) => { const f = path.join(media, path.basename(new URL(r.request().url()).pathname)); return fs.existsSync(f) ? r.fulfill({ path: f, contentType: 'video/mp4' }) : r.continue(); });
const p = await c.newPage(); await p.goto(`http://localhost:${PORT}/`); await p.addStyleTag({ content: '.note{display:none}' }); await p.waitForTimeout(1800);
const art = (i) => p.evaluate((i) => { const a = document.querySelectorAll('article')[i]; a.scrollIntoView({ block: 'center' }); }, i);
const shot = (name, clip) => p.screenshot({ path: path.join(ROOT, 'docs', name), clip });
const press = (sel) => p.evaluate((s) => { const h = [...document.querySelectorAll('[data-scrub-host]')].find((h) => h.dataset.ctl === 'on'); h.shadowRoot.querySelector(s).click(); }, sel);
await art(0); await p.evaluate(() => { document.querySelector('video').currentTime = 8; }); await p.mouse.move(550, 400); await p.waitForTimeout(1200);
await shot('hover-bar.png', { x: 295, y: 60, width: 805, height: 780 });
await press('.btn.spd'); await p.waitForTimeout(300); await shot('speed-menu.png', { x: 295, y: 260, width: 520, height: 580 }); await press('.btn.spd');
await p.evaluate(() => { document.querySelector('.feed').style.width = '300px'; }); await art(0); await p.mouse.move(550, 400); await p.waitForTimeout(1200); await shot('narrow.png', { x: 380, y: 130, width: 340, height: 660 });
await p.goto(`http://localhost:${PORT}/explore/`); await p.waitForTimeout(1500); await p.mouse.move(300, 200); await p.waitForTimeout(500); await shot('explore-grid.png', { x: 110, y: 30, width: 880, height: 600 });
await b.close(); process.exit(0);
