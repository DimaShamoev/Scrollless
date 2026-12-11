import type { Page } from '@playwright/test';
import { test, expect, visit, overlayBox, overlayCount, sleep } from './fixtures.ts';

const overflow = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).overflow);
const spaNavigate = (page: Page, url: string) =>
  page.evaluate((target) => void (window as unknown as { spaNavigate(url: string): Promise<void> }).spaNavigate(target), url);

test('many tabs at once', async ({ ext }) => {
  const homes = await Promise.all(Array.from({ length: 8 }, () => ext.newPage()));
  const shorts = await Promise.all(Array.from({ length: 8 }, () => ext.newPage()));
  await Promise.all([
    ...homes.map((page) => visit(page, 'https://www.youtube.com/')),
    ...shorts.map((page, i) => visit(page, `https://www.youtube.com/shorts/many${i}`)),
  ]);
  for (const page of homes) await expect.poll(() => overlayBox(page)).not.toBeNull();
  for (const page of shorts) await expect(page).toHaveURL('https://www.youtube.com/');
});

test('rapid SPA navigation settles on the right page', async ({ ext }) => {
  const { page } = ext;
  await visit(page, 'https://www.youtube.com/watch?v=start');

  // Ends on a normal page: nothing should be redirected.
  for (let i = 0; i < 15; i++) await spaNavigate(page, i % 3 === 0 ? `/shorts/r${i}` : i % 3 === 1 ? '/' : `/watch?v=${i}`);
  await spaNavigate(page, '/watch?v=final');
  await sleep(1000);
  await expect(page).toHaveURL('https://www.youtube.com/watch?v=final');
  expect(await overlayBox(page)).toBeNull();

  // Ends on Shorts: back to the last normal page.
  for (let i = 0; i < 10; i++) await spaNavigate(page, i % 2 ? '/' : `/watch?v=q${i}`);
  await spaNavigate(page, '/watch?v=last-safe');
  await spaNavigate(page, '/shorts/end');
  await expect(page).toHaveURL('https://www.youtube.com/watch?v=last-safe');
  await expect(page.locator('#player')).toContainText('last-safe');
});

test('disabling the extension gives open pages back; re-enabling restores it without reloads', async ({ ext }) => {
  const { page } = ext;
  await ext.set({ scrollBlock: true });
  await visit(page, 'https://plain.test/');
  await expect.poll(() => overflow(page)).toBe('hidden');
  const youtube = await ext.newPage();
  await visit(youtube, 'https://www.youtube.com/');
  await expect.poll(() => overlayBox(youtube)).not.toBeNull();

  await ext.management('disable');

  // The orphaned scripts clean up on the next user input or page change.
  await page.bringToFront();
  await page.mouse.move(400, 400);
  await page.mouse.wheel(0, 300);
  await expect.poll(() => overflow(page)).toBe('visible');
  await page.mouse.wheel(0, 300);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
  await youtube.bringToFront();
  await youtube.mouse.click(700, 400);
  await expect.poll(() => overlayBox(youtube)).toBeNull();
  expect(await youtube.locator('[data-scroll-block-hidden]').count()).toBe(0);

  await ext.management('enable');

  await expect.poll(() => overlayBox(youtube)).not.toBeNull();
  expect(await overlayCount(youtube)).toBe(1);
  await page.bringToFront();
  await expect.poll(() => overflow(page)).toBe('hidden');
  const pinned = await page.evaluate(() => scrollY);
  await page.mouse.wheel(0, 300);
  await sleep(300);
  expect(await page.evaluate(() => scrollY)).toBe(pinned);
});

test('reloading the extension leaves exactly one working copy in open tabs', async ({ ext }) => {
  const { page } = ext;
  await visit(page, 'https://www.youtube.com/');
  await expect.poll(() => overlayBox(page)).not.toBeNull();
  await page.evaluate(() => (window as unknown as { marker: number }).marker = 1);

  await ext.management('reload');
  await ext.set({ scrollBlock: true });

  await expect.poll(() => overlayBox(page)).not.toBeNull();
  expect(await overlayCount(page)).toBe(1);
  expect(await page.evaluate(() => (window as unknown as { marker: number }).marker)).toBe(1); // not reloaded
  await expect.poll(() => overflow(page)).toBe('hidden');

  // Turning the lock off must free the page: no leftover copy keeps blocking.
  await ext.set({ scrollBlock: false });
  await expect.poll(() => overflow(page)).toBe('visible');
  await page.mouse.move(700, 400);
  await page.mouse.wheel(0, 40);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);

  // And SPA navigation is still caught by the new copy.
  await page.click('#nav-shorts');
  await expect(page).toHaveURL('https://www.youtube.com/');
});

test('the service worker can be stopped at any time', async ({ ext }) => {
  const { page } = ext;
  await visit(page, 'https://www.youtube.com/watch?v=before-stop');
  await ext.set({ scrollBlock: true });
  await expect.poll(() => ext.badge()).toBe('ON');

  const stopWorker = () => ext.stopWorker();

  await stopWorker();
  // SPA navigation needs the worker for the return URL: it must wake up and know where we were.
  await page.click('#related-short');
  await expect(page).toHaveURL('https://www.youtube.com/watch?v=before-stop');

  await stopWorker();
  // Full page loads are redirected by declarativeNetRequest, which doesn't need the worker running.
  await visit(page, 'https://www.youtube.com/shorts/while-stopped');
  await expect(page).toHaveURL('https://www.youtube.com/watch?v=before-stop');

  await stopWorker();
  expect(await ext.badge()).toBe('ON');
  expect(await ext.dnrRuleCount()).toBeGreaterThan(0);
  await expect.poll(() => overflow(page)).toBe('hidden');
});

test('granting a permission again does not inject duplicate scripts', async ({ ext }) => {
  const { page } = ext;
  await visit(page, 'https://www.youtube.com/');
  await expect.poll(() => overlayBox(page)).not.toBeNull();
  // Count takeovers: each newly started copy of a content script announces itself.
  await page.evaluate((id) => {
    const w = window as unknown as { takeovers: number };
    w.takeovers = 0;
    for (const name of ['content', 'scroll-lock']) {
      document.addEventListener(`scroll-block-takeover:${id}:${name}`, () => w.takeovers++);
    }
  }, ext.id);

  await ext.inWorker(() =>
    (chrome.permissions.onAdded as unknown as { dispatch(p: chrome.permissions.Permissions): void }).dispatch({ origins: ['<all_urls>'] }),
  );
  await sleep(1500);
  expect(await page.evaluate(() => (window as unknown as { takeovers: number }).takeovers)).toBe(0);
  expect(await overlayCount(page)).toBe(1);
});
