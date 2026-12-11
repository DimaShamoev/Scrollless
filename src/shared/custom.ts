// The user's own sites, entered in the popup or on the options page as "example.com"
// (the whole site) or "example.com/some/section" (that path and everything below it).
// They aren't blocked: posts are blurred and videos covered, as on the built-in sites.
import type { Rule } from './types.ts';
import { findRule } from './match.ts';

const HOST = /^([a-z0-9-]+\.)+[a-z0-9-]{2,}$/;

/** "https://www.Example.com/Feed/" -> "example.com/Feed"; '' when it isn't a web address. */
export function normalizeCustomBlock(input: string): string {
  const text = String(input).trim();
  if (!text) return '';
  try {
    const url = new URL(text.includes('://') ? text : `https://${text}`);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
    if (!HOST.test(host)) return '';
    const path = decodeURI(url.pathname).replace(/\/+$/, '');
    return host + path;
  } catch {
    return '';
  }
}

const hostOf = (entry: string) => entry.split('/')[0]!;

/** Key of an added site's on/off switch in `settings.sites`. */
export const customId = (entry: string) => `custom:${entry}`;

/** Host permission patterns the content script needs to run on these entries. */
export const originsFor = (entries: readonly string[]): string[] => [
  ...new Set(entries.map((entry) => `*://*.${hostOf(entry)}/*`)),
];

const pathsFor = (entry: string) => {
  const path = entry.slice(hostOf(entry).length);
  return [!path ? '/*' : path.endsWith('*') ? path : `${path}/*`];
};

/** The always-blocked entry this URL falls under, or null. */
export function blockedSiteFor(entries: readonly string[], href: string): string | null {
  if (!entries.length) return null;
  const rules: Rule[] = entries.map((entry) => ({
    id: entry, name: 'Blocked sites', domains: [hostOf(entry)], type: 'block', paths: pathsFor(entry),
  }));
  return findRule(href, 'block', () => true, rules)?.id ?? null;
}

/** Turns the user's entries into rules: blur large images and cover videos. */
export function customRules(entries: readonly string[]): Rule[] {
  return entries.map((entry) => {
    return {
      id: customId(entry),
      name: 'Your sites',
      domains: [hostOf(entry)],
      type: 'blur',
      media: true,
      paths: pathsFor(entry),
    };
  });
}
