// Turns GitHub's running download total for active.txt into active installs per day.
// Usage: node scripts/active-installs.mjs releases.json <folder with history.json>   (run daily by .github/workflows/active-installs.yml)
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';

export const total = (releases) => releases.reduce((n, r) => n + (r.assets || []).filter((a) => a.name === 'active.txt').reduce((m, a) => m + a.download_count, 0), 0);
export function addDay(history, day, sum) { // one entry per day; "active" is what was added since the entry before it
  const rows = history.filter((r) => r.day !== day), last = rows[rows.length - 1];
  return [...rows, { day, total: sum, active: last ? Math.max(0, sum - last.total) : sum }];
}
export function chart(history) {
  const rows = history.slice(-60), W = 720, H = 240, max = Math.max(1, ...rows.map((r) => r.active)), bw = (W - 40) / Math.max(rows.length, 14);
  const bars = rows.map((r, i) => { const h = Math.round((r.active / max) * 150); return `<rect x="${(20 + i * bw).toFixed(1)}" y="${200 - h}" width="${Math.max(1, bw - 3).toFixed(1)}" height="${h}" rx="2" fill="#f29a1f"><title>${r.day}: ${r.active}</title></rect>`; }).join('');
  const now = rows[rows.length - 1];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="system-ui, sans-serif"><rect width="${W}" height="${H}" fill="#fff"/><text x="20" y="32" font-size="17" font-weight="700" fill="#17171a">Active installs per day: ${now ? now.active : 0}</text>${bars}<line x1="20" x2="${W - 20}" y1="200.5" y2="200.5" stroke="#ccc"/><text x="20" y="222" font-size="12" fill="#6d6d76">${rows[0] ? rows[0].day : ''}</text><text x="${W - 20}" y="222" font-size="12" fill="#6d6d76" text-anchor="end">${now ? now.day : ''}, highest ${max}</text></svg>\n`;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , file, dir] = process.argv, hist = path.join(dir, 'history.json');
  const day = new Date(Date.now() - 12 * 3600e3).toISOString().slice(0, 10); // runs just after midnight UTC, for the day before
  const next = addDay(fs.existsSync(hist) ? JSON.parse(fs.readFileSync(hist, 'utf8')) : [], day, total(JSON.parse(fs.readFileSync(file, 'utf8')).flat()));
  fs.writeFileSync(hist, JSON.stringify(next, null, 1) + '\n'); fs.writeFileSync(path.join(dir, 'active.svg'), chart(next));
  fs.writeFileSync(path.join(dir, 'README.md'), '# Scrub active installs\n\n![Active installs per day](active.svg)\n\nAn estimate, updated daily: browsers that used Scrub that day and allow the anonymous count.\n');
  console.log(next[next.length - 1]);
}
