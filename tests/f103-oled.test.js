import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm, access } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { generateF103Oled, parseF103App } from '../src/generators/f103-oled.js';
import { runAgent } from '../src/agent/runner.js';

const fixture = fileURLToPath(new URL('../profiles/boards/f103-oled-observed.json', import.meta.url));
const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const exec = promisify(execFile);
const board = async () => JSON.parse(await readFile(fixture, 'utf8'));
async function workspace(t) {
  const dir = await mkdtemp(join(tmpdir(), 'pin2code-f103-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('Chinese app instructions accept bounded intervals and reject partial or conflicting requests', () => {
  assert.deepEqual(parseF103App('让 LED 每隔一秒闪烁。'), { ledToggleMs: 1000, display: 'frames' });
  assert.equal(parseF103App('LED每1.001秒翻转').ledToggleMs, 1001);
  assert.equal(parseF103App('OLED显示运行时间').ledToggleMs, 500);
  for (const request of ['', '按键计数，OLED显示运行时间', 'LED每49ms闪烁', 'LED每61秒翻转', 'OLED显示运行时间，读取温度',
    'LED每1秒翻转，LED每2秒翻转', 'OLED显示运行时间，OLED显示运行时间']) {
    assert.throws(() => parseF103App(request));
  }
});

test('three pages require button evidence and reject conflicting modes', async () => {
  const b = await board();
  const result = await generateF103Oled(b, 'LED每隔1秒翻转一次，OLED多功能页面切换');
  assert.deepEqual(result.report.application, { ledToggleMs: 1000, display: 'multi-page' });
  assert.match(result.files['pin2code_board.h'], /PIN2CODE_BUTTON 1\s+#define PIN2CODE_PAGES 1/);
  assert.throws(() => parseF103App('三页切换，按键计数'));
  delete b.deployment.button;
  await assert.rejects(generateF103Oled(b, '三页切换'), /PA0/);
});

test('button mode requires the declared active-low PA0 switch', async () => {
  const b = await board();
  const result = await generateF103Oled(b, 'LED每1秒翻转，OLED显示按键计数');
  assert.equal(result.report.application.display, 'button-count');
  assert.match(result.files['pin2code_board.h'], /PIN2CODE_BUTTON 1/);
  for (const change of [{ pin: 'PA1' }, { activeLow: false }, { otherTerminal: '3V3' }, { evidence: '' }]) {
    const input = structuredClone(b);
    Object.assign(input.deployment.button, change);
    await assert.rejects(generateF103Oled(input, '按键计数'), /PA0/);
  }
  delete b.deployment.button;
  await assert.rejects(generateF103Oled(b, '按键计数'), /PA0/);
  await generateF103Oled(b, 'OLED显示运行时间');
});

test('CLI generates interrupt-based timed firmware only on explicit request', async t => {
  const dir = join(await workspace(t), 'timed');
  await exec(process.execPath, [cli, 'generate', fixture, '--target', 'f103-oled', '--output-dir', dir,
    '--app', 'LED每250毫秒翻转一次，OLED显示运行时间']);
  const report = JSON.parse(await readFile(join(dir, 'pin2code_generation.json')));
  assert.deepEqual(report.application, { ledToggleMs: 250, display: 'uptime-seconds' });
  assert.match(await readFile(join(dir, 'startup.s'), 'utf8'), /IF vector_index = 13\s+DCD SysTick_Handler/);
  assert.match(await readFile(join(dir, 'pin2code_board.h'), 'utf8'), /LED_MS 250u\s+#define PIN2CODE_UPTIME 1/);
});

test('F103 produces a complete buildable project with evidence and honest verification status', async () => {
  const result = await generateF103Oled(await board());
  assert.doesNotMatch(result.files['startup.s'], /SysTick_Handler/);
  for (const name of ['main.c', 'startup.s', 'memory.sct', 'build.ps1', 'pin2code_board.h', 'board-contract.json']) {
    assert.ok(result.files[name]);
  }
  assert.match(result.files['main.c'], /oled_diag.address!=PIN2CODE_OLED_ADDRESS/);
  assert.match(result.files['pin2code_board.h'], /PIN2CODE_OLED_ADDRESS 60u/);
  assert.equal(result.report.source.format, 'manual-observed-wiring');
  assert.deepEqual(result.report.verification, { compiled: false, flashed: false, hardwareTested: false });
});

test('F103 accepts reordered semantic object keys but still checks values', async () => {
  const b = await board();
  b.semantics = Object.fromEntries(Object.entries(b.semantics).reverse());
  await generateF103Oled(b);
  b.semantics.buses = [];
  await assert.rejects(generateF103Oled(b), { code: 'F103_OLED_CONTRACT_UNSUPPORTED' });
});

test('F103 rejects missing evidence, unsupported MCU/pins/address and stale net/semantic views', async () => {
  const mutations = [
    b => { delete b.deployment; },
    b => { b.deployment.evidence = []; },
    b => { b.deployment.address7 = 61; },
    b => { b.deployment.clock = 'hse-72mhz'; },
    b => { b.components.find(c => c.role === 'mcu').device = 'STM32G030F6P6'; },
    b => { b.components.find(c => c.role === 'mcu').pins[0].pinName = 'PB6'; },
    b => { b.components.find(c => c.role === 'display').properties['I2C Address'] = '0x3D'; },
    b => { b.nets[0].pins.pop(); },
    b => { b.semantics.buses = []; },
  ];
  for (const mutate of mutations) {
    const b = await board(); mutate(b);
    await assert.rejects(generateF103Oled(b), { code: 'F103_OLED_CONTRACT_UNSUPPORTED' });
  }
  const b = await board(); b.diagnostics.push({ severity: 'error', code: 'TEST', message: 'block' });
  await assert.rejects(generateF103Oled(b), { code: 'BOARD_DIAGNOSTICS_ERROR' });
});

test('F103 CLI refuses existing output and unsupported HAL settings before writing', async t => {
  const root = await workspace(t), out = join(root, 'project');
  const args = [cli, 'generate', fixture, '--target', 'f103-oled', '--output-dir', out];
  await exec(process.execPath, args);
  const original = await readFile(join(out, 'main.c'), 'utf8');
  await assert.rejects(exec(process.execPath, args));
  assert.equal(await readFile(join(out, 'main.c'), 'utf8'), original);
  const invalidOut = join(root, 'invalid');
  await assert.rejects(exec(process.execPath, [cli, 'generate', fixture, '--target', 'f103-oled',
    '--output-dir', invalidOut, '--i2c-timing', 'I2C1=0x10000000']));
  await assert.rejects(access(invalidOut));
});

test('Agent routes the operator-selected F103 target through real tools without network or false compile claims', async t => {
  const root = await workspace(t);
  let turns = 0;
  const result = await runAgent({ input: fixture, task: '生成 OLED 测试工程', target: 'f103-oled', outputDir: root }, {
    provider: { metadata: { provider: 'offline-test', requestedModel: 'scripted' },
      async complete(history) {
        if (++turns === 1) return { message: { role: 'assistant', content: null, tool_calls: [{
          id: 'gen', type: 'function', function: { name: 'generate_firmware', arguments: '{}' },
        }] } };
        const tool = JSON.parse(history.at(-1).content);
        assert.equal(tool.ok, true);
        assert.equal(tool.report.target, 'f103-oled');
        assert.equal(tool.verification.compiled, false);
        return { message: { role: 'assistant', content: '已生成 F103 OLED 工程，尚未编译或烧录。' } };
      } },
  });
  assert.equal(result.record.status, 'answered');
  assert.equal(result.record.configuration.target, 'f103-oled');
  const generated = result.record.toolResults[1].result;
  await access(join(generated.directory, 'build.ps1'));
  assert.equal(result.record.verification.hardwareTested, false);
});
