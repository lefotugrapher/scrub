// End-to-end test. Loads the real unpacked extension into Chrome for Testing, serves the fake feed
// as https://www.instagram.com/ (so the manifest's match patterns apply), and drives the real UI.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium, CHROME, ROOT } from './lib.mjs';
import { start, stats } from '../demo/server.mjs';

// No argument: run the four independent parts side by side, each with its own browser, profile and server.
const PART = process.argv[2];
if (!PART) {
  const runs = await Promise.all(['1', '2', '3', '4'].map((n) => new Promise((done) => {
    const c = spawn(process.execPath, [fileURLToPath(import.meta.url), n]); let o = '';
    c.stdout.on('data', (d) => { o += d; }); c.stderr.on('data', (d) => { o += d; }); c.on('close', (code) => done({ n, o, code }));
  })));
  const text = runs.map((r) => `-- part ${r.n}${r.code ? ' (failed)' : ''}\n${r.o.trim()}`).join('\n\n') + '\n';
  fs.writeFileSync(path.join(ROOT, 'test', 'last-run.txt'), text); console.log(text);
  process.exit(runs.some((r) => r.code) ? 1 : 0);
}
const PORT = 7610 + +PART;
const EXT = fs.realpathSync(path.join(ROOT, 'extension'));
const SHOTS = path.join(ROOT, 'test', 'shots'); fs.mkdirSync(SHOTS, { recursive: true });
const srv = await start(PORT);

// Chrome derives an unpacked extension's id from its path.
const EXT_ID = crypto.createHash('sha256').update(EXT).digest('hex').slice(0, 32).replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)));

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'scrub-'));
const ctx = await chromium.launchPersistentContext(profile, {
  executablePath: CHROME, headless: true, viewport: { width: 1440, height: 900 },
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--autoplay-policy=no-user-gesture-required'],
});
await ctx.route('https://www.instagram.com/**', async (route) => {
  const url = new URL(route.request().url());
  const target = `http://localhost:${PORT}${url.pathname}${url.search}`;
  const res = await route.fetch({ url: target });
  if (url.pathname === '/' || url.pathname.startsWith('/stories/') || url.pathname === '/explore/') {
    // the real extension provides these three, not the page
    let body = (await res.text()).replace(/<script src="\/(shim|ext\/injected|ext\/content)\.js"><\/script>/g, '');
    return route.fulfill({ response: res, body });
  }
  return route.fulfill({ response: res });
});

let pass = 0, fail = 0; const out = [];
const check = (name, cond, detail = '') => { (cond ? pass++ : fail++); out.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  -> ' + detail}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const settings = await ctx.newPage();
await settings.goto(`chrome-extension://${EXT_ID}/popup.html`);
const setCfg = (c) => settings.evaluate((c) => new Promise((r) => chrome.storage.sync.set(c, r)), c);
const getCfg = () => settings.evaluate(() => new Promise((r) => chrome.storage.sync.get(null, r)));
check('extension loaded (popup page opens on the derived id)', (await settings.title()) !== undefined && (await settings.locator('input[data-key="controls"]').count()) === 1);
await setCfg({ speed: 1, hideSponsored: false, infoMode: 'auto', infoShow: 'always', infoMin: false, skip: 10 });

const errors = [];
await settings.goto(`chrome-extension://${EXT_ID}/popup.html`);

const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('https://www.instagram.com/');

// helpers that reach into our open shadow roots
const host = (code) => page.locator(`[data-scrub-host][data-code="${code}"]`);
const inShadow = (code, sel) => page.evaluate(([code, sel]) => { const h = document.querySelector(`[data-scrub-host][data-code="${code}"]`); const el = h && h.shadowRoot.querySelector(sel); return el ? el.textContent : null; }, [code, sel]);
const attr = (code, a) => page.evaluate(([code, a]) => document.querySelector(`[data-scrub-host][data-code="${code}"]`)?.getAttribute(a), [code, a]);
const vid = (nth, expr) => page.evaluate(([n, e]) => { const v = document.querySelectorAll('video')[n]; return Function('v', 'return ' + e)(v); }, [nth, expr]);
const clickShadow = async (code, sel) => { const box = await page.evaluate(([code, sel]) => { const h = document.querySelector(`[data-scrub-host][data-code="${code}"]`); const r = h.shadowRoot.querySelector(sel).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, [code, sel]); await page.mouse.click(box.x, box.y); };
const hoverVideo = async (nth) => { const r = await page.evaluate((n) => { const b = document.querySelectorAll('video')[n].getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 3 }; }, nth); await page.mouse.move(r.x, r.y); await sleep(350); };

await page.waitForSelector('[data-scrub-host][data-code="DaDemoReel1"]', { state: 'attached', timeout: 15000 });
if (PART === '1') {
// ---------- 1. info card, data straight from the feed payload
await page.waitForSelector('[data-scrub-host][data-code="DaDemoReel1"]', { state: 'attached', timeout: 15000 });
await sleep(600);
const card1 = (await inShadow('DaDemoReel1', '.info')) || '';
check('feed post: author shown', card1.includes('@demo.kitchen'), card1);
check('feed post: exact date shown', /2026/.test(card1) && /\d{1,2}:\d{2}/.test(card1), card1);
check('feed post: caption shown, dot-spam collapsed', card1.includes('Dinner prep') && card1.includes('#cooking') && !/\n\s*\.\s*\n/.test(card1), card1);
check('feed post: counts shown', /13K plays/.test(card1) && /310 likes/.test(card1), card1);
check('wide screen -> card sits beside the post', (await attr('DaDemoReel1', 'data-place')) === 'right', await attr('DaDemoReel1', 'data-place'));
await page.screenshot({ path: path.join(SHOTS, '1-feed-side-card.png') });

// ---------- 2. video controls
await page.evaluate(() => { const v = document.querySelectorAll('video')[0]; v.currentTime = 2; v.play(); });
await hoverVideo(0);
check('hover shows the control bar', (await attr('DaDemoReel1', 'data-ctl')) === 'on');
await page.screenshot({ path: path.join(SHOTS, '2-controls.png') });

const docClicks0 = await page.evaluate(() => window.__docClicks);
const t0 = await vid(0, 'v.currentTime');
await clickShadow('DaDemoReel1', '.btn[title^="Forward"]');
await sleep(300);
const t1 = await vid(0, 'v.currentTime');
check('+10s button seeks forward ~10s', t1 - t0 > 9 && t1 - t0 < 11.5, `${t0} -> ${t1}`);
await clickShadow('DaDemoReel1', '.btn[title^="Back"]');
await sleep(300);
const t2 = await vid(0, 'v.currentTime');
check('-10s button seeks back ~10s', t1 - t2 > 9 && t1 - t2 < 11.5, `${t1} -> ${t2}`);

const seekBox = await page.evaluate(() => { const h = document.querySelector('[data-scrub-host][data-code="DaDemoReel1"]'); const r = h.shadowRoot.querySelector('.seek').getBoundingClientRect(); return { x: r.x, y: r.y + r.height / 2, w: r.width }; });
await page.mouse.click(seekBox.x + seekBox.w * 0.75, seekBox.y);
await sleep(250);
const t3 = await vid(0, 'v.currentTime');
check('clicking the seek bar at 75% jumps to ~18s', Math.abs(t3 - 18) < 1.6, String(t3));
await page.mouse.move(seekBox.x + seekBox.w * 0.2, seekBox.y); await page.mouse.down(); await page.mouse.move(seekBox.x + seekBox.w * 0.4, seekBox.y, { steps: 6 }); await page.mouse.up();
await sleep(250);
const t4 = await vid(0, 'v.currentTime');
check('dragging the seek bar scrubs to ~9.6s', Math.abs(t4 - 9.6) < 1.6, String(t4));

check('clicks on our bar never reach Instagram (no page click, no pause)', (await page.evaluate(() => window.__docClicks)) === docClicks0 && (await vid(0, '!v.paused')), `${docClicks0} vs ${await page.evaluate(() => window.__docClicks)}`);

await clickShadow('DaDemoReel1', '.btn.spd');
await sleep(150);
check('speed menu lists speeds', (await page.evaluate(() => document.querySelector('[data-scrub-host][data-code="DaDemoReel1"]').shadowRoot.querySelectorAll('.menu button[data-speed]').length)) === 10);
await clickShadow('DaDemoReel1', '.menu button[data-speed="2"]');
await sleep(250);
check('picking 2x sets playbackRate', (await vid(0, 'v.playbackRate')) === 2, String(await vid(0, 'v.playbackRate')));
await page.mouse.move(5, 5);
await sleep(300);
check('speed is saved', (await getCfg()).speed === 2, JSON.stringify(await getCfg()));
await page.screenshot({ path: path.join(SHOTS, '3-speed-2x.png') });

// ---------- 3. keyboard
await hoverVideo(0);
let a = await vid(0, 'v.currentTime'); await page.keyboard.press('l'); await sleep(250); let b = await vid(0, 'v.currentTime');
check('L skips forward 10s', b - a > 9 && b - a < 12, `${a} -> ${b}`);
await page.keyboard.press('Shift+>'); await sleep(200);
check('> steps speed 2x -> 2.5x', (await vid(0, 'v.playbackRate')) === 2.5, String(await vid(0, 'v.playbackRate')));
await page.keyboard.press('['); await page.keyboard.press('['); await sleep(200);
check('[ steps speed down', (await vid(0, 'v.playbackRate')) === 1.75, String(await vid(0, 'v.playbackRate')));
await page.keyboard.press('5'); await sleep(250);
check('5 jumps to 50%', Math.abs((await vid(0, 'v.currentTime')) - 12) < 1.5, String(await vid(0, 'v.currentTime')));
await page.keyboard.press('k'); await sleep(150);
check('K pauses', await vid(0, 'v.paused'));
a = await vid(0, 'v.currentTime'); await page.keyboard.press('.'); await sleep(150); b = await vid(0, 'v.currentTime');
check('. steps one frame while paused', b > a && b - a < 0.2, `${a} -> ${b}`);
await page.keyboard.press('k'); await sleep(150);
check('K resumes', await vid(0, '!v.paused'));

// ---------- 4. speed carries over to the next video
await page.evaluate(() => document.querySelectorAll('article')[1].scrollIntoView({ block: 'center' }));
await sleep(900);
check('speed persists on the next video', Math.abs((await vid(1, 'v.playbackRate')) - 1.75) < 0.01, String(await vid(1, 'v.playbackRate')));
await page.screenshot({ path: path.join(SHOTS, '4-second-video.png') });

// ---------- 5. post whose data was NOT in the feed: extension looks it up
await page.evaluate(() => document.querySelectorAll('article')[3].scrollIntoView({ block: 'center' }));
await sleep(2200);
const card4 = (await inShadow('DdDemoReel4', '.info')) || '';
check('lookup: caption fetched for a post missing from the feed', card4.includes('One more take'), card4);
check('lookup: date + author filled in', /2026/.test(card4) && card4.includes('@demo.comedy'), card4);
check('lookup: exactly one API call made', stats.infoCalls === 1, String(stats.infoCalls));
await page.screenshot({ path: path.join(SHOTS, '5-looked-up-post.png') });

// ---------- 6. photo post gets info too (no controls)
await page.evaluate(() => document.querySelectorAll('article')[2].scrollIntoView({ block: 'center' }));
await sleep(900);
check('photo post: caption card shown', ((await inShadow('DcDemoPhoto', '.info')) || '').includes('Photo post'));
check('photo post: no control bar', (await attr('DcDemoPhoto', 'data-ctl')) === 'off');

}
if (PART === '2') {
// ---------- 7. info position follows the screen width
await page.setViewportSize({ width: 900, height: 900 }); await sleep(900);
await page.evaluate(() => document.querySelectorAll('article')[0].scrollIntoView({ block: 'center' })); await sleep(900);
check('narrow screen -> card moves onto the video', (await attr('DaDemoReel1', 'data-place')) === 'over', await attr('DaDemoReel1', 'data-place'));
await page.screenshot({ path: path.join(SHOTS, '6-narrow-overlay.png') });
await page.setViewportSize({ width: 1440, height: 900 }); await sleep(600);

// ---------- 8. sponsored posts + settings live-update
check('sponsored post visible by default', await page.evaluate(() => getComputedStyle(document.querySelectorAll('article')[4]).display !== 'none'));
await setCfg({ hideSponsored: true }); await sleep(900);
const adState = () => page.evaluate(() => [...document.querySelectorAll('.feed > article')].map((a) => ({ who: a.querySelector('.u').textContent, off: getComputedStyle(a).display === 'none' })));
check('ad blocker hides both kinds of ad and nothing else', (await adState()).filter((a) => a.off).map((a) => a.who).join() === 'demo.shop,demo.cars', JSON.stringify(await adState()));
check('hide sponsored hides the ad', await page.evaluate(() => getComputedStyle(document.querySelectorAll('article')[4]).display === 'none'));
await setCfg({ hideSponsored: false }); await sleep(900);
check('...and brings it back when turned off', await page.evaluate(() => getComputedStyle(document.querySelectorAll('article')[4]).display !== 'none'));

await setCfg({ info: false }); await sleep(600);
check('turning the card off hides it', (await attr('DaDemoReel1', 'data-place')) === 'none' || !(await page.evaluate(() => document.querySelector('[data-scrub-host][data-place]:not([data-place="none"])'))));
await setCfg({ info: true, controls: false }); await sleep(600);
await page.evaluate(() => document.querySelectorAll('article')[0].scrollIntoView({ block: 'center' })); await sleep(700); await hoverVideo(0);
check('turning controls off hides the bar', (await attr('DaDemoReel1', 'data-ctl')) === 'off');
await setCfg({ controls: true });

// ---------- 8b. card: only on hover, and minimise
await page.evaluate(() => document.querySelectorAll('article')[0].scrollIntoView({ block: 'center' })); await sleep(700);
await page.mouse.move(5, 5);
await setCfg({ infoShow: 'always', infoMin: false }); await sleep(700);
check('card visible without hover by default', (await attr('DaDemoReel1', 'data-place')) !== 'none');
await setCfg({ infoShow: 'hover' }); await sleep(900);
check('"only on hover": card hidden when the pointer is away', (await attr('DaDemoReel1', 'data-place')) === 'none');
await hoverVideo(0); await sleep(300);
check('"only on hover": card shows when the pointer is over the post', (await attr('DaDemoReel1', 'data-place')) === 'right');
// move from the video onto the card itself: it must stay
const cardPos = await page.evaluate(() => { const r = document.querySelector('[data-scrub-host][data-code="DaDemoReel1"]').shadowRoot.querySelector('.info').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 20 }; });
await page.mouse.move(cardPos.x, cardPos.y, { steps: 8 }); await sleep(700);
check('"only on hover": card stays while the pointer is on the card', (await attr('DaDemoReel1', 'data-place')) === 'right');
await page.screenshot({ path: path.join(SHOTS, '7-hover-card.png') });
await page.mouse.move(5, 5); await sleep(900);
check('"only on hover": card goes away again', (await attr('DaDemoReel1', 'data-place')) === 'none');
await setCfg({ infoShow: 'always' }); await sleep(700);
await clickShadow('DaDemoReel1', '.min'); await sleep(500);
check('minimise button shrinks the card to a pill', await page.evaluate(() => { const i = document.querySelector('[data-scrub-host][data-code="DaDemoReel1"]').shadowRoot.querySelector('.info'); return i.classList.contains('mini') && !!i.querySelector('.pill') && !i.querySelector('.cap'); }));
check('minimised state is saved', (await getCfg()).infoMin === true);
const pillBox = await page.evaluate(() => { const r = document.querySelector('[data-scrub-host][data-code="DaDemoReel1"]').shadowRoot.querySelector('.info').getBoundingClientRect(); return { w: r.width, h: r.height }; });
check('the pill is small', pillBox.w < 160 && pillBox.h < 40, JSON.stringify(pillBox));
await page.screenshot({ path: path.join(SHOTS, '8-minimised.png') });
await clickShadow('DaDemoReel1', '.pill'); await sleep(500);
check('clicking the pill expands the card', await page.evaluate(() => !!document.querySelector('[data-scrub-host][data-code="DaDemoReel1"]').shadowRoot.querySelector('.info .cap')) && (await getCfg()).infoMin === false);
await hoverVideo(0); await page.keyboard.press('i'); await sleep(500);
check('I key minimises', (await getCfg()).infoMin === true);
await page.keyboard.press('i'); await sleep(500);
check('I key expands again', (await getCfg()).infoMin === false);

// ---------- 8c. a modal dialog over the post hides our overlay; closing it brings it back
await page.evaluate(() => document.querySelectorAll('article')[0].scrollIntoView({ block: 'center' })); await sleep(700);
await page.evaluate(() => { const d = document.createElement('div'); d.id = 'fakeModal'; d.setAttribute('role', 'dialog'); d.style.cssText = 'position:fixed;inset:0;background:#000c;z-index:99999'; document.body.append(d); });
await sleep(800);
check('modal dialog over the feed hides the overlay', await page.evaluate(() => [...document.querySelectorAll('[data-scrub-host]')].every((h) => h.style.display === 'none')));
await page.evaluate(() => document.getElementById('fakeModal').remove()); await sleep(800);
check('...and it returns when the dialog closes', (await attr('DaDemoReel1', 'data-place')) !== undefined && await page.evaluate(() => [...document.querySelectorAll('[data-scrub-host]')].some((h) => h.style.display === 'block')));

// ---------- 8d. real-site layouts: oversized video, clipped carousel slide, nested articles
const rectOf = (sel, inner) => page.evaluate(([sel, inner]) => { const r = document.querySelector(sel).getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; }, [sel, inner]);
await setCfg({ infoShow: 'always' });
await page.evaluate(() => document.querySelector('.media.clip').scrollIntoView({ block: 'center' })); await sleep(900);
const clipVideo = await page.evaluate(() => [...document.querySelectorAll('video')].indexOf(document.querySelector('.media.clip video')));
await hoverVideo(clipVideo); await sleep(400);
const wrap = await rectOf('.media.clip');
const ctlR = await page.evaluate(() => { const h = document.querySelector('[data-scrub-host][data-code="DfClIpViDe0"]'); const r = h.shadowRoot.querySelector('.ctl').getBoundingClientRect(); return { t: r.top, b: r.bottom, l: r.left, r: r.right }; });
check('oversized video: control bar stays inside the frame that crops it', ctlR.b <= wrap.b + 1 && ctlR.t >= wrap.t - 1 && ctlR.l >= wrap.l - 1 && ctlR.r <= wrap.r + 1, JSON.stringify({ ctlR, wrap }));
await page.screenshot({ path: path.join(SHOTS, '9-oversized-video.png') });

await page.evaluate(() => document.querySelector('ul img').closest('article').scrollIntoView({ block: 'center' })); await sleep(1000);
const car = await page.evaluate(() => { const art = [...document.querySelectorAll('article')].find((a) => a.querySelector('ul img')); const m = art.querySelector('.media').getBoundingClientRect(); const h = document.querySelector('[data-scrub-host][data-code="DgCaRoUsEl1"]'); const i = h && h.shadowRoot.querySelector('.info').getBoundingClientRect(); return { m: [m.left, m.top, m.right, m.bottom], i: i && [i.left, i.top, i.right, i.bottom], place: h && h.dataset.place }; });
check('carousel: card sits beside the visible frame, not over the clipped slide', car.place === 'right' && car.i && car.i[0] >= car.m[2] && Math.abs(car.i[1] - Math.max(car.m[1], 12)) < 40, JSON.stringify(car));
await page.screenshot({ path: path.join(SHOTS, '10-carousel.png') });
await page.setViewportSize({ width: 900, height: 900 }); await sleep(900);
const car2 = await page.evaluate(() => { const art = [...document.querySelectorAll('article')].find((a) => a.querySelector('ul img')); const m = art.querySelector('.media').getBoundingClientRect(); const h = document.querySelector('[data-scrub-host][data-code="DgCaRoUsEl1"]'); const i = h.shadowRoot.querySelector('.info').getBoundingClientRect(); return { m: [m.left, m.top, m.right, m.bottom], i: [i.left, i.top, i.right, i.bottom], place: h.dataset.place }; });
check('carousel (narrow): card sits on the visible frame', car2.place === 'over' && car2.i[0] >= car2.m[0] - 1 && car2.i[2] <= car2.m[2] + 1 && car2.i[3] <= car2.m[3] + 1 && car2.i[1] >= car2.m[1] - 1, JSON.stringify(car2));
await page.setViewportSize({ width: 1440, height: 900 }); await sleep(600);

await page.evaluate(() => document.querySelector('article article').scrollIntoView({ block: 'center' })); await sleep(1000);
const shown = await page.evaluate(() => [...document.querySelectorAll('[data-scrub-host][data-code="DhNeStEdArT"]')].filter((h) => h.style.display === 'block').length);
check('nested articles: one overlay per video, not two', shown === 1, String(shown));
const overlapping = await page.evaluate(() => { const hs = [...document.querySelectorAll('[data-scrub-host]')].filter((h) => h.style.display === 'block'); const infos = hs.map((h) => h.shadowRoot.querySelector('.line.on, .ctl.on')).filter(Boolean).map((e) => e.getBoundingClientRect()); let n = 0; for (let i = 0; i < infos.length; i++) for (let j = i + 1; j < infos.length; j++) { const a = infos[i], b = infos[j]; if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) n++; } return n; });
check('no two control bars overlap on screen', overlapping === 0, String(overlapping));

}
if (PART === '3') {
// ---------- 8e. mute goes through Instagram's own button, and that button is never covered
await page.evaluate(() => document.querySelectorAll('article')[0].scrollIntoView({ block: 'center' })); await sleep(900); await hoverVideo(0);
const sound = () => page.evaluate(() => ({ muted: document.querySelectorAll('video')[0].muted, ig: window.__igMuted, paused: document.querySelectorAll('video')[0].paused }));
const reRender = async () => { await page.evaluate(() => { document.querySelectorAll('video')[0].currentTime = 1; }); await sleep(400); };
await clickShadow('DaDemoReel1', '.btn[aria-label="Mute"]'); await sleep(400); await reRender();
let snd = await sound();
check('unmute from our bar lasts and Instagram agrees', !snd.muted && !snd.ig && !snd.paused, JSON.stringify(snd));
await clickShadow('DaDemoReel1', '.btn[aria-label="Mute"]'); await sleep(400); await reRender();
snd = await sound();
check('mute from our bar lasts and Instagram agrees', snd.muted && snd.ig, JSON.stringify(snd));
await page.keyboard.press('m'); await sleep(400); await reRender(); snd = await sound();
check('M key unmutes for good', !snd.muted && !snd.ig, JSON.stringify(snd));
// element and Instagram disagree (something else touched video.muted): one press must still do what it says
await page.evaluate(() => { window.__igMuted = true; }); await page.keyboard.press('m'); await sleep(500); await reRender(); snd = await sound();
check('mute works even when Instagram was out of sync', snd.muted && snd.ig, JSON.stringify(snd));

const native = () => page.evaluate(() => { const b = document.querySelector('.mute > div'), r = b.getBoundingClientRect(); const c = document.querySelector('[data-scrub-host][data-code="DaDemoReel1"]').shadowRoot.querySelector('.ctl').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, top: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b, h: c.height, overlap: c.left < r.right && r.left < c.right && c.top < r.bottom && r.top < c.bottom, on: document.querySelector('[data-scrub-host][data-code="DaDemoReel1"]').dataset.ctl }; });
await hoverVideo(0); await sleep(300);
const nat = await native();
check("Instagram's mute button is not covered by the bar", nat.on === 'on' && nat.top && !nat.overlap, JSON.stringify(nat));
check('bar is one compact row', nat.h <= 36, String(nat.h));
await page.mouse.click(nat.x, nat.y); await sleep(300); snd = await sound();
check("clicking Instagram's own mute button works", !snd.muted && !snd.ig, JSON.stringify(snd));
await page.screenshot({ path: path.join(SHOTS, '11-compact-bar.png') });
const fits = async (w) => { await page.evaluate((w) => { document.querySelector('.feed').style.width = w + 'px'; }, w); await sleep(700); await hoverVideo(0); await sleep(400);
  return page.evaluate(() => { const c = document.querySelector('[data-scrub-host][data-code="DaDemoReel1"]').shadowRoot.querySelector('.ctl'), r = c.getBoundingClientRect(); const kids = [...c.querySelectorAll('.btn, .seek, .time')].map((e) => e.getBoundingClientRect()).filter((k) => k.width); return { w: r.width, seek: c.querySelector('.seek').getBoundingClientRect().width, spill: kids.some((k) => k.right > r.right + 0.5 || k.left < r.left - 0.5) }; }); };
for (const w of [470, 340, 260]) { const f = await fits(w); check(`${w}px video: buttons stay inside the bar, seek bar usable`, !f.spill && f.seek >= 50, JSON.stringify(f)); await page.screenshot({ path: path.join(SHOTS, `12-width-${w}.png`) }); }
await page.evaluate(() => { document.querySelector('.feed').style.width = ''; }); await sleep(500);

// ---------- 8g. clicking into a reel and back. Instagram moves the SAME <video> into the reels page and back again,
// and leaves the feed in the DOM underneath. A bar may only ever show on a video the person can see.
await page.evaluate(() => {
  const V = [...document.querySelectorAll('video')];
  window.openReel = (i) => { const v = V[i]; v.__home = v.parentElement; const l = document.createElement('div'); l.id = 'layer'; l.style.cssText = 'position:fixed;inset:0;background:#000;z-index:50';
    l.innerHTML = '<div style="position:relative;width:412px;height:734px;margin:40px auto;overflow:hidden"><div role="slider" aria-label="Adjust volume" style="position:absolute;right:12px;bottom:12px"><div role="button" style="width:28px;height:28px"></div></div></div>';
    document.body.append(l); l.firstChild.prepend(v); v.play(); };
  window.closeReel = (i) => { V[i].__home.prepend(V[i]); document.getElementById('layer').remove(); V[i].play(); };
});
const bars = () => page.evaluate(() => [...document.querySelectorAll('[data-scrub-host]')].filter((h) => h.style.display === 'block' && h.dataset.ctl === 'on').map((h) => {
  const c = h.shadowRoot.querySelector('.ctl').getBoundingClientRect(); const t = document.elementsFromPoint(c.left + c.width / 2, c.top - 6).find((e) => !e.closest('[data-scrub-host]'));
  return { time: h.shadowRoot.querySelector('.time').textContent, onVideo: !!t && t.tagName === 'VIDEO', layer: !!(t && t.closest('#layer')) }; }));
const hoverMid = async () => { await page.mouse.move(720, 300); await page.mouse.move(722, 330); await sleep(700); };
await page.evaluate(() => { document.querySelectorAll('article')[0].scrollIntoView({ block: 'start' }); }); await sleep(500); await hoverMid();
let bs = await bars();
check('link-wrapped feed video: hover shows its bar before any click', bs.length === 1 && bs[0].onVideo, JSON.stringify(bs));
await page.evaluate(() => openReel(0)); await sleep(2400); await hoverMid(); bs = await bars();
check('opened reel: one bar, on the reel, none from the feed underneath', bs.length === 1 && bs[0].onVideo && bs[0].layer, JSON.stringify(bs));
await page.evaluate(() => closeReel(0)); await sleep(2400); await hoverMid(); bs = await bars();
check('back in the feed: hover still shows exactly one bar', bs.length === 1 && bs[0].onVideo && !bs[0].layer, JSON.stringify(bs));
snd = await sound(); await page.keyboard.press('m'); await sleep(400); await reRender(); const snd2 = await sound();
check('mute still works after the video moved there and back', snd2.ig === !snd.ig && snd2.muted === snd2.ig, JSON.stringify({ snd, snd2 }));
let stray = [];
for (let i = 1; i < 8; i++) { await page.evaluate((i) => document.querySelectorAll('article')[i].scrollIntoView({ block: 'center' }), i); await page.mouse.move(5, 5); await sleep(400); stray.push(...(await bars()).filter((b) => !b.onVideo)); }
check('scrolling on: no bar floats over something else', stray.length === 0, JSON.stringify(stray));
await page.evaluate(() => { const a = document.querySelectorAll('article')[0]; a.scrollIntoView({ block: 'center' }); const i = new Image(); i.id = 'cover'; i.src = '/media/photo.jpg'; i.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:3'; a.querySelector('.media').append(i); a.querySelector('video').pause(); }); await sleep(2400); await hoverMid(); bs = await bars();
check('photo in front of an idle video: no bar', bs.length === 0, JSON.stringify(bs));
await page.evaluate(() => document.getElementById('cover').remove()); await sleep(500);
await page.evaluate(() => { const v = document.querySelectorAll('video')[1]; v.pause(); v.closest('article').scrollIntoView({ block: 'center' }); }); await sleep(300);
await page.evaluate(() => { const v = document.querySelectorAll('video')[1]; v.pause(); v.currentTime = 6; }); await page.mouse.move(5, 5); await sleep(2600); bs = await bars();
check('a video paused part-way keeps its bar without hovering', bs.length === 1 && bs[0].onVideo, JSON.stringify(bs));

// ---------- 8h. a side panel (notifications, search) slides over part of the video
const drawer = (css) => page.evaluate((css) => { document.getElementById('drawer')?.remove(); if (!css) return; const d = document.createElement('div'); d.id = 'drawer'; d.style.cssText = 'position:fixed;top:0;bottom:0;background:#0b0f14;z-index:60;' + css; d.innerHTML = '<div style="height:100%">Notifications</div>'; document.body.append(d); }, css);
const drawn = () => page.evaluate(() => { const o = []; for (const h of document.querySelectorAll('[data-scrub-host]')) if (h.style.display === 'block') for (const s of ['.ctl', '.line', '.info']) if (h.shadowRoot.querySelector(s + '.on')) o.push(s); return o; });
await page.evaluate(() => { const v = document.querySelectorAll('video')[0]; v.closest('article').scrollIntoView({ block: 'center' }); v.play(); }); await page.mouse.move(5, 5); await sleep(2400);
await page.mouse.move(850, 300); await page.mouse.move(852, 330); await sleep(500);
check('before the panel opens: bar and card are there', (await drawn()).includes('.ctl') && (await drawn()).includes('.info'), JSON.stringify(await drawn()));
await drawer('left:0;width:720px'); await sleep(600); let dr = await drawn();
check('side panel over half the video: no bar or progress line on top of it', !dr.includes('.ctl') && !dr.includes('.line'), JSON.stringify(dr));
check('...the card beside the video, clear of the panel, stays', dr.includes('.info'), JSON.stringify(dr));
await drawer('right:0;width:440px'); await sleep(600); dr = await drawn();
check('side panel over the card: card hides', !dr.includes('.info'), JSON.stringify(dr));
await drawer(null); await sleep(600); dr = await drawn();
check('panel closed: bar and card come back', dr.includes('.ctl') && dr.includes('.info'), JSON.stringify(dr));

}
if (PART === '4') {
// ---------- 8i. video quality: the page hook trims Instagram's list of versions before its player reads it
const rep = (label, w, kb, codecs = 'avc1.4d401f') => `<Representation id="${label}" bandwidth="${kb}000" codecs="${codecs}" mimeType="video/mp4" width="${w}" height="${w * 2}" FBQualityLabel="${label}p"><BaseURL>https://x/${label}.mp4</BaseURL></Representation>`;
const mpd = `<MPD><Period><AdaptationSet contentType="video">${rep(240, 720, 200)}${rep(480, 720, 500)}${rep(720, 720, 1100)}${rep(1080, 1080, 3000)}</AdaptationSet><AdaptationSet contentType="video">${rep(2160, 2160, 9000, 'nope.1')}</AdaptationSet><AdaptationSet contentType="audio"><Representation id="a" bandwidth="64000" mimeType="audio/mp4" codecs="mp4a.40.2"></Representation></AdaptationSet></Period></MPD>`;
const parsed = () => page.evaluate((mpd) => { const x = JSON.parse(JSON.stringify({ data: { items: [{ code: 'abcdefg', video_dash_manifest: mpd }] } })).data.items[0].video_dash_manifest; return { ids: [...x.matchAll(/Representation id="(\w+)"/g)].map((m) => m[1]).join(), same: x === mpd, valid: !new DOMParser().parseFromString(x, 'text/xml').querySelector('parsererror') }; }, mpd);
const pickQ = async (q) => { await page.evaluate(() => document.querySelectorAll('article')[0].scrollIntoView({ block: 'center' })); await sleep(500); await hoverVideo(0); await clickShadow('DaDemoReel1', '.btn.spd'); await sleep(250); await clickShadow('DaDemoReel1', `.menu button[data-quality="${q}"]`); await sleep(400); };
let ql = await parsed();
check('quality Auto: Instagram data is untouched', ql.same, JSON.stringify(ql));
await pickQ('best'); ql = await parsed();
check('quality Best: only the top playable version is left, sound kept', ql.ids === '1080,a' && ql.valid, JSON.stringify(ql));
check('quality is saved', (await getCfg()).quality === 'best', JSON.stringify(await getCfg()));
await setCfg({ quality: 'saver' }); await sleep(400); ql = await parsed();
check('quality Data saver (set from the popup): 480p, sound kept', ql.ids === '480,a' && ql.valid, JSON.stringify(ql));
check('single-version and broken lists are left alone', await page.evaluate(() => ['<MPD><Representation id="1" width="5"></Representation></MPD>', 'junk', ''].every((m) => JSON.parse(JSON.stringify({ video_dash_manifest: m })).video_dash_manifest === m)));
await pickQ('auto'); ql = await parsed();
check('back to Auto: untouched again', ql.same, JSON.stringify(ql));
await setCfg({ speed: 1 });
const menuFit = await page.evaluate(async () => { const h = document.querySelector('[data-scrub-host][data-code="DaDemoReel1"]'); h.shadowRoot.querySelector('.btn.spd').click(); const r = h.shadowRoot.querySelector('.menu').getBoundingClientRect(); h.shadowRoot.querySelector('.btn.spd').click(); return { t: r.top, h: r.height }; });
check('menu fits on screen', menuFit.t >= 0, JSON.stringify(menuFit));

// ---------- 8j. dislike: our button, Instagram's own "Not interested" behind it
const dis = (code) => page.evaluate((code) => { const h = document.querySelector(`[data-scrub-host][data-code="${code}"]`), b = h && h.shadowRoot.querySelector('.dis'), r = b && b.getBoundingClientRect(), n = h && h.shadowRoot.querySelector('.note'); return { shown: !!b && b.classList.contains('on') && getComputedStyle(b).visibility === 'visible', pressed: !!b && b.getAttribute('aria-pressed') === 'true', note: n && n.classList.contains('on') ? n.textContent : '', y: r && r.top + 20, sent: [...window.__notInterested], menu: !!document.getElementById('menu'), seen: window.__menuSeen }; }, code);
const toPost = async (i) => { await page.evaluate((i) => document.querySelectorAll('article')[i].scrollIntoView({ block: 'end' }), i); await page.evaluate(() => scrollBy(0, 30)); await page.mouse.move(5, 5); await sleep(900); };
await toPost(0); let dk = await dis('DaDemoReel1');
const saveY = await page.evaluate(() => { const r = document.querySelector('svg[aria-label="Save"]').getBoundingClientRect(); return r.top + r.height / 2; });
check('dislike button sits in the action row', dk.shown && Math.abs(dk.y - saveY) < 3 && !dk.pressed, JSON.stringify({ dk, saveY }));
await clickShadow('DaDemoReel1', '.dis'); await sleep(1200); dk = await dis('DaDemoReel1');
check('dislike presses "Not interested" once, for that post', dk.sent.join() === 'DaDemoReel1' && dk.pressed && !dk.menu, JSON.stringify(dk));
check('the menu never flashes on screen', dk.seen === 0, JSON.stringify(dk));
await clickShadow('DaDemoReel1', '.dis'); await sleep(900); dk = await dis('DaDemoReel1');
check('clicking again does not send it twice', dk.sent.length === 1 && /already/i.test(dk.note), JSON.stringify(dk));
await toPost(1); await clickShadow('DbDemoReel2', '.dis'); await sleep(1200); dk = await dis('DbDemoReel2');
check('someone you follow: pop-up says it does not work, nothing sent, menu closed', /people you follow/i.test(dk.note) && dk.sent.length === 1 && !dk.pressed && !dk.menu, JSON.stringify(dk));
check('the pop-up is drawn on top of the bar', await page.evaluate(() => document.querySelector('[data-scrub-host][data-code="DbDemoReel2"]').shadowRoot.lastElementChild.className.includes('note')));
await toPost(5); await clickShadow('DfClIpViDe0', '.dis'); await sleep(1200); dk = await dis('DfClIpViDe0');
check('joint post by someone you follow: same pop-up', /people you follow/i.test(dk.note) && !dk.menu, JSON.stringify(dk));
await toPost(2); check('photo posts get the button too', (await dis('DcDemoPhoto')).shown);
await page.keyboard.press('d'); await sleep(1200); dk = await dis('DcDemoPhoto');
check('D dislikes the post you are looking at', dk.sent.join() === 'DaDemoReel1,DcDemoPhoto' && dk.pressed, JSON.stringify(dk));
await setCfg({ dislike: false }); await sleep(600); check('turning dislike off hides the button', !(await dis('DcDemoPhoto')).shown); await setCfg({ dislike: true });
await page.reload(); await sleep(2500); check('a disliked post is remembered after a refresh', await (async () => { await toPost(0); return (await dis('DaDemoReel1')).pressed; })());

// ---------- 8f. explore / search / profile grids: tiles are previews, leave them alone
const ex = await ctx.newPage(); ex.on('pageerror', (e) => errors.push(String(e)));
await setCfg({ speed: 2 });
await ex.goto('https://www.instagram.com/explore/'); await sleep(1800); await ex.mouse.move(400, 180); await sleep(500);
const grid = await ex.evaluate(() => ({ tiles: document.querySelectorAll('a video').length, hosts: [...document.querySelectorAll('[data-scrub-host]')].filter((h) => h.style.display !== 'none').length, rates: [...new Set([...document.querySelectorAll('video')].map((v) => v.playbackRate))] }));
check('explore grid: no bars on the tiles', grid.tiles === 12 && grid.hosts === 0, JSON.stringify(grid));
check('explore grid: previews are not sped up', grid.rates.length === 1 && grid.rates[0] === 1, JSON.stringify(grid));
await ex.screenshot({ path: path.join(SHOTS, '13-explore-grid.png') }); await ex.close(); await setCfg({ speed: 1 });

// ---------- 8k. update check (GitHub is faked inside the service worker)
const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 5000 });
const fake = (body, status = 200) => sw.evaluate(([body, status]) => { self.__asked = []; self.fetch = async (u) => { self.__asked.push(String(u)); if (status === 0) throw new Error('offline'); return new Response(JSON.stringify(body), { status }); }; }, [body, status]);
const ask = (force) => sw.evaluate(async (f) => ({ ...(await checkForUpdate(f)), badge: await chrome.action.getBadgeText({}), asked: self.__asked }), force);
const mine = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'))).version;
await fake({ tag_name: 'v' + mine }); let up = await ask(true);
check('update check: same version, nothing shown', up.version === null && up.badge === '' && up.asked.filter((u) => u.includes('api.github')).length === 1, JSON.stringify(up));
await fake({ tag_name: 'v1.0.9' }); check('older release is not an update', (await ask(true)).version === null);
await fake({ message: 'Not Found' }, 404); check('GitHub 404: quiet', (await ask(true)).version === null);
await fake({}, 0); check('offline: quiet', (await ask(true)).version === null);
await fake({ tag_name: 'v9.0.0<img>' }); check('odd release names are ignored', (await ask(true)).version === null);
await fake({ tag_name: 'v9.10.0' }); up = await ask(true);
check('new version: found, badge on the icon', up.version === '9.10.0' && up.badge === 'NEW', JSON.stringify(up));
await fake({ tag_name: 'v9.10.0' }); up = await ask(false);
check('asked at most once a day', up.asked.length === 0 && up.version === '9.10.0', JSON.stringify(up));
const up1 = await ctx.newPage(); await up1.goto('https://www.instagram.com/'); await sleep(1500);
const note = () => up1.evaluate(() => { const e = document.querySelector('[data-scrub-update]'); return e && { text: e.shadowRoot.querySelector('.upd').textContent, href: e.shadowRoot.querySelector('a').href }; });
let nt = await note(); check('Instagram shows one update notice with the guide link', !!nt && nt.text.includes('9.10.0') && nt.href === 'https://lefotugrapher.github.io/scrub/#update', JSON.stringify(nt));
await up1.screenshot({ path: path.join(SHOTS, '14-update.png') });
await up1.evaluate(() => document.querySelector('[data-scrub-update]').shadowRoot.querySelector('button').click()); await sleep(300); await up1.reload(); await sleep(1500);
check('skipping a version keeps it quiet', (await note()) === null); await up1.close();
await settings.reload(); await sleep(400); check('popup shows the update steps', await settings.evaluate(() => !document.getElementById('update').hidden && document.getElementById('updateText').textContent.includes('9.10.0')));
await settings.setViewportSize({ width: 320, height: 1000 }); await settings.screenshot({ path: path.join(SHOTS, '15-popup-update.png') });
// anonymous count: one plain request a day, and only if allowed
const uncount = () => sw.evaluate(async () => { const { update } = await chrome.storage.local.get('update'); delete update.counted; await chrome.storage.local.set({ update }); });
const pings = (r) => r.asked.filter((u) => u.includes('active.txt'));
await uncount(); await fake({ tag_name: 'v1.0.0' });
const many = await sw.evaluate(async () => { await Promise.all([checkForUpdate(true), checkForUpdate(false), checkForUpdate(true)]); return { asked: self.__asked }; });
check('active count: once a day even with several tabs', pings(many).length === 1, JSON.stringify(many));
check('active count: the address carries nothing about the person', pings(many)[0] === 'https://github.com/lefotugrapher/scrub/releases/latest/download/active.txt', String(pings(many)));
await uncount(); await setCfg({ count: false }); await fake({ tag_name: 'v1.0.0' }); check('active count: off means no request', pings(await ask(true)).length === 0); await setCfg({ count: true });
const { total, addDay, chart } = await import('../scripts/active-installs.mjs');
const rel = (n) => [{ assets: [{ name: 'active.txt', download_count: n }, { name: 'scrub.zip', download_count: 99 }] }, { assets: [{ name: 'active.txt', download_count: 5 }] }];
let hist = addDay([], '2026-12-21', total(rel(10))); hist = addDay(hist, '2026-12-22', total(rel(22))); hist = addDay(hist, '2026-12-22', total(rel(27)));
check('daily figure is the change in the total, across releases, safe to rerun', hist.length === 2 && hist[1].active === 17, JSON.stringify(hist));
check('chart is valid', await page.evaluate((x) => !new DOMParser().parseFromString(x, 'image/svg+xml').querySelector('parsererror'), chart(hist)));
await uncount(); await sw.evaluate(async () => { const { update } = await chrome.storage.local.get('update'); update.counted = new Date().toISOString().slice(0, 10); await chrome.storage.local.set({ update }); });
await setCfg({ updates: false }); await fake({ tag_name: 'v9.11.0' }); up = await ask(true);
check('turned off: GitHub is never asked', up.asked.length === 0 && up.version === null && up.badge === '', JSON.stringify(up)); await setCfg({ updates: true });

// ---------- 9. stories are left alone
const st = await ctx.newPage();
await st.goto('https://www.instagram.com/stories/someone/1/'); await sleep(1500);
check('stories page: no overlays at all', (await st.evaluate(() => [...document.querySelectorAll('[data-scrub-host]')].filter((h) => h.style.display !== 'none').length)) === 0);

}
check('no page errors', errors.filter((e) => !/favicon|ERR_|Failed to load resource/.test(e)).length === 0, errors.join(' | '));

console.log(out.join('\n') + `\n\n${pass} passed, ${fail} failed`);
await ctx.close(); srv.close();
process.exit(fail ? 1 : 0);
