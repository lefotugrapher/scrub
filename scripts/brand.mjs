// Draws everything with the logo in it: extension icons, README banner, download button and install pictures.
// PLAYWRIGHT_CORE=... node scripts/brand.mjs
import fs from 'node:fs'; import path from 'node:path';
import { chromium, CHROME, ROOT } from '../test/lib.mjs';
const logo = fs.readFileSync(path.join(ROOT, 'docs/logo.svg'), 'utf8'), at = (s) => logo.replace('<svg ', `<svg width="${s}" height="${s}" `);
const b = await chromium.launch({ executablePath: CHROME });
const draw = async (file, w, h, html, scale = 2) => {
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
  await p.setContent(`<style>*{box-sizing:border-box}body{margin:0;font-family:-apple-system,"SF Pro Display","Segoe UI",system-ui,sans-serif;color:#f5f3ef}svg{display:block}</style>${html}`);
  await p.screenshot({ path: path.join(ROOT, file), omitBackground: true }); await p.close();
};
for (const s of [16, 32, 48, 128]) await draw(`extension/icons/icon${s}.png`, s, s, at(s), 1);
await draw('docs/icon.png', 128, 128, at(128));
const ic = (d) => `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#f5f3ef" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
await draw('docs/banner.png', 1280, 440, `<div style="width:1280px;height:440px;border-radius:32px;background:#101114;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:0">
  <div style="display:flex;align-items:center;gap:30px">${at(132)}<div style="font-size:128px;font-weight:800;letter-spacing:-.055em;line-height:1">Scrub</div></div>
  <div style="font-size:33px;color:#b9b5ad;margin-top:24px">The buttons Instagram forgot to add</div>
  <div style="margin-top:42px;width:780px;height:62px;border-radius:18px;background:#1d1f24;border:1px solid #34373e;display:flex;align-items:center;gap:20px;padding:0 22px;font-size:20px;font-weight:600">
    ${ic('M7 5h3.6v14H7zM13.4 5H17v14h-3.6z')}<div style="flex:1;height:8px;border-radius:9px;background:#44474f;position:relative"><i style="position:absolute;inset:0 38% 0 0;border-radius:9px;background:#ffb23e"></i><i style="position:absolute;left:62%;top:-7px;width:22px;height:22px;margin-left:-11px;border-radius:50%;background:#fff"></i></div><span style="color:#b9b5ad">0:14 / 0:24</span><span style="color:#ffb23e">2×</span>${ic('M7 3.5v11M7 14.5H4.2A1.2 1.2 0 0 1 3 13.3V4.7a1.2 1.2 0 0 1 1.2-1.2H17a2 2 0 0 1 2 1.6l1.4 7a2 2 0 0 1-2 2.4H13.5l.9 4a1.8 1.8 0 0 1-3.3 1.3L7 14.5')}
  </div></div>`);
await draw('docs/download.png', 420, 84, `<div style="width:420px;height:84px;border-radius:20px;background:#ffb23e;color:#1c1203;display:flex;align-items:center;justify-content:center;gap:14px;font-size:30px;font-weight:750;letter-spacing:-.01em"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#1c1203" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5v12M6.5 10.5 12 16l5.5-5.5M4 20.5h16"/></svg>Download Scrub</div>`);
const win = (inner) => `<div style="width:760px;height:250px;border-radius:20px;background:#202124;overflow:hidden;border:1px solid #3a3c41"><div style="height:52px;background:#2b2c30;display:flex;align-items:center;gap:8px;padding:0 18px">${['#ff5f57', '#febc2e', '#28c840'].map((c) => `<i style="width:12px;height:12px;border-radius:50%;background:${c}"></i>`).join('')}<div style="margin-left:14px;flex:1;height:32px;border-radius:16px;background:#1a1b1e;font-size:16px;display:flex;align-items:center;padding:0 16px">chrome://extensions</div></div>${inner}</div>`;
await draw('docs/step-2.png', 760, 250, win(`<div style="height:62px;display:flex;align-items:center;justify-content:space-between;padding:0 24px;font-size:20px"><b>Extensions</b><span style="display:flex;align-items:center;gap:12px;padding:9px 14px;border-radius:14px;outline:3px solid #ffb23e">Developer mode<i style="width:42px;height:24px;border-radius:99px;background:#8ab4f8;position:relative"><i style="position:absolute;right:3px;top:3px;width:18px;height:18px;border-radius:50%;background:#17305c"></i></i></span></div><div style="padding:34px 24px;text-align:right;color:#ffb23e;font-size:20px;font-weight:650">Turn this on, top right ↑</div>`));
await draw('docs/step-3.png', 760, 250, win(`<div style="height:198px;padding:18px"><div style="height:100%;border:3px dashed #ffb23e;border-radius:16px;display:flex;align-items:center;justify-content:center;gap:26px"><div style="text-align:center;font-size:17px"><svg width="92" height="74" viewBox="0 0 92 74"><path d="M4 12a8 8 0 0 1 8-8h22l9 10h37a8 8 0 0 1 8 8v40a8 8 0 0 1-8 8H12a8 8 0 0 1-8-8z" fill="#5aa9f5"/><path d="M4 26h84v36a8 8 0 0 1-8 8H12a8 8 0 0 1-8-8z" fill="#7cc0ff"/></svg><b>scrub</b></div><div style="font-size:24px;font-weight:650">Drop the folder here</div></div></div>`));
await b.close(); console.log('brand ok');
