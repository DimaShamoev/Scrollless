<div align="center">

# 🛑 Scroll Block

**A Chrome extension against doomscrolling: blocks short-video feeds, blurs the rest.**

![Visitors](https://visitor-badge.laobi.icu/badge?page_id=dimashamoev&left_color=darkgreen&right_color=seagreen)
![Version](https://img.shields.io/badge/version-1.0.0-2ea44f)
![Manifest V3](https://img.shields.io/badge/Manifest-V3-4285F4?logo=googlechrome&logoColor=white)
![Chrome](https://img.shields.io/badge/Chrome-120%2B-4285F4?logo=googlechrome&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)
![esbuild](https://img.shields.io/badge/esbuild-0.25-FFCF00?logo=esbuild&logoColor=black)
![Playwright](https://img.shields.io/badge/tested%20with-Playwright-45ba4b)
![Node](https://img.shields.io/badge/Node-%E2%89%A522.18-5FA04E?logo=nodedotjs&logoColor=white)

[Demo](#-demo) • [Features](#-features) • [Install](#-install) • [Sites](#-supported-sites) • [Development](#-development) • [Limitations](#-known-limitations)

</div>

## 📸 Demo

<div align="center">

| Popup | Sites | Blocked sites |
| :---: | :---: | :---: |
| <img src="public/demo/popup.png" width="250" alt="Extension popup"> | <img src="public/demo/sites.png" width="250" alt="Sites list"> | <img src="public/demo/blocked-sites.png" width="250" alt="Blocked sites list"> |

<img src="public/demo/blocked-page.png" width="500" alt="Site blocked warning page">

</div>

## ✨ Features

- **Block sections:** Reels, Shorts, TikTok feeds and more send you back where you came from.
- **Blur feeds:** posts and thumbnails are blurred and can't be opened (YouTube videos still open).
- **Cover carousels:** Shorts shelves and reel strips get an overlay.
- **Block scrolling:** toggle from the popup or with `Alt+Shift+S`.
- **Blocked sites:** always show a warning page, even when paused or allowlisted.
- **Your sites:** add any domain or section to blur large images and cover videos.
- **Controls:** master switch, 5/15/30 min pause, allowlist, settings sync.

## 🚀 Install

Requires **Node.js 22.18+**.

```bash
git clone https://github.com/DimaShamoev/Scrollless.git
cd Scrollless
npm install
npm run build
```

Then open `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and choose the `dist` folder.

## 🌐 Supported sites

| Site | Behavior | Default |
| --- | --- | :---: |
| YouTube | Blocks Shorts, covers shelves, blurs thumbnails | ✅ |
| Instagram | Blocks reels and video posts, covers reel strips, blurs posts | ✅ |
| TikTok | Blocks feeds and video pages, blurs thumbnails | ✅ |
| Facebook | Blocks reels and Watch, covers reel strips, blurs posts | ✅ |
| X | Blurs photos, videos and link cards | ✅ |
| Reddit | Blurs post images and videos | ✅ |
| Pinterest | Blurs pins | ✅ |
| Snapchat | Blocks Spotlight | ✅ |
| Reddit popular / all | Blocks `/r/popular` and `/r/all` | ❌ |

To support another site, add one line to [`src/shared/rules.ts`](src/shared/rules.ts) and rebuild:

```ts
{ id: 'twitch', name: 'Twitch clips', domains: ['twitch.tv'], type: 'block', paths: ['/*/clip/*'] },
```

Rule types are `block`, `blur` and `cover`; all fields are documented in [`types.ts`](src/shared/types.ts).

## 🛠 Development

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

## 🔒 Permissions

`storage`, `declarativeNetRequestWithHostAccess`, `webNavigation` (remembers the last safe page), `scripting`, `activeTab`, `alarms` (ends a pause). Access to your own sites is requested one at a time.

## ⚠️ Known limitations

- Site markup changes can cause blur to miss new elements.
- On your sites, only images of 120×90 px or larger are blurred; CSS background images are missed.
- Carousels with fewer than 3 videos stay uncovered.
- Keyboard shortcuts and inner scroll panels can bypass some blocking.
- Doesn't run on `chrome://` pages, the Web Store or the PDF viewer; incognito must be enabled manually.
- Country domains (e.g. `pinterest.co.uk`) must be added to the rules.