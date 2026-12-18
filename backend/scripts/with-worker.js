import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const backendDirectory = fileURLToPath(new URL('../', import.meta.url));
const development = process.argv.includes('--dev');
const apiScript = fileURLToPath(new URL('../src/server.js', import.meta.url));
const workerScript = fileURLToPath(new URL('../src/workers/analysis.worker.js', import.meta.url));
const nodemonScript = fileURLToPath(new URL('../node_modules/nodemon/bin/nodemon.js', import.meta.url));
const children = [
  spawn(process.execPath, development ? [nodemonScript, apiScript] : [apiScript], {
    cwd: backendDirectory,
    env: process.env,
    stdio: 'inherit',
  }),
  spawn(process.execPath, development ? [nodemonScript, workerScript] : [workerScript], {
    cwd: backendDirectory,
    env: process.env,
    stdio: 'inherit',
  }),
];

let stopping = false;
let remaining = children.length;
let shutdownTimer;

function stop(exitCode) {
  if (stopping) return;
  stopping = true;
  process.exitCode = exitCode;
  shutdownTimer = setTimeout(() => {
    for (const child of children) child.kill('SIGKILL');
  }, 12000);
  shutdownTimer.unref();
  for (const child of children) child.kill('SIGTERM');
}

for (const child of children) {
  child.once('error', (error) => {
    console.error(`Could not start backend process: ${error.message}`);
    stop(1);
  });
  child.once('close', (code, signal) => {
    remaining -= 1;
    if (!stopping) {
      console.error(`Backend process exited unexpectedly (${signal ?? code ?? 'unknown'}).`);
      stop(code || 1);
    }
    if (remaining === 0) clearTimeout(shutdownTimer);
  });
}

process.once('SIGINT', () => stop(130));
process.once('SIGTERM', () => stop(143));
