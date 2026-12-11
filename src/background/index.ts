// Service worker. Every listener is registered synchronously at the top level, and
// nothing lives only in memory: settings are in storage.sync, the last safe URL of
// each tab in storage.session, so the worker can be stopped at any time.
import type { Message, ReturnUrlReply, ScriptName } from '../shared/types.ts';
import { isWebUrl } from '../shared/match.ts';
import { loadSettings, saveSettings, isRunning } from '../shared/settings.ts';
import { buildDnrRules, isBlockedSection, pickReturnUrl } from '../shared/redirects.ts';
import { blockedSiteFor, originsFor } from '../shared/custom.ts';

/** Registered by earlier versions, which ran the scroll lock on every site. */
const OLD_LOCK_SCRIPT_ID = 'scroll-lock-all-sites';
const CUSTOM_SCRIPT_IDS = { content: 'content-your-sites', 'scroll-lock': 'scroll-lock-your-sites' } as const;
const BOOTED_KEY = 'booted';
const safeKey = (tabId: number) => `safe:${tabId}`;
/** Match patterns of the supported sites (generated from the rules at build time). */
const SUPPORTED = chrome.runtime.getManifest().content_scripts?.[0]?.matches ?? [];

const report = (error: unknown) => {
  // Chrome rejects pending API calls while it quits; there is nothing to recover.
  if (error instanceof Error && /browser is shutting down/i.test(error.message)) return;
  console.error('Scroll Block:', error);
};
self.addEventListener('unhandledrejection', (event) => report(event.reason));

// State changes run one at a time, so overlapping events can't interleave
// (e.g. two updates adding the same rule ids, or two quick shortcut presses).
let queue: Promise<void> = Promise.resolve();
function enqueue(task: () => Promise<unknown>): Promise<void> {
  queue = queue.then(task).then(() => undefined, report);
  return queue;
}

// ---- settings -> browser state ------------------------------------------

async function applyState(): Promise<void> {
  const settings = await loadSettings();

  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: existing.map((rule) => rule.id),
    addRules: buildDnrRules(settings, chrome.runtime.getURL('blocked.html')),
  });

  const on = settings.scrollBlock && isRunning(settings);
  await chrome.action.setBadgeText({ text: on ? 'ON' : 'OFF' });
  await chrome.action.setBadgeBackgroundColor({ color: on ? '#d9480f' : '#868e96' });
  await chrome.action.setBadgeTextColor({ color: '#ffffff' });
  await chrome.action.setTitle({ title: `Scroll Block (block scrolling: ${on ? 'on' : 'off'})` });

  if (settings.pausedUntil > Date.now()) await chrome.alarms.create('resume', { when: settings.pausedUntil });
  else await chrome.alarms.clear('resume');
}

/** Earlier versions ran the scroll lock on every site; now it's only the listed ones. */
async function removeOldLockScript(): Promise<void> {
  const [registered] = await chrome.scripting.getRegisteredContentScripts({ ids: [OLD_LOCK_SCRIPT_ID] });
  if (registered) await chrome.scripting.unregisterContentScripts({ ids: [OLD_LOCK_SCRIPT_ID] });
}

/** Match patterns of the user's own sites that the extension has access to. */
async function customMatches(): Promise<string[]> {
  const origins = originsFor((await loadSettings()).customBlocks);
  const allowed = await Promise.all(origins.map((origin) => chrome.permissions.contains({ origins: [origin] })));
  return origins.filter((_origin, index) => allowed[index]);
}

/** Runs both content scripts on the user's own sites (the manifest only lists the built-in ones). */
async function syncCustomScript(): Promise<void> {
  const matches = await customMatches();
  const ids = Object.values(CUSTOM_SCRIPT_IDS);
  const registered = await chrome.scripting.getRegisteredContentScripts({ ids });
  if (registered.length === ids.length && registered.every((script) => String(script.matches) === String(matches))) return;
  if (registered.length) await chrome.scripting.unregisterContentScripts({ ids: registered.map((script) => script.id) });
  if (!matches.length) return;
  const common = { matches, excludeMatches: SUPPORTED, runAt: 'document_start' } as const;
  await chrome.scripting.registerContentScripts([
    { id: CUSTOM_SCRIPT_IDS.content, js: ['content.js'], ...common },
    { id: CUSTOM_SCRIPT_IDS['scroll-lock'], js: ['scroll-lock.js'], allFrames: true, ...common },
  ]);
}

async function hasScript(tabId: number, script: ScriptName): Promise<boolean> {
  try {
    const message: Message = { type: 'ping', script };
    return (await chrome.tabs.sendMessage(tabId, message, { frameId: 0 })) === true;
  } catch {
    return false; // nothing listening
  }
}

/**
 * Content scripts only reach pages loaded after the extension starts, so after an
 * install, reload, update or re-enable, inject them into open tabs that lack them.
 * Copies left over from a previous run hand over to the new ones (see lifecycle.ts).
 */
async function injectIntoOpenTabs(): Promise<void> {
  const tabs = await chrome.tabs.query({ url: [...SUPPORTED, ...(await customMatches())] });
  await Promise.all(
    tabs.map(async (tab) => {
      if (tab.id === undefined || tab.discarded || !isWebUrl(tab.url)) return;
      const scripts: ScriptName[] = ['scroll-lock', 'content'];
      for (const script of scripts) {
        if (await hasScript(tab.id, script)) continue;
        await chrome.scripting
          .executeScript({ target: { tabId: tab.id, allFrames: script === 'scroll-lock' }, files: [`${script}.js`] })
          .catch(() => {}); // the tab closed, navigated, or can't be scripted
      }
    }),
  );
}

/**
 * Runs once per extension session: storage.session is emptied on browser start, reload,
 * update and disable. Marked done only at the end, so if Chrome stops the worker halfway
 * the next start runs it again (every step is safe to repeat).
 */
async function boot(): Promise<void> {
  if ((await chrome.storage.session.get(BOOTED_KEY))[BOOTED_KEY]) return;
  await enqueue(applyState);
  await enqueue(removeOldLockScript);
  await enqueue(syncCustomScript);
  await enqueue(injectIntoOpenTabs);
  await chrome.storage.session.set({ [BOOTED_KEY]: true });
}
boot().catch(report);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'sync') return;
  void enqueue(applyState);
  if (changes.customBlocks) {
    void enqueue(syncCustomScript);
    void enqueue(injectIntoOpenTabs);
  }
});
chrome.alarms.onAlarm.addListener(() => void enqueue(applyState));
chrome.permissions.onAdded.addListener(() => {
  void enqueue(syncCustomScript);
  void enqueue(injectIntoOpenTabs);
});
chrome.permissions.onRemoved.addListener(() => void enqueue(syncCustomScript));

chrome.commands.onCommand.addListener((command) => {
  if (command !== 'toggle-scroll-block') return;
  void enqueue(async () => {
    const settings = await loadSettings();
    await saveSettings({ scrollBlock: !settings.scrollBlock });
  });
});

// ---- remember the last safe URL per tab ----------------------------------

// Writes are kept in order, and a lookup waits for pending writes.
let safeWrites: Promise<void> = Promise.resolve();
function rememberSafeUrl(tabId: number, url: string): void {
  safeWrites = safeWrites
    .then(async () => {
      const settings = await loadSettings();
      if (!isWebUrl(url) || isBlockedSection(settings, url) || blockedSiteFor(settings.blockedSites, url)) return;
      await chrome.storage.session.set({ [safeKey(tabId)]: url });
    })
    .catch(report);
}

type NavigationDetails = chrome.webNavigation.WebNavigationTransitionCallbackDetails & {
  documentLifecycle?: string;
};
// A prerendered page the user never opened isn't "where they were".
const isUserFrame = (details: NavigationDetails) =>
  details.frameId === 0 && details.documentLifecycle !== 'prerender';

chrome.webNavigation.onCommitted.addListener((details: NavigationDetails) => {
  if (!isUserFrame(details)) return;
  rememberSafeUrl(details.tabId, details.url);
  // Back/forward and restored tabs can skip onBeforeNavigate's chance to stop them.
  blockSite(details.tabId, details.url).catch(report);
});

// ---- always-blocked sites ----------------------------------------------------
// Caught as the navigation starts, so no site access is needed and the page never shows.
// Pause, the master switch and the allowlist don't apply: only removing the site does.

async function blockSite(tabId: number, url: string): Promise<void> {
  if (!isWebUrl(url)) return;
  const entry = blockedSiteFor((await loadSettings()).blockedSites, url);
  if (!entry) return;
  await chrome.tabs.update(tabId, { url: chrome.runtime.getURL(`blocked.html?site=${encodeURIComponent(entry)}`) });
}

chrome.webNavigation.onBeforeNavigate.addListener((details) => {
  if (details.frameId === 0 && (details as { documentLifecycle?: string }).documentLifecycle !== 'prerender') {
    blockSite(details.tabId, details.url).catch(report);
  }
});

/** In-page (SPA) navigation: also nudge the content script to re-check the URL. */
function onSpaNavigation(details: NavigationDetails): void {
  if (!isUserFrame(details)) return;
  blockSite(details.tabId, details.url).catch(report);
  rememberSafeUrl(details.tabId, details.url);
  // Built-in or added site: either way, a tab without the content script just ignores it.
  const message: Message = { type: 'url-changed' };
  chrome.tabs.sendMessage(details.tabId, message, { frameId: 0 }).catch(() => {});
}
chrome.webNavigation.onHistoryStateUpdated.addListener(onSpaNavigation);
chrome.webNavigation.onReferenceFragmentUpdated.addListener(onSpaNavigation);
chrome.tabs.onRemoved.addListener((tabId, { isWindowClosing }) => {
  // When the window or browser is closing, session storage goes with it (and writes fail).
  if (isWindowClosing) return;
  chrome.storage.session.remove(safeKey(tabId)).catch(() => {});
});

// ---- "where do I send this tab?" -----------------------------------------

async function returnUrlFor(tabId: number, blockedUrl: string): Promise<string | null> {
  await safeWrites;
  const key = safeKey(tabId);
  const stored = (await chrome.storage.session.get(key))[key];
  return pickReturnUrl(await loadSettings(), blockedUrl, typeof stored === 'string' ? stored : undefined);
}

chrome.runtime.onMessage.addListener((message: Message, sender, sendResponse: (reply: ReturnUrlReply) => void) => {
  const tabId = sender.tab?.id;
  if (message?.type !== 'return-url' || tabId === undefined) return;
  returnUrlFor(tabId, message.blockedUrl).then(
    (url) => sendResponse({ url }),
    (error: unknown) => {
      report(error);
      sendResponse({ url: null });
    },
  );
  return true; // answer asynchronously
});
