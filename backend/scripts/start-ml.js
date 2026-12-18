import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const venv = fileURLToPath(new URL('../../ml/.venv/' + (process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'), import.meta.url));
const python = process.env.ML_PYTHON || (existsSync(venv) ? venv : process.platform === 'win32' ? 'python' : 'python3');
const child = spawn(python, ['ml/scripts/serve.py'], { cwd: root, env: process.env, stdio: 'inherit' });
child.on('error', error => { console.error(`Cannot start ML: ${error.message}. Install ml/requirements.txt in ml/.venv or set ML_PYTHON.`); process.exitCode = 1; });
child.on('exit', code => { process.exitCode = code || 0; });
process.once('SIGINT', () => child.kill('SIGINT'));
process.once('SIGTERM', () => child.kill('SIGTERM'));
