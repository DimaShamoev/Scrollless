// The extension must not poll, and must stay cheap on pages that mutate their DOM
// all the time (as YouTube does). mirror.test serves the same mock YouTube pages on a
// host the extension doesn't know, so the difference between the two is our cost.
import type { Page } from '@playwright/test';
import { test, expect, visit, overlayBox, sleep } from './fixtures.ts';

const WINDOW_MS = 3000;

/** Main-thread script time (ms) the page spends over the next few seconds, extension included. */
async function scriptTime(page: Page): Promise<number> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const read = async () => {
    const { metrics } = await cdp.send('Performance.getMetrics');
    return metrics.find((metric) => metric.name === 'ScriptDuration')!.value;
  };
  const start = await read();
  await sleep(WINDOW_MS);
  const end = await read();
  await cdp.detach();
  return (end - start) * 1000;
}

async function settled(page: Page, url: string): Promise<void> {
  await visit(page, url);
  await sleep(1500); // let the page and the extension finish their start-up work
}

test('no work while a covered feed page sits idle', async ({ ext }) => {
  const { page } = ext;
  await settled(page, 'https://www.youtube.com/');
  expect(await overlayBox(page)).not.toBeNull();
  const ms = await scriptTime(page);
  test.info().annotations.push({ type: 'idle feed page', description: `${ms.toFixed(1)} ms script in ${WINDOW_MS} ms` });
  expect(ms).toBeLessThan(25);
});

test('cheap on a feed page that never stops mutating', async ({ ext }) => {
  const { page } = ext;
  await settled(page, 'https://mirror.test/?ticker=1');
  const baseline = await scriptTime(page);
  await settled(page, 'https://www.youtube.com/?ticker=1');
  expect(await overlayBox(page)).not.toBeNull();
  const withExtension = await scriptTime(page);
  const overhead = withExtension - baseline;
  test.info().annotations.push({
    type: 'busy feed page',
    description: `${baseline.toFixed(1)} ms without, ${withExtension.toFixed(1)} ms with the extension (${WINDOW_MS} ms, 20 DOM changes/s)`,
  });
  expect(overhead).toBeLessThan(100);
});

test('the DOM is not watched on pages without a feed', async ({ ext }) => {
  const { page } = ext;
  await settled(page, 'https://mirror.test/watch?v=1&ticker=1');
  const baseline = await scriptTime(page);
  await settled(page, 'https://www.youtube.com/watch?v=1&ticker=1');
  const withExtension = await scriptTime(page);
  test.info().annotations.push({
    type: 'busy watch page',
    description: `${baseline.toFixed(1)} ms without, ${withExtension.toFixed(1)} ms with the extension`,
  });
  expect(withExtension - baseline).toBeLessThan(25);
});
