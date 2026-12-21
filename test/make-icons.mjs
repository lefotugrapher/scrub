// Draws the extension icons with Chrome for Testing (same trick as NoBars).
import { chromium, CHROME, ROOT } from './lib.mjs';
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
<rect x="4" y="4" width="120" height="120" rx="28" fill="#17181b"/>
<rect x="22" y="76" width="84" height="9" rx="4.5" fill="#ffffff" opacity=".22"/>
<rect x="22" y="76" width="52" height="9" rx="4.5" fill="#ffb23e"/>
<circle cx="74" cy="80.5" r="12" fill="#fff"/>
<path d="M44 28v34l30-17z" fill="#fff"/>
<path d="M84 40l10 5-10 5" stroke="#ffb23e" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
</svg>`;
const b = await chromium.launch({ executablePath: CHROME });
const p = await b.newPage();
for (const s of [16, 32, 48, 128]) {
  await p.setViewportSize({ width: s, height: s });
  await p.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${s}" height="${s}" `)}</body></html>`);
  await p.screenshot({ path: `${ROOT}/extension/icons/icon${s}.png`, omitBackground: true });
}
await b.close();
console.log('icons ok');
