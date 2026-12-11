// The "Block scrolling" switch, for the listed sites. Runs in every frame; inert while off.
import type { Message } from '../shared/types.ts';
import { loadSettings, isScrollLocked } from '../shared/settings.ts';
import { isScrollKey } from './scroll-keys.ts';
import { claim, extensionAlive } from './lifecycle.ts';

const LOCK_CSS = `html, body {
  overflow: hidden !important;
  overscroll-behavior: none !important;
  scroll-behavior: auto !important;
}`;

/** In a frame, the allowlist applies to the page the user is actually on. */
function topHost(): string {
  const origins = location.ancestorOrigins;
  const top = origins?.[origins.length - 1];
  if (top && top !== 'null') {
    try {
      return new URL(top).hostname;
    } catch {
      // fall through
    }
  }
  return location.hostname;
}

function start(): void {
  let locked = false;
  let stopped = false;
  let timer = 0;
  let pinX = 0;
  let pinY = 0;
  const host = topHost();
  const style = document.createElement('style');
  style.textContent = LOCK_CSS;

  function setLocked(on: boolean): void {
    if (on && !locked) {
      pinX = scrollX;
      pinY = scrollY;
    }
    locked = on;
    if (on) (document.documentElement ?? document).appendChild(style);
    else style.remove();
  }

  function block(event: Event): void {
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  const handlers: Record<string, (event: Event) => void> = {
    wheel: (event) => {
      if (!(event as WheelEvent).ctrlKey) block(event); // ctrl+wheel is zoom
    },
    touchmove: block,
    keydown: (event) => {
      if (isScrollKey(event as KeyboardEvent)) block(event);
    },
    mousedown: (event) => {
      // Middle-click autoscroll. Links keep their open-in-new-tab behaviour.
      const target = event.target as Element | null;
      if ((event as MouseEvent).button === 1 && !target?.closest?.('a[href]')) event.preventDefault();
    },
    // Script, anchor links, find-in-page and focus can still move the page: put it back.
    scroll: (event) => {
      if (event.target === document && (scrollX !== pinX || scrollY !== pinY)) scrollTo(pinX, pinY);
    },
  };

  // Registered at document_start, so they run before the site's own listeners.
  const listeners = Object.entries(handlers).map(([type, handler]) => {
    const listener = (event: Event) => {
      if (!locked) return;
      if (!extensionAlive()) return stop(); // orphaned: give the page back
      handler(event);
    };
    window.addEventListener(type, listener, { capture: true, passive: false });
    return [type, listener] as const;
  });

  async function refresh(): Promise<void> {
    if (stopped) return;
    if (!extensionAlive()) return stop();
    const settings = await loadSettings();
    if (stopped) return;
    // Only the top frame knows the path (for added sections like example.com/feed).
    setLocked(isScrollLocked(settings, host, window === window.top ? location.href : ''));
    clearTimeout(timer);
    if (settings.pausedUntil > Date.now()) {
      timer = window.setTimeout(() => void refresh(), settings.pausedUntil - Date.now() + 50);
    }
  }

  const onStorage = (_changes: unknown, area: string) => {
    if (area === 'sync') refresh().catch((error: unknown) => console.error('Scroll Block:', error));
  };
  const onMessage = (message: Message, _sender: unknown, sendResponse: (reply: boolean) => void) => {
    if (message?.type === 'ping' && message.script === 'scroll-lock') sendResponse(true);
  };

  function stop(): void {
    if (stopped) return;
    stopped = true;
    setLocked(false);
    clearTimeout(timer);
    for (const [type, listener] of listeners) window.removeEventListener(type, listener, true);
    navigation?.removeEventListener('currententrychange', onNavigate);
    try {
      chrome.storage.onChanged.removeListener(onStorage);
      chrome.runtime.onMessage.removeListener(onMessage);
    } catch {
      // Already cut off from the extension.
    }
  }

  // In-page navigation can move into or out of an added section.
  const onNavigate = () => refresh().catch((error: unknown) => console.error('Scroll Block:', error));
  const navigation = (window as Window & { navigation?: EventTarget }).navigation;
  if (window === window.top) navigation?.addEventListener('currententrychange', onNavigate);

  claim('scroll-lock', stop);
  chrome.storage.onChanged.addListener(onStorage);
  chrome.runtime.onMessage.addListener(onMessage);
  refresh().catch((error: unknown) => console.error('Scroll Block:', error));
}

start();
