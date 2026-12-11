import test from 'node:test';
import assert from 'node:assert/strict';
import type { Rule, Settings } from '../../src/shared/types.ts';
import { RULES } from '../../src/shared/rules.ts';
import { validateRules } from '../../src/shared/rules-check.ts';
import { findRule, hostMatches, listSites, pathToRegex } from '../../src/shared/match.ts';
import { DEFAULTS, normalizeDomain, isScrollLocked, sanitizeSettings } from '../../src/shared/settings.ts';
import { buildDnrRules, pickReturnUrl } from '../../src/shared/redirects.ts';
import { isScrollKey } from '../../src/content/scroll-keys.ts';

const settings = (patch: Partial<Settings> = {}): Settings => ({ ...DEFAULTS, ...patch });

const BLOCKED = [
  'https://www.instagram.com/reels/',
  'https://www.instagram.com/reel/Cabc123/',
  'https://www.instagram.com/someone/reel/Cabc123/',
  'https://www.tiktok.com/',
  'https://www.tiktok.com/?lang=en',
  'https://www.tiktok.com/foryou',
  'https://www.tiktok.com/following',
  'https://www.tiktok.com/@someone/video/7123',
  'https://www.youtube.com/shorts/abc',
  'https://m.youtube.com/shorts/abc?feature=share',
  'https://www.youtube.com/shorts/abc#t=3',
  'https://www.facebook.com/reel/123',
  'https://www.facebook.com/watch/?v=1',
  'https://www.facebook.com/watch',
  'https://www.snapchat.com/spotlight',
];
const NOT_BLOCKED = [
  'https://www.youtube.com/',
  'https://www.youtube.com/watch?v=abc',
  'https://www.youtube.com/results?search_query=/shorts/',
  'https://www.youtube.com/@channel/shorts',
  'https://www.instagram.com/direct/inbox/',
  'https://www.instagram.com/explore/',
  'https://www.tiktok.com/@someone',
  'https://www.tiktok.com/messages',
  'https://www.facebook.com/watchparty',
  'https://www.facebook.com/marketplace/',
  'https://notyoutube.com/shorts/abc',
  'https://example.com/?u=https://youtube.com/shorts/x',
  'https://example.com/shorts/abc',
];
// Optional sections are only blocked once enabled.
const OPTIONAL = ['https://www.reddit.com/r/popular/', 'https://reddit.com/r/all/top'];

const dnrMatches = (url: string, current = settings()) =>
  buildDnrRules(current, 'chrome-extension://x/blocked.html').some(({ condition }) => {
    const host = new URL(url).hostname;
    const domainOk = (condition.requestDomains ?? []).some((domain) => hostMatches(host, domain));
    const excluded = (condition.excludedRequestDomains ?? []).some((domain) => hostMatches(host, domain));
    return domainOk && !excluded && new RegExp(condition.regexFilter!, 'i').test(url);
  });

test('the shipped rule list is valid', () => {
  assert.deepEqual(validateRules(RULES), []);
});

test('rule validation catches common mistakes', () => {
  const bad: Rule[] = [
    { id: 'Bad Id', name: 'x', domains: ['https://x.com'], type: 'block', paths: ['shorts'] },
    { id: 'a', name: 'A', domains: ['a.com'], type: 'block', paths: ['/x'], selectors: ['main'] },
    { id: 'a', name: 'Other name', domains: ['a.com'], type: 'blur', paths: ['/?q'] },
    { id: 'a', name: 'A', domains: ['a.com'], type: 'cover', paths: ['/'] },
  ];
  const errors = validateRules(bad).join('\n');
  for (const expected of ['id must use', 'bare domain', 'bad path "shorts"', '"selectors" does not apply to block', 'same name', 'bad path "/?q"', 'blur rules need selectors', 'cover rules need items']) {
    assert.match(errors, new RegExp(expected.replace(/[?"]/g, '.')));
  }
});

test('blocked sections match both the content script and the network rules', () => {
  for (const url of BLOCKED) {
    assert.ok(findRule(url, 'block'), `findRule should block ${url}`);
    assert.ok(dnrMatches(url), `DNR should block ${url}`);
  }
});

test('ordinary pages are not blocked', () => {
  for (const url of NOT_BLOCKED) {
    assert.equal(findRule(url, 'block'), null, `findRule should allow ${url}`);
    assert.ok(!dnrMatches(url), `DNR should allow ${url}`);
  }
});

test('shared links: Facebook /share/r/ and TikTok /t/ are blocked up front', () => {
  for (const url of ['https://www.facebook.com/share/r/1AbC/', 'https://www.tiktok.com/t/ZT8abc/', 'https://www.instagram.com/share/reel/BAx1/']) {
    assert.ok(findRule(url, 'block'), url);
    assert.ok(dnrMatches(url), url);
  }
});

test('Instagram posts are decided by the page (video or not), never by the network rules', () => {
  for (const url of ['https://www.instagram.com/p/DcBvDKfJla4/', 'https://www.instagram.com/someone/p/abc/']) {
    const rule = findRule(url, 'block');
    assert.ok(rule?.when, url);
    assert.ok(!dnrMatches(url), url);
  }
  // Such a page is never a safe place to return to.
  assert.equal(pickReturnUrl(settings(), 'https://www.instagram.com/reels/', 'https://www.instagram.com/p/abc/'), 'https://www.instagram.com/');
});

test('posts are blurred on every supported site; only YouTube thumbnails stay clickable', () => {
  for (const url of ['https://www.youtube.com/', 'https://www.instagram.com/', 'https://x.com/home', 'https://www.reddit.com/r/news/', 'https://www.facebook.com/', 'https://www.pinterest.com/', 'https://www.tiktok.com/@a']) {
    const rule = findRule(url, 'blur');
    assert.ok(rule && !rule.optional, url);
    assert.equal(!!rule.clickable, rule.id === 'youtube', url);
  }
  assert.equal(findRule('chrome://newtab/', 'blur'), null);
  assert.equal(findRule('https://www.youtube.com/', 'cover')?.items, 'a[href^="/shorts/"]');
});

test('path patterns', () => {
  const matches = (path: string, pathname: string) => new RegExp(`^${pathToRegex(path)}$`).test(pathname);
  assert.ok(matches('/', '/'));
  assert.ok(!matches('/', '/a'));
  assert.ok(matches('/shorts/*', '/shorts'));
  assert.ok(matches('/shorts/*', '/shorts/a/b'));
  assert.ok(!matches('/shorts/*', '/shortsx'));
  assert.ok(matches('/@*/video/*', '/@me/video/1'));
  assert.ok(!matches('/@*/video/*', '/@me/x/video/1'));
  assert.ok(matches('/home', '/home/'));
});

test('optional sections are off by default', () => {
  const enabled = settings({ sites: { 'reddit-popular': true } });
  for (const url of OPTIONAL) {
    assert.ok(!dnrMatches(url));
    assert.ok(dnrMatches(url, enabled));
  }
  assert.deepEqual(
    listSites().filter((site) => site.optional).map((site) => site.id),
    ['reddit-popular'],
  );
});

test('per-site switch turns off its network rules', () => {
  const off = settings({ sites: { youtube: false } });
  assert.ok(!dnrMatches('https://www.youtube.com/shorts/a', off));
  assert.ok(dnrMatches('https://www.instagram.com/reels/', off));
});

test('no network rules while off or paused, allowlist excluded, ids unique', () => {
  assert.equal(buildDnrRules(settings({ enabled: false }), 'x://b').length, 0);
  assert.equal(buildDnrRules(settings({ pausedUntil: Date.now() + 60_000 }), 'x://b').length, 0);
  assert.ok(buildDnrRules(settings({ pausedUntil: Date.now() - 1 }), 'x://b').length > 0);
  const rules = buildDnrRules(settings({ allowlist: ['instagram.com'] }), 'x://b');
  assert.deepEqual(rules[0]!.condition.excludedRequestDomains, ['instagram.com']);
  assert.ok(!dnrMatches('https://www.instagram.com/reels/', settings({ allowlist: ['instagram.com'] })));
  assert.equal(new Set(rules.map((rule) => rule.id)).size, rules.length);
  assert.ok(rules.every((rule) => rule.id >= 1));
});

test('return URL: previous page, else home, else nothing', () => {
  const short = 'https://www.youtube.com/shorts/abc';
  const current = settings();
  assert.equal(pickReturnUrl(current, short, 'https://news.example/a'), 'https://news.example/a');
  assert.equal(pickReturnUrl(current, short, undefined), 'https://www.youtube.com/');
  assert.equal(pickReturnUrl(current, short, short), 'https://www.youtube.com/');
  assert.equal(pickReturnUrl(current, short, 'chrome://newtab/'), 'https://www.youtube.com/');
  assert.equal(pickReturnUrl(current, 'https://www.tiktok.com/foryou', undefined), null);
  assert.equal(pickReturnUrl(current, 'not a url', undefined), null);
});

test('scroll lock applies to listed sites only, and respects pause, master switch and allowlist', () => {
  const on = settings({ scrollBlock: true, customBlocks: ['example.com', 'news.test/feed', 'github.com'], allowlist: ['github.com'] });
  assert.ok(isScrollLocked(on, 'www.youtube.com'));
  assert.ok(isScrollLocked(on, 'example.com'));
  assert.ok(isScrollLocked(on, 'm.example.com'));
  assert.ok(!isScrollLocked(on, 'unlisted.org'));
  assert.ok(!isScrollLocked(on, 'github.com')); // allowlisted
  // An added section locks only that section when the URL is known.
  assert.ok(isScrollLocked(on, 'news.test', 'https://news.test/feed/today'));
  assert.ok(!isScrollLocked(on, 'news.test', 'https://news.test/about'));
  // Switched off in the list, or the built-in site switched off.
  assert.ok(!isScrollLocked({ ...on, sites: { 'custom:example.com': false } }, 'example.com'));
  assert.ok(!isScrollLocked({ ...on, sites: { youtube: false } }, 'www.youtube.com'));
  assert.ok(!isScrollLocked({ ...on, pausedUntil: Date.now() + 1000 }, 'example.com'));
  assert.ok(!isScrollLocked({ ...on, enabled: false }, 'example.com'));
  assert.ok(!isScrollLocked(settings(), 'www.youtube.com'));
});

test('stored settings are sanitised', () => {
  assert.deepEqual(sanitizeSettings({}), DEFAULTS);
  const messy = sanitizeSettings({
    enabled: 'yes',
    sites: { youtube: false, x: 'on' },
    allowlist: ['a.com', 3, null],
    blur: 'yes',
    customBlocks: ['a.com/feed', 7],
    pausedUntil: Number.NaN,
  });
  assert.equal(messy.enabled, true);
  assert.deepEqual(messy.sites, { youtube: false });
  assert.deepEqual(messy.allowlist, ['a.com']);
  assert.equal(messy.blur, DEFAULTS.blur);
  assert.deepEqual(messy.customBlocks, ['a.com/feed']);
  assert.equal(messy.pausedUntil, 0);
});

test('domains typed by the user are normalised', () => {
  assert.equal(normalizeDomain('https://www.GitHub.com/a/b'), 'github.com');
  assert.equal(normalizeDomain(' docs.google.com '), 'docs.google.com');
  assert.equal(normalizeDomain('localhost:8080'), 'localhost');
  assert.equal(normalizeDomain('  '), '');
  assert.equal(normalizeDomain('http://'), '');
});

test('scroll keys are blocked, typing and shortcuts are not', () => {
  const plain = { closest: () => null };
  const field = { closest: (selector: string) => (selector.includes('textarea') ? {} : null) };
  const button = { closest: (selector: string) => (selector.includes('button') ? {} : null) };
  const key = (k: string, target: object = plain, extra = {}) =>
    ({ key: k, ctrlKey: false, metaKey: false, altKey: false, target, ...extra }) as unknown as KeyboardEvent;
  for (const k of [' ', 'PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End']) assert.ok(isScrollKey(key(k)), k);
  assert.ok(!isScrollKey(key('a')));
  assert.ok(!isScrollKey(key(' ', field)));
  assert.ok(!isScrollKey(key('ArrowDown', field)));
  assert.ok(!isScrollKey(key(' ', button)));
  assert.ok(isScrollKey(key('ArrowDown', button)));
  assert.ok(!isScrollKey(key(' ', { isContentEditable: true })));
  assert.ok(!isScrollKey(key('ArrowLeft', plain, { altKey: true })));
  assert.ok(!isScrollKey(key('End', plain, { ctrlKey: true })));
});
