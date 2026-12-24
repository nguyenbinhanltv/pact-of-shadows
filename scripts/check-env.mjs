// Step 0: report tool availability. Only Node and pnpm are hard requirements.
import { existsSync } from 'node:fs';
import { findBlender, loadGltfTransform, loadPlaywright, probe } from './lib/tools.mjs';

const rows = [];
const add = (name, value, required, hint) => rows.push({ name, value, required, hint });

const [major, minor] = process.versions.node.split('.').map(Number);
add('Node.js', major > 22 || (major === 22 && minor >= 12) ? process.version : null, true, 'Node 22.12+ is required');
add('pnpm', probe('pnpm', ['--version']), true, 'npm i -g pnpm');
add('Blender', findBlender()?.version ?? null, false, 'install Blender, or run `pnpm assets:setup` for the bpy module');
add('gltf-transform', (await loadGltfTransform()) ? 'library available' : null, false, 'GLBs are written without the dedup/prune pass');

const pw = loadPlaywright();
let chromium = null;
if (pw) {
  try {
    chromium = existsSync(pw.api.chromium.executablePath()) ? 'installed' : null;
  } catch {
    chromium = null;
  }
}
add('Playwright', pw?.version ?? null, false, '`pnpm verify` needs it');
add('Chromium', chromium, false, 'npx playwright install chromium');

let failed = false;
for (const r of rows) {
  const tag = r.value ? 'ok     ' : r.required ? 'MISSING' : 'skipped';
  if (!r.value && r.required) failed = true;
  console.log(`[env] ${tag} ${r.name.padEnd(15)} ${r.value ?? `- ${r.hint}`}`);
}
process.exit(failed ? 1 : 0);
