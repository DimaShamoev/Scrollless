import type { Page, Frame } from '@playwright/test';
import { test, expect, visit, sleep, type Extension } from './fixtures.ts';

type Method = 'wheel' | 'touch' | 'Space' | 'PageDown' | 'ArrowDown' | 'End' | 'scrollTo' | 'scrollTop' | 'scrollIntoView' | 'anchor';
const METHODS: Method[] = ['wheel', 'touch', 'Space', 'PageDown', 'ArrowDown', 'End', 'scrollTo', 'scrollTop', 'scrollIntoView', 'anchor'];

async function touchSwipe(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const point = (y: number) => [{ x: 640, y }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(600) });
  for (let y = 560; y >= 160; y -= 40) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(y) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/** Waits until the page stops moving (a touch fling keeps scrolling after the finger lifts). */
async function settle(page: Page): Promise<void> {
  let last = -1;
  await expect
    .poll(async () => {
      const now = await page.evaluate(() => scrollY);
      const still = now === last;
      last = now;
      return still;
    }, { intervals: [150], timeout: 5000 })
    .toBe(true);
}

/**
 * Tries to scroll the page one way and returns how far it moved. When it should move,
 * waits for it (scrolling is animated and slower under load); when it should not,
 * waits a fixed time for anything that might still arrive.
 */
async function scrollBy(page: Page, method: Method, shouldMove = false): Promise<number> {
  await page.bringToFront();
  await settle(page);
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    if (location.hash) history.replaceState(null, '', location.pathname);
  });
  const before = await page.evaluate(() => scrollY);
  await page.mouse.move(640, 600);
  switch (method) {
    case 'wheel':
      await page.mouse.wheel(0, 600);
      break;
    case 'touch':
      await touchSwipe(page);
      break;
    case 'scrollTo':
      await page.evaluate((y) => window.scrollTo(0, y + 700), before);
      break;
    case 'scrollTop':
      await page.evaluate(() => (document.scrollingElement!.scrollTop += 700));
      break;
    case 'scrollIntoView':
      await page.evaluate(() => document.getElementById('bottom')?.scrollIntoView());
      break;
    case 'anchor':
      await page.click('#jump');
      break;
    default:
      await page.keyboard.press(method);
  }
  const moved = async () => (await page.evaluate(() => scrollY)) - before;
  if (shouldMove) {
    const ok = await expect
      .poll(moved, { timeout: 4000 })
      .toBeGreaterThan(0)
      .then(
        () => true,
        () => false,
      );
    if (!ok) {
      const state = await page.evaluate(() => ({
        scrollY,
        focused: `${document.activeElement?.tagName}#${document.activeElement?.id}`,
        hasFocus: document.hasFocus(),
        overflow: getComputedStyle(document.documentElement).overflow,
        height: document.documentElement.scrollHeight,
      }));
      throw new Error(`${method} did not scroll the page: ${JSON.stringify(state)}`);
    }
  } else {
    await sleep(400);
  }
  await settle(page);
  return moved();
}

async function lock(ext: Extension, page: Page, on: boolean): Promise<void> {
  await ext.set({ scrollBlock: on });
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe(on ? 'hidden' : 'visible');
}

test.describe('global "Block scrolling" (all sites granted)', () => {
  test('blocks wheel, touch, keys and programmatic scrolling; off restores all of it', async ({ ext }) => {
    const { page } = ext;
    await visit(page, 'https://plain.test/');

    for (const method of METHODS) {
      await page.evaluate(() => window.scrollTo(0, 0));
      expect(await scrollBy(page, method, true), `${method} scrolls while off`).toBeGreaterThan(0);
    }

    await page.evaluate(() => window.scrollTo(0, 300));
    await lock(ext, page, true);
    for (const method of METHODS) {
      expect(await scrollBy(page, method), `${method} while locked`).toBe(0);
    }
    expect(await page.evaluate(() => scrollY), 'keeps the position it was locked at').toBe(300);

    await lock(ext, page, false);
    for (const method of METHODS) {
      await page.evaluate(() => window.scrollTo(0, 0));
      expect(await scrollBy(page, method, true), `${method} after unlocking`).toBeGreaterThan(0);
    }
  });

  test('typing, text editing and buttons still work while locked', async ({ ext }) => {
    const { page } = ext;
    await visit(page, 'https://plain.test/');
    await lock(ext, page, true);

    await page.click('#text');
    await page.keyboard.type('a b c');
    await expect(page.locator('#text')).toHaveValue('a b c');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Home');
    await page.keyboard.type('>');
    await expect(page.locator('#text')).toHaveValue('>a b c');

    await page.click('#area');
    await page.keyboard.type('line one');
    await page.keyboard.press('Enter');
    await page.keyboard.type('two words');
    await expect(page.locator('#area')).toHaveValue('line one\ntwo words');

    await page.click('#editor');
    await page.keyboard.press('End');
    await page.keyboard.type(' more text');
    await expect(page.locator('#editor')).toHaveText('edit more text');

    await page.focus('#btn');
    await page.keyboard.press('Space');
    await expect(page.locator('#btn')).toHaveAttribute('data-clicks', '1');
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });

  test('inner scroll containers are blocked too', async ({ ext }) => {
    const { page } = ext;
    await visit(page, 'https://plain.test/');
    await lock(ext, page, true);
    const box = (await page.locator('#inner').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 500);
    await sleep(300);
    expect(await page.locator('#inner').evaluate((element) => element.scrollTop)).toBe(0);
  });

  test('also locks supported sites', async ({ ext }) => {
    const { page } = ext;
    await visit(page, 'https://www.youtube.com/watch?v=1');
    await lock(ext, page, true);
    expect(await scrollBy(page, 'wheel')).toBe(0);
    expect(await scrollBy(page, 'PageDown')).toBe(0);
  });

  test('allowlisted sites and their subdomains keep scrolling', async ({ ext }) => {
    const { page } = ext;
    await ext.set({ scrollBlock: true, allowlist: ['docs.test'] });
    await visit(page, 'https://sub.docs.test/');
    expect(await scrollBy(page, 'wheel', true)).toBeGreaterThan(0);
    await visit(page, 'https://plain.test/');
    expect(await scrollBy(page, 'wheel')).toBe(0);
  });

  test('frames: locked inside iframes, and the allowlist follows the top page', async ({ ext }) => {
    const { page } = ext;
    await visit(page, 'https://plain.test/frames');
    const frames = ['other', 'yt'].map((id) => page.frameLocator(`#${id}`));
    await expect(frames[0]!.locator('#generic')).toBeVisible();
    await expect(frames[1]!.locator('#generic')).toBeVisible();
    const frameOf = (id: string) => page.frames().find((frame) => frame.url().includes(id === 'other' ? 'frame.test' : 'youtube.com/embed'))!;

    async function wheelInside(id: string, shouldMove = false): Promise<number> {
      const frame: Frame = frameOf(id);
      const before = await frame.evaluate(() => scrollY);
      const box = (await page.locator(`#${id}`).boundingBox())!;
      await page.mouse.move(box.x + 100, box.y + 100);
      await page.mouse.wheel(0, 400);
      const moved = async () => (await frame.evaluate(() => scrollY)) - before;
      if (shouldMove) await expect.poll(moved, { timeout: 4000 }).toBeGreaterThan(0);
      else await sleep(400);
      return moved();
    }

    expect(await wheelInside('other', true)).toBeGreaterThan(0);
    await ext.set({ scrollBlock: true });
    await expect.poll(() => frameOf('other').evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
    expect(await wheelInside('other')).toBe(0);
    expect(await wheelInside('yt')).toBe(0);

    await ext.set({ allowlist: ['plain.test'] });
    await expect.poll(() => frameOf('other').evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('visible');
    expect(await wheelInside('other', true)).toBeGreaterThan(0);
    expect(await wheelInside('yt', true)).toBeGreaterThan(0);
  });

  test('pausing lifts the lock until the pause ends', async ({ ext }) => {
    const { page } = ext;
    await visit(page, 'https://plain.test/');
    await lock(ext, page, true);
    await ext.set({ pausedUntil: Date.now() + 2000 });
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('visible');
    expect(await scrollBy(page, 'wheel', true)).toBeGreaterThan(0);
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).overflow), { timeout: 5000 }).toBe('hidden');
    expect(await scrollBy(page, 'wheel')).toBe(0);
  });
});

test.describe('without the "all sites" permission', () => {
  test.use({ allSites: false });

  test('locks supported sites only, and the popup offers to grant access', async ({ ext }) => {
    const { page } = ext;
    await ext.set({ scrollBlock: true });
    await visit(page, 'https://www.youtube.com/watch?v=1');
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
    expect(await scrollBy(page, 'wheel')).toBe(0);

    await visit(page, 'https://plain.test/');
    expect(await scrollBy(page, 'wheel', true)).toBeGreaterThan(0);

    const popup = await ext.newPage();
    await popup.goto(ext.url('popup.html'));
    await expect(popup.locator('#grantRow')).toBeVisible();
  });
});
