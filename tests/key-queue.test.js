import test from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const exec = promisify(execFile);
test('button gestures, FIFO overflow and wraparound', async t => {
  try { await exec('gcc', ['--version']); }
  catch (e) {
    if (e.code === 'ENOENT') return t.skip('GCC required for host simulation');
    throw e;
  }
  const dir = await mkdtemp(join(tmpdir(), 'key-queue-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const binary = join(dir, 'keys.exe');
  for (const flags of [[], ['-DKEY_CAPACITY=3'], ['-DKEY_CAPACITY=1'], ['-DKEY_CAPACITY=128']]) {
    await exec('gcc', ['-std=c99', '-O2', '-Wall', '-Wextra', '-Werror', ...flags,
      '-Ifirmware/drivers', 'firmware/drivers/key.c', 'tests/key-queue.c', '-o', binary]);
    await exec(binary, [], { timeout: 10000 });
  }
});
