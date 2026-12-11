// Bundles src/ into dist/ (the folder you load in Chrome), then checks the result.
import { access, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { RULES } from '../src/shared/rules.ts';
import { validateRules } from '../src/shared/rules-check.ts';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));

function fail(title: string, problems: string[]): never {
  console.error(`\n${title}:\n${problems.map((problem) => `  - ${problem}`).join('\n')}\n`);
  process.exit(1);
}

const ruleErrors = validateRules(RULES);
if (ruleErrors.length) fail('src/shared/rules.ts has problems', ruleErrors);

await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });

const result = await esbuild.build({
  entryPoints: {
    background: 'src/background/index.ts',
    content: 'src/content/index.ts',
    'scroll-lock': 'src/content/scroll-lock.ts',
    popup: 'src/popup/popup.ts',
    options: 'src/options/options.ts',
    blocked: 'src/blocked/blocked.ts',
  },
  outdir: 'dist',
  bundle: true,
  format: 'iife',
  target: 'chrome120',
  charset: 'utf8',
  logLevel: 'warning',
});
if (result.warnings.length) fail('esbuild warnings', result.warnings.map((warning) => warning.text));

for (const file of ['popup/popup.html', 'options/options.html', 'blocked/blocked.html', 'shared/ui.css']) {
  await cp(`src/${file}`, `dist/${file.split('/')[1]}`);
}
await cp('public/icons', 'dist/icons', { recursive: true });

// Host permissions and content script matches follow the rule list.
const manifest = JSON.parse(await readFile('public/manifest.json', 'utf8')) as chrome.runtime.ManifestV3;
const hosts = [...new Set(RULES.flatMap((rule) => rule.domains))].map((domain) => `*://*.${domain}/*`);
manifest.host_permissions = hosts;
manifest.content_scripts = [
  { matches: hosts, js: ['scroll-lock.js'], run_at: 'document_start', all_frames: true },
  { matches: hosts, js: ['content.js'], run_at: 'document_start' },
];
// Any site may link to a blocked page, and the redirect is checked against the
// page the link was on, so blocked.html must be reachable from every site.
manifest.web_accessible_resources = [{ resources: ['blocked.html'], matches: ['<all_urls>'] }];
await writeFile('dist/manifest.json', JSON.stringify(manifest, null, 2) + '\n');

// ---- check the manifest we just wrote ------------------------------------

const KNOWN_PERMISSIONS = new Set([
  'storage',
  'declarativeNetRequestWithHostAccess',
  'webNavigation',
  'scripting',
  'activeTab',
  'alarms',
]);
const problems: string[] = [];
const need = (ok: unknown, problem: string) => {
  if (!ok) problems.push(problem);
};

need(manifest.manifest_version === 3, 'manifest_version must be 3');
need(/^\d+(\.\d+){0,3}$/.test(manifest.version), `bad version "${manifest.version}"`);
need(manifest.name && manifest.name.length <= 75, 'name missing or longer than 75 characters');
need(!manifest.description || manifest.description.length <= 132, 'description longer than 132 characters');
for (const permission of manifest.permissions ?? []) {
  need(KNOWN_PERMISSIONS.has(permission), `unexpected permission "${permission}"`);
}
for (const pattern of [...hosts, ...(manifest.optional_host_permissions ?? [])]) {
  need(pattern === '<all_urls>' || /^(\*|https?):\/\/(\*|\*\.[^/*]+|[^/*]+)\/.*$/.test(pattern), `bad match pattern "${pattern}"`);
}
for (const [name, command] of Object.entries(manifest.commands ?? {})) {
  need(command.description, `command "${name}" needs a description`);
}

const iconFiles = (icons: unknown) => Object.values((icons ?? {}) as Record<string, string>);
const referenced = [
  manifest.background && 'service_worker' in manifest.background ? manifest.background.service_worker : undefined,
  manifest.action?.default_popup,
  manifest.options_ui?.page,
  ...iconFiles(manifest.icons),
  ...iconFiles(manifest.action?.default_icon),
  ...manifest.content_scripts.flatMap((script) => script.js ?? []),
  ...manifest.web_accessible_resources.flatMap((entry) => entry.resources),
];
for (const file of referenced) {
  if (!file) continue;
  await access(`dist/${file}`).catch(() => problems.push(`manifest refers to missing file "${file}"`));
}
if (problems.length) fail('dist/manifest.json has problems', problems);

console.log(`Built dist/ (${RULES.length} rules, ${hosts.length} host patterns)`);
