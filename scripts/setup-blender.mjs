// Create .blender-venv with the official bpy wheel when no Blender CLI is installed.
import { spawnSync } from 'node:child_process';
import { BPY_VERSION, VENV_DIR, findBlender, probe } from './lib/tools.mjs';

const found = findBlender();
if (found) {
  console.log(`[setup] ${found.version} already available via ${found.bin}`);
  process.exit(0);
}

// bpy wheels are built for exactly one CPython minor version.
const python = ['python3.13', 'python3', 'python'].find((bin) =>
  probe(bin, ['-c', 'import sys; assert sys.version_info[:2] == (3, 13); print("ok")']),
);
if (!python) {
  console.error('[setup] bpy needs Python 3.13, which was not found. Install Blender or Python 3.13.');
  process.exit(1);
}
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
run(python, ['-m', 'venv', VENV_DIR]);
run(`${VENV_DIR}/${process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'}`, ['-m', 'pip', 'install', `bpy==${BPY_VERSION}`]);
console.log(`[setup] ${findBlender()?.version ?? 'bpy install failed'}`);
