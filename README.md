# Scroll Block

A Chrome (Manifest V3) extension against doomscrolling, written in TypeScript.

- **Blocked sections** (Reels, Shorts, TikTok feeds, Facebook Watch, Spotlight) send you back to the page you came from.
- **Feeds stay usable, but posts are blurred** and blurred posts can't be clicked open. YouTube is the exception: thumbnails are blurred but videos still open.
- **Short-video carousels inside feeds** (YouTube Shorts shelves, reel strips on Instagram and Facebook) get a sticky overlay and can't be opened.
- **Block scrolling** switches off scrolling on the listed sites: the built-in sites that are on, and your added sites that are on (popup or `Alt+Shift+S`).
- **Blur thumbnails** (popup switch, on by default) controls that blur on YouTube, Instagram, TikTok, Facebook, X, Reddit and Pinterest. Turning it off makes posts sharp and clickable again.
- **Blocked sites**: sites you never want to open (popup → Blocked sites, or Options). Opening one shows a "Site blocked" warning with a Go back button. Pause, the master switch and the allowlist don't apply; only deleting the site unblocks it. No site access is needed.
- **Your sites**: add any site (`example.com`) or section (`example.com/feed`) from the popup's Sites page or in Options. It isn't blocked: large images are blurred and can't be opened, and videos and video embeds are covered. Logos and icons stay normal. Adding a site asks Chrome for access to that site only.

## Install

Needs Node.js 22.18 or newer (it runs the TypeScript build scripts directly).

```
npm install
npm run build
```

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the **`dist`** folder.
4. Pin the extension. Add your own sites on the popup's **Sites** page; Chrome asks for access to each one.

After changing the code: `npm run build`, then press the reload icon on `chrome://extensions`. Open tabs pick up the new version without being reloaded.

## Defaults

| Switch | What it does | Default |
| --- | --- | --- |
| YouTube | blocks `/shorts/`, covers Shorts shelves, blurs thumbnails (videos still open) | on |
| Instagram | blocks reels and video posts (also when sent in messages), covers reel strips, blurs posts | on |
| TikTok | blocks For You, Following, Explore, video pages and `/t/` share links, blurs thumbnails | on |
| Facebook | blocks reels, Watch and `/share/r/` links, covers reel strips, blurs posts | on |
| X | blurs photos, videos and link cards | on |
| Reddit | blurs post images and videos | on |
| Pinterest | blurs pins | on |
| Snapchat Spotlight | blocks Spotlight | on |
| Reddit popular / all | blocks `/r/popular` and `/r/all` | off |

The **master switch** and **Pause** (5/15/30 min) suspend everything, including scroll blocking. **Allowlisted** domains (and their subdomains) are left completely alone.

## Add a new site

Add one line to [`src/shared/rules.ts`](src/shared/rules.ts), then rebuild and reload:

```ts
{ id: 'twitch', name: 'Twitch clips', domains: ['twitch.tv'], type: 'block', paths: ['/*/clip/*'] },
{ id: 'linkedin', name: 'LinkedIn', domains: ['linkedin.com'], type: 'blur', paths: ['/*'], selectors: ['.feed-shared-update-v2 img'] },
```

| Field | Meaning |
| --- | --- |
| `type` | `block` (leave the page), `blur` (blur the media in `selectors`) or `cover` (overlay short-video carousels found from `items`) |
| `paths` | `/` is the root only; `/x/*` is `/x` and below; `*` elsewhere matches within one segment |
| `optional` | off until you enable it |
| `selectors` | blur: what to blur |
| `clickable` | blur: blurred items can still be opened (YouTube) |
| `items` | cover: links to short videos; the smallest block holding 3+ different ones is covered |
| `when` | block: only block once this selector matches (e.g. a post that is a video) |

The popup switch, host permissions and content-script matches are generated from this list. `npm run build` rejects malformed rules (bad domains or paths, fields that don't apply to the rule's type, mismatched names for a shared `id`), and the browser tests check that every selector is valid CSS and every URL rule is valid RE2. Chrome may ask you to approve a new host.

## Development

```
src/background   redirects, last safe URL per tab, badge, shortcut, re-injection after reload/enable
src/content      SPA navigation guard, blur and click guard, carousel covers, scroll lock, orphan clean-up (lifecycle.ts)
src/popup        toolbar popup
src/options      allowlist, your own pages to block
src/blocked      landing page for blocked full page loads
src/shared       rules, rule validation, URL matching, settings, shared types
public           manifest template and icons (npm run icons)
scripts          build (esbuild + manifest generation and checks), icon generator
test/unit        rule, matching, settings and key-handling tests (node --test)
test/e2e         Playwright tests that load the built extension into Chromium
```

| Command | Does |
| --- | --- |
| `npm run build` | bundle `src/` into `dist/`, generate and validate the manifest |
| `npm run check` | `tsc` type check and ESLint (type-aware) |
| `npm test` | check, unit tests, build, then all browser tests against mock sites |
| `npm run test:e2e` | build and browser tests only (`HEADED=1` to watch them) |
| `npm run test:real` | the same idea against the live youtube.com (needs internet) |

The browser tests run Playwright's Chromium with the extension loaded and route every hostname to local **mock sites** (`test/e2e/mock-sites.ts`). These are small single-page apps that copy each site's URL structure, feed markup and `pushState` navigation. The HTTPS certificate in `test/e2e/certs` is a self-signed test-only certificate. Any console error or warning from a page, content script or the service worker fails the test.

Permissions: `storage`, `declarativeNetRequestWithHostAccess`, `webNavigation` (to remember where you were; Chrome describes this as reading browsing history, and the URLs stay in session memory), `scripting`, `activeTab`, `alarms` (to end a pause). Access to sites you add is requested one site at a time (`<all_urls>` is only declared as optional so they can be).

## Known limitations

- **Blur selectors** follow each site's markup and can miss new thumbnail types; add selectors to the `blur` rule in `rules.ts`. Profile pictures inside posts may be blurred too.
- **Your sites** are handled by size, not by known selectors: images of at least 120×90 px are blurred, so large banners are blurred too, and image galleries built from CSS backgrounds are missed. A video can play for an instant before it is paused and covered.

- **Carousel covers** are found by counting short-video links, so a carousel with fewer than 3 videos stays uncovered, and one can be visible for a split second before it is covered.
- Clicks on blurred media are stopped, but a site's own keyboard shortcuts can still open a post.
- **TikTok's home page is a feed**, so with no earlier page you get a "blocked" screen. Direct links to single TikTok videos are blocked too, as are Facebook `/watch` links.
- A link to a blocked page **opened in a new tab** goes to the site's home page, not the page you clicked from.
- After a blocked **full page load**, the previous page appears twice in the Back history. In-page navigation (clicking Shorts inside YouTube) goes back cleanly.
- Scroll blocking stops wheel, touch, keys and script/anchor/find-in-page scrolling of the page. Inside **inner scroll panels**, dragging the scrollbar or a site's own script can still move them.
- `blocked.html` must be reachable from every site (so links from other sites can be redirected), which lets a site detect that the extension is installed.
- After the extension is **disabled or updated**, an open tab cleans up (blur removed, scrolling restored) on your next scroll, click or key press there, not instantly.
- It cannot run on `chrome://` pages, the Chrome Web Store or the built-in PDF viewer. For incognito windows, enable "Allow in Incognito".
- Pinterest and other country domains (e.g. `pinterest.co.uk`) need to be added to `domains`.
- Settings sync across your Chrome profile, including pause.

## Manual test checklist

The automated tests cover these flows on mock sites. Check them on the real sites, logged in, after each rule change:

- [ ] **Instagram Reels:** from your profile, click Reels in the sidebar. You return to the profile.
- [ ] **Instagram home:** posts are blurred and clicking a photo does nothing; stories, sidebar and messages still work. A reel sent in messages bounces back.
- [ ] **TikTok:** from another page in the same tab, visit `tiktok.com`. You are sent back. In a new tab you get the blocked screen.
- [ ] **YouTube Shorts:** click Shorts in the sidebar, and also paste a `/shorts/…` URL. Both return you.
- [ ] **YouTube home (logged in):** thumbnails are blurred but videos open; the Shorts shelf has an overlay.
- [ ] **Facebook / Reddit / X:** you can scroll and read; images and videos are blurred and don't open when clicked. Turning off "Blur thumbnails" makes them normal.
- [ ] **Global toggle:** press `Alt+Shift+S` on a long page. Badge shows ON; wheel, Space, PageDown and arrows do nothing; typing in a text box works.
- [ ] **Added sites:** add a site in the popup and accept the access prompt. With Block scrolling on it can't scroll; switch its toggle off and it scrolls again; an unlisted site always scrolls. The trash icon removes it.
- [ ] **Touch:** on a touchscreen or in DevTools device mode, swiping doesn't scroll while blocked.
- [ ] **Allowlist:** add `github.com` in Options. GitHub scrolls while other sites don't.
- [ ] **Pause:** pause for 5 min. Feeds and Shorts work, then are blocked again when it ends.
