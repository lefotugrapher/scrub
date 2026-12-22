// Records docs/demo.gif from the demo feed: PLAYWRIGHT_CORE=... node scripts/demo-gif.mjs [folder with nicer demo videos]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
import { chromium, CHROME, ROOT } from '../test/lib.mjs'; import { start } from '../demo/server.mjs';
const PORT = 7621, media = process.argv[2], dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gif-')); await start(PORT);
const b = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width: 1000, height: 900 } });
if (media) await p.route('**/media/*.mp4', (r) => { // answer byte ranges, or seeking jumps back to the start
  const data = fs.readFileSync(path.join(media, path.basename(new URL(r.request().url()).pathname))), m = /bytes=(\d+)-(\d*)/.exec(r.request().headers().range || 'bytes=0-');
  const from = +m[1], to = m[2] ? +m[2] : data.length - 1;
  return r.fulfill({ status: 206, body: data.subarray(from, to + 1), headers: { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${from}-${to}/${data.length}` } });
});
await p.goto(`http://localhost:${PORT}/`);
await p.addStyleTag({ content: '.note{display:none} .feed{margin-left:60px} .media video{max-height:520px;width:100%;object-fit:cover} #cur{position:fixed;z-index:2147483646;width:26px;height:26px;margin:-3px 0 0 -5px;pointer-events:none}' });
await p.evaluate(() => { const c = document.createElement('div'); c.id = 'cur'; c.setAttribute('data-scrub-host', ''); c.innerHTML = '<svg viewBox="0 0 24 24"><path d="M5 2.5v17l4.6-4.2 2.9 6.4 2.8-1.3-2.9-6.2h6.1z" fill="#fff" stroke="#111" stroke-width="1.4"/></svg>'; document.body.append(c); addEventListener('mousemove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; }, true); scrollTo(0, 0); });
await p.waitForTimeout(3000);
let n = 0, x = 620, y = 640; const snap = async (k = 1) => { for (let i = 0; i < k; i++) { await p.screenshot({ path: path.join(dir, String(n++).padStart(4, '0') + '.png'), clip: { x: 40, y: 20, width: 860, height: 640 } }); await p.waitForTimeout(45); } };
const where = (sel) => p.evaluate((s) => { const r = document.querySelector('[data-scrub-host][data-code="DaDemoReel1"]').shadowRoot.querySelector(s).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);
const go = async (t, k = 7) => { const a = x, c = y; for (let i = 1; i <= k; i++) { const e = 1 - (1 - i / k) ** 3; x = a + (t.x - a) * e; y = c + (t.y - c) * e; await p.mouse.move(x, y); await snap(); } };
const click = async (sel, hold = 5) => { await go(await where(sel)); await p.mouse.down(); await p.mouse.up(); await snap(hold); };
await p.mouse.move(x, y); await snap(3); await go({ x: 300, y: 330 }); await snap(4);
await click('.btn[aria-label="Forward"]', 6); await click('.btn.spd', 5); await click('.menu button[data-speed="2"]', 7); await click('.dis', 16);
await b.close();
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', '11', '-i', path.join(dir, '%04d.png'), '-vf', 'scale=760:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=160:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle', path.join(ROOT, 'docs/demo.gif')]);
console.log(n, 'frames', (fs.statSync(path.join(ROOT, 'docs/demo.gif')).size / 1e6).toFixed(1) + ' MB'); process.exit(0);
