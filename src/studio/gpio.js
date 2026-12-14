// These are exclusive reservations for the F103 teaching board, including wired inputs.
export const reservable = ['PB6','PB7','PB8','PB9','PA0','PC13'];
export const examples = new Map([
  ['PB6','f103-oled-pb67-netlist.json'],
  ['PB8','f103-oled-netlist.json'],
]);

export function checkReservation({oledPins, button, heartbeatPin}, reserved) {
  const owners = new Map([
    [oledPins.scl,'OLED_SCL'], [oledPins.sda,'OLED_SDA'],
    [button.pin,'KEY_N'], [heartbeatPin,'LED_PC13'],
  ]);
  const signal = owners.get(reserved);
  if (!signal) return null;
  const choices = [{
    id:'release', title:'取消 '+reserved+' 预留，保留当前接线',
    impact:'请先确认其他外设不再使用 '+reserved+'。固件继续使用原接线。',
    reserved:'', expected:oledPins.scl,
  }];
  if (signal === 'OLED_SCL' || signal === 'OLED_SDA') {
    const [scl,sda] = oledPins.scl === 'PB6' ? ['PB8','PB9'] : ['PB6','PB7'];
    choices.push({
      id:'switch', title:'保留 '+reserved+' 预留，改用 '+scl+'/'+sda+' 示例网表',
      impact:'生成依据切换为内置示例，原工程保持不变。烧录前断电核对 SCL → '+scl+'、SDA → '+sda+'，并同步实际原理图。',
      reserved, expected:scl, example:scl,
    });
  }
  return {reserved,signal,oledPins,choices};
}

// The model can rank valid actions only. It cannot supply wiring, paths or source.
export async function recommendResolution(conflict, provider) {
  if (conflict.choices.length < 2) return;
  try {
    const response = await provider().complete([
      {role:'system',content:'选择 STM32 GPIO 冲突处理方案。优先保留用户的预留需求。仅输出 JSON {"choice":"switch"} 或 {"choice":"release"}。switch 切换已验证的另一组 OLED 接线并要求核对实物，release 取消预留并保持接线。'},
      {role:'user',content:'OLED 与一个独占预留引脚冲突。请建议一项方案，最终由用户决定。'},
    ]);
    const message = response.message;
    if (!message.tool_calls?.length && typeof message.content === 'string' && message.content.length < 128) {
      const plan = JSON.parse(message.content);
      if (Object.keys(plan).length === 1 && conflict.choices.some(c=>c.id===plan.choice)) {
        conflict.recommended = plan.choice;
        return;
      }
    }
  } catch { /* The local options remain available if the provider fails. */ }
  conflict.notice = 'AI 建议不可用，请从本地校验过的选项中选择。';
}
