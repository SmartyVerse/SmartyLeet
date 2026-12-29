import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXTENSION_VERSION } from '../../src/shared/constants';

const ROOT = path.resolve(import.meta.dirname, '../..');
const DIST = path.join(ROOT, 'dist');

interface Manifest {
  manifest_version: number;
  name: string;
  version: string;
  permissions: string[];
  host_permissions: string[];
  optional_permissions?: string[];
  externally_connectable?: unknown;
  background: { service_worker: string; type?: string };
  action: {
    default_popup: string;
    default_icon: Record<string, string>;
  };
  icons: Record<string, string>;
  options_ui: { page: string; open_in_tab: boolean };
  content_scripts: Array<{
    matches: string[];
    js: string[];
    run_at: string;
    world?: string;
  }>;
  content_security_policy: { extension_pages: string };
}

const manifest = JSON.parse(readFileSync(path.join(ROOT, 'manifest.json'), 'utf8')) as Manifest;

function fileSize(file: string): number {
  return statSync(file).size;
}

function listSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) files.push(...listSourceFiles(full));
    else if (/\.(ts|tsx)$/.test(entry)) files.push(full);
  }
  return files;
}

describe('manifest.json — MV3 and least privilege', () => {
  it('declares MV3 with only the permissions SmartyLeet actually uses', () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.name).toBe('SmartyLeet');
    expect(manifest.version).toBe(EXTENSION_VERSION);
    expect(manifest.permissions).toEqual(['storage', 'alarms', 'notifications']);
    expect(manifest.host_permissions).toEqual(['https://leetcode.com/*', 'https://api.github.com/*']);
    expect(manifest.optional_permissions).toBeUndefined();
    expect(manifest.externally_connectable).toBeUndefined();

    const serialized = JSON.stringify(manifest);
    expect(serialized).not.toContain('<all_urls>');
    expect(serialized).not.toContain('http://');
    expect(serialized).not.toContain('*://');
    expect(serialized).not.toContain('tabs');
    expect(serialized).not.toContain('webRequest');
    expect(serialized).not.toContain('cookies');
    expect(serialized).not.toContain('scripting');
  });

  it('wires the service worker, content scripts, popup and dashboard', () => {
    expect(manifest.background).toEqual({ service_worker: 'background.js', type: 'module' });
    expect(manifest.action.default_popup).toBe('popup.html');
    expect(manifest.options_ui).toEqual({ page: 'dashboard.html', open_in_tab: true });

    expect(manifest.content_scripts).toHaveLength(2);
    const injected = manifest.content_scripts.find((script) => script.world === 'MAIN');
    const isolated = manifest.content_scripts.find((script) => script.world === undefined);
    expect(injected).toEqual({
      matches: ['https://leetcode.com/*'],
      js: ['injected.js'],
      run_at: 'document_start',
      world: 'MAIN',
    });
    expect(isolated).toEqual({
      matches: ['https://leetcode.com/*'],
      js: ['content.js'],
      run_at: 'document_start',
    });
    for (const script of manifest.content_scripts) {
      expect(script.matches).toEqual(['https://leetcode.com/*']);
    }
  });

  it('uses a strict extension CSP with no remote or eval sources', () => {
    expect(manifest.content_security_policy).toEqual({
      extension_pages: "script-src 'self'; object-src 'self'",
    });
    expect(manifest.content_security_policy.extension_pages).not.toMatch(/unsafe-eval|unsafe-inline|https?:/);
  });

  it('references icons that exist as real PNG files of the declared sizes', () => {
    const sizes = ['16', '32', '48', '128'];
    for (const size of sizes) {
      const iconPath = `icons/icon${size}.png`;
      expect(manifest.icons[size]).toBe(iconPath);
      expect(manifest.action.default_icon[size]).toBe(iconPath);
      const file = path.join(ROOT, 'public', iconPath);
      expect(existsSync(file)).toBe(true);
      expect(fileSize(file)).toBeGreaterThan(100);
      const bytes = readFileSync(file);
      // PNG signature: 89 50 4E 47 0D 0A 1A 0A, then IHDR width/height (big-endian).
      expect(Array.from(bytes.subarray(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      expect(bytes.readUInt32BE(16)).toBe(Number(size));
      expect(bytes.readUInt32BE(20)).toBe(Number(size));
    }
  });

  it('has the source entry points referenced by the manifest and HTML pages', () => {
    for (const file of [
      'src/background/service-worker.ts',
      'src/content/content-entry.ts',
      'src/injected/index.ts',
      'popup.html',
      'dashboard.html',
    ]) {
      expect(existsSync(path.join(ROOT, file)), `${file} should exist`).toBe(true);
      expect(fileSize(path.join(ROOT, file))).toBeGreaterThan(0);
    }
    const popupHtml = readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
    const dashboardHtml = readFileSync(path.join(ROOT, 'dashboard.html'), 'utf8');
    expect(popupHtml).toContain('/src/popup/main.tsx');
    expect(dashboardHtml).toContain('/src/dashboard/main.tsx');
    for (const html of [popupHtml, dashboardHtml]) {
      expect(html).not.toMatch(/<script[^>]+src=["']https?:/i);
    }
  });
});

describe('production build in dist/', () => {
  const distManifestPath = path.join(DIST, 'manifest.json');
  const describeDist = existsSync(distManifestPath) ? describe : describe.skip;

  describeDist('dist/ (run `npm run build` first)', () => {
    const distManifest = JSON.parse(readFileSync(distManifestPath, 'utf8')) as Manifest;

    it('ships the same manifest and every referenced file non-empty', () => {
      expect(distManifest).toEqual(manifest);
      const referenced = new Set<string>([
        distManifest.background.service_worker,
        distManifest.action.default_popup,
        distManifest.options_ui.page,
        ...Object.values(distManifest.icons),
        ...Object.values(distManifest.action.default_icon),
        ...distManifest.content_scripts.flatMap((script) => script.js),
      ]);
      for (const file of referenced) {
        const full = path.join(DIST, file);
        expect(existsSync(full), `dist/${file} should exist`).toBe(true);
        expect(fileSize(full), `dist/${file} should not be empty`).toBeGreaterThan(0);
      }
    });

    it('bundles no test tokens, dev bridge or remote script tags into the shipped UI', () => {
      const popupHtml = readFileSync(path.join(DIST, 'popup.html'), 'utf8');
      const dashboardHtml = readFileSync(path.join(DIST, 'dashboard.html'), 'utf8');
      for (const html of [popupHtml, dashboardHtml]) {
        expect(html).toMatch(/<script type="module" crossorigin src="\/assets\/[^"]+\.js"><\/script>/);
        expect(html).not.toMatch(/<script[^>]+src=["']https?:/i);
      }
      const shipped = [
        'background.js',
        'content.js',
        'injected.js',
        ...readdirSync(path.join(DIST, 'assets'))
          .filter((file) => file.endsWith('.js'))
          .map((file) => path.join('assets', file)),
      ];
      for (const file of shipped) {
        const text = readFileSync(path.join(DIST, file), 'utf8');
        expect(text, `${file} should not contain test tokens`).not.toContain('FAKE_TOKEN');
        expect(text, `${file} should not contain eval`).not.toMatch(/\beval\s*\(|new Function\s*\(/);
      }
      // The content script bundle is self-contained (IIFE) and the page bridge never touches chrome.* APIs.
      expect(readFileSync(path.join(DIST, 'content.js'), 'utf8')).not.toMatch(/^\s*import\s/m);
      expect(readFileSync(path.join(DIST, 'injected.js'), 'utf8')).not.toMatch(/\bchrome\./);
      // The dev-only preview bridge must not leak into the production bundle.
      const backgroundText = readFileSync(path.join(DIST, 'background.js'), 'utf8');
      expect(backgroundText).not.toContain('smartyleet:dev-settings');
    });
  });
});

describe('source security invariants', () => {
  const files = listSourceFiles(path.join(ROOT, 'src'));

  it('contains no HTML injection sinks, eval, remote-code loading or console logging', () => {
    expect(files.length).toBeGreaterThan(40);
    const forbidden = [
      /\beval\s*\(/,
      /\bnew Function\s*\(/,
      /\.innerHTML\s*=/,
      /\.outerHTML\s*=/,
      /insertAdjacentHTML/,
      /document\.write\s*\(/,
      /dangerouslySetInnerHTML/,
      /console\.(log|debug|info|trace)\s*\(/,
    ];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const pattern of forbidden) {
        expect(pattern.test(text), `${path.relative(ROOT, file)} matched ${pattern}`).toBe(false);
      }
    }
  });

  it('only sends network requests from the GitHub and LeetCode service modules, over HTTPS', () => {
    const fetchFiles = files
      .filter((file) => /\bfetch\s*\(/.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(ROOT, file).replaceAll('\\', '/'))
      .sort();
    expect(fetchFiles).toEqual(['src/services/github-service.ts', 'src/services/submission-service.ts']);

    const github = readFileSync(path.join(ROOT, 'src/services/github-service.ts'), 'utf8');
    expect(github).toContain('GITHUB_API_ORIGIN');
    // Every request URL is built from the fixed API origin constant, never from message input.
    const fetchSites = github.match(/fetch\([^)]*/g) ?? [];
    expect(fetchSites.length).toBeGreaterThan(0);
    for (const site of fetchSites) {
      expect(site).toMatch(/fetch\(\s*(url|GITHUB_API_ORIGIN|`\$\{GITHUB_API_ORIGIN\})/);
    }
    expect(github).not.toMatch(/http:\/\//);

    const submission = readFileSync(path.join(ROOT, 'src/services/submission-service.ts'), 'utf8');
    expect(submission).not.toMatch(/http:\/\//);
    expect(submission).toContain('LEETCODE_GRAPHQL_URL');
    expect(submission).toContain('https://leetcode.com/submissions/detail/');
  });

  it('keeps browser storage usage limited to the background worker and the dev-only preview bridge', () => {
    const webStorageFiles = files
      .filter((file) => /\b(localStorage|sessionStorage)\b/.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(ROOT, file).replaceAll('\\', '/'))
      .sort();
    expect(webStorageFiles).toEqual(['src/shared/dev-bridge.ts']);
  });
});
