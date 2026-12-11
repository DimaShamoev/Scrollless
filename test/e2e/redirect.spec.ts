import { test, expect, visit } from './fixtures.ts';

test.describe('page loads of blocked sections', () => {
  test('YouTube Shorts returns to the previous page', async ({ ext }) => {
    const { page } = ext;
    await visit(page, 'https://www.youtube.com/watch?v=1');
    await visit(page, 'https://www.youtube.com/shorts/abc');
    await expect(page).toHaveURL('https://www.youtube.com/watch?v=1');
    await expect(page.locator('#player')).toContainText('player 1');
  });

  test('a reel opened from another site returns to that site', async ({ ext }) => {
    const { page } = ext;
    await visit(page, 'https://plain.test/');
    await visit(page, 'https://www.instagram.com/reel/abc/');
    await expect(page).toHaveURL('https://plain.test/');
  });

  test('clicking a link to Shorts on another site is caught', async ({ ext }) => {
    const { page } = ext;
    await visit(page, 'https://plain.test/links');
    await page.click('#to-shorts');
    await expect(page).toHaveURL('https://plain.test/links');
    await page.click('#to-reel');
    await expect(page).toHaveURL('https://plain.test/links');
  });

  test('with no history, falls back to the home page', async ({ ext }) => {
    const { page } = ext;
    await visit(page, 'https://www.instagram.com/reels/');
    await expect(page).toHaveURL('https://www.instagram.com/');
    const fresh = await ext.newPage();
    await visit(fresh, 'https://www.youtube.com/shorts/new');
    await expect(fresh).toHaveURL('https://www.youtube.com/');
  });

  test('TikTok: home is itself a feed, so no history shows the blocked page', async ({ ext }) => {
    const { page } = ext;
    await visit(page, 'https://www.tiktok.com/foryou');
    await expect(page).toHaveURL(new RegExp(`^chrome-extension://${ext.id}/blocked\\.html#https://www\\.tiktok\\.com/foryou`));
    await expect(page.locator('#message')).toBeVisible();

    await visit(page, 'https://www.tiktok.com/@someone');
    await visit(page, 'https://www.tiktok.com/');
    await expect(page).toHaveURL('https://www.tiktok.com/@someone');
    await visit(page, 'https://www.tiktok.com/@someone/video/1');
    await expect(page).toHaveURL('https://www.tiktok.com/@someone');
  });

  test('Facebook Watch and Reels are blocked, other pages are not', async ({ ext }) => {
    const { page } = ext;
    await visit(page, 'https://www.facebook.com/marketplace/');
    await expect(page.locator('#generic')).toBeVisible();
    for (const blocked of ['https://www.facebook.com/watch/?v=1', 'https://www.facebook.com/reel/1']) {
      await visit(page, blocked);
      await expect(page).toHaveURL('https://www.facebook.com/marketplace/');
    }
  });

  test('Snapchat Spotlight is blocked', async ({ ext }) => {
    const { page } = ext;
    await visit(page, 'https://www.snapchat.com/add/someone');
    await visit(page, 'https://www.snapchat.com/spotlight');
    await expect(page).toHaveURL('https://www.snapchat.com/add/someone');
  });

  test('optional rules (Reddit popular) only block once switched on', async ({ ext }) => {
    const { page } = ext;
    await visit(page, 'https://www.reddit.com/r/news/');
    await visit(page, 'https://www.reddit.com/r/popular/');
    await expect(page).toHaveURL('https://www.reddit.com/r/popular/');

    await ext.set({ sites: { 'reddit-popular': true } });
    await expect.poll(() => ext.dnrRuleCount()).toBeGreaterThan(14);
    await visit(page, 'https://www.reddit.com/r/news/');
    await visit(page, 'https://www.reddit.com/r/all/');
    await expect(page).toHaveURL('https://www.reddit.com/r/news/');
  });

  test('every generated network rule is valid RE2', async ({ ext }) => {
    await ext.set({ sites: { 'reddit-popular': true } });
    const unsupported = await ext.inExtension(async () => {
      const rules = await chrome.declarativeNetRequest.getDynamicRules();
      const results = await Promise.all(
        rules.map(async (rule) => [rule.condition.regexFilter, (await chrome.declarativeNetRequest.isRegexSupported({ regex: rule.condition.regexFilter! })).isSupported] as const),
      );
      return results.filter(([, ok]) => !ok).map(([regex]) => regex);
    });
    expect(unsupported).toEqual([]);
  });
});

test.describe('in-page (SPA) navigation', () => {
  test('clicking a Shorts link inside YouTube goes back without a reload', async ({ ext }) => {
    const { page } = ext;
    await visit(page, 'https://www.youtube.com/watch?v=1');
    await page.evaluate(() => ((window as unknown as { marker: number }).marker = 42));
    await page.click('#related-short');
    await expect(page).toHaveURL('https://www.youtube.com/watch?v=1');
    await expect(page.locator('#player')).toBeVisible();
    await expect(page.locator('#shorts-player')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { marker: number }).marker)).toBe(42);
  });

  test('the sidebar Shorts button from the home page goes back home', async ({ ext }) => {
    const { page } = ext;
    await visit(page, 'https://www.youtube.com/');
    await page.click('#nav-shorts');
    await expect(page).toHaveURL('https://www.youtube.com/');
    await expect(page.locator('ytd-rich-grid-renderer')).toHaveAttribute('data-scroll-block-hidden', '');
  });

  test('Instagram profile reel and sidebar Reels are caught', async ({ ext }) => {
    const { page } = ext;
    await visit(page, 'https://www.instagram.com/someone/');
    await page.click('#profile-reel');
    await expect(page).toHaveURL('https://www.instagram.com/someone/');
    await expect(page.locator('#profile')).toBeVisible();

    await page.click('#nav-messages');
    await expect(page).toHaveURL('https://www.instagram.com/direct/inbox/');
    await page.click('#nav-reels');
    await expect(page).toHaveURL('https://www.instagram.com/direct/inbox/');
    await expect(page.locator('#inbox')).toBeVisible();
  });

  test('a reel sent in Instagram messages, opened as a post, is caught', async ({ ext }) => {
    const { page } = ext;
    await visit(page, 'https://www.instagram.com/direct/inbox/');
    await page.click('#shared-reel');
    await expect(page).toHaveURL('https://www.instagram.com/direct/inbox/');
    await expect(page.locator('#post-modal')).toHaveCount(0);
    await expect(page.locator('#inbox')).toBeVisible();
  });

  test('photo posts open normally, even with videos in the feed behind them', async ({ ext }) => {
    const { page } = ext;
    await visit(page, 'https://www.instagram.com/direct/inbox/');
    await page.click('#shared-photo');
    await expect(page.locator('#post-modal img')).toBeVisible();
    await visit(page, 'https://www.instagram.com/');
    await expect(page.locator('#posts video')).toHaveCount(1);
    await page.locator('#open-photo').dispatchEvent('click');
    await expect(page.locator('#post-modal img')).toBeVisible();
    await page.waitForTimeout(800);
    await expect(page).toHaveURL('https://www.instagram.com/p/photo1/');
  });

  test('a sent video post loaded directly returns to the previous page', async ({ ext }) => {
    const { page } = ext;
    await visit(page, 'https://plain.test/');
    await visit(page, 'https://www.instagram.com/p/vdirect/');
    await expect(page).toHaveURL('https://plain.test/');
    await visit(page, 'https://www.instagram.com/someone/p/vnested/');
    await expect(page).toHaveURL('https://plain.test/');
    await visit(page, 'https://www.instagram.com/p/pdirect/');
    await page.waitForTimeout(800);
    await expect(page).toHaveURL('https://www.instagram.com/p/pdirect/');
  });

  test('TikTok video opened from a profile is caught', async ({ ext }) => {
    const { page } = ext;
    await visit(page, 'https://www.tiktok.com/@someone');
    await page.click('#tt-video');
    await expect(page).toHaveURL('https://www.tiktok.com/@someone');
  });

  test('replaceState into Shorts still returns to the last safe page', async ({ ext }) => {
    const { page } = ext;
    await visit(page, 'https://www.youtube.com/feed/subscriptions');
    await page.evaluate(() => history.replaceState({}, '', '/shorts/replaced'));
    await expect(page).toHaveURL('https://www.youtube.com/feed/subscriptions');
  });

  test('allowlisted sites are left alone', async ({ ext }) => {
    const { page } = ext;
    await ext.set({ allowlist: ['youtube.com'] });
    await visit(page, 'https://www.youtube.com/watch?v=1');
    await page.click('#related-short');
    await expect(page.locator('#shorts-player')).toBeVisible();
    await visit(page, 'https://www.youtube.com/shorts/direct');
    await expect(page).toHaveURL('https://www.youtube.com/shorts/direct');
  });
});
