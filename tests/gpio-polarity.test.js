import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, mkdtemp, rm, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildBoardContract } from '../src/board-contract.js';
import { assertBoardCanGenerate } from '../src/board-validation.js';
import { generateStm32HalBoardHeader } from '../src/generators/stm32-hal.js';
import { createBoardTools } from '../src/agent/tools.js';

const original = new URL('../fixtures/board-contract/mcu-sensor-netlist.json', import.meta.url);
const revised = new URL('../fixtures/board-contract/mcu-sensor-netlist-v2.json', import.meta.url);
const load = async (url = original) => JSON.parse(await readFile(url, 'utf8'));
const build = raw => buildBoardContract(JSON.stringify(raw));
const conflicts = board => board.diagnostics.filter(d => d.code === 'GPIO_ACTIVE_LEVEL_CONFLICT');

test('revised fixture reports two polarity conflicts with pins, rails and MCU evidence', async () => {
  const board = build(await load(revised));
  assert.equal(board.stats.errorCount, 2);
  assert.deepEqual(conflicts(board).map(d => [d.designator, d.declaredActiveLevel, d.expectedActiveLevel]), [
    ['D1', 'low', 'high'], ['SW1', 'high', 'low'],
  ]);
  assert.equal(conflicts(board)[0].evidence.railPin.pinName, 'K');
  assert.equal(conflicts(board)[0].evidence.rail.name, 'GND');
  assert.equal(conflicts(board)[0].evidence.mcuPins[0].pinName, 'PB1');
  assert.ok(board.semantics.gpio.every(s => s.confidence === 'low'));
  // Never silently replace the declared polarity.
  assert.equal(board.semantics.gpio.find(s => s.designator === 'D1').activeLevel, 'low');
});

test('consistent direct wiring passes in both active-high and active-low orientations', async () => {
  const raw = await load();
  assert.equal(conflicts(build(raw)).length, 0);
  raw.components.led1.pinInfoMap['1'].net = '3V3';
  raw.components.led1.pinInfoMap['2'].net = 'LED_CTRL';
  raw.components.led1.props['Active Level'] = 'low';
  raw.components.button1.pinInfoMap['2'].net = '3V3';
  raw.components.button1.props['Active Level'] = 'high';
  raw.components.pullup1.pinInfoMap['2'].net = 'GND';
  assert.equal(conflicts(build(raw)).length, 0);
  raw.components.led1.props['Active Level'] = 'high';
  raw.components.button1.props['Active Level'] = 'low';
  assert.deepEqual(conflicts(build(raw)).map(d => d.expectedActiveLevel), ['low', 'high']);
});

test('missing declaration, unfamiliar switch and LED modules do not trigger guessed polarity', async () => {
  const raw = await load(revised);
  delete raw.components.led1.props['Active Level'];
  raw.components.button1.props.DeviceName = 'SW_NC';
  assert.equal(conflicts(build(raw)).length, 0);
  raw.components.led1.props['Active Level'] = 'low';
  raw.components.led1.pinInfoMap['3'] = { number: '3', name: 'VDD', net: '3V3' };
  assert.equal(conflicts(build(raw)).length, 0);
});

test('indirect GPIO wiring is not treated as a direct polarity proof', async () => {
  const raw = await load(revised);
  raw.components.led1.pinInfoMap['1'].net = 'TRANSISTOR_OUTPUT';
  raw.components.button1.pinInfoMap['1'].net = 'ISOLATED_BUTTON';
  assert.equal(conflicts(build(raw)).length, 0);
});

test('old saved contracts cannot bypass polarity checking by omitting diagnostics', async () => {
  const board = build(await load(revised));
  board.diagnostics = [];
  board.stats.errorCount = 0;
  assert.throws(() => assertBoardCanGenerate(board), { code: 'BOARD_DIAGNOSTICS_ERROR' });
  assert.throws(() => generateStm32HalBoardHeader(board), { code: 'BOARD_DIAGNOSTICS_ERROR' });
});

test('CLI and Agent refuse conflicting contracts before writing firmware output', async t => {
  const root = await mkdtemp(join(tmpdir(), 'pin2code-polarity-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const board = build(await load(revised));
  board.diagnostics = [];
  board.stats.errorCount = 0;
  const saved = join(root, 'legacy-contract.json');
  await writeFile(saved, JSON.stringify(board));
  const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
  let failure;
  try {
    execFileSync(process.execPath, [cli, 'generate', saved, '--output-dir', join(root, 'output')], { windowsHide: true, stdio: 'pipe' });
  } catch (error) { failure = JSON.parse(error.stderr.toString()); }
  assert.equal(failure?.error.code, 'BOARD_DIAGNOSTICS_ERROR');
  assert.equal(failure.error.details.diagnostics.length, 2);
  const tools = createBoardTools({ input: saved }, root);
  await tools('inspect_board', {});
  await assert.rejects(tools('generate_firmware', {}), { code: 'BOARD_DIAGNOSTICS_ERROR' });
  assert.ok(!(await readdir(root)).some(name => name === 'output' || name.startsWith('firmware-')));
});
