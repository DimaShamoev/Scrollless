// Pure helpers behind the redirect behaviour, kept apart from chrome.* so they can be tested.
import type { Rule, Settings } from './types.ts';
import { RULES } from './rules.ts';
import { findRule, isWebUrl, pathToRegex } from './match.ts';
import { isAllowlisted, isRunning, isSiteOn } from './settings.ts';

type DnrRule = chrome.declarativeNetRequest.Rule;

/** declarativeNetRequest rules that send full page loads of blocked URLs to blocked.html. */
export function buildDnrRules(
  settings: Settings,
  blockedPage: string,
  rules: readonly Rule[] = RULES,
  now = Date.now(),
): DnrRule[] {
  if (!isRunning(settings, now)) return [];
  const dnr: DnrRule[] = [];
  for (const rule of rules) {
    // Rules with `when` depend on what the page shows; only the content script can decide those.
    if (rule.type !== 'block' || rule.when || !isSiteOn(settings, rule)) continue;
    for (const path of rule.paths) {
      const condition: chrome.declarativeNetRequest.RuleCondition = {
        regexFilter: `^https?://[^/]+${pathToRegex(path)}([?#].*)?$`,
        requestDomains: rule.domains,
        resourceTypes: ['main_frame'],
      };
      if (settings.allowlist.length) condition.excludedRequestDomains = settings.allowlist;
      dnr.push({
        id: dnr.length + 1,
        priority: 1,
        action: {
          type: 'redirect',
          redirect: { regexSubstitution: `${blockedPage}#\\0` },
        },
        condition,
      });
    }
  }
  return dnr;
}

/**
 * Whether the URL is a section the user wants blocked (ignoring pause). Rules with `when`
 * count too: such a page is never a safe place to send the user back to.
 */
export const isBlockedSection = (settings: Settings, url: string) =>
  !!findRule(url, 'block', (rule) => isSiteOn(settings, rule)) &&
  !isAllowlisted(settings, new URL(url).hostname);


/**
 * Where to send a tab that opened a blocked URL: the last safe page, else the
 * site's home page, else null (the home page is itself blocked, e.g. TikTok).
 */
export function pickReturnUrl(settings: Settings, blockedUrl: string, safeUrl: string | undefined): string | null {
  if (isWebUrl(safeUrl) && !isBlockedSection(settings, safeUrl)) return safeUrl;
  if (!isWebUrl(blockedUrl)) return null;
  const home = new URL('/', blockedUrl).href;
  return isBlockedSection(settings, home) ? null : home;
}
