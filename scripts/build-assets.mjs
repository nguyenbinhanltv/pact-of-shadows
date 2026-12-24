// pnpm assets:build — run the headless Blender pipeline, optimise the GLBs, write the manifest.
// Idempotent: skipped when the generator sources are unchanged. Pass --force to rebuild.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, findBlender, loadGltfTransform } from './lib/tools.mjs';

const ASSETS = ['hunter', 'echo_archetypes', 'tower_arena'];
const SRC = path.join(ROOT, 'scripts/blender');
const OUT = path.join(ROOT, 'public/assets');
const MANIFEST = path.join(OUT, 'manifest.json');
const force = process.argv.includes('--force');
const started = Date.now();

const sources = [
  path.join(SRC, 'build_assets.py'),
  ...readdirSync(path.join(SRC, 'hollowpact')).filter((f) => f.endsWith('.py')).sort().map((f) => path.join(SRC, 'hollowpact', f)),
];
const hash = createHash('sha256');
for (const f of sources) hash.update(readFileSync(f));
const sourceHash = hash.digest('hex').slice(0, 16);

const previous = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : null;
const outputsExist = ASSETS.every((a) => existsSync(path.join(OUT, `${a}.glb`)));
if (!force && outputsExist && previous?.sourceHash === sourceHash) {
  console.log(`[assets] up to date (source ${sourceHash}); use --force to rebuild`);
  process.exit(0);
}

const blender = findBlender();
if (!blender) {
  const advice = 'Install Blender or run `pnpm assets:setup`.';
  if (outputsExist && previous) {
    console.warn(`[assets] Blender not found. Keeping the existing GLBs, which are OLDER than the generator sources. ${advice}`);
    process.exit(0);
  }
  console.error(`[assets] Blender not found and no prebuilt GLBs exist. ${advice}`);
  process.exit(1);
}
console.log(`[assets] ${blender.version} via ${blender.kind}`);
mkdirSync(OUT, { recursive: true });

/** Each asset builds in its own Blender process so they run in parallel. */
const buildOne = (asset) =>
  new Promise((resolve, reject) => {
    const child = spawn(blender.bin, blender.args(path.join(SRC, 'build_assets.py'), ['--only', asset, '--out', OUT]), {
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
    });
    let log = '';
    child.stdout.on('data', (d) => (log += d));
    child.stderr.on('data', (d) => (log += d));
    child.on('error', reject);
    child.on('close', (code) => {
      const meta = path.join(OUT, `${asset}.meta.json`);
      if (code !== 0 || !existsSync(meta)) {
        reject(new Error(`${asset} failed (exit ${code})\n${log.slice(-4000)}`));
        return;
      }
      const info = JSON.parse(readFileSync(meta, 'utf8'));
      rmSync(meta);
      resolve(info);
    });
  });

let built;
try {
  built = await Promise.all(ASSETS.map(buildOne));
} catch (err) {
  console.error(`[assets] ${err.message}`);
  process.exit(1);
}

const gt = await loadGltfTransform();
if (gt) {
  const io = new gt.core.NodeIO().registerExtensions(gt.extensions.ALL_EXTENSIONS);
  for (const asset of ASSETS) {
    const file = path.join(OUT, `${asset}.glb`);
    const doc = await io.read(file);
    doc.setLogger(new gt.core.Logger(gt.core.Logger.Verbosity.ERROR));
    // Joint, socket and pivot nodes are looked up by name at runtime, so keep leaf nodes.
    await doc.transform(
      gt.functions.dedup({ propertyTypes: [gt.core.PropertyType.ACCESSOR, gt.core.PropertyType.MESH] }),
      gt.functions.prune({ keepLeaves: true, keepAttributes: true }),
    );
    await io.write(file, doc);
  }
} else {
  console.log('[assets] gltf-transform not installed; skipping dedup/prune');
}

const manifest = {
  generator: 'scripts/blender/build_assets.py',
  blender: blender.version,
  sourceHash,
  units: 'metres, +Y up, characters face +Z',
  assets: Object.fromEntries(
    built.map((info) => [info.id, { ...info, bytes: statSync(path.join(OUT, info.file)).size }]),
  ),
};
writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
for (const a of Object.values(manifest.assets)) {
  console.log(`[assets] ${a.file.padEnd(22)} ${(a.bytes / 1024).toFixed(0).padStart(5)} KB  ${String(a.triangles).padStart(6)} tris`);
}
console.log(`[assets] done in ${((Date.now() - started) / 1000).toFixed(1)}s`);
