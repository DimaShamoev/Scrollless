import { readFileSync } from 'node:fs';
import { test, expect } from './fixtures.ts';

test.describe('the built extension as Chrome sees it', () => {
  test('loads without manifest errors or install warnings', async ({ ext }) => {
    const admin = await ext.newPage();
    await admin.goto('chrome://extensions');
    const info = await admin.evaluate(async (id) => {
      const api = (chrome as unknown as {
        developerPrivate: {
          getExtensionInfo(id: string): Promise<{ installWarnings?: string[]; manifestErrors?: { message: string }[]; state: string }>;
        };
      }).developerPrivate;
      const details = await api.getExtensionInfo(id);
      return { state: details.state, warnings: details.installWarnings ?? [], errors: (details.manifestErrors ?? []).map((e) => e.message) };
    }, ext.id);
    expect(info).toEqual({ state: 'ENABLED', warnings: [], errors: [] });
  });

  test.describe('without the all-sites copy', () => {
    test.use({ allSites: false });

    test('asks only for the supported sites; <all_urls> stays optional', async ({ ext }) => {
      const granted = await ext.inExtension(() => chrome.permissions.getAll());
      expect(granted.origins).not.toContain('<all_urls>');
      expect(granted.origins).toContain('*://*.youtube.com/*');
      expect(granted.permissions?.sort()).toEqual(
        ['activeTab', 'alarms', 'declarativeNetRequestWithHostAccess', 'scripting', 'storage', 'webNavigation'].sort(),
      );
      const manifest = JSON.parse(readFileSync(new URL('../../dist/manifest.json', import.meta.url), 'utf8')) as {
        optional_host_permissions: string[];
      };
      expect(manifest.optional_host_permissions).toEqual(['<all_urls>']);
    });
  });

  test('the dynamic all-sites script skips the supported sites (no double injection)', async ({ ext }) => {
    const [script] = await ext.inExtension(() => chrome.scripting.getRegisteredContentScripts());
    expect(script?.id).toBe('scroll-lock-all-sites');
    expect(script?.matches).toEqual(['<all_urls>']);
    expect(script?.excludeMatches).toContain('*://*.youtube.com/*');
  });
});
