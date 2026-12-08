import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProvider } from '../src/agent/provider.js';
import { createBoardTools } from '../src/agent/tools.js';
import { runAgent } from '../src/agent/runner.js';

const fixture = fileURLToPath(new URL('../fixtures/board-contract/mcu-sensor-netlist.json', import.meta.url));
const previous = fileURLToPath(new URL('../fixtures/board-contract/mcu-sensor-netlist-v2.json', import.meta.url));
const call = (name, args = '{}') => ({ role: 'assistant', content: null, tool_calls: [
  { id: 'call_1', type: 'function', function: { name, arguments: args } },
] });
async function workspace(t) {
  const directory = await mkdtemp(join(tmpdir(), 'pin2code-agent-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}
function scripted(messages) {
  return { metadata: { provider: 'offline-test', requestedModel: 'scripted' },
    async complete(history) {
      const message = messages.shift();
      assert.ok(message, 'Unexpected model request');
      return { message: typeof message === 'function' ? message(history) : message, model: 'scripted' };
    } };
}

test('agent executes actual generation, persists evidence and never labels it compiled', async t => {
  const root = await workspace(t);
  const provider = scripted([call('generate_firmware'), history => {
    const result = JSON.parse(history.at(-1).content);
    assert.equal(result.ok, true);
    assert.equal(result.verification.compiled, false);
    return { role: 'assistant', content: '已生成模板，缺少时钟时序；尚未编译。' };
  }]);
  const result = await runAgent({ input: fixture, task: '生成固件', outputDir: root }, { provider });
  assert.equal(result.record.status, 'answered');
  const generated = result.record.toolResults[1].result;
  assert.match(await readFile(join(generated.directory, 'pin2code_i2c.c'), 'utf8'), /#error/);
  const saved = JSON.parse(await readFile(join(result.directory, 'run.json'), 'utf8'));
  assert.equal(saved.verification.hardwareTested, false);
  assert.equal(saved.toolResults[0].name, 'inspect_board');
});

test('invalid and unknown tool calls return errors without executing injected paths', async t => {
  const root = await workspace(t);
  const provider = scripted([
    call('generate_firmware', '{"outputDir":"../escape"}'),
    call('shell', '{"command":"echo bad"}'),
    call('inspect_board', 'not json'),
    { role: 'assistant', content: '参数无效。' },
  ]);
  const result = await runAgent({ input: fixture, task: '检查', outputDir: root }, { provider });
  assert.equal(result.record.toolResults.length, 4);
  for (const entry of result.record.toolResults.slice(1)) assert.equal(entry.result.ok, false);
});

test('ECO uses operator-fixed inputs and missing previous input is reported', async t => {
  const root = await workspace(t);
  const execute = createBoardTools({ input: fixture, previous }, root);
  await execute('inspect_board', {});
  assert.equal((await execute('analyze_eco', {})).ok, true);
  const missing = createBoardTools({ input: fixture }, root);
  await missing('inspect_board', {});
  await assert.rejects(missing('analyze_eco', {}), /--previous/);
});

test('loop limit and provider failure preserve run records', async t => {
  const root = await workspace(t);
  const limited = await runAgent({ input: fixture, task: '检查', outputDir: root, maxSteps: 1 }, {
    provider: scripted([call('inspect_board')]),
  });
  assert.equal(limited.record.status, 'step_limit');
  const failed = await runAgent({ input: fixture, task: '检查', outputDir: root }, {
    provider: { metadata: {}, async complete() { throw new Error('network failed'); } },
  });
  assert.equal(failed.record.status, 'failed');
  assert.match(await readFile(join(failed.directory, 'run.json'), 'utf8'), /network failed/);
});

for (const [provider, envName] of [['deepseek', 'DEEPSEEK_API_KEY'], ['openai', 'OPENAI_API_KEY'], ['qwen', 'DASHSCOPE_API_KEY']]) {
  test(`${provider} adapter sends tools and preserves reasoning continuation`, async () => {
    const client = createProvider({ provider, model: 'test-model', baseUrl: 'https://example.com/v1' }, { [envName]: 'test-secret' }, async (url, request) => {
      assert.equal(url.href, 'https://example.com/v1/chat/completions');
      assert.equal(request.headers.Authorization, 'Bearer test-secret');
      assert.equal(request.redirect, 'error');
      assert.equal(JSON.parse(request.body).model, 'test-model');
      return { ok: true, async json() { return { model: 'test-model-version', choices: [{ finish_reason: 'tool_calls', message: { ...call('inspect_board'), reasoning_content: 'state' } }] }; } };
    });
    const response = await client.complete([], []);
    assert.equal(response.message.reasoning_content, 'state');
    assert.equal(client.redact('key=test-secret'), 'key=[REDACTED]');
  });
}

test('provider rejects missing credentials and insecure endpoints; HTTP errors omit body', async () => {
  assert.throws(() => createProvider({ provider: 'deepseek', model: 'x' }, {}), /DEEPSEEK_API_KEY/);
  assert.throws(() => createProvider({ provider: 'openai', model: 'x', baseUrl: 'http://example.com' }, { OPENAI_API_KEY: 'secret' }), /HTTPS/);
  const client = createProvider({ provider: 'openai', model: 'x' }, { OPENAI_API_KEY: 'secret' }, async () => ({ ok: false, status: 401 }));
  await assert.rejects(client.complete([], []), /^Error: Model HTTP 401$/);
});

test('truncated model output is a failure rather than an answer', async () => {
  const client = createProvider({ provider: 'openai', model: 'x' }, { OPENAI_API_KEY: 'secret' }, async () => ({
    ok: true, async json() { return { choices: [{ finish_reason: 'length', message: { role: 'assistant', content: 'partial' } }] }; },
  }));
  await assert.rejects(client.complete([], []), /incomplete/);
});

test('board without MCU refuses generation with a recoverable tool error', async t => {
  const root = await workspace(t);
  const minimal = fileURLToPath(new URL('../fixtures/board-contract/minimal-netlist.json', import.meta.url));
  const result = await runAgent({ input: minimal, task: '生成固件', outputDir: root }, {
    provider: scripted([call('generate_firmware'), history => {
      const failure = JSON.parse(history.at(-1).content);
      assert.equal(failure.ok, false);
      assert.match(failure.error, /MCU/);
      return { role: 'assistant', content: '缺少 MCU，无法生成。' };
    }]),
  });
  assert.equal(result.record.status, 'answered');
  assert.equal(result.record.toolResults[1].result.ok, false);
});

test('malformed tool batches fail before executing any call', async t => {
  const root = await workspace(t);
  const message = call('generate_firmware');
  message.tool_calls.push({ ...message.tool_calls[0] });
  const result = await runAgent({ input: fixture, task: '生成', outputDir: root }, { provider: scripted([message]) });
  assert.equal(result.record.status, 'failed');
  assert.equal(result.record.toolResults.length, 1);
});
