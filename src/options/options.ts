import { loadSettings, saveSettings, normalizeDomain } from '../shared/settings.ts';
import { normalizeCustomBlock, originsFor } from '../shared/custom.ts';

function $<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`#${id} missing from options.html`);
  return element as T;
}

const form = $<HTMLFormElement>('form');
const allowlist = $<HTMLTextAreaElement>('allowlist');
const customBlocks = $<HTMLTextAreaElement>('customBlocks');
const blockedSites = $<HTMLTextAreaElement>('blockedSites');
const saved = $('saved');

async function fill(): Promise<void> {
  const settings = await loadSettings();
  allowlist.value = settings.allowlist.join('\n');
  customBlocks.value = settings.customBlocks.join('\n');
  blockedSites.value = settings.blockedSites.join('\n');
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const blocks = customBlocks.value.split(/[\s,]+/).map(normalizeCustomBlock).filter(Boolean);
  // Asked right on the click, as Chrome requires; the content script needs it to run there.
  if (blocks.length) chrome.permissions.request({ origins: originsFor(blocks) }).catch(() => {});
  void (async () => {
    const domains = allowlist.value.split(/[\s,]+/).map(normalizeDomain).filter(Boolean);
    await saveSettings({
      allowlist: [...new Set(domains)],
      customBlocks: [...new Set(blocks)],
      blockedSites: [...new Set(blockedSites.value.split(/[\s,]+/).map(normalizeCustomBlock).filter(Boolean))],
    });
    await fill();
    saved.textContent = 'Saved';
  })().catch((error: unknown) => {
    saved.textContent = 'Could not save';
    console.error('Scroll Block:', error);
  });
});
form.addEventListener('input', () => {
  saved.textContent = '';
});

fill().catch((error: unknown) => console.error('Scroll Block:', error));
