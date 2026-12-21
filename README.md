# Scrub — Instagram video controls and post info

Chrome / Comet / any Chromium browser extension (Manifest V3). Personal tool, not for the web store.

![The bar and the post card on a video](docs/hover-bar.png)

*Hover a video: seek, skip, speed, sound, picture-in-picture and save frame in one row, beside Instagram's own mute button. The date and caption card sits next to the post.*

| ![Dislike sent](docs/dislike.png) | ![Dislike on someone you follow](docs/dislike-following.png) |
| --- | --- |
| Dislike tells Instagram you're not interested | On people you follow, it says so |

| Speed and quality menu | Narrow video | Explore grid, left alone |
| --- | --- | --- |
| <img src="docs/speed-menu.png" width="300" alt="Speed and quality menu open"> | <img src="docs/narrow.png" width="190" alt="Shorter bar on a narrow video"> | <img src="docs/explore-grid.png" width="340" alt="Preview tiles without any bars"> |

Photos are from the demo feed in this repo, not real accounts. `test/readme-photos.mjs` retakes them.

## Install (Comet)

1. Open `comet://extensions` (or `chrome://extensions`).
2. Turn on **Developer mode**.
3. **Load unpacked** and pick the `extension` folder in this directory.
4. Reload any open instagram.com tab.

## What it does

**Video controls** (hover a video, or pause it): seek bar with hover time and drag-scrubbing, skip back/forward
(5/10/15/30 s), play/pause, speed 0.25×–3×, volume, picture-in-picture, save current frame as PNG.
It is one 32px row that sits beside Instagram's own mute button, never over it. On narrow videos the skip buttons hide
(use `J` / `L`) and picture-in-picture / save frame move into the speed menu.
Mute presses Instagram's own button, because Instagram undoes a direct change to the video a few seconds later.
A bar only shows on a video you can actually see; one that never started waits for a hover.
When a side panel (notifications, search) slides over it, the bar hides until the panel closes.
A thin progress line shows at the bottom of a playing video when the bar is hidden.
Speed and volume carry over to every video you scroll to.

**Quality** (in the speed menu, and in options): Auto, Best or Data saver (480p). It removes the other versions from
Instagram's own list before its player reads it, so it applies to videos loaded afterwards: refresh for ones already on
the page. It cannot go above what Instagram has for that video.

**Dislike** (thumbs-down beside Save, or above Like on Reels, or `D`): presses Instagram's own "Not interested" for that
post. Instagram does not offer that for people you follow, so there a pop-up says it doesn't work. It needs Instagram in
English, it is only ever sent when you click, and it can't be taken back from Scrub.

**Date and caption card** on every post in the feed, reels and the post pop-up: author, exact date and time,
"2h ago", plays / likes / comments, location, full caption (hashtags highlighted, `. . .` spam lines collapsed),
copy-caption and copy-link buttons. The `–` button shrinks it to a small pill (click the pill to expand; remembered). In options, "Card shows → Only on hover" makes it appear only while the pointer is over the post. The card sits beside the post when the window is wide enough, and on top of the
bottom of the video when it is not. Inside the post pop-up it shows the date only, because Instagram already shows
the caption there.

**Keyboard** (when the pointer is over a video, otherwise the video you are looking at):
`J` / `L` skip back / forward · `Shift+←` / `Shift+→` ±5 s · `K` play/pause · `<` `>` (or `[` `]`) speed ·
`,` `.` previous / next frame · `0`–`9` jump to 0–90 % · `M` mute · `P` picture-in-picture · `I` minimise / expand the card.

**Options** (toolbar icon): turn parts off, card position, skip length, remember speed / volume, start with sound,
auto-next when a video loops (scrolls to the next post), block ads in the feed (on by default; ads in stories and Reels are not covered), look up missing dates and captions.

Stories, and the preview tiles on explore, search and profile grids, are left alone.

## How it gets the data

`injected.js` runs in the page and reads the JSON Instagram already downloads for the feed (fetch / XHR responses and
the JSON embedded in the page). Nothing extra is requested for those. If a post's caption never came through, it asks
Instagram's own `/api/v1/media/<id>/info/` endpoint, same-origin with your session, at most one request per second, and
backs off for 10 minutes on a 401/403/429. Turn that off with "Look up missing dates & captions".
Nothing is sent anywhere except instagram.com. There is no analytics and no network access outside it.

## Develop / test

```
node demo/server.mjs                # fake Instagram feed on http://localhost:7610 with the scripts loaded directly
PLAYWRIGHT_CORE=/path/to/playwright-core node test/run.mjs   # drives the real unpacked extension in Chrome for Testing
```

`test/run.mjs` serves the fake feed as `https://www.instagram.com/` so the manifest's match patterns apply (101 checks, three parts in parallel;
`node test/run.mjs 3` runs one part).
`test/real-mute-probe.mjs` checks mute and bar placement on a real public post, logged out.
`test/real-site-smoke.mjs` loads the real instagram.com login page with the extension to confirm the hook breaks nothing.

Not verified: the installed extension in a logged-in session (page structure and mute behaviour were checked there by hand, 21 Dec 2026).
