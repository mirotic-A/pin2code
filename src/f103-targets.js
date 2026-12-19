// 生成、校验和编译共用项目内的固定清单。请求只能选择目标。
export const blinkTemplates = Object.freeze({
  'f103-blink': ['main.c', 'board.c', 'app.c', 'app.h', 'board.h', 'startup.s'],
  drivers: ['led.c', 'led.h', 'led_runtime.h', 'timer.c', 'timer.h', 'timer_runtime.h'],
  'f103-smoke': ['memory.sct'],
});

const targets = new Map([
  ['f103-oled', ['main.c', 'startup.s', 'memory.sct', 'pin2code_board.h', 'board-contract.json']],
  ['f103-blink', [...Object.values(blinkTemplates).flat(), 'blink_board.h', 'board-contract.json']],
]);

export function targetInputs(target) {
  if (!targets.has(target)) throw new Error('未知的 F103 工程类型');
  return targets.get(target).slice();
}
