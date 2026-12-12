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

<table>
  <thead>
    <tr>
      <th align="left" width="220">Site</th>
      <th align="left" width="660">Behavior</th>
      <th align="center" width="120">Default</th>
    </tr>
  </thead>
  <tbody>
    <tr><td>YouTube</td><td>Blocks Shorts, covers shelves, blurs thumbnails</td><td align="center">On</td></tr>
    <tr><td>Instagram</td><td>Blocks reels and video posts, covers reel strips, blurs posts</td><td align="center">On</td></tr>
    <tr><td>TikTok</td><td>Blocks feeds and video pages, blurs thumbnails</td><td align="center">On</td></tr>
    <tr><td>Facebook</td><td>Blocks reels and Watch, covers reel strips, blurs posts</td><td align="center">On</td></tr>
    <tr><td>X</td><td>Blurs photos, videos and link cards</td><td align="center">On</td></tr>
    <tr><td>Reddit</td><td>Blurs post images and videos</td><td align="center">On</td></tr>
    <tr><td>Pinterest</td><td>Blurs pins</td><td align="center">On</td></tr>
    <tr><td>Snapchat</td><td>Blocks Spotlight</td><td align="center">On</td></tr>
    <tr><td>Reddit popular / all</td><td>Blocks <code>/r/popular</code> and <code>/r/all</code></td><td align="center">Off</td></tr>
  </tbody>
</table>

To support another site, add one line to [`src/shared/rules.ts`](src/shared/rules.ts) and rebuild:

```ts
{ id: 'twitch', name: 'Twitch clips', domains: ['twitch.tv'], type: 'block', paths: ['/*/clip/*'] },
```

Rule types are `block`, `blur` and `cover`; all fields are documented in [`types.ts`](src/shared/types.ts).

## Development

<table>
  <thead>
    <tr>
      <th align="left" width="300">Command</th>
      <th align="left" width="700">Description</th>
    </tr>
  </thead>
  <tbody>
    <tr><td><code>npm run build</code></td><td>Bundle into <code>dist/</code> and validate the manifest</td></tr>
    <tr><td><code>npm run check</code></td><td>Type check and lint</td></tr>
    <tr><td><code>npm test</code></td><td>Check, unit tests, build and browser tests on mock sites</td></tr>
    <tr><td><code>npm run test:e2e</code></td><td>Build and browser tests only (<code>HEADED=1</code> to watch)</td></tr>
    <tr><td><code>npm run test:real</code></td><td>Tests against live YouTube</td></tr>
  </tbody>
</table>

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