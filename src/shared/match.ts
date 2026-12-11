import type { Rule, RuleType } from './types.ts';
import { RULES } from './rules.ts';

const escapeRegex = (text: string) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

/** Turns a rule path into a regex source (also valid RE2, for declarativeNetRequest). */
export function pathToRegex(path: string): string {
  if (path === '/') return '/';
  const deep = path.endsWith('/*');
  const base = deep ? path.slice(0, -2) : path.replace(/\/$/, '');
  const body = base.split('*').map(escapeRegex).join('[^/?#]+');
  return body + (deep ? '(/[^?#]*)?' : '/?');
}

const compiled = new Map<string, RegExp>();
function pathMatches(path: string, pathname: string): boolean {
  let regex = compiled.get(path);
  if (!regex) {
    regex = new RegExp(`^${pathToRegex(path)}$`, 'i');
    compiled.set(path, regex);
  }
  return regex.test(pathname);
}

export const hostMatches = (host: string, domain: string) => host === domain || host.endsWith('.' + domain);

function parseWebUrl(href: string | undefined): URL | null {
  if (!href) return null;
  try {
    const url = new URL(href);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

export const isWebUrl = (href: string | undefined): href is string => parseWebUrl(href) !== null;

export function rulesForHost(host: string, rules: readonly Rule[] = RULES): Rule[] {
  return rules.filter((rule) => rule.domains.some((domain) => hostMatches(host, domain)));
}

/** First rule of `type` matching the URL for which `accept` returns true. */
export function findRule(
  href: string,
  type: RuleType,
  accept: (rule: Rule) => boolean = () => true,
  rules: readonly Rule[] = RULES,
): Rule | null {
  const url = parseWebUrl(href);
  if (!url) return null;
  return (
    rulesForHost(url.hostname, rules).find(
      (rule) => rule.type === type && accept(rule) && rule.paths.some((path) => pathMatches(path, url.pathname)),
    ) ?? null
  );
}

/** Every rule of `type` matching the URL. */
export function findRules(href: string, type: RuleType, accept: (rule: Rule) => boolean = () => true, rules: readonly Rule[] = RULES): Rule[] {
  const url = parseWebUrl(href);
  if (!url) return [];
  return rulesForHost(url.hostname, rules).filter(
    (rule) => rule.type === type && accept(rule) && rule.paths.some((path) => pathMatches(path, url.pathname)),
  );
}

export interface Site {
  id: string;
  name: string;
  optional: boolean;
}

/** One entry per switch shown in the UI. */
export function listSites(rules: readonly Rule[] = RULES): Site[] {
  const sites = new Map<string, Site>();
  for (const rule of rules) {
    if (!sites.has(rule.id)) sites.set(rule.id, { id: rule.id, name: rule.name, optional: !!rule.optional });
  }
  return [...sites.values()];
}
