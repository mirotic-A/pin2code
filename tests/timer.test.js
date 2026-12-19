import test from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const exec = promisify(execFile);
test('software timers: state transitions, shared clock, pending periods and wraparound', async t => {
  try { await exec('gcc', ['--version']); }
  catch (e) {
    if (e.code === 'ENOENT') return t.skip('GCC required for host simulation');
    throw e;
  }
  const dir = await mkdtemp(join(tmpdir(), 'pin2code-timer-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const binary = join(dir, 'timer.exe');
  await exec('gcc', ['-std=c99', '-O2', '-Wall', '-Wextra', '-Werror',
    '-Ifirmware/drivers', 'firmware/drivers/timer.c', 'tests/timer-driver.c', '-o', binary]);
  await exec(binary, [], { timeout: 10000 });
});
