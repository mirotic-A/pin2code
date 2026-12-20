import { buildBoardContract } from '../../src/board-contract.js';
import { boardProfile } from '../../src/board-profile.js';
import { validateF103Board } from '../../src/generators/f103-oled.js';
import { onboardLedConfig } from '../f103-blink/board-config.js';

// 只复用已核对的两版教学接线和同一套部署条件，不从描述文字猜测引脚。
export async function oledHeader(netlist, profile = boardProfile('bluepill')) {
  return (await oledBoardConfig(buildBoardContract(netlist), profile)).header;
}

// 工作台传入已经读取的同一份契约，板型必须显式选择。
export async function oledBoardConfig(board, profile) {
  if (board.source?.format !== 'jlc-eda-netlist') {
    throw new Error('分层三页需要教学网表，请选择示例网表或对应的本地教学工程');
  }
  const d = await validateF103Board(board, true);
  const { initializer, configuration: led } = onboardLedConfig(board, d, profile);
  const { scl, sda } = d.oledPins;
  if (!['PB6/PB7','PB8/PB9'].includes(scl + '/' + sda)) throw Error('不支持的显示屏接线');
  const header = [
    '/* F103 teaching schematic: ' + scl + ' / ' + sda + ' */',
    '#define OLED_SCL_BIT ' + scl.slice(2) + 'u',
    '#define OLED_SDA_BIT ' + sda.slice(2) + 'u',
    '#define OLED_ADDRESS7 0x' + d.address7.toString(16) + 'u',
    '#define KEY_PA_BIT ' + d.button.pin.slice(2) + 'u',
    '#define KEY_ACTIVE_LOW ' + Number(d.button.activeLow) + 'u',
    '#define ONBOARD_LED_CONFIG ' + initializer,
    '',
  ].join('\n');
  return { header, configuration: { ...d, ...led, target: 'f103-oled-layered' } };
}
