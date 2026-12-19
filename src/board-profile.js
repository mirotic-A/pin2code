import { readFileSync } from 'node:fs';

const profiles = new Map([
  ['bluepill', JSON.parse(readFileSync(new URL('../profiles/boards/stm32f103-bluepill.json', import.meta.url),'utf8'))],
]);

export function validProfile(id) {
  return id === undefined || id === '' || profiles.has(id);
}

export function boardProfile(id) {
  return structuredClone(profiles.get(id));
}

// Preserve original netlist diagnostics. A profile can explain a warning, never authorize wiring.
export function describeBoard(contract, profileId, deployment) {
  const profile = profiles.get(profileId);
  const mcus = contract.components.filter(c => c.role === 'mcu');
  const mcu = mcus.length === 1 ? mcus[0] : null;
  const matched = Boolean(profile && mcu && mcu.device === profile.mcu);
  const leds = matched ? profile.resources.filter(r =>
    r.type === 'LED' && r.onboard === true && r.pin === deployment.heartbeatPin &&
    typeof r.activeLow === 'boolean') : [];
  const warnings = contract.diagnostics.filter(d => d.severity === 'warning').map(w => {
    if (w.code !== 'SINGLE_PIN_NET') return w;
    const pins = contract.nets.find(n => n.name === w.net)?.pins;
    const pin = pins?.length === 1 ? pins[0] : null;
    const led = leds.find(r => r.name === w.net && pin?.componentId === mcu.id &&
      pin.pinName.split(/[-_/]/)[0] === r.pin);
    const explanation = led
      ? profile.board+' 配置 · '+w.net+' 对应 '+led.pin+' 板载 LED，'+(led.activeLow?'低':'高')+'电平点亮。网表仅记录 MCU 端，请核对实物。'
      : '警告 · '+w.net+' 只有一个连接端点，请检查接线。';
    return {...w, explanation, ...(led ? {resource:led} : {})};
  });
  return {board:profile?.board ?? null, matched, warnings};
}
