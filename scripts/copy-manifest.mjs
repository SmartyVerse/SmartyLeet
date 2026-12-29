import { copyFile, mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

await mkdir(dist, { recursive: true });
await copyFile(path.join(root, 'manifest.json'), path.join(dist, 'manifest.json'));

// Fast fail if any file referenced by the manifest is missing from dist.
const manifest = JSON.parse(await readFile(path.join(dist, 'manifest.json'), 'utf8'));
const referenced = new Set([
  manifest.background.service_worker,
  manifest.action.default_popup,
  manifest.options_ui.page,
  ...Object.values(manifest.icons),
  ...Object.values(manifest.action.default_icon),
  ...manifest.content_scripts.flatMap((script) => script.js),
]);
for (const file of referenced) {
  try {
    const info = await stat(path.join(dist, file));
    if (!info.isFile() || info.size === 0) throw new Error('empty');
  } catch {
    console.error(`[build] Missing or empty file referenced by manifest: ${file}`);
    process.exitCode = 1;
  }
}
if (!process.exitCode) {
  console.log(`[build] Copied manifest.json and verified ${referenced.size} referenced files in dist/.`);
}
