// For the user's own sites, which have no known selectors: finds post-sized images
// (to blur) and videos or video embeds (to cover) by their size on the page. Logos,
// icons and avatars are smaller than a post and stay as they are.

export const BLUR_ATTR = 'data-scroll-block-blur';

/** Smaller media is page furniture, not a post. */
export const MIN_WIDTH = 120;
export const MIN_HEIGHT = 90;
/** Elements looked at per pass, so a huge page can't stall it. */
const MAX_ELEMENTS = 1500;
/** How much bigger than the video a wrapper may be and still carry its cover. */
const HUG = 24;
const VIDEO_EMBED =
  /youtube(-nocookie)?\.com\/embed|player\.vimeo\.com|tiktok\.com\/(embed|player)|instagram\.com\/.*\/embed|player\.twitch\.tv|clips\.twitch\.tv|dailymotion\.com\/embed|facebook\.com\/plugins\/video|streamable\.com|rumble\.com\/embed|loom\.com\/embed|\/player\b/i;

/** Large images and video players the user's own sites shouldn't show. */
export const MEDIA_CSS = `
[${BLUR_ATTR}] { filter: blur(18px) saturate(0.5) !important; }
video[${BLUR_ATTR}], iframe[${BLUR_ATTR}] { pointer-events: none !important; }`;

export const isPostSized = (element: Element) => {
  const rect = element.getBoundingClientRect();
  return rect.width >= MIN_WIDTH && rect.height >= MIN_HEIGHT;
};

const isVideo = (element: Element) =>
  element instanceof HTMLVideoElement || (element instanceof HTMLIFrameElement && VIDEO_EMBED.test(element.src));

/** The closest ancestor that is just the video's frame, to put the cover on. */
function frameOf(element: Element): Element | null {
  const own = element.getBoundingClientRect();
  let node = element.parentElement;
  for (let depth = 0; node && depth < 4; depth++, node = node.parentElement) {
    if (node === document.body || node === document.documentElement) return null;
    const rect = node.getBoundingClientRect();
    if (rect.width - own.width > HUG || rect.height - own.height > HUG) return null;
    if (rect.width >= own.width - 1 && rect.height >= own.height - 1) return node;
  }
  return null;
}

export function createMediaFinder() {
  let blurred = new Set<Element>();

  /**
   * Marks what to blur and returns the video frames to cover. Videos without a frame
   * that fits them are blurred and made unclickable instead.
   */
  function update(blurImages: boolean, active: boolean): Element[] {
    const next = new Set<Element>();
    const frames: Element[] = [];
    if (active) {
      const elements = document.querySelectorAll('img, video, iframe');
      for (let i = 0; i < elements.length && i < MAX_ELEMENTS; i++) {
        const element = elements[i]!;
        if (!isPostSized(element)) continue;
        if (isVideo(element)) {
          const frame = frameOf(element);
          if (frame) frames.push(frame);
          else next.add(element);
        } else if (blurImages && element instanceof HTMLImageElement) {
          next.add(element);
        }
      }
    }
    for (const element of blurred) if (!next.has(element)) element.removeAttribute(BLUR_ATTR);
    for (const element of next) if (!element.hasAttribute(BLUR_ATTR)) element.setAttribute(BLUR_ATTR, '');
    blurred = next;
    return frames;
  }

  return { update, clear: () => update(false, false) };
}
