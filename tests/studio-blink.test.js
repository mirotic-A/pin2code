import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { mkdtemp, readFile, writeFile, readdir, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { studio } from '../src/studio/server.js';
import { compileF103, generatedHashes, snapshotSources, formatBuildResult } from '../src/agent/compiler.js';

const blink = {
  target: 'f103-blink', task: 'LED每隔500毫秒翻转一次', example: 'PB6',
  profile: 'bluepill', ai: false, compile: false,
};
const pages = { ...blink, target:'f103-oled-layered', task:'三页切换' };
const pageUnits = ['main','board','app','oled','soft_i2c','timer','key','led'];
const pageInputs = [...pageUnits.map(n => n + '.c'), 'app.h','board.h','runtime.h',
  'oled.h','oled_runtime.h','soft_i2c.h','timer.h','timer_runtime.h','key.h','key_input.h',
  'led.h','led_runtime.h','oled_board.h','startup.s','memory.sct','board-contract.json'];
const old = { task: 'LED每250毫秒翻转一次', compile: true, ai: false };
const units = ['main', 'board', 'app', 'led', 'timer'];
const inputs = [...units.map(n => n + '.c'), 'app.h', 'board.h', 'led.h', 'led_runtime.h',
  'timer.h', 'timer_runtime.h', 'blink_board.h', 'startup.s', 'memory.sct', 'board-contract.json'];

// 只模拟工具输出。真实编译和主机运行另行验证。
function fakeCompiler(mode) {
  return async (file, args, { cwd, shell }) => {
    assert.equal(shell, false);
    if (args.includes('--i32')) {
      const image = Buffer.alloc(128);
      image.writeUInt32LE(0x20000400, 0);
      image.writeUInt32LE(0x08000041, 4);
      image.writeUInt32LE(mode === 'bad-tick' ? 0x08000049 : 0x08000051, 60);
      const map = 'Reset_Handler 0x08000041 Thumb Code\nSysTick_Handler 0x08000051 Thumb Code\n';
      await writeFile(join(cwd,'firmware.bin'), image);
      await writeFile(join(cwd,'firmware.axf'), 'axf');
      await writeFile(join(cwd,'firmware.map'), map);
      if (mode !== 'missing') await writeFile(join(cwd,'firmware.hex'), 'hex');
      if (mode === 'changed') await writeFile(join(cwd,'..','timer.h'), 'changed');
    }
    return { stdout: '', stderr: '' };
  };
}

async function setup(t, options = {}) {
  const output = await mkdtemp(join(tmpdir(),'pin2code-studio-layered-'));
  const forbidden = t.mock.fn(() => { throw Error('设备或模型不应被调用'); });
  const server = studio({ output, projectRoot: output, compiler: { exec: fakeCompiler() },
    runDevice: forbidden, provider: { complete: forbidden }, ...options });
  t.after(async () => {
    server.close();
    await rm(output, { recursive: true, force: true });
    assert.equal(forbidden.mock.callCount(), 0);
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  async function post(data, status = 200, route = '/build') {
    const response = await fetch(origin + route, {
      method: 'POST', headers: { origin, 'content-type':'application/json' }, body: JSON.stringify(data),
    });
    const result = await response.json();
    assert.equal(response.status, status, result.error);
    return result;
  }
  return { post, output };
}

test('layered generation uses the chosen schematic, changing the period affects only app.c', async t => {
  const { post } = await setup(t);
  const first = await post(blink);
  const other = await post({ ...blink, example: 'PB8' });
  const slower = await post({ ...blink, task: '让板载 LED 每隔一秒翻转一次。' });
  assert.equal(first.build, undefined);
  assert.equal(first.buildId, undefined);
  assert.equal(first.application.display, null);
  assert.equal(first.warnings[0].resource.pin, 'PC13');
  assert.deepEqual(Object.keys(first.files).sort(), [...inputs, 'pin2code_generation.json'].sort());
  assert.deepEqual(inputs.filter(k => first.files[k] !== other.files[k]), ['board-contract.json']);
  assert.deepEqual(inputs.filter(k => first.files[k] !== slower.files[k]), ['app.c']);
  assert.match(slower.files['app.c'], /#define BLINK_INTERVAL_MS 1000u/);
  assert.equal(first.files['app.c'], await readFile('firmware/f103-blink/app.c','utf8'));
  const report = JSON.parse(first.files['pin2code_generation.json']);
  assert.deepEqual(report.boardProfile.warnings, first.warnings);
  assert.equal(report.target, blink.target);
  assert.equal(report.configuration.activeLow, true);
  assert.equal(report.configuration.heartbeatPin, 'PC13');
  assert.equal(report.configuration.oledPins, undefined);
  for (const ms of [50,60000]) {
    const r = await post({ ...blink, task: 'LED每' + ms + '毫秒闪烁' });
    assert.equal(r.application.ledToggleMs, ms);
  }
});

test('layered target rejects ambiguous requests and invalid overrides before writing', async t => {
  const { post, output } = await setup(t);
  for (const patch of [{ target: '../foo' }, { target: null }, { files: {} }, { compilerBin: 'other' },
    { profile:'other' }, { example:'../bad' }, { project:'other' }]) {
    await post({ ...blink, ...patch }, 400);
  }
  for (const patch of [{ ai:true }, { profile:'' }, { example:'' }, { expected:'PB8' },
    ...['LED每49毫秒切换','LED每60001毫秒切换','LED每50.5毫秒切换','LED每秒一次',
      '按键计数','LED每隔1秒翻转一次，OLED多功能页面切换','LED每50毫秒闪烁，LED每100毫秒闪烁']
      .map(task => ({task}))]) {
    await post({ ...blink, compile:true, ...patch }, 422);
  }
  const { conflict } = await post({ ...blink, reserved:'PC13' }, 409);
  assert.equal(conflict.signal, 'LED_PC13');
  assert.deepEqual(conflict.choices.map(c => c.id), ['release']);
  assert.deepEqual(await readdir(output), []);
});

test('layered pages preserve the standalone app and separate wiring from the blink interval', async t => {
  const { post } = await setup(t);
  const first = await post(pages);
  assert.equal(first.build, undefined);
  assert.equal(first.buildId, undefined);
  assert.deepEqual(first.application, {display:'multi-page', ledToggleMs:1000});
  assert.deepEqual(first.oledPins, {scl:'PB6',sda:'PB7'});
  assert.deepEqual(Object.keys(first.files).sort(), [...pageInputs, 'pin2code_generation.json'].sort());
  assert.equal(first.files['app.c'], (await readFile('firmware/f103-oled-layered/app.c','utf8')).replaceAll('\r\n','\n'));
  const report = JSON.parse(first.files['pin2code_generation.json']);
  assert.equal(report.target, pages.target);
  assert.equal(report.configuration.target, pages.target);
  assert.deepEqual(report.configuration.oledPins, first.oledPins);
  assert.equal(report.configuration.button.pin, 'PA0');
  assert.equal(report.boardProfile.warnings[0].resource.pin,'PC13');
  assert.equal(report.configuration.activeLow,true);
  assert.equal(report.verification.hardwareTested,false);
  const changed = next => pageInputs.filter(n => first.files[n] !== next.files[n]);
  const other = await post({ ...pages, example:'PB8' });
  assert.deepEqual(changed(other), ['oled_board.h','board-contract.json']);
  assert.match(other.files['oled_board.h'], /OLED_SCL_BIT 8u/);
  assert.match(other.files['oled_board.h'], /OLED_SDA_BIT 9u/);
  for (const ms of [50,500,60000]) {
    const r = await post({ ...pages, task:'LED每隔'+ms+'毫秒翻转一次，OLED多功能页面切换' });
    assert.deepEqual(changed(r), ['app.c']);
    assert.equal(r.application.ledToggleMs, ms);
    assert.equal(r.files['app.c'], first.files['app.c'].replace('BLINK_INTERVAL_MS 1000u','BLINK_INTERVAL_MS '+ms+'u'));
  }
  const legacy = await post({ ...pages, target:'f103-oled' });
  assert.equal(legacy.application.ledToggleMs,500);
  assert.equal(legacy.files['app.c'],undefined);
});

test('layered pages require a teaching board, a pages request and explicit conflict resolution', async t => {
  const { post, output } = await setup(t);
  for (const patch of [{ ai:true, reserved:'PB6' }, { profile:'' }, { example:'' }, { expected:'PB8' },
    ...['LED每500毫秒翻转','按键计数','OLED显示运行时间','三页切换，按键计数','三页切换，三页切换',
      '三页切换，LED每49毫秒翻转','三页切换，LED每60001毫秒翻转','三页切换，LED每50.5毫秒翻转',
      'LED每秒一次，三页切换','三页切换，LED每50毫秒翻转，LED每100毫秒翻转'].map(task => ({task}))]) {
    await post({ ...pages, compile:true, ...patch }, 422);
  }
  for (const [reserved,signal] of [['PC13','LED_PC13'],['PA0','KEY_N'],['PB6','OLED_SCL'],['PB7','OLED_SDA']]) {
    const { conflict } = await post({ ...pages, reserved },409);
    assert.equal(conflict.signal, signal);
    assert.deepEqual(conflict.choices.map(c => c.id),reserved.startsWith('PB') ? ['release','switch'] : ['release']);
  }
  assert.deepEqual(await readdir(output), []);
  const moved = await post({ ...pages, reserved:'PB6', expected:'PB8', example:'PB8' });
  assert.deepEqual(moved.oledPins,{scl:'PB8',sda:'PB9'});
  assert.equal(moved.target,pages.target);
  assert.equal(moved.application.ledToggleMs,1000);
});

for (const [spec, expectedUnits, expectedInputs] of [[blink, units, inputs], [pages, pageUnits, pageInputs]]) {
  test(spec.target + ' layered target rereads the selected project and stops on a wiring change', async t => {
    const fixture = JSON.parse(await readFile('fixtures/board-contract/f103-oled-pb67-netlist.json'));
    const { post, output } = await setup(t, { capture: async () => ({
      netlist: { content: JSON.stringify(fixture) }, page: { name:'P1', schematicName:'Main' },
    }) });
    await mkdir(join(output,'Board'));
    await writeFile(join(output,'Board','Board.eprj3'), '');
    const request = { ...spec, project:'Board', example:'' };
    const r = await post(request);
    assert.equal(r.source.pageName, 'P1');
    assert.equal(JSON.parse(r.files['board-contract.json']).source.pageName, 'P1');
    if (spec === pages) fixture.components.SW1.props['Active Level'] = 'high';
    else fixture.components.U1.props.DeviceName = 'other';
    await post(request, 422);
  });

  test(spec.target + ' switching targets keeps six legacy steps and never registers a layered image', async t => {
    const { post } = await setup(t);
    const previous = await post(old);
    assert.equal(previous.application.display, 'frames');
    assert.ok(previous.buildId);
    const r = await post({ ...spec, compile:true });
    assert.equal(r.build.ok, true, r.build.error);
    assert.equal(r.build.target, spec.target);
    assert.equal(r.buildId, undefined);
    assert.deepEqual(r.build.verification, { compiled:true, flashed:false, hardwareTested:false });
    assert.deepEqual(Object.keys(r.firmware).sort(), ['firmware.bin','firmware.hex']);
    assert.equal(r.build.vectors.sysTickVector, 0x08000051);
    const steps = r.build.steps;
    assert.equal(steps.length, expectedUnits.length + 5);
    if (spec === pages) assert.match(formatBuildResult(r.build), /分层三页/);
    assert.deepEqual(steps.filter(s => s.args.includes('-c')).map(s => s.args.at(-1)), expectedUnits.map(u => u+'.o'));
    assert.deepEqual(steps.find(s => s.tool === 'armlink.exe').args.filter(n => n.endsWith('.o')),
      ['startup.o', ...expectedUnits.map(u => u+'.o')]);
    // 旧凭据在后端失效，模拟设备函数也不得执行。
    await post({ buildId:previous.buildId }, 422, '/prepare');
    const again = await post({ ...old, task:'LED每隔1秒翻转一次，OLED多功能页面切换' });
    assert.equal(again.application.display, 'multi-page');
    assert.equal(again.build.steps.length, 6);
    assert.ok(again.buildId && again.buildId !== previous.buildId);
  });

  test(spec.target + ' every layered input is checked against the generated contents before compilation', async t => {
    const { post } = await setup(t);
    const { directory, files } = await post(spec);
    const hashes = generatedHashes(files, spec.target);
    assert.deepEqual(Object.keys(hashes).sort(), [...expectedInputs].sort());
    assert.deepEqual(await snapshotSources(directory, spec.target), hashes);
    for (const name of expectedInputs) {
      await writeFile(join(directory,name), files[name] + '\n');
      const r = await compileF103(directory, hashes, { target:spec.target }, { exec:fakeCompiler() });
      assert.equal(r.code, 'SOURCE_CHANGED');
      assert.equal(r.steps.length, 0);
      await writeFile(join(directory,name), files[name]);
    }
  });

  for (const mode of ['changed','bad-tick','missing']) {
    test(spec.target + ' layered build keeps source and diagnostics but withholds invalid firmware: ' + mode, async t => {
      const { post } = await setup(t, { compiler: { exec:fakeCompiler(mode) } });
      const r = await post({ ...spec, compile:true });
      assert.equal(r.build.ok, false);
      assert.equal(r.build.verification.compiled, false);
      assert.ok(r.files['app.c'] && r.build.error && r.build.steps.length);
      assert.equal(r.buildId, undefined);
      assert.deepEqual(r.firmware, {});
      if (mode === 'bad-tick') assert.match(r.build.error,/SysTick_Handler/);
      if (mode === 'changed') assert.equal(r.build.code,'SOURCE_CHANGED');
    });
  }
}
