// Shared tool discovery used by env:check, assets:setup and assets:build.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const VENV_DIR = path.join(ROOT, '.blender-venv');
export const BPY_VERSION = '5.3.1';

const venvPython = path.join(
  VENV_DIR,
  process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
);

/** Run a command and return trimmed stdout, or null if it is missing or fails. */
export function probe(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 60_000 });
  return r.status === 0 ? `${r.stdout}`.trim() : null;
}

/**
 * Locate a Blender backend. A real `blender` binary wins; otherwise the official
 * `bpy` wheel (the same engine, packaged as a Python module) is used.
 */
export function findBlender() {
  for (const bin of [process.env.BLENDER_BIN, 'blender'].filter(Boolean)) {
    const out = probe(bin, ['--version']);
    if (out) {
      return {
        kind: 'cli',
        bin,
        version: out.split('\n')[0],
        args: (script, rest) => ['--background', '--factory-startup', '--python-exit-code', '1', '--python', script, '--', ...rest],
      };
    }
  }
  for (const bin of [existsSync(venvPython) ? venvPython : null, 'python3'].filter(Boolean)) {
    const out = probe(bin, ['-c', 'import bpy; print("Blender", bpy.app.version_string, "(bpy module)")']);
    if (out) {
      return {
        kind: 'bpy',
        bin,
        version: out.split('\n').pop(),
        args: (script, rest) => [script, '--', ...rest],
      };
    }
  }
  return null;
}

/** Playwright may live in the project or in a global NODE_PATH install. */
export function loadPlaywright() {
  const require = createRequire(import.meta.url);
  try {
    return { api: require('playwright'), version: require('playwright/package.json').version };
  } catch {
    return null;
  }
}

export async function loadGltfTransform() {
  try {
    const [core, extensions, functions] = await Promise.all([
      import('@gltf-transform/core'),
      import('@gltf-transform/extensions'),
      import('@gltf-transform/functions'),
    ]);
    return { core, extensions, functions };
  } catch {
    return null;
  }
}
