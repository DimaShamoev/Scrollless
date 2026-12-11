// Against the live youtube.com: run on demand with `npm run test:real` (needs internet).
// Logged out, YouTube's markup and consent flow vary by region, so these tests skip
// rather than fail when YouTube shows something other than the expected page.
import type { Page } from '@playwright/test';
import { test, expect, visit, overlayBox } from './fixtures.ts';

test.use({ mockSites: false, extensionErrorsOnly: true });
test.describe.configure({ mode: 'serial' });
test.setTimeout(90_000);

const VIDEO = 'https://www.youtube.com/watch?v=jNQXAC9IVRw'; // "Me at the zoo", the first YouTube video

/** Gets past the EU cookie consent screen, if YouTube shows one. */
async function passConsent(page: Page): Promise<void> {
  if (!/consent\./.test(page.url())) return;
  const reject = page.getByRole('button', { name: /reject all|alle ablehnen|tout refuser/i }).first();
  await reject.click({ timeout: 10_000 });
  await page.waitForURL(/www\.youtube\.com/, { timeout: 20_000 });
}

test('a Shorts URL loaded in the tab returns to the previous video', async ({ ext }) => {
  const { page } = ext;
  await visit(page, VIDEO);
  await passConsent(page);
  await expect(page).toHaveURL(/watch\?v=jNQXAC9IVRw/);
  await visit(page, 'https://www.youtube.com/shorts/aqz-KE-bpKQ');
  await expect(page).toHaveURL(/watch\?v=jNQXAC9IVRw/, { timeout: 20_000 });
});

test('a Shorts URL in a new tab falls back to the home page', async ({ ext }) => {
  const { page } = ext;
  await visit(page, 'https://www.youtube.com/shorts/aqz-KE-bpKQ');
  await expect(page).not.toHaveURL(/\/shorts\//, { timeout: 20_000 });
});

test('home page feed is covered, search stays usable', async ({ ext }) => {
  const { page } = ext;
  await visit(page, 'https://www.youtube.com/');
  await passConsent(page);
  const grid = page.locator('ytd-browse[page-subtype="home"] ytd-rich-grid-renderer');
  const hasGrid = await grid.waitFor({ state: 'attached', timeout: 20_000 }).then(() => true, () => false);
  test.skip(!hasGrid, 'YouTube served a home page without the usual grid');

  // A fresh logged-out profile gets an empty grid ("Try searching to get started"); it's covered all the same.
  await expect(grid).toHaveAttribute('data-scroll-block-hidden', '', { timeout: 15_000 });
  await expect.poll(() => overlayBox(page)).not.toBeNull();
  const search = page.locator('input#search, input[name="search_query"]').first();
  await search.fill('focus');
  await expect(search).toHaveValue('focus');
});

test('clicking a Shorts link inside YouTube is caught without a reload', async ({ ext }) => {
  const { page } = ext;
  await visit(page, VIDEO);
  await passConsent(page);
  await expect(page).toHaveURL(/watch\?v=jNQXAC9IVRw/);
  // Navigate the way YouTube's own links do (its router), without a full page load.
  const routed = await page.evaluate(() => {
    const link = document.createElement('a');
    link.href = '/shorts/aqz-KE-bpKQ';
    link.className = 'yt-simple-endpoint';
    link.setAttribute('data-sb-test', '');
    const app = document.querySelector('ytd-app');
    if (!app) return false;
    app.append(link);
    link.click();
    return true;
  });
  test.skip(!routed, 'ytd-app not found: YouTube served a different page');
  await expect(page).toHaveURL(/watch\?v=jNQXAC9IVRw/, { timeout: 20_000 });
});
