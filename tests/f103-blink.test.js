import assert from 'node:assert/strict';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { blinkHeader, exampleHeader } from '../firmware/f103-blink/board-config.js';

const exec = promisify(execFile);
const load = path => readFile(new URL(path, import.meta.url), 'utf8');
const example = 'firmware/f103-blink';

test('blink accepts both teaching schematics and rejects a mismatched LED profile', async () => {
  const netlist = await load('../fixtures/board-contract/f103-oled-netlist.json');
  const profile = JSON.parse(await load('../profiles/boards/stm32f103-bluepill.json'));
  const expected = await exampleHeader();
  assert.equal(await blinkHeader(netlist, profile), expected);
  assert.match(expected, /'C', 13u, LED_OPEN_DRAIN, LED_ACTIVE_LOW, LED_OFF/);
  const [led] = profile.resources;
  for (const resources of [[], [led, led], [{ ...led, activeLow: false }],
    [{ ...led, activeLow: undefined }], [{ ...led, pin: 'PB1' }]]) {
    await assert.rejects(blinkHeader(netlist, { ...profile, resources }), /板载指示灯/);
  }
  await assert.rejects(blinkHeader(netlist, { ...profile, mcu: 'other' }), /板载指示灯/);
});

async function simulate(t, sources, flags = []) {
  try { await exec('gcc', ['--version']); }
  catch (err) {
    if (err.code === 'ENOENT') return t.skip('GCC required for host simulation');
    throw err;
  }
  const dir = await mkdtemp(join(tmpdir(), 'pin2code-blink-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, 'blink_board.h'), await exampleHeader());
  const binary = join(dir, 'blink.exe');
  await exec('gcc', ['-std=c99', '-O2', '-Wall', '-Wextra', '-Werror', '-pedantic',
    '-I', dir, '-I', example, '-Ifirmware/drivers', ...flags,
    'firmware/drivers/led.c', ...sources, '-o', binary]);
  await exec(binary, [], { timeout: 10000 });
}

test('LED driver isolates active-high and active-low outputs and rejects invalid configurations',
  t => simulate(t, ['tests/led-driver.c']));
test('F103 foreground blink uses the real timer, LED driver and simulated registers',
  t => simulate(t, ['firmware/drivers/timer.c', example + '/app.c', example + '/board.c',
    'tests/f103-blink.c'], ['-DBLINK_HOST_TEST']));
