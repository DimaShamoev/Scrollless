// The only file you need to touch to add or change a site. Rebuild after editing:
// the manifest's host permissions are generated from `domains`, and the build
// rejects malformed rules. Field meanings are documented on `Rule` in types.ts.
import type { Rule } from './types.ts';

export const RULES: readonly Rule[] = [
  // YouTube: only Shorts are blocked; the home page and normal videos stay usable.
  { id: 'youtube', name: 'YouTube', domains: ['youtube.com'], type: 'block', paths: ['/shorts/*'] },
  { id: 'youtube', name: 'YouTube', domains: ['youtube.com'], type: 'cover', paths: ['/*'], items: 'a[href^="/shorts/"]' },
  { id: 'youtube', name: 'YouTube', domains: ['youtube.com'], type: 'blur', clickable: true, paths: ['/*'], selectors: ['ytd-thumbnail img', 'ytd-playlist-thumbnail img', 'yt-thumbnail-view-model img', 'ytd-moving-thumbnail-renderer', 'ytd-video-preview', '#thumbnail img', 'ytm-media-item img', '.ytp-videowall-still-image', '.ytp-ce-covering-image'] },

  { id: 'instagram', name: 'Instagram', domains: ['instagram.com'], type: 'block', paths: ['/reels/*', '/reel/*', '/*/reels/*', '/*/reel/*'] },
  // Reels sent in messages often open as a post (/p/…): block the post when it's a video,
  // in the post dialog or on a post page (a main without the feed's run of sibling articles).
  { id: 'instagram', name: 'Instagram', domains: ['instagram.com'], type: 'block', paths: ['/p/*', '/*/p/*'], when: '[role="dialog"] video, main:not(:has(article ~ article)) video' },
  { id: 'instagram', name: 'Instagram', domains: ['instagram.com'], type: 'cover', paths: ['/'], items: 'a[href*="/reel/"]' },
  { id: 'instagram', name: 'Instagram', domains: ['instagram.com'], type: 'blur', paths: ['/*'], selectors: ['main article img', 'main article video', 'main a[href*="/p/"] img', 'main a[href*="/reel/"] img', 'main a[href*="/reel/"] video'] },

  { id: 'tiktok', name: 'TikTok', domains: ['tiktok.com'], type: 'block', paths: ['/', '/foryou/*', '/following/*', '/explore/*', '/@*/video/*', '/t/*'] },
  { id: 'tiktok', name: 'TikTok', domains: ['tiktok.com'], type: 'blur', paths: ['/*'], selectors: ['[data-e2e="user-post-item"]', '[data-e2e="search_top-item"]', '[data-e2e="search-card-item"]', '[data-e2e="explore-item"]'] },

  { id: 'facebook', name: 'Facebook', domains: ['facebook.com'], type: 'block', paths: ['/reel/*', '/reels/*', '/watch/*', '/share/r/*'] },
  { id: 'facebook', name: 'Facebook', domains: ['facebook.com'], type: 'cover', paths: ['/*'], items: 'a[href*="/reel/"]' },
  { id: 'facebook', name: 'Facebook', domains: ['facebook.com'], type: 'blur', paths: ['/*'], selectors: ['div[role="feed"] img', 'div[role="feed"] video', 'div[role="article"] img', 'div[role="article"] video'] },

  { id: 'x', name: 'X', domains: ['x.com', 'twitter.com'], type: 'blur', paths: ['/*'], selectors: ['[data-testid="tweetPhoto"]', '[data-testid="videoPlayer"]', '[data-testid="videoComponent"]', '[data-testid="card.layoutLarge.media"]', '[data-testid="card.layoutSmall.media"]'] },

  { id: 'reddit', name: 'Reddit', domains: ['reddit.com'], type: 'blur', paths: ['/*'], selectors: ['shreddit-post img', 'shreddit-post video', 'shreddit-post shreddit-player', 'shreddit-post shreddit-player-2', 'shreddit-post gallery-carousel', '.thing .thumbnail img', '.thing .expando img', '.thing .expando video'] },
  { id: 'reddit-popular', name: 'Reddit popular / all', domains: ['reddit.com'], type: 'block', optional: true, paths: ['/r/popular/*', '/r/all/*'] },

  { id: 'snapchat', name: 'Snapchat Spotlight', domains: ['snapchat.com'], type: 'block', paths: ['/spotlight/*', '/@*/spotlight/*'] },

  { id: 'pinterest', name: 'Pinterest', domains: ['pinterest.com'], type: 'blur', paths: ['/*'], selectors: ['[data-test-id="pin"] img', '[data-test-id="pinWrapper"] img', '[data-test-id="pin"] video', '[data-test-id="pinWrapper"] video'] },
];
