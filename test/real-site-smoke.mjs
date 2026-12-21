// Smoke test on the REAL instagram.com login page (no account used): the page hook must not break the site.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { chromium, CHROME, ROOT } from './lib.mjs';
const EXT = fs.realpathSync(path.join(ROOT, 'extension'));
const run = async (withExt) => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'scrubr-')), { executablePath: CHROME, headless: true, viewport: { width: 1280, height: 800 },
    args: withExt ? [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] : [] });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', (e) => errs.push(String(e).slice(0, 160)));
  await page.goto('https://www.instagram.com/', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch((e) => errs.push('goto: ' + e.message.slice(0, 100)));
  await page.waitForTimeout(6000);
  const info = await page.evaluate(() => ({ title: document.title, inputs: document.querySelectorAll('input').length, hooked: !!window.__scrubHooked, fetchPatched: String(window.fetch).slice(0, 30), url: location.href }));
  await ctx.close(); return { withExt, ...info, errs };
};
console.log(JSON.stringify(await run(false)));
console.log(JSON.stringify(await run(true)));
