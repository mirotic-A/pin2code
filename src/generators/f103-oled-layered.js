import { oledBoardConfig } from '../../firmware/f103-oled-layered/board-config.js';
import { parseF103App } from './f103-oled.js';
import { renderLayered } from './f103-layered.js';

export async function generateF103OledLayered(contract, request, profile) {
  const board = await oledBoardConfig(contract, profile);
  const application = parseF103App(request, { pagesOnly: true });
  return renderLayered('f103-oled-layered', contract, board, application, [
    '固定为计时、计数和通信状态三页。翻转间隔只影响板载灯。',
    '使用 SSD1306 兼容命令，未确认具体控制器。仅供生成、编译和下载，未实板验证。',
  ]);
}
