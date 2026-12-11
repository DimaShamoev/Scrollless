import type { Settings } from '../shared/types.ts';
import { hostMatches, isWebUrl, listSites } from '../shared/match.ts';
import { loadSettings, saveSettings, isAllowlisted, isListedSite, isRunning, isSiteOn, normalizeDomain } from '../shared/settings.ts';
import { customId, normalizeCustomBlock, originsFor } from '../shared/custom.ts';

const PAUSE_MINUTES = [5, 15, 30];
/** Keeps the list well inside chrome.storage.sync's 8 KB per item. */
const MAX_CUSTOM = 200;

function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`#${id} missing from popup.html`);
  return element as T;
}

let settings: Settings | null = null;
let tabUrl = '';

// ---- view stack ------------------------------------------------------------
// The popup is a stack of views: buttons with data-push="<view>" open one on top,
// data-back (or Backspace outside a text box) returns to the one below.

const stack: string[] = ['home'];

function show(view: string, direction: 'forward' | 'back'): void {
  for (const element of document.querySelectorAll<HTMLElement>('.view')) {
    const active = element.dataset.view === view;
    element.hidden = !active;
    element.classList.remove('enter-forward', 'enter-back');
    if (!active) continue;
    void element.offsetWidth; // restart the animation
    element.classList.add(`enter-${direction}`);
    if (direction === 'forward') element.querySelector<HTMLElement>('h1[tabindex]')?.focus();
  }
  window.scrollTo(0, 0);
}

function push(view: string): void {
  stack.push(view);
  show(view, 'forward');
}

function pop(): void {
  if (stack.length < 2) return;
  stack.pop();
  show(stack[stack.length - 1]!, 'back');
}

document.addEventListener('click', (event) => {
  const target = (event.target as Element).closest<HTMLElement>('[data-push], [data-back]');
  if (!target) return;
  if (target.dataset.push) push(target.dataset.push);
  else pop();
});
document.addEventListener('keydown', (event) => {
  const typing = (event.target as Element).matches('input[type="text"], textarea');
  if ((event.key === 'Backspace' && !typing) || (event.key === 'ArrowLeft' && event.altKey)) {
    event.preventDefault();
    pop();
  }
});

function siteStatus(current: Settings, host: string): string {
  if (!current.enabled) return 'Switched off';
  if (!isRunning(current)) return 'Paused';
  if (!host) return 'Not a web page';
  if (isAllowlisted(current, host)) return `${host}: allowed`;

  if (!isListedSite(current, host, tabUrl)) return `${host}: not on your list`;
  if (current.scrollBlock) return `${host}: scrolling blocked`;
  return current.blur ? `${host}: posts blurred` : `${host}: protected`;
}

async function render(): Promise<void> {
  const current = await loadSettings();
  settings = current;
  const host = isWebUrl(tabUrl) ? new URL(tabUrl).hostname : '';
  const paused = current.pausedUntil > Date.now();

  $<HTMLInputElement>('enabled').checked = current.enabled;
  $<HTMLInputElement>('scrollBlock').checked = current.scrollBlock;
  $<HTMLInputElement>('blur').checked = current.blur;
  $('status').textContent = siteStatus(current, host);

  $('allow').hidden = !host;
  if (host) $('allow').textContent = isAllowlisted(current, host) ? 'Stop allowing' : 'Allow site';

  let builtInOn = 0;
  const inputs = $('sites').querySelectorAll<HTMLInputElement>('input');
  for (const input of inputs) {
    input.checked = isSiteOn(current, { id: input.dataset.id ?? '', optional: !!input.dataset.optional });
    if (input.checked) builtInOn++;
  }
  const yours = current.customBlocks.length;
  const yoursOn = current.customBlocks.filter((entry) => isSiteOn(current, { id: customId(entry) })).length;
  $('sitesSummary').textContent = `${builtInOn} of ${inputs.length} built-in on · ${yoursOn} of ${yours} added on`;
  const access = await Promise.all(
    current.customBlocks.map((entry) => chrome.permissions.contains({ origins: originsFor([entry]) })),
  );
  const blockedCount = current.blockedSites.length;
  $('blockedSummary').textContent = blockedCount
    ? `${blockedCount} ${blockedCount === 1 ? 'site' : 'sites'}, always blocked`
    : 'Sites you never want to open';
  renderBlocked(current.blockedSites);
  renderCustom(current, new Set(current.customBlocks.filter((_entry, i) => !access[i])));

  $('pausedPanel').hidden = !paused;
  $('pauseTitle').textContent = paused ? 'Paused' : 'Pause';
  if (paused) {
    const until = new Date(current.pausedUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    $('pausedUntil').textContent = `left · until ${until}`;
  }
  tick();
}

function buildSiteList(): void {
  for (const site of listSites()) {
    const row = document.createElement('label');
    row.className = 'row';
    const name = document.createElement('span');
    name.textContent = site.name;
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'switch';
    input.dataset.id = site.id;
    if (site.optional) input.dataset.optional = '1';
    input.addEventListener('change', () => {
      void saveSettings({ sites: { ...settings?.sites, [site.id]: input.checked } });
    });
    row.append(name, input);
    $('sites').append(row);
  }
}

// ---- your own sites ----------------------------------------------------------

/**
 * The content script can only blur an added site with access to it. Asked for right
 * away on the click (Chrome requires that); the prompt may close the popup, so the
 * entry is saved without waiting for the answer.
 */
function requestAccess(entries: string[]): void {
  if (entries.length) chrome.permissions.request({ origins: originsFor(entries) }).then(render, () => {});
}

const TRASH_ICON = `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>`;

function renderCustom(current: Settings, noAccess: Set<string>): void {
  const entries = current.customBlocks;
  const list = $('custom');
  for (const row of list.querySelectorAll('.row')) row.remove();
  $('customEmpty').hidden = entries.length > 0;
  for (const entry of entries) {
    const row = document.createElement('div');
    row.className = 'row';
    const name = document.createElement('span');
    name.className = 'entry';
    name.textContent = entry;
    name.title = entry;
    const id = customId(entry);
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.className = 'switch';
    toggle.checked = isSiteOn(current, { id });
    toggle.setAttribute('aria-label', `${entry} on`);
    toggle.addEventListener('change', () => void saveSettings({ sites: { ...current.sites, [id]: toggle.checked } }));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'remove';
    remove.innerHTML = TRASH_ICON;
    remove.title = 'Delete';
    remove.setAttribute('aria-label', `Delete ${entry}`);
    remove.addEventListener('click', () => {
      const sites = { ...current.sites };
      delete sites[id];
      void saveSettings({ customBlocks: entries.filter((e) => e !== entry), sites });
    });
    row.append(name);
    if (noAccess.has(entry)) {
      const grant = document.createElement('button');
      grant.type = 'button';
      grant.textContent = 'Grant access';
      grant.title = 'Needed to blur this site';
      grant.addEventListener('click', () => requestAccess([entry]));
      row.append(grant);
    }
    row.append(toggle, remove);
    list.append(row);
  }
}

function renderBlocked(entries: string[]): void {
  const list = $('blockedList');
  for (const row of list.querySelectorAll('.row')) row.remove();
  $('blockedEmpty').hidden = entries.length > 0;
  for (const entry of entries) {
    const row = document.createElement('div');
    row.className = 'row';
    const name = document.createElement('span');
    name.className = 'entry';
    name.textContent = entry;
    name.title = entry;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'remove';
    remove.innerHTML = TRASH_ICON;
    remove.title = 'Delete';
    remove.setAttribute('aria-label', `Delete ${entry}`);
    remove.addEventListener('click', () => void saveSettings({ blockedSites: entries.filter((e) => e !== entry) }));
    row.append(name, remove);
    list.append(row);
  }
}

type ListKey = 'customBlocks' | 'blockedSites';

function showError(id: string, message: string): void {
  $(id).textContent = message;
  $(id).hidden = !message;
}

/** New entries go on top; adding one that exists moves it to the top. */
async function addEntry(key: ListKey, input: string, errorId: string): Promise<boolean> {
  const entry = normalizeCustomBlock(input);
  if (!entry) {
    showError(errorId, 'Enter a site like example.com or a page like example.com/feed.');
    return false;
  }
  const current = await loadSettings();
  const rest = current[key].filter((e) => e !== entry);
  if (rest.length >= MAX_CUSTOM) {
    showError(errorId, `The list is full (${MAX_CUSTOM}). Remove a site first.`);
    return false;
  }
  showError(errorId, '');
  await saveSettings({ [key]: [entry, ...rest] });
  return true;
}

$<HTMLFormElement>('addForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const input = $<HTMLInputElement>('addInput');
  const entry = normalizeCustomBlock(input.value);
  if (entry) requestAccess([entry]);
  void addEntry('customBlocks', input.value, 'addError').then((added) => {
    if (added) input.value = '';
    input.focus();
  });
});
$<HTMLInputElement>('addInput').addEventListener('input', () => showError('addError', ''));

$<HTMLFormElement>('blockForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const input = $<HTMLInputElement>('blockInput');
  void addEntry('blockedSites', input.value, 'blockError').then((added) => {
    if (added) input.value = '';
    input.focus();
  });
});
$<HTMLInputElement>('blockInput').addEventListener('input', () => showError('blockError', ''));

/** "4:07" or "1:02:09" */
function formatLeft(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

// The countdown ticks only while the popup is open and a pause is running.
let ticker = 0;
function tick(): void {
  clearTimeout(ticker);
  if (!settings || settings.pausedUntil <= Date.now()) {
    if ($('pausedPanel').hidden === false) void render(); // the pause just ran out
    return;
  }
  $('countdown').textContent = formatLeft(settings.pausedUntil - Date.now());
  ticker = window.setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
}

function buildPauseButtons(): void {
  for (const minutes of PAUSE_MINUTES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = `${minutes} min`;
    button.addEventListener('click', () => void saveSettings({ pausedUntil: Date.now() + minutes * 60_000 }));
    $('pauseButtons').append(button);
  }
}

$<HTMLInputElement>('enabled').addEventListener('change', (event) => {
  void saveSettings({ enabled: (event.target as HTMLInputElement).checked });
});
$<HTMLInputElement>('scrollBlock').addEventListener('change', (event) => {
  void saveSettings({ scrollBlock: (event.target as HTMLInputElement).checked });
});
$<HTMLInputElement>('blur').addEventListener('change', (event) => {
  void saveSettings({ blur: (event.target as HTMLInputElement).checked });
});
$('allow').addEventListener('click', () => {
  if (!settings || !isWebUrl(tabUrl)) return;
  const host = new URL(tabUrl).hostname;
  const allowlist = isAllowlisted(settings, host)
    ? settings.allowlist.filter((domain) => !hostMatches(host, domain))
    : [...settings.allowlist, normalizeDomain(host)];
  void saveSettings({ allowlist });
});
$('resume').addEventListener('click', () => void saveSettings({ pausedUntil: 0 }));
$('options').addEventListener('click', (event) => {
  event.preventDefault();
  void chrome.runtime.openOptionsPage();
});

/** The tab the popup is about: the active one, or ?tab=<id> (used when opened as a page). */
async function targetTab(): Promise<chrome.tabs.Tab | undefined> {
  const forced = Number(new URLSearchParams(location.search).get('tab'));
  if (forced) return chrome.tabs.get(forced).catch(() => undefined);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function main(): Promise<void> {
  buildSiteList();
  buildPauseButtons();
  chrome.storage.onChanged.addListener(() => void render());
  const commands = await chrome.commands.getAll();
  const shortcut = commands.find((c) => c.name === 'toggle-scroll-block')?.shortcut || 'no shortcut';
  $('shortcut').textContent = `On listed sites · ${shortcut}`;
  tabUrl = (await targetTab())?.url ?? '';
  await render();
}

main().catch((error: unknown) => console.error('Scroll Block:', error));
