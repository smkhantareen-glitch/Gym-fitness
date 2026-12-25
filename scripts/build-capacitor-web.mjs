import { spawnSync } from 'node:child_process';

const env = { ...process.env, CAPACITOR: 'true' };

console.log('Building Vite web bundle for Capacitor Android (base: "./")...');
const res = spawnSync('bun', ['x', 'vite', 'build'], {
  stdio: 'inherit',
  env,
  shell: process.platform === 'win32',
});

if (res.status !== 0) {
  process.exit(res.status ?? 1);
}
console.log('Capacitor web bundle ready in dist/!');
