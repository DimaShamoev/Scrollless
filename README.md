<div align="center">

<img src="public/icons/128.png" width="80" alt="Scrollless logo">

# Scrolless

**Reclaim your attention. A Manifest V3 extension that blocks short-video feeds and blurs distracting content.**

![Visitors](https://visitor-badge.laobi.icu/badge?page_id=dimashamoev&left_color=darkgreen&right_color=seagreen)
![Version](https://img.shields.io/badge/version-1.0.0-2e6f50?style=flat-square)
![Manifest](https://img.shields.io/badge/Manifest-V3-2e6f50?style=flat-square)
![Chrome](https://img.shields.io/badge/Chrome-120%2B-2e6f50?style=flat-square&logo=googlechrome&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-6-2e6f50?style=flat-square&logo=typescript&logoColor=white)
![Node](https://img.shields.io/badge/Node-%E2%89%A522.18-2e6f50?style=flat-square&logo=nodedotjs&logoColor=white)

[Overview](#overview) · [Features](#features) · [Installation](#installation) · [Supported sites](#supported-sites) · [Development](#development) · [Limitations](#known-limitations)

<br>

<img src="public/demo/overview.png" width="100%" alt="Extension popup, site list, blocked sites and the blocked page">

</div>

## Overview

Scrollless (shown in Chrome as **Scroll Block**) removes the hooks that lead to endless scrolling while keeping sites usable. Short-video sections are blocked, feed media is blurred, and any site can be added to your own list.

## Features

- **Block sections:** Reels, Shorts, TikTok feeds and more send you back where you came from.
- **Blur feeds:** posts and thumbnails are blurred and can't be opened (YouTube videos still open).
- **Cover carousels:** Shorts shelves and reel strips get an overlay.
- **Block scrolling:** toggle from the popup or with `Alt+Shift+S`.
- **Blocked sites:** always show a warning page, even when paused or allowlisted.
- **Your sites:** add any domain or section to blur large images and cover videos.
- **Controls:** master switch, 5/15/30 min pause, allowlist, settings sync.

## Installation

Requires **Node.js 22.18+**.

```bash
git clone https://github.com/DimaShamoev/Scrollless.git
cd Scrollless
npm install
npm run build
```

Then open `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and choose the `dist` folder.

## Supported sites

| Site | Behavior | Default |
| --- | --- | :---: |
| YouTube | Blocks Shorts, covers shelves, blurs thumbnails | On |
| Instagram | Blocks reels and video posts, covers reel strips, blurs posts | On |
| TikTok | Blocks feeds and video pages, blurs thumbnails | On |
| Facebook | Blocks reels and Watch, covers reel strips, blurs posts | On |
| X | Blurs photos, videos and link cards | On |
| Reddit | Blurs post images and videos | On |
| Pinterest | Blurs pins | On |
| Snapchat | Blocks Spotlight | On |
| Reddit popular / all | Blocks `/r/popular` and `/r/all` | Off |

To support another site, add one line to [`src/shared/rules.ts`](src/shared/rules.ts) and rebuild:

```ts
{ id: 'twitch', name: 'Twitch clips', domains: ['twitch.tv'], type: 'block', paths: ['/*/clip/*'] },
```

Rule types are `block`, `blur` and `cover`; all fields are documented in [`types.ts`](src/shared/types.ts).

## Development

| Command | Description |
| --- | --- |
| `npm run build` | Bundle into `dist/` and validate the manifest |
| `npm run check` | Type check and lint |
| `npm test` | Check, unit tests, build and browser tests on mock sites |
| `npm run test:e2e` | Build and browser tests only (`HEADED=1` to watch) |
| `npm run test:real` | Tests against live YouTube |

```
src/background   redirects, badge, shortcut
src/content      navigation guard, blur, covers, scroll lock
src/popup        toolbar popup
src/options      settings page
src/blocked      blocked-page screen
src/shared       rules, matching, settings, types
scripts          build and icon generation
test             unit and Playwright tests
```

## Permissions

`storage`, `declarativeNetRequestWithHostAccess`, `webNavigation` (remembers the last safe page), `scripting`, `activeTab`, `alarms` (ends a pause). Access to your own sites is requested one at a time.

## Known limitations

- Site markup changes can cause blur to miss new elements.
- On your sites, only images of 120×90 px or larger are blurred; CSS background images are missed.
- Carousels with fewer than 3 videos stay uncovered.
- Keyboard shortcuts and inner scroll panels can bypass some blocking.
- Doesn't run on `chrome://` pages, the Web Store or the PDF viewer; incognito must be enabled manually.
- Country domains (e.g. `pinterest.co.uk`) must be added to the rules.