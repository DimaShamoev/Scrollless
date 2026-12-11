// Local stand-ins for the supported sites. Each imitates the real site's URL
// structure, feed markup (the parts the rules select on) and single-page-app
// navigation: same-origin links use history.pushState and re-render #app.
// The browser reaches them through --host-resolver-rules, over HTTPS because
// Chrome forces HTTPS for youtube.com, instagram.com and friends.
import https from 'node:https';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';

const CERTS = new URL('./certs/', import.meta.url);

/** The SPA router shared by every mock site. */
const ROUTER = `
(() => {
  let seq = 0;
  async function render() {
    const token = ++seq;
    const response = await fetch(location.pathname + location.search, { headers: { 'x-partial': '1' } });
    const html = await response.text();
    if (token !== seq) return; // a later navigation won
    document.getElementById('app').innerHTML = html;
    window.renders = (window.renders || 0) + 1;
  }
  document.addEventListener('click', (event) => {
    const link = event.target.closest && event.target.closest('a[href]');
    if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (link.origin !== location.origin || link.target || link.hasAttribute('data-hard') || link.hasAttribute('data-modal')) return;
    event.preventDefault();
    history.pushState({}, '', link.href);
    render();
  });
  addEventListener('popstate', render);
  window.spaNavigate = (url) => { history.pushState({}, '', url); return render(); };
})();`;

/** Simulates a site that never stops touching the DOM (?ticker=1). */
const TICKER = `
if (new URLSearchParams(location.search).has('ticker')) {
  const ticker = document.createElement('div');
  ticker.id = 'ticker';
  document.body.append(ticker);
  let n = 0;
  setInterval(() => { ticker.textContent = 'tick ' + n++; }, 50);
}`;

const repeat = (count: number, make: (i: number) => string) => Array.from({ length: count }, (_, i) => make(i)).join('');
const long = (label: string, height = 3000) => `<div style="height:${height}px;background:linear-gradient(#fff,#ccc)">${label}</div>`;

function document_(title: string, body: string, script = ''): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<link rel="icon" href="data:,"><style>body{margin:0;font:14px sans-serif} a{margin:4px}</style></head>
<body>${body}<script>${ROUTER}${TICKER}${script}</script></body></html>`;
}

interface Site {
  title: string;
  /** Static frame around #app (headers, sidebars). */
  shell: (app: string) => string;
  /** Content of #app for a path, or null for a generic page. */
  route: (path: string, query: URLSearchParams) => string | null;
  script?: string;
}

const youtubeTile = (i: number) =>
  `<div class="tile" style="display:inline-block;width:300px;height:220px;margin:8px;background:#e66;vertical-align:top">` +
  `<a href="${i % 5 === 4 ? `/shorts/t${i}` : `/watch?v=${i}`}">video ${i}</a></div>`;

const youtube: Site = {
  title: 'YouTube',
  shell: (app) => `
    <header id="masthead" style="position:fixed;top:0;left:0;right:0;height:56px;background:#fff;z-index:2000;display:flex;align-items:center">
      <a id="logo" href="/">YouTube</a><input id="search" placeholder="Search" style="width:400px;margin-left:200px">
    </header>
    <nav id="guide" style="position:fixed;top:56px;left:0;bottom:0;width:240px;background:#fafafa">
      <a id="nav-home" href="/">Home</a><br><a id="nav-shorts" href="/shorts/nav1">Shorts</a><br>
      <a id="nav-subs" href="/feed/subscriptions">Subscriptions</a>
    </nav>
    <div id="app" style="margin:56px 0 0 240px">${app}</div>`,
  route: (path, query) => {
    if (path === '/') {
      return `<ytd-browse page-subtype="home" style="display:block"><ytd-rich-grid-renderer style="display:block">
        <div id="chips">All · Music · Gaming</div>${repeat(40, youtubeTile)}</ytd-rich-grid-renderer></ytd-browse>`;
    }
    if (path === '/watch') {
      return `<ytd-watch-flexy style="display:block"><div id="player" style="height:400px;background:#000;color:#fff">player ${query.get('v')}</div>
        <div id="related"><a id="related-short" href="/shorts/rel1">A short</a> <a id="related-watch" href="/watch?v=next">Next video</a></div>
        </ytd-watch-flexy>${long('comments', 2000)}`;
    }
    if (path.startsWith('/shorts/')) return `<div id="shorts-player">SHORTS ${path}</div>`;
    return null;
  },
  // Infinite feed like YouTube's: a continuation element at the end of the grid
  // loads more tiles when it comes into view.
  script: `
    window.tilesLoaded = 40;
    const more = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      const sentinel = entries[0].target;
      sentinel.insertAdjacentHTML('beforebegin', Array.from({ length: 10 }, () => '<div class="tile" style="display:inline-block;width:300px;height:220px;margin:8px;background:#e66"></div>').join(''));
      window.tilesLoaded += 10;
    });
    const watchGrid = () => {
      const grid = document.querySelector('ytd-rich-grid-renderer');
      if (!grid || grid.querySelector('ytd-continuation-item-renderer')) return;
      const sentinel = document.createElement('ytd-continuation-item-renderer');
      sentinel.style.cssText = 'display:block;height:10px';
      grid.append(sentinel);
      more.observe(sentinel);
    };
    watchGrid();
    new MutationObserver(watchGrid).observe(document.getElementById('app'), { childList: true });`,
};

const instagram: Site = {
  title: 'Instagram',
  script: '', // set below, once INSTAGRAM_MODAL is defined
  shell: (app) => `
    <nav id="ig-nav" style="position:fixed;left:0;top:0;bottom:0;width:220px;background:#fff">
      <a id="nav-home" href="/">Home</a><br><a id="nav-explore" href="/explore/">Explore</a><br>
      <a id="nav-reels" href="/reels/">Reels</a><br><a id="nav-messages" href="/direct/inbox/">Messages</a><br>
      <a id="nav-profile" href="/someone/">Profile</a>
    </nav>
    <div id="app" style="margin-left:220px">${app}</div>`,
  route: (path) => {
    if (path === '/') {
      return `<main role="main" style="display:flex;gap:24px"><section style="width:630px">
        <div id="stories" style="height:110px;background:#ddd">stories</div>
        <div><div id="posts">${repeat(20, (i) => `<article style="height:500px;border:1px solid #ccc"><a ${i === 0 ? 'id="open-photo" data-modal' : ''} href="/p/${i === 0 ? 'photo1' : i}/">post ${i}</a>${i === 1 ? '<video muted></video>' : ''}<textarea placeholder="Add a comment"></textarea></article>`)}</div></div>
        </section><aside id="suggestions" style="width:320px">Suggested for you</aside></main>`;
    }
    if (path === '/explore/') {
      return `<main role="main"><input id="explore-search" placeholder="Search">
        <div id="explore-grid" style="display:grid;grid-template-columns:repeat(3,300px);gap:4px">
        ${repeat(30, (i) => `<a href="${i % 4 ? `/p/e${i}/` : `/reel/e${i}/`}" style="display:block;height:300px;background:#9ad">${i}</a>`)}</div></main>`;
    }
    if (path === '/someone/') {
      return `<div id="profile">someone<a id="profile-reel" href="/someone/reel/xyz/">a reel</a><a id="profile-post" href="/p/1/">a post</a></div>`;
    }
    if (path === '/direct/inbox/') {
      return `<div id="inbox">Messages<a id="shared-reel" data-modal href="/p/vshared/">reel sent by a friend</a>
        <a id="shared-photo" data-modal href="/p/pshared/">photo sent by a friend</a></div>`;
    }
    // A post page: ids starting with "v" are videos (how a sent reel often opens), others photos.
    const post = /^\/(?:[^/]+\/)?p\/([^/]+)\/$/.exec(path);
    if (post) return `<main role="main"><article id="post">${post[1]!.startsWith('v') ? '<video muted></video>' : '<img alt="photo">'}</article></main>`;
    if (/^\/(.+\/)?reels?\//.test(path)) return `<div id="reels-player">REELS ${path}</div>`;
    return null;
  },
};

// Posts opened from the feed or from messages open in a dialog over the page; the media
// arrives a moment later, as on the real site.
const INSTAGRAM_MODAL = `
  document.addEventListener('click', (event) => {
    const link = event.target.closest && event.target.closest('a[data-modal]');
    if (!link) return;
    event.preventDefault();
    history.pushState({}, '', link.href);
    const id = new URL(link.href).pathname.split('/')[2];
    const dialog = document.createElement('div');
    dialog.id = 'post-modal';
    dialog.setAttribute('role', 'dialog');
    dialog.style.cssText = 'position:fixed;inset:60px;background:#fff;z-index:500';
    dialog.innerHTML = '<article>loading…</article>';
    document.body.append(dialog);
    setTimeout(() => {
      dialog.querySelector('article').innerHTML = id.startsWith('v') ? '<video muted></video>' : '<img alt="photo">';
    }, 300);
  });
  addEventListener('popstate', () => document.getElementById('post-modal')?.remove());`;

const tiktok: Site = {
  title: 'TikTok',
  shell: (app) => `<nav id="tt-nav"><a href="/">For You</a><a id="nav-profile" href="/@someone">Profile</a><a href="/messages">Messages</a></nav><div id="app">${app}</div>`,
  route: (path) => {
    if (path === '/') return `<div id="fyp">FOR YOU FEED</div>`;
    if (path === '/@someone') return `<div id="tt-profile">@someone<a id="tt-video" href="/@someone/video/1">video</a></div>`;
    return null;
  },
};

const facebook: Site = {
  title: 'Facebook',
  shell: (app) => `
    <header style="position:fixed;top:0;left:0;right:0;height:56px;background:#fff;z-index:10"><input id="fb-search" placeholder="Search Facebook" style="margin-left:300px"></header>
    <div id="app" style="margin-top:56px">${app}</div>`,
  route: (path) => {
    if (path === '/') {
      return `<div role="main" style="width:680px;margin-left:300px">
        <div id="fb-stories" style="height:200px;background:#eee">stories</div>
        <div id="fb-composer" style="height:80px">What's on your mind? <input id="composer-input"></div>
        <div role="feed">${repeat(15, (i) => `<div class="post" style="height:400px;border:1px solid #ccc">post ${i}</div>`)}</div></div>`;
    }
    return null;
  },
};

const reddit: Site = {
  title: 'Reddit',
  shell: (app) => `
    <header style="position:fixed;top:0;left:0;right:0;height:56px;background:#fff;z-index:10"><input id="reddit-search" placeholder="Search Reddit" style="margin-left:300px"></header>
    <div id="app" style="margin-top:56px">${app}</div>`,
  route: (path) => {
    if (path === '/') {
      return `<div style="display:flex"><shreddit-feed style="display:block;width:700px">
        ${repeat(20, (i) => `<article style="display:block;height:300px;border:1px solid #ccc">post ${i}</article>`)}</shreddit-feed>
        <aside id="reddit-side" style="width:300px">Communities</aside></div>`;
    }
    return null;
  },
};

const x: Site = {
  title: 'X',
  shell: (app) => `<nav id="x-nav" style="position:fixed;left:0;top:0;width:200px">Home</nav><div id="app" style="margin-left:220px">${app}</div>`,
  route: (path) => {
    if (path !== '/home') return null;
    return `<div data-testid="primaryColumn" style="width:600px">
      <div role="tablist" style="height:50px;display:flex">
        <div role="presentation"><div role="tab" id="tab-foryou" aria-selected="true" tabindex="0">For you</div></div>
        <div role="presentation"><div role="tab" id="tab-following" aria-selected="false" tabindex="0">Following</div></div>
      </div>
      <section role="region">${repeat(20, (i) => `<article style="height:300px;border:1px solid #ccc">tweet ${i}</article>`)}</section></div>`;
  },
  script: `
    document.addEventListener('click', (event) => {
      const tab = event.target.closest('[role="tab"]');
      if (!tab) return;
      for (const other of document.querySelectorAll('[role="tab"]')) other.setAttribute('aria-selected', String(other === tab));
    });`,
};

// Markup the configured selectors don't know, so the heuristic has to find the feed.
const pinterest: Site = {
  title: 'Pinterest',
  shell: (app) => `
    <header style="position:fixed;top:0;left:0;right:0;height:80px;background:#fff;z-index:10"><input type="search" id="pin-search" placeholder="Search"></header>
    <div id="app" style="padding-top:80px">${app}</div>`,
  route: (path) =>
    path === '/'
      ? `<div class="masonry" style="display:flex;flex-wrap:wrap;width:1000px">${repeat(40, (i) => `<div class="pin" style="width:236px;height:300px;margin:6px;background:#c9a">pin ${i}</div>`)}</div>`
      : null,
};

const snapchat: Site = { title: 'Snapchat', shell: (app) => `<div id="app">${app}</div>`, route: () => null };

const plain: Site = {
  title: 'Plain',
  shell: (app) => `<div id="app">${app}</div>`,
  route: (path) => {
    if (path === '/') {
      return `<h1 id="top">Plain page</h1>
        <a id="jump" href="#bottom" data-hard>Jump to bottom</a>
        <input id="text"> <textarea id="area"></textarea> <div id="editor" contenteditable="true" style="border:1px solid">edit</div>
        <button id="btn" onclick="this.dataset.clicks = (Number(this.dataset.clicks || 0) + 1)">Press</button>
        <div id="inner" style="height:200px;width:300px;overflow:auto;border:1px solid"><div style="height:2000px">inner scroller</div></div>
        ${long('long page', 4000)}<p id="bottom">bottom</p>`;
    }
    if (path === '/links') {
      return `<a id="to-shorts" href="https://www.youtube.com/shorts/xlink">shorts</a>
        <a id="to-reel" href="https://www.instagram.com/reel/xlink/">reel</a>${long('links')}`;
    }
    if (path === '/frames') {
      return `<iframe id="other" src="https://frame.test/inner" style="width:600px;height:300px"></iframe>
        <iframe id="yt" src="https://www.youtube.com/embed/abc" style="width:600px;height:300px"></iframe>${long('framed')}`;
    }
    return null;
  },
};

const generic = (title: string): Site => ({
  title,
  shell: (app) => `<div id="app">${app}</div>`,
  route: () => null,
});

const SITES: Record<string, Site> = {
  'www.youtube.com': youtube,
  'mirror.test': youtube, // same page on a host the extension doesn't know, for performance baselines
  'www.instagram.com': instagram,
  'www.tiktok.com': tiktok,
  'www.facebook.com': facebook,
  'www.reddit.com': reddit,
  'x.com': x,
  'www.pinterest.com': pinterest,
  'www.snapchat.com': snapchat,
  'plain.test': plain,
  'docs.test': plain,
  'sub.docs.test': plain,
  'frame.test': generic('Frame'),
};

function respond(host: string, url: URL, partial: boolean): string {
  const site = SITES[host] ?? generic(host);
  const app =
    site.route(url.pathname, url.searchParams) ??
    `<p id="generic">${host}${url.pathname}</p>${long('generic page')}`;
  if (partial) return app;
  return document_(site.title, site.shell(app), site.script ?? '');
}

export interface MockServer {
  port: number;
  close(): Promise<void>;
}

export async function startMockServer(): Promise<MockServer> {
  const server = https.createServer(
    { key: readFileSync(new URL('key.pem', CERTS)), cert: readFileSync(new URL('cert.pem', CERTS)) },
    (request, response) => {
      const host = (request.headers.host ?? '').split(':')[0]!;
      const url = new URL(request.url ?? '/', `https://${host}`);
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.setHeader('cache-control', 'no-store');
      response.end(respond(host, url, request.headers['x-partial'] === '1'));
    },
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: (server.address() as AddressInfo).port,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

instagram.script = INSTAGRAM_MODAL;
