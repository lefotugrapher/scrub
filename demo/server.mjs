// Tiny demo server: fake Instagram feed + the two endpoints the extension talks to.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { POSTS, toItem, codeToId } from './mock-data.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXT = path.resolve(HERE, '../extension');
const PORT = +process.env.PORT || 7610;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.png': 'image/png' };

function sendFile(req, res, file) {
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
  const data = fs.readFileSync(file); const type = types[path.extname(file)] || 'application/octet-stream';
  const range = req.headers.range;
  if (range) {
    const [s, e] = range.replace('bytes=', '').split('-'); const start = +s, end = e ? +e : data.length - 1;
    res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${data.length}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 });
    return res.end(data.subarray(start, end + 1));
  }
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': data.length, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' });
  res.end(data);
}
const json = (res, obj, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };

export const stats = { infoCalls: 0 };
export function start(port = PORT) {
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); const p = decodeURIComponent(u.pathname);
    if (p === '/__stats') return json(res, stats);
    if (p === '/graphql/query') {
      // Same shape idea as Instagram's timeline connection: nested edges -> node.media-ish items.
      const items = POSTS.filter((x) => x.feed).map(toItem);
      return json(res, { data: { xdt_api__v1__feed__timeline__connection: { edges: items.map((media) => ({ node: { media } })) } } });
    }
    const m = p.match(/^\/api\/v1\/media\/(\d+)\/info\/$/);
    if (m) {
      stats.infoCalls++;
      const post = POSTS.find((x) => codeToId(x.code) === m[1]);
      if (!post) return json(res, { status: 'fail' }, 404);
      return json(res, { items: [toItem(post)], status: 'ok' });
    }
    if (p === '/' || p === '/index.html') return sendFile(req, res, path.join(HERE, 'index.html'));
    if (p === '/explore/') return sendFile(req, res, path.join(HERE, 'explore.html'));
    if (p === '/stories/someone/1/') return sendFile(req, res, path.join(HERE, 'index.html'));
    if (p.startsWith('/ext/')) return sendFile(req, res, path.join(EXT, p.slice(5)));
    if (p.startsWith('/media/')) return sendFile(req, res, path.join(HERE, p));
    if (/\.(js|mjs|css|html)$/.test(p)) return sendFile(req, res, path.join(HERE, p));
    res.writeHead(404); res.end('not found');
  });
  return new Promise((r) => srv.listen(port, () => r(srv)));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { await start(); console.log('scrub demo on http://localhost:' + PORT); }
