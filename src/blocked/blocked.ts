// Two ways here: declarativeNetRequest with a blocked feed section in the hash (bounce
// back), or ?site=<entry> for a site on the "Blocked sites" list (show a warning).
import type { Message, ReturnUrlReply } from '../shared/types.ts';
import { isWebUrl } from '../shared/match.ts';

const blockedUrl = location.hash.slice(1);

async function bounce(): Promise<void> {
  let target: string | null = null;
  if (isWebUrl(blockedUrl)) {
    const message: Message = { type: 'return-url', blockedUrl };
    try {
      target = (await chrome.runtime.sendMessage<Message, ReturnUrlReply | undefined>(message))?.url ?? null;
    } catch {
      // No answer: show the message below.
    }
  }
  if (target) location.replace(target);
  else document.getElementById('message')!.hidden = false;
}

/** A site on the always-blocked list: just a warning and a way back, nothing to unlock. */
function warn(site: string): void {
  document.title = `Blocked: ${site}`;
  document.getElementById('siteName')!.textContent = site;
  document.getElementById('siteBlocked')!.hidden = false;
  const back = document.getElementById('back')!;
  const canGoBack = history.length > 1;
  if (!canGoBack) back.textContent = 'Close tab';
  back.addEventListener('click', () => {
    if (canGoBack) history.back();
    else {
      void chrome.tabs.getCurrent().then(async (tab) => {
        if (tab?.id !== undefined) await chrome.tabs.remove(tab.id);
      });
    }
  });
  back.focus();
}

const site = new URLSearchParams(location.search).get('site');
if (site) warn(site);
else void bounce();
