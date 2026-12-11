import type { Settings } from './types.ts';
import { findRule, hostMatches, rulesForHost } from './match.ts';
import { customRules } from './custom.ts';

export const DEFAULTS: Readonly<Settings> = Object.freeze({
  enabled: true,
  scrollBlock: false,
  sites: {},
  allowlist: [],
  pausedUntil: 0,
  blur: true,
  customBlocks: [],
  blockedSites: [],
});

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean';
const isString = (value: unknown): value is string => typeof value === 'string';

function recordOf<T>(value: unknown, check: (item: unknown) => item is T): Record<string, T> {
  if (!isObject(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, T] => check(entry[1])));
}

/** Stored values with anything malformed replaced by its default. */
export function sanitizeSettings(raw: Record<string, unknown>): Settings {
  return {
    enabled: isBoolean(raw.enabled) ? raw.enabled : DEFAULTS.enabled,
    scrollBlock: isBoolean(raw.scrollBlock) ? raw.scrollBlock : DEFAULTS.scrollBlock,
    sites: recordOf(raw.sites, isBoolean),
    allowlist: Array.isArray(raw.allowlist) ? raw.allowlist.filter(isString) : [],
    pausedUntil: isNumber(raw.pausedUntil) ? raw.pausedUntil : 0,
    blur: isBoolean(raw.blur) ? raw.blur : DEFAULTS.blur,
    customBlocks: Array.isArray(raw.customBlocks) ? raw.customBlocks.filter(isString) : [],
    blockedSites: Array.isArray(raw.blockedSites) ? raw.blockedSites.filter(isString) : [],
  };
}

export async function loadSettings(): Promise<Settings> {
  return sanitizeSettings(await chrome.storage.sync.get(null));
}

export const saveSettings = (patch: Partial<Settings>): Promise<void> => chrome.storage.sync.set(patch);

export const isRunning = (settings: Settings, now = Date.now()) => settings.enabled && now >= settings.pausedUntil;

export const isAllowlisted = (settings: Settings, host: string) =>
  settings.allowlist.some((domain) => hostMatches(host, domain));

export const isSiteOn = (settings: Settings, rule: { id: string; optional?: boolean }) =>
  settings.sites[rule.id] ?? !rule.optional;

/**
 * Whether the page is on the sites list and switched on there: a built-in site, or one the
 * user added. Built-in sites count as a whole; an added "example.com/feed" counts only for
 * that section when the URL is known (in frames only the top host is).
 */
export function isListedSite(settings: Settings, host: string, href = ''): boolean {
  if (rulesForHost(host).some((rule) => isSiteOn(settings, rule))) return true;
  const custom = customRules(settings.customBlocks).filter((rule) => isSiteOn(settings, rule));
  if (!href) return rulesForHost(host, custom).length > 0;
  return !!findRule(href, 'blur', () => true, custom);
}

/** "Block scrolling" applies to the listed sites only. */
export const isScrollLocked = (settings: Settings, host: string, href = '', now = Date.now()) =>
  settings.scrollBlock && isRunning(settings, now) && !isAllowlisted(settings, host) && isListedSite(settings, host, href);

/** "https://www.GitHub.com/foo" -> "github.com"; returns '' for junk. */
export function normalizeDomain(input: string): string {
  const text = String(input).trim().toLowerCase();
  if (!text) return '';
  try {
    const host = new URL(text.includes('://') ? text : `https://${text}`).hostname;
    return host.replace(/^www\./, '').replace(/\.$/, '');
  } catch {
    return '';
  }
}
