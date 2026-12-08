import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
test('agent CLI is discoverable and provides dedicated help without credentials', () => {
  const run = args => execFileSync(process.execPath, [cli, ...args], { encoding: 'utf8', windowsHide: true });
  assert.match(run(['--help']), /agent/);
  assert.match(run(['agent', '--help']), /--provider deepseek\|openai\|qwen/);
});
