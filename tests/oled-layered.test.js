import assert from 'node:assert/strict';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { oledHeader } from '../firmware/f103-oled-layered/board-config.js';
import { boardProfile } from '../src/board-profile.js';

const exec = promisify(execFile);
const load = file => readFile(new URL('../' + file, import.meta.url), 'utf8');
const example = 'firmware/f103-oled-layered';
const fixture = 'fixtures/board-contract/f103-oled-';

test('layered display requires checked teaching wiring and address', async () => {
  const net = JSON.parse(await load(fixture + 'netlist.json'));
  net.components.J1.props['I2C Address'] = '0x3D';
  await assert.rejects(oledHeader(JSON.stringify(net)), /address/);
  net.components.J1.props['I2C Address'] = '0x3C';
  net.components.U1.props.DeviceName = 'unknown';
  await assert.rejects(oledHeader(JSON.stringify(net)));
});

test('layered board rejects a swapped key pin, wrong polarity or missing ground', async () => {
  for (const suffix of ['', 'pb67-']) {
    const net = JSON.parse(await load(fixture + suffix + 'netlist.json'));
    for (const change of [
      c => { c.U1.pinInfoMap['10'].name = 'PA1'; },
      c => { c.SW1.props['Active Level'] = 'high'; },
      c => { c.SW1.pinInfoMap['3'].net = '3V3'; },
    ]) {
      const altered = structuredClone(net);
      change(altered.components);
      await assert.rejects(oledHeader(JSON.stringify(altered)));
    }
  }
});

test('layered pages require a matching active-low onboard LED', async () => {
  const net = await load(fixture + 'netlist.json');
  const profile = boardProfile('bluepill');
  const led = profile.resources.find(r => r.name === 'LED_PC13');
  led.activeLow = false;
  await assert.rejects(oledHeader(net, profile), /板载指示灯/);
  led.activeLow = true;
  led.pin = 'PC14';
  await assert.rejects(oledHeader(net, profile), /板载指示灯/);
});

for (const [scl, suffix] of [[8,''],[6,'pb67-']]) {
  test('PB' + scl + ' layered pages handle timed gestures, LED catch-up and panel recovery', async t => {
    const header = await oledHeader(await load(fixture + suffix + 'netlist.json'));
    assert.ok(header.includes('OLED_SCL_BIT ' + scl + 'u'));
    assert.ok(header.includes('OLED_SDA_BIT ' + (scl + 1) + 'u'));
    assert.match(header, /OLED_ADDRESS7 0x3cu/);
    assert.match(header, /KEY_PA_BIT 0u/);
    assert.match(header, /KEY_ACTIVE_LOW 1u/);
    assert.match(header, /ONBOARD_LED_CONFIG \{ 'C', 13u, LED_OPEN_DRAIN, LED_ACTIVE_LOW, LED_OFF \}/);
    try { await exec('gcc', ['--version']); }
    catch (e) {
      if (e.code === 'ENOENT') return t.skip('GCC required for host simulation');
      throw e;
    }
    const dir = await mkdtemp(join(tmpdir(), 'pin2code-oled-'));
    t.after(() => rm(dir, { recursive:true, force:true }));
    await writeFile(join(dir, 'oled_board.h'), header);
    const original = await load('firmware/f103-oled-smoke/main.c');
    const glyphs = original.match(/static const char chars\[\][\s\S]*?(?=static int send_span)/);
    assert.ok(glyphs);
    await writeFile(join(dir, 'legacy_glyphs.h'), 'static uint8_t frame[1024];\n' + glyphs[0]);
    const exe = join(dir, 'display.exe');
    await exec('gcc', ['-std=c99','-Wall','-Wextra','-Werror','-pedantic','-O2','-DOLED_HOST_TEST',
      '-I', dir, '-I', example, '-Ifirmware/drivers', 'tests/oled-layered.c',
      example + '/board.c', example + '/app.c', example + '/main.c', 'firmware/drivers/key.c', 'firmware/drivers/oled.c',
      'firmware/drivers/soft_i2c.c', 'firmware/drivers/timer.c', 'firmware/drivers/led.c', '-o',exe]);
    await exec(exe, [], { cwd:dir, timeout:10000 });
  });
}
