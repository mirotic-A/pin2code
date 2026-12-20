import { blinkBoardConfig } from '../../firmware/f103-blink/board-config.js';
import { parseBlinkInterval } from './f103-oled.js';
import { renderLayered } from './f103-layered.js';

export async function generateF103Blink(contract, request, profile) {
  const board = await blinkBoardConfig(contract, profile);
  const application = { ledToggleMs: parseBlinkInterval(request), display: null };
  return renderLayered('f103-blink', contract, board, application,
    ['仅驱动 PC13 板载灯，不操作显示屏或按键。仅供生成、编译和下载。']);
}
