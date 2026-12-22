import { build as esbuild } from 'esbuild';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

async function run() {
  console.log('1/3 Compiling Electron main & preload bundles...');
  fs.mkdirSync(path.join(rootDir, 'dist-electron'), { recursive: true });

  await Promise.all([
    esbuild({
      entryPoints: [path.join(rootDir, 'electron/main.ts')],
      outfile: path.join(rootDir, 'dist-electron/main.cjs'),
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node20',
      external: ['electron'],
    }),
    esbuild({
      entryPoints: [path.join(rootDir, 'electron/preload.ts')],
      outfile: path.join(rootDir, 'dist-electron/preload.cjs'),
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node20',
      external: ['electron'],
    }),
  ]);

  console.log('2/3 Building Vite renderer with relative desktop base (./)...');
  const viteBin = path.join(rootDir, 'node_modules/vite/bin/vite.js');
  const res = spawnSync(process.execPath, [viteBin, 'build'], {
    cwd: rootDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      ELECTRON: 'true',
    },
  });

  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }

  console.log('3/3 Desktop bundle ready in dist/ and dist-electron/!');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
