// 生成、校验和编译共用项目内的固定清单。请求只能选择目标。
export const blinkTemplates = Object.freeze({
  'f103-blink': ['main.c', 'board.c', 'app.c', 'app.h', 'board.h', 'startup.s'],
  drivers: ['led.c', 'led.h', 'led_runtime.h', 'timer.c', 'timer.h', 'timer_runtime.h'],
  'f103-smoke': ['memory.sct'],
});

// 保持源文件顺序与独立构建脚本一致，链接后可逐字节对照固件。
const pageTemplates = {
  'f103-oled-layered': ['main.c', 'board.c', 'app.c', 'app.h', 'board.h', 'runtime.h'],
  drivers: ['oled.c', 'soft_i2c.c', 'timer.c', 'key.c', 'led.c',
    'oled.h', 'oled_runtime.h', 'soft_i2c.h', 'timer.h', 'timer_runtime.h',
    'key.h', 'key_input.h', 'led.h', 'led_runtime.h'],
  'f103-blink': ['startup.s'],
  'f103-smoke': ['memory.sct'],
};

const layered = new Map([
  ['f103-blink', { templates: blinkTemplates, headerName: 'blink_board.h', label: 'F103 分层闪灯' }],
  ['f103-oled-layered', { templates: pageTemplates, headerName: 'oled_board.h', label: 'F103 分层三页' }],
]);

// 生成器与编译器共用同一份清单，调用者不能改变文件名或链接顺序。
for (const spec of layered.values()) {
  for (const names of Object.values(spec.templates)) Object.freeze(names);
  Object.freeze(spec.templates);
  Object.freeze(spec);
}

export function layeredTarget(target) {
  return layered.get(target);
}

export function targetInputs(target) {
  if (target === 'f103-oled') return ['main.c', 'startup.s', 'memory.sct', 'pin2code_board.h', 'board-contract.json'];
  const spec = layeredTarget(target);
  if (!spec) throw new Error('未知的 F103 工程类型');
  return [...Object.values(spec.templates).flat(), spec.headerName, 'board-contract.json'];
}
