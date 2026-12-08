import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const runner = resolve(here, 'run-marg-tests.cjs');
const result = spawnSync(process.execPath, [runner, '--benchmark-context'], {
  cwd:resolve(here, '..'),
  encoding:'utf8',
  maxBuffer:16 * 1024 * 1024
});

if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
process.exit(result.status == null ? 1 : result.status);
