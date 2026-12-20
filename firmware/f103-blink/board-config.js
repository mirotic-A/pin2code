import { readFile } from 'node:fs/promises';
import { buildBoardContract } from '../../src/board-contract.js';
import { validateF103Board } from '../../src/generators/f103-oled.js';

// 仅接受已有的教学原理图，板型补充有效电平，部署记录提供输出模式和时钟。
export async function blinkHeader(netlist, profile) {
  return (await blinkBoardConfig(buildBoardContract(netlist), profile)).header;
}

export async function blinkBoardConfig(board, profile) {
  if (board.source?.format !== 'jlc-eda-netlist') {
    throw new Error('分层闪灯需要教学网表，请选择示例网表或对应的本地教学工程');
  }
  const deployment = await validateF103Board(board);
  const { initializer, configuration } = onboardLedConfig(board, deployment, profile);
  const header = [
    '/* Generated for the checked F103 blink example. */',
    '#define BLINK_CLOCK_HZ 8000000u',
    '#define BLINK_LED_CONFIG ' + initializer,
    '',
  ].join('\n');
  return { header, configuration };
}

// 两个分层示例共用同一组板载灯约束。调用者先校验各自所需的教学网表。
export function onboardLedConfig(board, deployment, profile) {
  const mcu = board.components.find(c => c.designator === 'U1');
  const pin = deployment.heartbeatPin;
  const resources = profile?.resources?.filter(r => r.pin === pin || r.name === 'LED_PC13');
  const led = resources?.[0];
  if (profile?.mcu !== mcu?.device || resources?.length !== 1 ||
      led.type !== 'LED' || led.onboard !== true || led.name !== 'LED_PC13' ||
      led.pin !== pin || pin !== 'PC13' || led.activeLow !== true ||
      deployment.heartbeatMode !== 'open-drain-2mhz' || deployment.clock !== 'reset-hsi-8mhz') {
    throw new Error('板载指示灯的引脚、有效电平、输出模式或时钟与已验证配置不一致');
  }
  const initializer = `{ '${pin[1]}', ${Number(pin.slice(2))}u, LED_OPEN_DRAIN, LED_ACTIVE_LOW, LED_OFF }`;
  return { initializer, configuration: {
    clock: deployment.clock, heartbeatPin: pin, heartbeatMode: deployment.heartbeatMode,
    activeLow: led.activeLow, initial: 'off',
  } };
}

export async function exampleHeader() {
  const load = path => readFile(new URL(path, import.meta.url), 'utf8');
  return blinkHeader(await load('../../fixtures/board-contract/f103-oled-pb67-netlist.json'),
    JSON.parse(await load('../../profiles/boards/stm32f103-bluepill.json')));
}
