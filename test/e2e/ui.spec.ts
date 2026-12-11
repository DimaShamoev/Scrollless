import type { Page } from '@playwright/test';
import { test, expect, visit, overlayBox, sleep, type Extension } from './fixtures.ts';

async function openPopup(ext: Extension, forTab?: Page): Promise<Page> {
  let tabId = 0;
  if (forTab) {
    const url = forTab.url();
    tabId = await ext.inExtension(async (target) => (await chrome.tabs.query({ url: target }))[0]?.id ?? 0, url);
  }
  const popup = await ext.newPage();
  await popup.goto(ext.url(`popup.html${tabId ? `?tab=${tabId}` : ''}`));
  await expect(popup.locator('#sites input')).toHaveCount(9);
  return popup;
}

const siteSwitch = (popup: Page, id: string) => popup.locator(`#sites input[data-id="${id}"]`);

test.describe('popup', () => {
  test('master switch turns everything off and on', async ({ ext }) => {
    const youtube = ext.page;
    await visit(youtube, 'https://www.youtube.com/');
    await expect.poll(() => overlayBox(youtube)).not.toBeNull();

    const popup = await openPopup(ext);
    await expect(popup.locator('#enabled')).toBeChecked();
    await popup.locator('#enabled').click();
    await expect.poll(async () => (await ext.get()).enabled).toBe(false);
    await expect(popup.locator('#status')).toHaveText('Switched off');
    await expect.poll(() => overlayBox(youtube)).toBeNull();
    await expect.poll(() => ext.dnrRuleCount()).toBe(0);
    await visit(youtube, 'https://www.youtube.com/shorts/allowed');
    await expect(youtube.locator('#shorts-player')).toBeVisible();

    await popup.locator('#enabled').click();
    await expect.poll(() => ext.dnrRuleCount()).toBeGreaterThan(0);
    await visit(youtube, 'https://www.youtube.com/');
    await expect.poll(() => overlayBox(youtube)).not.toBeNull();
  });

  test('per-site switches', async ({ ext }) => {
    const popup = await openPopup(ext);
    await expect(siteSwitch(popup, 'youtube')).toBeChecked();
    await expect(siteSwitch(popup, 'x')).not.toBeChecked();
    await expect(siteSwitch(popup, 'reddit-popular')).not.toBeChecked();

    await siteSwitch(popup, 'youtube').click();
    await siteSwitch(popup, 'x').click();
    await expect.poll(async () => (await ext.get()).sites).toEqual({ youtube: false, x: true });

    const page = ext.page;
    await page.bringToFront();
    await visit(page, 'https://www.youtube.com/');
    await sleep(500);
    expect(await overlayBox(page)).toBeNull();
    await visit(page, 'https://www.youtube.com/shorts/ok');
    await expect(page.locator('#shorts-player')).toBeVisible();
    // Instagram is still on; with YouTube off, the Shorts page was a fine place to return to.
    await visit(page, 'https://www.instagram.com/reels/');
    await expect(page).toHaveURL('https://www.youtube.com/shorts/ok');
  });

  test('pause buttons, resume, and the pause running out', async ({ ext }) => {
    const page = ext.page;
    await visit(page, 'https://www.youtube.com/');
    const popup = await openPopup(ext);
    await expect(popup.locator('#pauseButtons button')).toHaveText(['5 min', '15 min', '30 min']);

    await popup.locator('#pauseButtons button', { hasText: '15 min' }).click();
    await expect(popup.locator('#resumeRow')).toBeVisible();
    await expect(popup.locator('#pauseButtons')).toBeHidden();
    await expect(popup.locator('#pauseTitle')).toContainText('Paused until');
    await expect(popup.locator('#status')).toHaveText('Paused');
    const { pausedUntil } = (await ext.get()) as { pausedUntil: number };
    expect(Math.abs(pausedUntil - (Date.now() + 15 * 60_000))).toBeLessThan(15_000);
    await expect.poll(() => overlayBox(page)).toBeNull();
    await expect.poll(() => ext.dnrRuleCount()).toBe(0);

    await popup.locator('#resume').click();
    await expect(popup.locator('#pauseButtons')).toBeVisible();
    await expect.poll(() => overlayBox(page)).not.toBeNull();
    await expect.poll(() => ext.dnrRuleCount()).toBeGreaterThan(0);

    // A pause that runs out while nothing else happens: the alarm restores the rules.
    await ext.set({ pausedUntil: Date.now() + 3000, scrollBlock: true });
    await expect.poll(() => ext.dnrRuleCount()).toBe(0);
    expect(await ext.badge()).toBe('OFF');
    await expect.poll(() => ext.dnrRuleCount(), { timeout: 10_000 }).toBeGreaterThan(0);
    await expect.poll(() => ext.badge()).toBe('ON');
    await expect.poll(() => overlayBox(page)).not.toBeNull();
  });

  test('shows the current site and can allowlist it', async ({ ext }) => {
    const page = ext.page;
    await visit(page, 'https://www.youtube.com/');
    const popup = await openPopup(ext, page);
    await expect(popup.locator('#status')).toHaveText('www.youtube.com: feed hidden');
    await expect(popup.locator('#allow')).toHaveText('Allow site');

    await popup.locator('#allow').click();
    await expect.poll(async () => (await ext.get()).allowlist).toEqual(['youtube.com']);
    await expect(popup.locator('#status')).toHaveText('www.youtube.com: allowed');
    await expect(popup.locator('#allow')).toHaveText('Stop allowing');
    await expect.poll(() => overlayBox(page)).toBeNull();

    await popup.locator('#allow').click();
    await expect.poll(async () => (await ext.get()).allowlist).toEqual([]);
    await expect.poll(() => overlayBox(page)).not.toBeNull();

    const own = await openPopup(ext);
    await expect(own.locator('#status')).toHaveText('Not a web page');
    await expect(own.locator('#allow')).toBeHidden();
  });

  test('"Options & allowlist" opens the options page', async ({ ext }) => {
    const popup = await openPopup(ext);
    const [options] = await Promise.all([ext.context.waitForEvent('page'), popup.locator('#options').click()]);
    await expect(options).toHaveURL(ext.url('options.html'));
  });
});

test.describe('options page', () => {
  test('saves the allowlist, overlay message, button and duration', async ({ ext }) => {
    const options = await ext.newPage();
    await options.goto(ext.url('options.html'));
    await expect(options.locator('#overlayMessage')).toHaveValue('Feed hidden. Stay focused.');
    await expect(options.locator('#unlockMinutes')).toHaveValue('5');

    await options.fill('#allowlist', 'https://www.GitHub.com/some/repo\ndocs.test, docs.test\n\n  junk://  ');
    await options.fill('#overlayMessage', '  Read a book.  ');
    await options.locator('#showUnlockButton').click();
    await options.fill('#unlockMinutes', '15');
    await options.click('button[type="submit"]');
    await expect(options.locator('#saved')).toHaveText('Saved');

    const saved = await ext.get();
    expect(saved).toMatchObject({
      allowlist: ['github.com', 'docs.test'],
      overlayMessage: 'Read a book.',
      showUnlockButton: false,
      unlockMinutes: 15,
    });
    await expect(options.locator('#allowlist')).toHaveValue('github.com\ndocs.test');

    // Out-of-range minutes are refused by the form.
    await options.fill('#unlockMinutes', '0');
    await options.click('button[type="submit"]');
    await sleep(300);
    expect((await ext.get()).unlockMinutes).toBe(15);
    await expect(options.locator('#saved')).toHaveText('');

    // An empty message falls back to the default.
    await options.fill('#unlockMinutes', '10');
    await options.fill('#overlayMessage', '   ');
    await options.click('button[type="submit"]');
    await expect.poll(async () => (await ext.get()).overlayMessage).toBe('Feed hidden. Stay focused.');
  });
});

test.describe('persistence', () => {
  test('settings, rules and the scroll lock survive a browser restart', async ({ ext }) => {
    const popup = await openPopup(ext);
    await siteSwitch(popup, 'instagram').click();
    await popup.locator('#scrollBlock').click();
    const options = await ext.newPage();
    await options.goto(ext.url('options.html'));
    await options.fill('#allowlist', 'docs.test');
    await options.fill('#unlockMinutes', '20');
    await options.click('button[type="submit"]');
    await expect(options.locator('#saved')).toHaveText('Saved');
    const before = await ext.get();

    await ext.restart();

    expect(await ext.get()).toEqual(before);
    expect(await ext.badge()).toBe('ON');
    const reopened = await openPopup(ext);
    await expect(siteSwitch(reopened, 'instagram')).not.toBeChecked();
    await expect(siteSwitch(reopened, 'youtube')).toBeChecked();
    await expect(reopened.locator('#scrollBlock')).toBeChecked();
    const optionsAgain = await ext.newPage();
    await optionsAgain.goto(ext.url('options.html'));
    await expect(optionsAgain.locator('#allowlist')).toHaveValue('docs.test');
    await expect(optionsAgain.locator('#unlockMinutes')).toHaveValue('20');

    const page = await ext.newPage();
    await visit(page, 'https://www.youtube.com/watch?v=1');
    await visit(page, 'https://www.youtube.com/shorts/after-restart');
    await expect(page).toHaveURL('https://www.youtube.com/watch?v=1');
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
    await visit(page, 'https://www.instagram.com/reels/');
    await expect(page).toHaveURL('https://www.instagram.com/reels/');
    await visit(page, 'https://docs.test/');
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('visible');
  });
});

test.describe('keyboard shortcut and badge', () => {
  test('the command is registered as Alt+Shift+S and shown in the popup', async ({ ext }) => {
    const commands = await ext.inExtension(() => chrome.commands.getAll());
    expect(commands.find((command) => command.name === 'toggle-scroll-block')?.shortcut).toBe('Alt+Shift+S');
    const popup = await openPopup(ext);
    await expect(popup.locator('#shortcut')).toHaveText('Alt+Shift+S');
  });

  test('the shortcut toggles Block scrolling and the badge follows', async ({ ext }) => {
    const page = ext.page;
    await visit(page, 'https://plain.test/');
    expect(await ext.badge()).toBe('OFF');
    // Chrome handles the real key press itself; this fires the same event it would.
    const press = () =>
      ext.inWorker(() => (chrome.commands.onCommand as unknown as { dispatch(name: string): void }).dispatch('toggle-scroll-block'));

    await press();
    await expect.poll(async () => (await ext.get()).scrollBlock).toBe(true);
    await expect.poll(() => ext.badge()).toBe('ON');
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
    expect(await ext.inExtension(() => chrome.action.getTitle({}))).toContain('on');

    await press();
    await expect.poll(() => ext.badge()).toBe('OFF');
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('visible');

    // Quick presses must not get lost: three toggles from off end up on.
    await press();
    await press();
    await press();
    await expect.poll(() => ext.badge()).toBe('ON');
    await sleep(300);
    expect((await ext.get()).scrollBlock).toBe(true);
  });

  test('badge shows OFF while the extension is switched off or paused', async ({ ext }) => {
    await ext.set({ scrollBlock: true });
    await expect.poll(() => ext.badge()).toBe('ON');
    await ext.set({ enabled: false });
    await expect.poll(() => ext.badge()).toBe('OFF');
    await ext.set({ enabled: true, pausedUntil: Date.now() + 60_000 });
    await expect.poll(() => ext.badge()).toBe('OFF');
    await ext.set({ pausedUntil: 0 });
    await expect.poll(() => ext.badge()).toBe('ON');
  });
});
