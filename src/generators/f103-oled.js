import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { assertBoardCanGenerate } from '../board-validation.js';
import { inferBoardSemantics } from '../board-semantics.js';

function requireFact(condition, message) {
  if (!condition) throw Object.assign(new Error(message), { code: 'F103_OLED_CONTRACT_UNSUPPORTED' });
}

function ledInterval(part) {
  const match = /^(?:让)?(?:板载)?LED每隔?([一二三四五六七八九十]|\d+(?:\.\d{1,3})?)(毫秒|秒|MS|S)(?:闪烁|翻转|切换)(?:一次)?$/.exec(part);
  if (!match) return;
  const amount = '一二三四五六七八九十'.indexOf(match[1]) + 1 || Number(match[1]);
  const ms = ['秒','S'].includes(match[2]) ? Math.round(amount * 1000) : amount;
  if (!Number.isInteger(ms) || ms < 50 || ms > 60000) {
    throw new Error('LED 翻转间隔须为 50 到 60000 的整数毫秒');
  }
  return ms;
}

export function parseBlinkInterval(request) {
  const ms = typeof request === 'string' && request.length <= 160
    ? ledInterval(request.replace(/\s/g, '').replace(/。$/, '').toUpperCase()) : undefined;
  if (ms === undefined) throw new Error('仅板载灯模式只接受闪灯需求，如“LED每隔500毫秒翻转一次”。显示或按键需求请切换至显示屏工程。');
  return ms;
}

// Deliberately narrow first hardware target. Never silently ignore wiring changes.
export function parseF103App(request, { pagesOnly = false } = {}) {
  if (typeof request !== 'string' || request.length > 160) throw new Error('Invalid F103 application request');
  const parts = request.replace(/\s/g, '').replace(/。$/, '').toUpperCase().split(/，|,|并且|并|同时|和/);
  let ledToggleMs, display;
  for (const part of parts) {
    if (!display && /^(?:OLED)?(?:多功能页面切换|多功能页面|三页切换)$/.test(part)) {
      display = 'multi-page';
      continue;
    }
    if (!pagesOnly && !display && /^(?:OLED显示)?按键计数$/.test(part)) {
      display = 'button-count';
      continue;
    }
    if (!pagesOnly && !display && /^(?:让)?OLED(?:屏幕|屏)?显示(?:开机)?运行时间$/.test(part)) {
      display = 'uptime-seconds';
      continue;
    }
    const interval = ledInterval(part);
    if (ledToggleMs !== undefined || interval === undefined) {
      if (pagesOnly) throw new Error('分层三页仅支持三页切换和可选的翻转间隔，如“LED每隔1秒翻转一次，三页切换”');
      throw new Error('无法完整解析需求，请使用 LED每隔1秒翻转一次，OLED显示运行时间');
    }
    ledToggleMs = interval;
  }
  if (pagesOnly && !display) throw new Error('请在需求中写明“三页切换”。只控制指示灯时请选择“仅板载灯（分层）”。');
  return { ledToggleMs: ledToggleMs ?? (pagesOnly ? 1000 : 500), display: display ?? 'frames' };
}

// Only the verified teaching schematic may reuse the observed deployment settings.
async function schematicSettings(board) {
  const scl = board.components.find(c=>c.designator==='U1')?.pins.find(p=>p.net==='OLED_SCL');
  const alternate = scl?.pinName === 'PB6';
  const signals = alternate ? ['42:PB6:OLED_SCL','43:PB7:OLED_SDA'] : ['45:PB8:OLED_SCL','46:PB9:OLED_SDA'];
  const expected = {
    U1: ['STM32F103C8T6', ['2:PC13-TAMPER-RTC:LED_PC13','10:PA0-WKUP:KEY_N','23:VSS_1:GND',
      '24:VDD_1:3V3',...signals]],
    J1: ['1X4P', ['1:1:GND','2:2:3V3','3:3:OLED_SCL','4:4:OLED_SDA']],
    SW1: ['Key_TH_6x6x4.5', ['1:1:KEY_N','3:3:GND']],
  };
  requireFact(board.components.length === 3 && new Set(board.components.map(c=>c.id)).size === 3 &&
    board.nets.length === 6 && new Set(board.nets.map(n=>n.name)).size === 6 && !board.deployment,
    'Expected the F103 teaching schematic with six nets and no deployment overrides');
  for (const [ref,[device,pins]] of Object.entries(expected)) {
    const c = board.components.find(v=>v.designator === ref);
    requireFact(c?.device === device && c.properties.DeviceName === device, 'Unexpected device at '+ref);
    const key = (p,net) => [p.pinNumber,p.pinName,net].join(':');
    const actual = c.pins.filter(p=>p.net).map(p=>key(p,p.net));
    const nets = board.nets.flatMap(n=>n.pins.filter(p=>p.componentId===c.id && p.designator===ref).map(p=>key(p,n.name)));
    requireFact(isDeepStrictEqual(actual.sort(),pins.sort()) && isDeepStrictEqual(nets.sort(),pins),
      ref+' wiring mismatch. Expected '+pins.join(', ')+' / received '+actual.join(', '));
    if (ref==='J1') requireFact(c.properties.Module==='OLED_MODULE' && c.properties['I2C Address']==='0x3C','Check J1 module and address');
    if (ref==='SW1') requireFact(c.properties['Active Level']==='low','Check SW1 active level');
  }
  requireFact(board.nets.reduce((sum,n)=>sum+n.pins.length,0)===12,'Unexpected extra connection');
  const {deployment} = JSON.parse(await readFile(new URL('../../profiles/boards/f103-oled-observed.json',import.meta.url),'utf8'));
  if (alternate) {
    deployment.evidence = ['2026-12-13 PB6/PB7 reference build 35ed902d: SWD confirmed one ACK at 0x3C and advancing frame count.'];
    deployment.limitations.push('Verify physical PB6/PB7 connections before flashing a new build.');
  }
  deployment.button.evidence = 'U1.10 PA0-WKUP to SW1.1, SW1.3 to GND, active low. Button tested on board.';
  deployment.evidence.push('U1/J1/SW1 schematic pin and net checks passed. Timing and protocol from observed profile.');
  return { ...deployment, oledPins: alternate ? {scl:'PB6',sda:'PB7'} : {scl:'PB8',sda:'PB9'} };
}

export async function validateF103Board(contract, needsButton = false) {
  assertBoardCanGenerate(contract);
  requireFact(contract?.schemaVersion === '0.1', 'Expected Board Contract 0.1');
  const schematic = contract.source?.format === 'jlc-eda-netlist';
  const d = schematic ? await schematicSettings(contract) : contract.deployment;
  if (needsButton) {
    const b = d?.button;
    requireFact(b?.pin === 'PA0' && b.otherTerminal === 'GND' && b.mode === 'input-pull-up' &&
      b.activeLow === true && typeof b.evidence === 'string' && b.evidence.trim(),
      'Button counting requires explicit PA0 to GND wiring evidence');
  }
  requireFact(d?.target === 'f103-oled' && d.clock === 'reset-hsi-8mhz' &&
    d.transport === 'software-i2c' && d.displayProtocol === 'ssd1306-compatible' &&
    d.width === 128 && d.height === 64 && d.address7 === 0x3c &&
    d.heartbeatPin === 'PC13' && d.heartbeatMode === 'open-drain-2mhz' &&
    Array.isArray(d.evidence) && d.evidence.length > 0,
  'Explicit verified F103/OLED deployment settings and evidence are required');
  if (!schematic) validateModuleWiring(contract);
  return schematic ? d : { ...d, oledPins:{scl:'PB8',sda:'PB9'} };
}

export async function generateF103Oled(contract, request) {
  const app = request === undefined ? null : parseF103App(request);
  const needsButton = ['button-count', 'multi-page'].includes(app?.display);
  const d = await validateF103Board(contract, needsButton);
  return renderFirmware(contract, app, needsButton, d);
}

function validateModuleWiring(contract) {
  const mcus = contract.components?.filter(c => c.role === 'mcu') ?? [];
  const displays = contract.components?.filter(c => c.role === 'display') ?? [];
  requireFact(contract.components?.length === 2 && mcus.length === 1 && displays.length === 1 &&
    mcus[0].device === 'STM32F103C8T6', 'Only one F103C8T6 board and one OLED module are supported');
  const mcu = mcus[0], oled = displays[0];
  requireFact(mcu.id !== oled.id, 'Component IDs must be unique');
  requireFact(oled.properties?.['I2C Address'] === '0x3C', 'OLED address evidence must explicitly specify 0x3C');
  const wiring = [[mcu, { PB8: 'OLED_SCL', PB9: 'OLED_SDA', '3V3': '3V3', GND: 'GND' }],
    [oled, { SCL: 'OLED_SCL', SDA: 'OLED_SDA', VCC: '3V3', GND: 'GND' }]];
  for (const [component, pins] of wiring) {
    requireFact(component.pins?.length === 4 && new Set(component.pins.map(p => p.pinName)).size === 4 &&
      component.pins.every(p => Object.hasOwn(pins, p.pinName) && pins[p.pinName] === p.net),
    `Unsupported or missing wiring for ${component.designator}`);
  }
  // Check the saved net view as well, so stale/redundant contract facts cannot disagree.
  requireFact(contract.nets?.length === 4, 'Expected four module-level nets');
  for (const name of ['OLED_SCL', 'OLED_SDA', '3V3', 'GND']) {
    const nets = contract.nets.filter(n => n.name === name);
    const expected = wiring.flatMap(([c]) => c.pins.filter(p => p.net === name)
      .map(p => `${c.id}:${p.pinNumber}:${p.pinName}`)).sort();
    requireFact(nets.length === 1 && JSON.stringify(nets[0].pins?.map(p =>
      `${p.componentId}:${p.pinNumber}:${p.pinName}`).sort()) === JSON.stringify(expected),
    `Net ${name} disagrees with component pins`);
  }
  const diagnostics = [];
  const inferred = inferBoardSemantics({ components: contract.components, nets: contract.nets, diagnostics });
  requireFact(isDeepStrictEqual(contract.semantics, inferred.semantics),
    'Saved semantic constraints disagree with wiring; rebuild the contract');
}

async function renderFirmware(contract, app, needsButton, d) {
  const alternate = d.oledPins.scl === 'PB6';
  const sclBit = alternate ? 6 : 8;
  const base = new URL('../../firmware/f103-oled-smoke/', import.meta.url);
  const files = {};
  for (const name of ['main.c', 'startup.s', 'memory.sct', 'build.ps1']) {
    files[name] = (await readFile(new URL(name, base), 'utf8')).replace(/\r\n/g, '\n');
  }
  // Freeze the reviewed baseline: template changes require explicit generator review.
  const sourceHash = createHash('sha256').update(files['main.c']).digest('hex');
  requireFact(sourceHash === TEMPLATE_SHA256, 'OLED baseline changed; review the template before generating');
  files['main.c'] = files['main.c']
    .replace('No HAL, no Agent-generated board contract.', 'Generated from a validated Board Contract; no HAL.')
    .replace('#define SCL (1u << 8)', '#include "pin2code_board.h"\n#define SCL PIN2CODE_SCL')
    .replace('#define SDA (1u << 9)', '#define SDA PIN2CODE_SDA')
    .replaceAll('(IDR>>8)&3', '(IDR>>PIN2CODE_SCL_BIT)&3')
    .replace('(oled_diag.address!=0x3C && oled_diag.address!=0x3D)', '(oled_diag.address!=PIN2CODE_OLED_ADDRESS)');
  if (alternate) {
    // PB6/7 occupy the top two nibbles of GPIOB_CRL. Preserve PB0..5.
    files['main.c'] = files['main.c']
      .replace('PB8=SCL, PB9=SDA','PB6=SCL, PB7=SDA')
      .replace('PB8/PB9 use CRH fields 0/1','PB6/PB7 use CRL fields 6/7')
      .replace('R(0x40010C04u)=(R(0x40010C04u)&0xFFFFFF00u)|0x66u;',
        'R(0x40010C00u)=(R(0x40010C00u)&0x00FFFFFFu)|0x66000000u;');
    requireFact(files['main.c'].includes('0x66000000u') && !files['main.c'].includes('0x40010C04u'),
      'Unexpected GPIOB initialization');
  }
  files['pin2code_board.h'] = '#ifndef PIN2CODE_BOARD_H\n#define PIN2CODE_BOARD_H\n' +
    `#define PIN2CODE_SCL_BIT ${sclBit}u\n` +
    `#define PIN2CODE_SCL (1u << ${sclBit})\n#define PIN2CODE_SDA (1u << ${sclBit+1})\n` +
    `#define PIN2CODE_OLED_ADDRESS ${d.address7}u\n#endif\n`;
  if (app) {
    const vector = '                WHILE vector_index < 74\n                DCD Default_Handler';
    requireFact(files['startup.s'].includes(vector), 'Unexpected vector table');
    // Two initial entries precede the loop. SysTick occupies exception slot 15.
    files['startup.s'] = files['startup.s'].replace(vector, [
      '                IMPORT SysTick_Handler',
      '                WHILE vector_index < 74',
      '                IF vector_index = 13',
      '                DCD SysTick_Handler',
      '                ELSE',
      '                DCD Default_Handler',
      '                ENDIF',
    ].join('\n'));
    files['pin2code_board.h'] = files['pin2code_board.h'].replace('#endif',
      '#define PIN2CODE_LED_MS ' + app.ledToggleMs + 'u\n' +
      (needsButton ? '#define PIN2CODE_BUTTON 1\n' : '') +
      (app.display === 'multi-page' ? '#define PIN2CODE_PAGES 1\n' : '') +
      (app.display === 'uptime-seconds' ? '#define PIN2CODE_UPTIME 1\n' : '') + '#endif');
  }
  files['board-contract.json'] = JSON.stringify(contract, null, 2) + '\n';
  const report = { schemaVersion: '0.1', target: 'f103-oled',
    template: app ? 'f103-oled-timed' : 'validated-f103-oled-smoke', templateSha256: sourceHash,
    application: app,
    contractSha256: createHash('sha256').update(files['board-contract.json']).digest('hex'),
    configuration: d, source: contract.source, files: Object.keys(files),
    verification: { compiled: false, flashed: false, hardwareTested: false },
    limitations: ['Fixed OLED timer, button, status and PC13 blink modes only',
      'Software I2C; not F103 HAL support', 'SSD1306 command compatibility does not identify controller silicon',
      'Historical template validation does not validate a newly generated binary'] };
  files['pin2code_generation.json'] = JSON.stringify(report, null, 2) + '\n';
  return { files, report };
}

const TEMPLATE_SHA256 = '1712e5d9eac16dadd34b4f8353ddb5d4ff95bbe683e5708a67620bc36cf31ec5';
