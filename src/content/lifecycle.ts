// When the extension is reloaded, updated or disabled, Chrome leaves the running
// content scripts in place but cuts them off ("orphaned"): chrome.* stops working
// and nothing tells them. Two defences:
//  - claim(): a newly injected copy tells any older copy on the page to stop.
//  - extensionAlive(): checked on user input, so an orphan cleans up after itself
//    (e.g. lets the page scroll again) as soon as the user does anything.

export const extensionAlive = (): boolean => {
  try {
    return !!chrome.runtime?.id;
  } catch {
    return false;
  }
};

/** Makes this copy of `name` the only active one in the page; `stop` runs when a newer copy starts. */
export function claim(name: string, stop: () => void): void {
  // The id is stable across reloads of the same extension, and unknown to other extensions.
  const type = `scroll-block-takeover:${chrome.runtime.id}:${name}`;
  document.dispatchEvent(new Event(type));
  document.addEventListener(type, stop, { once: true });
}
