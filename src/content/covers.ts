// Covers short-video carousels inside feeds (YouTube Shorts shelves, reel strips on
// Instagram and Facebook) with an overlay that is part of the carousel itself, so it
// stays on it while the page scrolls and re-renders. The rest of the feed stays usable.

export const COVER_ATTR = 'data-scroll-block-cover';

/** The carousel: the smallest block holding this many different short videos. */
const MIN_VIDEOS = 3;
/** How far up from a video link a carousel may be. */
const MAX_DEPTH = 12;
/** Links looked at per pass, so a huge page can't stall it. */
const MAX_LINKS = 400;
/** Never the page, the main column or the feed itself. */
const TOO_BIG = 'html, body, main, [role="main"], [role="feed"]';

export const COVER_CSS = `
[${COVER_ATTR}="relative"] { position: relative !important; }
[${COVER_ATTR}] > * { filter: blur(18px) saturate(0.4) !important; pointer-events: none !important; }
[${COVER_ATTR}]::after {
  content: "Video hidden. Stay focused.";
  position: absolute; inset: 0; z-index: 3;
  display: flex; align-items: center; justify-content: center; text-align: center; padding: 16px;
  border-radius: 12px; background: rgba(18, 18, 22, 0.82); color: #f1f3f5;
  font: 600 15px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
  pointer-events: auto; cursor: default;
}`;

export function createCovers() {
  let covered = new Set<Element>();

  function find(items: string): Set<Element> {
    const found = new Set<Element>();
    const counts = new Map<Element, number>();
    const videosIn = (element: Element) => {
      let count = counts.get(element);
      if (count === undefined) {
        const hrefs = new Set<string>();
        for (const link of element.querySelectorAll(items)) hrefs.add((link.getAttribute('href') ?? '').split(/[?#]/)[0]!);
        counts.set(element, (count = hrefs.size));
      }
      return count;
    };

    const links = document.querySelectorAll(items);
    for (let i = 0; i < links.length && i < MAX_LINKS; i++) {
      let element = links[i]!.parentElement;
      for (let depth = 0; element && depth < MAX_DEPTH; depth++, element = element.parentElement) {
        if (found.has(element) || element.matches(TOO_BIG)) break;
        if (videosIn(element) < MIN_VIDEOS) continue;
        // A run of separate posts that happen to hold videos is the feed, not a carousel.
        if (element.getBoundingClientRect().height <= window.innerHeight * 1.5) found.add(element);
        break;
      }
    }
    return found;
  }

  /** Covers the carousels found from `items`, plus any `extra` elements (video frames). */
  function update(items: string[], extra: Element[] = []): void {
    const next = items.length ? find(items.join(', ')) : new Set<Element>();
    for (const element of extra) next.add(element);
    for (const element of covered) if (!next.has(element)) element.removeAttribute(COVER_ATTR);
    for (const element of next) {
      if (element.hasAttribute(COVER_ATTR)) continue;
      element.setAttribute(COVER_ATTR, getComputedStyle(element).position === 'static' ? 'relative' : '');
      element.setAttribute('inert', ''); // no tabbing into it either
    }
    for (const element of covered) if (!next.has(element)) element.removeAttribute('inert');
    covered = next;
  }

  return {
    update,
    clear: () => update([]),
    covers: (node: Node | null) => !!node && [...covered].some((element) => element.contains(node)),
  };
}
