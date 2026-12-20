import { buildBoardContract } from '../../src/board-contract.js';
import { validateF103Board } from '../../src/generators/f103-oled.js';

// 只复用已核对的两版教学接线和同一套部署条件，不从描述文字猜测引脚。
export async function oledHeader(netlist) {
  const d = await validateF103Board(buildBoardContract(netlist), true);
  const { scl, sda } = d.oledPins;
  if (!['PB6/PB7','PB8/PB9'].includes(scl + '/' + sda)) throw Error('不支持的显示屏接线');
  return [
    '/* F103 teaching schematic: ' + scl + ' / ' + sda + ' */',
    '#define OLED_SCL_BIT ' + scl.slice(2) + 'u',
    '#define OLED_SDA_BIT ' + sda.slice(2) + 'u',
    '#define OLED_ADDRESS7 0x' + d.address7.toString(16) + 'u',
    '#define KEY_PA_BIT ' + d.button.pin.slice(2) + 'u',
    '#define KEY_ACTIVE_LOW ' + Number(d.button.activeLow) + 'u',
    '',
  ].join('\n');
}
