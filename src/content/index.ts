// Runs on supported sites: leaves blocked sections, blurs post media (and stops it from
// being opened), and covers short-video carousels inside feeds.
// Handles single-page-app navigation, which changes the URL without a reload.
import type { Message, ReturnUrlReply, Rule, Settings } from '../shared/types.ts';
import { findRule, findRules } from '../shared/match.ts';
import { loadSettings, isRunning, isAllowlisted, isSiteOn } from '../shared/settings.ts';
import { createCovers, COVER_ATTR, COVER_CSS } from './covers.ts';
import { createMediaFinder, isPostSized, BLUR_ATTR, MEDIA_CSS } from './media.ts';
import { customRules } from '../shared/custom.ts';
import { RULES } from '../shared/rules.ts';
import { claim, extensionAlive } from './lifecycle.ts';

/** Most a DOM change waits before being looked at; these sites never stop mutating. */
const UPDATE_DELAY = 150;

interface NavigationLike extends EventTarget {
  currentEntry: { index: number } | null;
  entries(): { url: string | null }[];
}
const navigationApi = (window as Window & { navigation?: NavigationLike }).navigation;

const report = (error: unknown) => console.error('Scroll Block:', error);

const BLUR_CSS = 'filter: blur(18px) saturate(0.5) !important;';

function start(): void {
  let settings: Settings | null = null;
  let lastHref = '';
  let leaving = '';
  let scheduled = 0;
  let pauseTimer = 0;
  let observing = false;
  /** Blurred media that mustn't be clicked open; '' when there is none. */
  let locked = '';
  let stopped = false;
  /** The last address in this document that wasn't blocked: where the user was before. */
  let lastAllowed = '';
  /** On one of the user's own sites: media is found by size rather than by selectors. */
  let media = false;
  /** On a URL that is blocked only if the page shows certain content, which hasn't appeared yet. */
  let undecided = false;

  const alive = () => !stopped && extensionAlive();
  const covers = createCovers();
  const mediaFinder = createMediaFinder();
  const observer = new MutationObserver(() => schedule());
  // Blur is plain CSS: new thumbnails are blurred as they appear, with no DOM watching.
  const style = document.createElement('style');

  function applyStyle(blurRules: Rule[], covering: boolean): void {
    const selectors = blurRules.flatMap((rule) => rule.selectors ?? []);
    const lockedSelectors = blurRules.filter((rule) => !rule.clickable).flatMap((rule) => rule.selectors ?? []);
    if (media) lockedSelectors.push(`[${BLUR_ATTR}]`);
    locked = lockedSelectors.join(', ');
    const css =
      (selectors.length ? `${selectors.join(',\n')} { ${BLUR_CSS} }\n` : '') +
      (media ? MEDIA_CSS : '') +
      (covering || media ? COVER_CSS : '');
    if (style.textContent !== css) style.textContent = css;
    if (!css) style.remove();
    else if (!style.isConnected) document.documentElement.append(style);
  }

  /** Whether a click would open blurred media or something in a covered carousel. */
  function opensHidden(event: Event): boolean {
    for (const node of event.composedPath()) {
      if (!(node instanceof Element)) continue;
      if (node.hasAttribute(COVER_ATTR)) return true;
      if (locked && (node.matches(locked) || (node instanceof HTMLAnchorElement && node.querySelector(locked)))) return true;
    }
    return false;
  }

  /** A page the user can be sent back to: not a section blocked by its address alone. */
  const canReturnTo = (url: string) =>
    !!url && !!settings && !findRule(url, 'block', (rule) => !rule.when && isSiteOn(settings!, rule));

  async function leave(href: string): Promise<void> {
    if (leaving === href) return;
    leaving = href;
    for (const media of document.querySelectorAll<HTMLMediaElement>('video, audio')) media.pause();

    const entries = navigationApi?.entries() ?? [];
    const index = navigationApi?.currentEntry?.index ?? -1;
    const previous = index > 0 ? entries[index - 1]?.url : null;

    // Opened from inside the site (a chat, the feed, a post): return to exactly that page.
    const from = lastAllowed !== href && canReturnTo(lastAllowed) ? lastAllowed : '';
    if (from) {
      // The content got its own history entry: step back, which keeps the app as it was
      // (open panels, scroll position) with no reload.
      if (previous === from) history.back();
      // The app replaced the page's entry with the content (Instagram does this with
      // reels opened from a chat), so Back would skip that page: load it again instead.
      else location.replace(from);
      return;
    }
    // Loaded directly, after another page of this site: that page.
    if (previous && canReturnTo(previous)) {
      history.back();
      return;
    }

    let target: string | null = null;
    try {
      const message: Message = { type: 'return-url', blockedUrl: href };
      target = (await chrome.runtime.sendMessage<Message, ReturnUrlReply | undefined>(message))?.url ?? null;
    } catch {
      // The worker couldn't answer; the blocked page explains instead.
    }
    if (!alive() || location.href !== href) return;
    // Nothing to step back to (e.g. a reel link opened in a new tab): the last page the
    // tab was on, else the site's home, else the blocked page.
    location.replace(target ?? chrome.runtime.getURL('blocked.html'));
  }

  function setObserving(on: boolean): void {
    if (on === observing) return;
    observing = on;
    if (!on) return observer.disconnect();
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
  }

  function update(): void {
    clearTimeout(scheduled);
    scheduled = 0;
    if (!alive()) return stop();
    if (!settings) return;

    if (location.href !== lastHref) {
      lastHref = location.href;
      leaving = '';
    }

    const current = settings;
    const active = isRunning(current) && !isAllowlisted(current, location.hostname);
    const enabled = (rule: Rule) => active && isSiteOn(current, rule);

    // A block rule with `when` depends on the page, e.g. an Instagram post that turns out to be a video.
    const showing = (rule: Rule) => !rule.when || !!document.querySelector(rule.when);
    if (findRule(location.href, 'block', (r) => enabled(r) && showing(r))) {
      undecided = false;
      setObserving(false);
      covers.clear();
      mediaFinder.clear();
      void leave(location.href);
      return;
    }
    undecided = !!findRule(location.href, 'block', (r) => enabled(r) && !!r.when);
    // A page still being decided (a post that may turn out to be a video) isn't somewhere to return to.
    if (!undecided) lastAllowed = location.href;

    const coverItems = findRules(location.href, 'cover', enabled).map((rule) => rule.items ?? '').filter(Boolean);
    const rules = current.customBlocks.length ? [...RULES, ...customRules(current.customBlocks)] : RULES;
    const blurRules = findRules(location.href, 'blur', enabled, rules);
    // On the user's own sites videos are covered even with the blur switch off, as carousels are.
    media = blurRules.some((rule) => rule.media);
    applyStyle(current.blur ? blurRules.filter((rule) => !rule.media) : [], coverItems.length > 0);
    // The DOM is only watched where there are carousels or media to find, or a block still to decide.
    setObserving(coverItems.length > 0 || media || undecided);
    covers.update(coverItems, mediaFinder.update(current.blur, media));
  }

  function schedule(): void {
    if (!scheduled) scheduled = window.setTimeout(update, UPDATE_DELAY);
  }

  /** Re-evaluate when a pause runs out. */
  function armPauseEnd(): void {
    clearTimeout(pauseTimer);
    const left = (settings?.pausedUntil ?? 0) - Date.now();
    if (left > 0) pauseTimer = window.setTimeout(update, left + 50);
  }

  async function refresh(): Promise<void> {
    if (!alive()) return stop();
    settings = await loadSettings();
    leaving = '';
    update();
    armPauseEnd();
  }

  const onMessage = (message: Message, _sender: unknown, sendResponse: (reply: boolean) => void) => {
    if (message?.type === 'url-changed') update();
    else if (message?.type === 'ping' && message.script === 'content') sendResponse(true);
  };
  const onStorage = (_changes: unknown, area: string) => {
    if (area === 'sync') refresh().catch(report);
  };
  const onPlay = (event: Event) => {
    const target = event.target as HTMLMediaElement;
    // On the user's own sites no video plays, even before the next pass has covered it.
    if (covers.covers(target) || (media && target instanceof HTMLVideoElement && isPostSized(target))) target.pause();
    else if (undecided) update(); // a video started: decide now rather than after the next DOM change
  };
  const onClick = (event: Event) => {
    if (!alive()) return stop();
    if (!opensHidden(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  // Lazy images only get their size once loaded.
  const onLoad = (event: Event) => {
    if (media && event.target instanceof HTMLImageElement) schedule();
  };
  const checkAlive = () => {
    if (!alive()) stop();
  };

  const domListeners: [EventTarget, string, EventListener][] = [
    [window, 'popstate', update],
    [window, 'hashchange', update],
    [document, 'play', onPlay],
    [document, 'load', onLoad],
    [window, 'pointerdown', checkAlive],
    [window, 'keydown', checkAlive],
    [document, 'visibilitychange', checkAlive],
  ];
  if (navigationApi) domListeners.push([navigationApi, 'currententrychange', update]);
  // Not passive: these cancel clicks on hidden content. Caught at the window, before the site sees them.
  const clickListeners: [string, EventListener][] = [['click', onClick], ['auxclick', onClick]];

  function stop(): void {
    if (stopped) return;
    stopped = true;
    observer.disconnect();
    clearTimeout(scheduled);
    clearTimeout(pauseTimer);
    covers.clear();
    mediaFinder.clear();
    style.remove();
    for (const [target, type, listener] of domListeners) target.removeEventListener(type, listener, true);
    for (const [type, listener] of clickListeners) window.removeEventListener(type, listener, true);
    try {
      chrome.runtime.onMessage.removeListener(onMessage);
      chrome.storage.onChanged.removeListener(onStorage);
    } catch {
      // Already cut off from the extension.
    }
  }

  claim('content', stop);
  for (const [target, type, listener] of domListeners) {
    target.addEventListener(type, listener, { capture: true, passive: true });
  }
  for (const [type, listener] of clickListeners) window.addEventListener(type, listener, { capture: true });
  chrome.runtime.onMessage.addListener(onMessage);
  chrome.storage.onChanged.addListener(onStorage);
  refresh().catch(report);
}

start();
