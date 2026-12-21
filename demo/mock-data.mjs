// Fake Instagram data used by the demo server and the tests.
// Shapes copy what instagram.com sends: `code`, `taken_at`, `caption.text`, `user.username`, counts.
const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
export const codeToId = (code) => { let n = 0n; for (const ch of code.slice(0, 11)) n = n * 64n + BigInt(A.indexOf(ch)); return n.toString(); };

const now = Math.floor(Date.now() / 1000);
export const POSTS = [
  { code: 'DaDemoReel1', user: 'demo.kitchen', taken: now - 59 * 60, media: 'reel1.mp4', kind: 'video', type: 2, product: 'clips',
    caption: 'Dinner prep, quick one\n.\n.\n.\n#cooking #foodreels #desi #fyp',
    likes: 310, comments: 34, plays: 12840, dur: 24, feed: true, w: 540, h: 960 },
  { code: 'DbDemoReel2', user: 'demo.coast', taken: now - 18 * 3600, media: 'reel2.mp4', kind: 'video', type: 2, product: 'clips',
    follows: true, caption: 'Carlingford at golden hour. Worth the drive.', location: 'Carlingford, Ireland',
    likes: 1042, comments: 61, plays: 40120, dur: 16, feed: true, w: 540, h: 960 },
  { code: 'DcDemoPhoto', user: 'demo.photo', taken: now - 2 * 86400 - 3600, media: 'photo.jpg', kind: 'photo', type: 1,
    caption: 'Photo post, no video here. Date and caption should still show up.', likes: 88, comments: 4, feed: true, w: 540, h: 676 },
  // Not in the feed payload on purpose: the extension has to look this one up itself.
  { code: 'DdDemoReel4', user: 'demo.comedy', taken: now - 21 * 3600, media: 'clip3.mp4', kind: 'video', type: 2, product: 'clips',
    caption: 'One more take, promise\n.\n.\n.\n.\n.\n.\n.\n#funny #comedyreels #funnymeme #reels #fyp',
    likes: 1705, comments: 212, plays: 90210, dur: 31, feed: false, w: 540, h: 676 },
  { code: 'DeSpOnSoReD', user: 'demo.shop', taken: now - 5 * 3600, media: 'clip3.mp4', kind: 'video', type: 2, product: 'feed',
    caption: 'Buy this thing now.', likes: 5, comments: 0, plays: 100, dur: 31, feed: true, sponsored: true, w: 540, h: 676 },
  // An ad known only by its link (label in another language)
  { code: 'DiAdLiNkOnL', user: 'demo.cars', taken: now - 7 * 3600, media: 'photo.jpg', kind: 'photo', type: 1, adLink: true, last: true,
    caption: 'New model, test drive today.', likes: 9, comments: 0, feed: true, w: 540, h: 676 },
  // Awkward layouts copied from what the real site does:
  { code: 'DfClIpViDe0', user: 'clipper', joint: true, taken: now - 3 * 3600, media: 'reel2.mp4', kind: 'video', layout: 'clip', type: 2, product: 'clips',
    caption: 'Video element is taller than the frame that crops it.', likes: 12, comments: 1, plays: 900, dur: 16, feed: true, w: 540, h: 960 },
  { code: 'DgCaRoUsEl1', user: 'carouselfan', taken: now - 4 * 3600, media: 'photo.jpg', kind: 'photo', layout: 'carousel', type: 8,
    caption: 'Carousel scrolled to slide two; slide one still sits inside the viewport, clipped away.', likes: 47000, comments: 90, feed: true, w: 540, h: 676 },
  { code: 'DhNeStEdArT', user: 'nested', taken: now - 6 * 3600, media: 'clip3.mp4', kind: 'video', layout: 'nested', type: 2, product: 'clips',
    caption: 'Article inside an article.', likes: 3, comments: 0, plays: 50, dur: 31, feed: true, w: 540, h: 676 },
];

POSTS.sort((a, b) => !!a.last - !!b.last); // keep the numbered posts where the tests expect them
export const toItem = (p) => ({
  code: p.code, pk: codeToId(p.code), id: codeToId(p.code) + '_1', taken_at: p.taken,
  media_type: p.type, product_type: p.product, video_duration: p.dur,
  caption: p.caption ? { text: p.caption, pk: '1' } : null,
  user: { username: p.user, pk: '9' + p.code.length },
  location: p.location ? { name: p.location } : null,
  like_count: p.likes, comment_count: p.comments, play_count: p.plays,
});
