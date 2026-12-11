const SCROLL_KEYS = new Set([' ', 'PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

const TEXT_ENTRY = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]';
const SPACE_ACTIVATES = 'button, summary, [role="button"], [role="checkbox"], [role="switch"]';

type KeyLike = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'target'> & {
  composedPath?: () => EventTarget[];
};
type TargetLike = { isContentEditable?: boolean; closest?: (selector: string) => unknown };

/** True when this keypress would scroll the page (and not type or press something). */
export function isScrollKey(event: KeyLike): boolean {
  if (!SCROLL_KEYS.has(event.key)) return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false; // browser shortcuts
  // composedPath sees through shadow roots to the element really being typed in.
  const target = (event.composedPath?.()[0] ?? event.target) as TargetLike | null;
  if (target?.isContentEditable || target?.closest?.(TEXT_ENTRY)) return false;
  if (event.key === ' ' && target?.closest?.(SPACE_ACTIVATES)) return false;
  return true;
}
