import { test as base, expect, chromium, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startMockServer, type MockServer } from './mock-sites.ts';

const DIST = path.resolve(import.meta.dirname, '../../dist');

export interface Extension {
  readonly context: BrowserContext;
  readonly id: string;
  /** A tab that is open and ready. */
  readonly page: Page;
  /** Console errors/warnings (pages, content scripts, service worker) and uncaught errors; any of them fails the test. */
  readonly errors: string[];
  /** Runs in an extension page: chrome.* APIs work there whatever state the service worker is in. */
  inExtension<R, A = undefined>(fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R>;
  /** Runs in the service worker itself (needed to fire its own events, e.g. a command). */
  inWorker<R, A = undefined>(fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R>;
  set(patch: Record<string, unknown>): Promise<void>;
  get(): Promise<Record<string, unknown>>;
  badge(): Promise<string>;
  dnrRuleCount(): Promise<number>;
  url(file: string): string;
  newPage(): Promise<Page>;
  /** Quits the browser and starts it again with the same profile. */
  restart(): Promise<void>;
  /** Stops the service worker, as Chrome does when it is idle. */
  stopWorker(): Promise<void>;
  /** chrome://extensions, for disabling, enabling and reloading the extension. */
  management(action: 'disable' | 'enable' | 'reload'): Promise<void>;
}

interface Options {
  /** Load a copy whose manifest grants <all_urls> (Playwright can't click Chrome's permission prompt). */
  allSites: boolean;
  /** Route every host to the local mock sites (off for tests against the live sites). */
  mockSites: boolean;
  /** Only fail on console output from the extension itself (live sites log plenty of their own). */
  extensionErrorsOnly: boolean;
}

function allSitesCopy(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'scroll-block-ext-'));
  cpSync(DIST, dir, { recursive: true });
  const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as { host_permissions: string[] };
  manifest.host_permissions.push('<all_urls>');
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
  return dir;
}

export const test = base.extend<Options & { ext: Extension }, { server: MockServer; allSitesDir: string }>({
  allSites: [true, { option: true }],
  mockSites: [true, { option: true }],
  extensionErrorsOnly: [false, { option: true }],

  server: [
    async ({}, use) => {
      const server = await startMockServer();
      await use(server);
      await server.close();
    },
    { scope: 'worker' },
  ],
  allSitesDir: [
    async ({}, use) => {
      const dir = allSitesCopy();
      await use(dir);
      rmSync(dir, { recursive: true, force: true });
    },
    { scope: 'worker' },
  ],

  ext: async ({ server, allSitesDir, allSites, mockSites, extensionErrorsOnly }, use, testInfo) => {
    const extensionDir = allSites ? allSitesDir : DIST;
    const profile = mkdtempSync(path.join(tmpdir(), 'scroll-block-profile-'));

    const errors: string[] = [];
    const record = (where: string, text: string) => errors.push(`${where}: ${text}`);

    const launch = async () => {
      const args = [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`];
      if (mockSites) args.push(`--host-resolver-rules=MAP * 127.0.0.1:${server.port}`);
      const context = await chromium.launchPersistentContext(profile, {
        channel: 'chromium',
        headless: !process.env.HEADED,
        ignoreHTTPSErrors: true,
        hasTouch: true,
        viewport: { width: 1280, height: 800 },
        args,
      });
      context.on('console', (message) => {
        const fromUs = message.location().url.startsWith('chrome-extension://') || message.text().includes('Scroll Block');
        if ((message.type() === 'error' || message.type() === 'warning') && (fromUs || !extensionErrorsOnly)) {
          record(`console.${message.type()} (${message.location().url || 'worker'})`, message.text());
        }
      });
      context.on('weberror', (error) => {
        if (!extensionErrorsOnly || /chrome-extension:\/\//.test(error.error().stack ?? '')) record('uncaught', error.error().message);
      });
      return context;
    };

    let context = await launch();
    const isOurs = (worker: Worker) => worker.url().startsWith('chrome-extension://') && worker.url().endsWith('/background.js');
    const firstWorker = context.serviceWorkers().find(isOurs) ?? (await context.waitForEvent('serviceworker', { predicate: isOurs }));
    const id = new URL(firstWorker.url()).host;
    const url = (file: string) => `chrome-extension://${id}/${file}`;
    let page = context.pages()[0] ?? (await context.newPage());

    /** Lists our worker targets as Chrome sees them (Playwright can keep listing a stopped worker). */
    async function workerTargets(): Promise<string[]> {
      const cdp = await context.newCDPSession(page);
      const { targetInfos } = (await cdp.send('Target.getTargets')) as { targetInfos: { type: string; url: string; targetId: string }[] };
      await cdp.detach();
      return targetInfos.filter((target) => target.type === 'service_worker' && target.url.includes(id)).map((target) => target.targetId);
    }

    async function inWorker<R, A>(fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R> {
      for (const running of context.serviceWorkers().filter(isOurs).reverse()) {
        const ok = await Promise.race([running.evaluate(() => true).catch(() => false), sleep(1500).then(() => false)]);
        if (ok) return running.evaluate(fn as (value: unknown) => R | Promise<R>, arg as unknown);
      }
      throw new Error('The service worker is not reachable from the test (Playwright does not re-attach after it restarts)');
    }

    // An extension page kept open in the background for chrome.* calls from the test.
    let control: Page | null = null;
    async function controlPage(): Promise<Page> {
      if (control && !control.isClosed()) return control;
      const fresh = await context.newPage();
      await expect
        .poll(() => fresh.goto(url('blocked.html')).then(() => true, () => false), { message: 'extension page loads' })
        .toBe(true);
      control = fresh;
      return fresh;
    }
    const inExtension = async <R, A>(fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R> =>
      (await controlPage()).evaluate(fn as (value: unknown) => R | Promise<R>, arg as unknown);

    async function waitForBoot(): Promise<void> {
      // storage.session starts empty in every extension session; boot() marks it when done.
      await expect
        .poll(() => inExtension(async () => (await chrome.storage.session.get('booted')).booted === true).catch(() => false))
        .toBe(true);
      await sleep(300); // let the boot queue finish its chrome.* calls
    }
    await waitForBoot();
    void firstWorker;

    const ext: Extension = {
      get context() {
        return context;
      },
      id,
      get page() {
        return page;
      },
      errors,
      inExtension,
      inWorker,
      set: (patch) => inExtension((p) => chrome.storage.sync.set(p), patch),
      get: () => inExtension(() => chrome.storage.sync.get(null)),
      badge: () => inExtension(() => chrome.action.getBadgeText({})),
      dnrRuleCount: () => inExtension(async () => (await chrome.declarativeNetRequest.getDynamicRules()).length),
      url,
      newPage: () => context.newPage(),
      async restart() {
        await context.close();
        context = await launch();
        control = null;
        page = context.pages()[0] ?? (await context.newPage());
        await waitForBoot();
      },
      async stopWorker() {
        const cdp = await context.newCDPSession(page);
        for (const targetId of await workerTargets()) await cdp.send('Target.closeTarget', { targetId });
        await cdp.detach();
        await expect.poll(workerTargets).toEqual([]);
      },
      async management(action) {
        // Disabling and reloading close the extension's pages; that's how we know it took effect.
        const before = action === 'enable' ? null : await controlPage();
        const admin = await context.newPage();
        await admin.goto('chrome://extensions');
        await admin.evaluate(
          ([extensionId, what]) => {
            const api = (chrome as unknown as { developerPrivate: { reload(id: string): Promise<void> } }).developerPrivate;
            if (what === 'reload') return api.reload(extensionId);
            return chrome.management.setEnabled(extensionId, what === 'enable');
          },
          [id, action] as const,
        );
        if (before) await expect.poll(() => before.isClosed()).toBe(true);
        if (action === 'reload') {
          // Chromium under automation leaves a reloaded command-line extension switched off
          // ("unknown" reason). Switch it back on, as a normal reload or update would.
          await sleep(500);
          await admin.evaluate(async (extensionId) => {
            if (!(await chrome.management.get(extensionId)).enabled) await chrome.management.setEnabled(extensionId, true);
          }, id);
        }
        await admin.close();
        if (action !== 'disable') await waitForBoot();
      },
    };

    await use(ext);

    await context.close().catch(() => {});
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

    if (testInfo.status === testInfo.expectedStatus) {
      expect(errors, 'console errors, warnings or uncaught errors during the test').toEqual([]);
    } else if (errors.length) {
      // The test already failed; keep what the browser logged next to the failure.
      await testInfo.attach('console errors', { body: errors.join('\n'), contentType: 'text/plain' });
      testInfo.annotations.push({ type: 'console errors', description: errors.join(' | ') });
    }
  },
});

export { expect };

// ---- page helpers -------------------------------------------------------

/** Navigates and tolerates the navigation being replaced (as the extension's redirects do). */
export async function visit(page: Page, url: string): Promise<void> {
  await page.goto(url).catch((error: Error) => {
    if (!/ERR_ABORTED|interrupted|frame was detached/i.test(error.message)) throw error;
  });
}

export interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** Where the overlay is drawn, or null when it isn't shown. */
export function overlayBox(page: Page): Promise<Box | null> {
  return page.evaluate(() => {
    const hosts = document.querySelectorAll('scroll-block-overlay');
    const host = hosts[0] as HTMLElement | undefined;
    if (!host || getComputedStyle(host).display === 'none') return null;
    const { top, left, width, height } = host.getBoundingClientRect();
    return width > 0 && height > 0 ? { top, left, width, height } : null;
  });
}

/** The part of the element that's on screen and below `minTop`, i.e. what the overlay should cover. */
export function visibleBox(page: Page, selector: string, minTop = 0): Promise<Box | null> {
  return page.evaluate(
    ([sel, min]) => {
      const element = document.querySelector(sel);
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      const top = Math.max(rect.top, min);
      const left = Math.max(rect.left, 0);
      return {
        top,
        left,
        width: Math.min(rect.right, innerWidth) - left,
        height: Math.min(rect.bottom, innerHeight) - top,
      };
    },
    [selector, minTop] as const,
  );
}

export const isCovered = (page: Page, selector: string) =>
  page.evaluate((sel) => !!document.querySelector(sel)?.closest('[data-scroll-block-hidden]'), selector);

/** True when the element is what the user would click at its centre (not hidden behind the overlay). */
export function isReachable(page: Page, selector: string): Promise<boolean> {
  return page.evaluate((sel) => {
    const element = document.querySelector(sel);
    if (!element) return false;
    const rect = element.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + Math.min(rect.height / 2, 10));
    return !!hit && (hit === element || element.contains(hit));
  }, selector);
}

export const overlayCount = (page: Page) => page.evaluate(() => document.querySelectorAll('scroll-block-overlay').length);

export function expectBoxClose(actual: Box | null, expected: Box | null, tolerance = 2): void {
  expect(actual, 'overlay shown').not.toBeNull();
  expect(expected, 'feed on screen').not.toBeNull();
  for (const key of ['top', 'left', 'width', 'height'] as const) {
    expect(Math.abs(actual![key] - expected![key]), `${key}: ${actual![key]} vs ${expected![key]}`).toBeLessThanOrEqual(tolerance);
  }
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
