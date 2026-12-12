import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { compileF103, snapshotSources } from '../src/agent/compiler.js';
import { generateF103Oled } from '../src/generators/f103-oled.js';
import { createBoardTools } from '../src/agent/tools.js';
import { runAgent, agentExitCode } from '../src/agent/runner.js';

const fixture = fileURLToPath(new URL('../profiles/boards/f103-oled-observed.json', import.meta.url));
test('build answers use tool evidence even when the model invents vectors or claims flashing', async t => {
  const root = await workspace(t);
  for (const fail of [false, true]) {
    const options = { input: fixture, target: 'f103-oled', task: 'compile', outputDir: root };
    const execute = createBoardTools(options, root, { compiler: { exec: fakeCompiler({ invalidVector: fail }) } });
    const calls = ['generate_firmware', 'compile_firmware', 'inspect_board'];
    const raw = '已烧录，stackPointer=0x20005030，resetVector=0x08000105';
    const { record } = await runAgent(options, { execute, provider: {
      async complete() {
        const name = calls.shift();
        return { message: name ? { role: 'assistant', tool_calls: [
          { id: name, type: 'function', function: { name, arguments: '{}' } },
        ] } : { role: 'assistant', content: raw } };
      },
    } });
    assert.equal(record.turns.at(-1).message.content, raw);
    assert.equal(record.answerSource, 'compile_firmware');
    assert.equal(agentExitCode(record), fail ? 1 : 0);
    assert.doesNotMatch(record.answer, /已烧录|20005030|08000105/);
    assert.match(record.answer, fail ? /编译未通过/ : /0x20000400.*0x08000009.*0x08000008/);
  }
});
async function workspace(t) {
  const root = await mkdtemp(join(tmpdir(), 'pin2code-compiler-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { files } = await generateF103Oled(JSON.parse(await readFile(fixture, 'utf8')));
  for (const [name, data] of Object.entries(files)) await writeFile(join(root, name), data);
  return root;
}
function fakeCompiler({ invalidVector = false, missingArtifacts = false } = {}) {
  return async (file, args, options) => {
    assert.equal(options.shell, false);
    assert.equal(options.windowsHide, true);
    assert.ok(options.timeout > 0);
    if (args.includes('--i32') && !missingArtifacts) {
      const binary = Buffer.alloc(16);
      binary.writeUInt32LE(0x20000400, 0);
      binary.writeUInt32LE(invalidVector ? 0x09000001 : 0x08000009, 4);
      for (const name of ['firmware.bin', 'firmware.axf', 'firmware.hex', 'firmware.map']) {
        await writeFile(join(options.cwd, name), name.endsWith('.bin') ? binary : 'test artifact');
      }
    }
    return { stdout: 'simulated tool output', stderr: '' };
  };
}
test('compiler validates new artifacts, hashes and startup vectors without marking hardware tested', async t => {
  const root = await workspace(t);
  const hashes = await snapshotSources(root);
  const reordered = Object.fromEntries(Object.entries(hashes).reverse());
  const result = await compileF103(root, reordered, {}, { exec: fakeCompiler() });
  assert.equal(result.ok, true);
  assert.deepEqual(result.verification, { compiled: true, flashed: false, hardwareTested: false });
  assert.equal(result.steps.length, 6);
  assert.equal(result.artifacts['firmware.bin'].bytes, 16);
  assert.equal(JSON.parse(await readFile(result.reportPath)).ok, true);
});
test('changed sources are refused before compiler execution', async t => {
  const root = await workspace(t), hashes = await snapshotSources(root);
  await writeFile(join(root, 'main.c'), 'modified');
  const result = await compileF103(root, hashes, {}, { exec: async () => assert.fail('must not execute') });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'SOURCE_CHANGED');
});
test('zero process exits are insufficient when artifacts are missing or vectors are invalid', async t => {
  const root = await workspace(t), hashes = await snapshotSources(root);
  const good = await compileF103(root, hashes, {}, { exec: fakeCompiler() });
  for (const mode of [{ missingArtifacts: true }, { invalidVector: true }]) {
    const result = await compileF103(root, hashes, {}, { exec: fakeCompiler(mode) });
    assert.notEqual(result.buildDirectory, good.buildDirectory);
    assert.equal(result.ok, false);
    assert.equal(result.verification.compiled, false);
  }
});
test('compiler failures and timeouts retain stderr and stop before later commands', async t => {
  const root = await workspace(t), hashes = await snapshotSources(root);
  for (const code of ['ENOENT', 1, 'ETIMEDOUT']) {
    let count = 0;
    const result = await compileF103(root, hashes, {}, { exec: async () => {
      ++count; throw Object.assign(new Error('failed'), { code, killed: code === 'ETIMEDOUT', stderr: 'compiler diagnostic' });
    } });
    assert.equal(count, 1);
    assert.equal(result.code, 'COMPILER_FAILED');
    assert.equal(result.steps[0].stderr, 'compiler diagnostic');
    assert.equal(result.verification.compiled, false);
  }
});
test('inspection keeps an unchanged project but invalidates it after a contract change', async t => {
  const root = await workspace(t);
  const input = join(root, 'board-contract.json');
  const execute = createBoardTools({ input, target: 'f103-oled' }, root, { compiler: { exec: fakeCompiler() } });
  const { contract } = await execute('inspect_board', {});
  await execute('generate_firmware', {});
  assert.equal((await execute('inspect_board', {})).changed, false);
  assert.equal((await execute('compile_firmware', {})).ok, true);
  contract.deployment.address7 = 61;
  await writeFile(input, JSON.stringify(contract));
  assert.equal((await execute('inspect_board', {})).changed, true);
  await assert.rejects(execute('compile_firmware', {}), /Generate/);
});
test('compile tool requires generation and refuses model-supplied paths', async t => {
  const root = await workspace(t);
  const execute = createBoardTools({ input: fixture, target: 'f103-oled' }, root);
  await execute('inspect_board', {});
  await assert.rejects(execute('compile_firmware', {}), /Generate/);
  await assert.rejects(execute('compile_firmware', { directory: '../other' }), /empty object/);
});
test('agent records successful compilation then clears it when a new generation is requested', async t => {
  const root = await workspace(t);
  const options = { input: fixture, target: 'f103-oled', task: 'generate compile regenerate', outputDir: root };
  const execute = createBoardTools(options, root, { compiler: { exec: fakeCompiler() } });
  const calls = ['generate_firmware', 'compile_firmware', 'generate_firmware'];
  const result = await runAgent(options, { execute, provider: { metadata: { provider: 'offline-test' },
    async complete(history) {
      if (calls.length) {
        const name = calls.shift();
        return { message: { role: 'assistant', content: null, tool_calls: [{
          id: name + calls.length, type: 'function', function: { name, arguments: '{}' },
        }] } };
      }
      assert.equal(JSON.parse(history.at(-1).content).verification.compiled, false);
      return { message: { role: 'assistant', content: 'New generation has not been compiled.' } };
    } } });
  assert.equal(result.record.toolResults.find(r => r.name === 'compile_firmware').result.verification.compiled, true);
  assert.equal(result.record.verification.compiled, false);
  assert.equal(result.record.compilation, undefined);
  assert.equal(agentExitCode(result.record), 1);
  assert.match(result.record.answer, /先前的编译结果已失效/);
});
