import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planF103 } from '../src/agent/f103-plan.js';
import { agentExitCode, runAgent } from '../src/agent/runner.js';

const input = fileURLToPath(new URL('../profiles/boards/f103-oled-observed.json', import.meta.url));
const task = '用一个键切换三个页面，灯亮一秒灭一秒';
const response = content => ({ complete: async () => ({ message: { content } }) });
const plan = { display: 'multi-page', ledToggleMs: 1000 };
async function options(t) {
  const outputDir = await mkdtemp(join(tmpdir(), 'pin2code-ai-'));
  t.after(() => rm(outputDir, { recursive: true, force: true }));
  return { input, outputDir, task, aiBuild: true, target: 'f103-oled', compilerBin: join(outputDir, 'missing') };
}

test('AI plan accepts only four known modes, bounded integers and no hardware or command overrides', async () => {
  for (const display of ['frames', 'button-count', 'uptime-seconds', 'multi-page']) {
    const expected = { display, ledToggleMs: 50 };
    assert.deepEqual((await planF103(response(JSON.stringify(expected)), task)).application, expected);
  }
  for (const bad of [null, {}, { ...plan, pin: 'PB2' }, { ...plan, shell: 'anything' },
    { ...plan, display: 'weather' }, { ...plan, ledToggleMs: '500' },
    { ...plan, ledToggleMs: 49 }, { ...plan, ledToggleMs: 60001 }, { ...plan, ledToggleMs: 100.1 }]) {
    await assert.rejects(planF103(response(JSON.stringify(bad)), task));
  }
  await assert.rejects(planF103(response('already compiled'), task), /JSON/);
});

test('unsupported, ambiguous and malformed requests stop before generation', async t => {
  const opts = await options(t);
  for (const issue of ['ambiguous', 'unsupported', 'other']) {
    const { directory, record } = await runAgent(opts, { provider: response(JSON.stringify({ issue })) });
    assert.equal(agentExitCode(record), 1);
    assert.deepEqual(record.toolResults.map(r => r.name), ['inspect_board']);
    assert.deepEqual((await readdir(directory)).sort(), ['board.json', 'run.json']);
  }
  await assert.rejects(runAgent({ ...opts, app: '按键计数' }), /ai-build/);
  await assert.rejects(runAgent({ ...opts, target: 'stm32-hal' }), /ai-build/);
});

test('only the task and fixed prompt reach the model, real generation retains a compiler failure', async t => {
  const opts = await options(t);
  const calls = [];
  const provider = { async complete(messages, tools) {
    calls.push({ messages, tools });
    return { message: { content: JSON.stringify(plan) } };
  } };
  const { record } = await runAgent(opts, { provider });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].tools, undefined);
  assert.equal(calls[0].messages.length, 2);
  assert.equal(calls[0].messages[1].content, task);
  assert.doesNotMatch(calls[0].messages[0].content, /manual-observed-wiring|board.json/);
  assert.deepEqual(record.configuration.application, plan);
  assert.equal(opts.app, undefined);
  assert.equal(record.compilation.code, 'COMPILER_FAILED');
  assert.match(record.answer, /编译未通过/);
  assert.equal(agentExitCode(record), 1);
  assert.match(await readFile(join(record.compilation.directory, 'pin2code_board.h'), 'utf8'), /PIN2CODE_PAGES 1/);
});

test('a matching build reports only the actual mode and compiler evidence', async t => {
  const opts = await options(t);
  const build = { ok: true, verification: { compiled: true }, directory: opts.outputDir,
    buildDirectory: opts.outputDir, reportPath: 'compile-report.json', vectors: { stackPointer: 0x20000800, resetVector: 0x08000145 },
    artifacts: { 'firmware.bin': { bytes: 1234, sha256: 'test-hash' } } };
  const { record } = await runAgent(opts, { provider: response(JSON.stringify(plan)),
    execute: async name => name === 'compile_firmware' ? build : { ok: true, report: { application: plan } } });
  assert.equal(agentExitCode(record), 0);
  assert.deepEqual(record.verification, { compiled: true, flashed: false, hardwareTested: false });
  assert.match(record.answer, /多功能页面.*1000毫秒/);
  assert.match(record.answer, /1234.*test-hash/);
});

test('a different generated configuration cannot reach the compiler', async t => {
  const calls = [];
  const { record } = await runAgent(await options(t), {
    provider: response(JSON.stringify(plan)),
    execute: async name => { calls.push(name); return { ok: true, report: { application: {} } }; },
  });
  assert.deepEqual(calls, ['inspect_board', 'generate_firmware']);
  assert.equal(agentExitCode(record), 1);
  assert.match(record.error, /不一致/);
});
