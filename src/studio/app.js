import { setupComparison } from './compare.js';
const $ = selector => document.querySelector(selector);
const project = $('#project');
const reserved = $('#reserved');
const profile = $('#profile');
const target = $('#target');
const blink = () => target.value === 'f103-blink';
const layered = () => target.value !== 'f103-oled';
const pages = () => target.value === 'f103-oled-layered';
const defaultSource = project.options[0].text;
for (const [pin,label] of [['PB6','PB6/PB7'],['PB8','PB8/PB9']]) {
  const item = new Option('示例网表 · '+label,'example:'+pin);
  item.dataset.example = pin;
  project.add(item);
}
let pending;
let projectHint = '正在查找本地原理图…';
const task = $('#task'), mode = $('#mode'), content = $('#content'), state = $('#state');
const labels = { 'multi-page':'三页切换', 'uptime-seconds':'运行计时', 'button-count':'按键计数', frames:'LED 闪烁' };
const examples = [task.value, 'LED每隔1秒翻转一次，OLED显示运行时间', 'LED每隔1秒翻转一次，按键计数', 'LED每250毫秒翻转一次'];
const drafts = new Map([
  ['f103-oled', task.value],
  ['f103-blink', 'LED每隔500毫秒翻转一次'],
  ['f103-oled-layered', 'LED每隔1秒翻转一次，三页切换'],
]);
let activeTarget = target.value, displayMode = mode.value;
const wires = [['3V3','VCC','#ff9379'],['GND','GND','#c1ccd5'],['PB8','SCL','#59dcb3'],['PB9','SDA','#70c6ff'],['PA0','KEY','#f3bc66']];
$('#wires').innerHTML = wires.map(([from,to,color],i) => {
  const y = 58 + i*32;
  return '<g fill="'+color+'" transform="translate(0 '+y+')"><text id="pin-'+to+'" x="164" y="5">'+from+
    '</text><path stroke="'+color+'" stroke-width="2" d="M198 0H312"/><circle cx="198" r="3"/><circle cx="312" r="3"/><text x="320" y="5">'+to+'</text></g>';
}).join('')+'<path d="M252 90V215H312" stroke="#c1ccd5" fill="none" stroke-width="2"/><circle cx="252" cy="90" r="3"/><text x="320" y="220">GND</text>';
let result, error, busy = false, tab = 'result';
function showPins(pins) {
  const onlyLed = blink();
  for (const id of ['#displayDiagram','#displayLegend','#wires']) $(id).toggleAttribute('hidden',onlyLed);
  for (const id of ['#blinkDiagram','#blinkLegend']) $(id).toggleAttribute('hidden',!onlyLed);
  if (onlyLed) {
    $('.diagram svg').setAttribute('aria-label','仅使用 PC13 板载灯，低电平点亮，初始熄灭');
    $('.diagram small').textContent = result ? '固件配置 · 非实时' : '目标示意 · 非实时';
    return;
  }
  const unspecified = project.value || layered();
  const scl = pins?.scl ?? (unspecified ? '?' : 'PB8');
  const sda = pins?.sda ?? (unspecified ? '?' : 'PB9');
  $('#pin-SCL').textContent = scl;
  $('#pin-SDA').textContent = sda;
  $('.diagram svg').setAttribute('aria-label',scl+' 接 SCL，'+sda+' 接 SDA，3.3V 接 VCC，GND 共地，PA0 接对地按键，PC13 板载灯');
  $('.diagram small').textContent = pins ? '固件接线 · 非实时' : unspecified ? '等待核对接线' : '接线示意 · 非实时';
}
const urls = [];
function add(tag, text, cls = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = cls;
  content.append(node);
  return node;
}
function download(name, data) {
  const link = add('a', '下载 ' + name);
  link.download = name;
  link.href = URL.createObjectURL(new Blob([data], {type:'application/octet-stream'}));
  urls.push(link.href);
}
function renderConflict({conflict, compile}) {
  add('strong',conflict.reserved+' 冲突 · '+conflict.signal,'error');
  add('p','当前接线已占用预留引脚，生成已暂停。请选择处理方式，或直接修改上方设置。');
  if (conflict.notice) add('p',conflict.notice);
  const confirm = document.createElement('button');
  confirm.textContent = compile ? '确认方案并编译' : '确认方案并生成';
  confirm.disabled = true;
  for (const choice of conflict.choices) {
    const row = add('label','','resolution');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'gpioChoice';
    const note = document.createElement('small');
    note.textContent = choice.impact;
    row.append(input,choice.title+(choice.id===conflict.recommended ? ' · AI 建议' : ''),note);
    input.onchange = () => {
      confirm.disabled = false;
      confirm.onclick = () => {
        if (busy || pending?.conflict !== conflict) return;
        if (choice.example) project.value = 'example:'+choice.example;
        reserved.value = choice.reserved;
        submit(compile,choice.expected);
      };
    };
  }
  content.append(confirm);
}
function render() {
  urls.splice(0).forEach(url => URL.revokeObjectURL(url));
  content.replaceChildren();
  document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('selected', b.dataset.tab === tab));
  if (busy) return add('div', project.value ? '正在读取原理图并处理需求，请稍候…' : '正在处理本次需求，请稍候…', 'empty');
  if (error) return add('div', error, 'error');
  if (pending) return renderConflict(pending);
  if (!result) return add('div', '输入需求并生成代码后，可在这里查看工程文件和编译结果。', 'empty');
  const { files, directory, application, build, firmware } = result;
  if (tab === 'source') {
    const picker = add('select','');
    picker.setAttribute('aria-label','选择源文件');
    for (const name of Object.keys(files)) picker.add(new Option(name,name));
    if (files['app.c']) picker.value = 'app.c';
    const code = add('pre',files[picker.value]);
    const link = add('a','下载当前文件');
    function update() {
      if (link.download) URL.revokeObjectURL(link.href);
      code.textContent = files[picker.value];
      link.download = picker.value;
      link.href = URL.createObjectURL(new Blob([code.textContent]));
      urls.push(link.href);
    }
    picker.onchange = update;
    update();
  } else if (tab === 'log') {
    if (!build) return add('p','仅生成了代码，尚未运行编译器。');
    add('pre', build.steps.map(s => [s.tool + '  ·  exit ' + s.exitCode, s.stdout, s.stderr].join('\n')).join('\n') + (build.error || ''));
    download('compile-report.json', JSON.stringify(build,null,2));
  } else {
    const onlyLed = result.target === 'f103-blink';
    const label = onlyLed ? '仅板载灯（分层） · PC13' : pages() ? '三页应用（分层）' : labels[application.display];
    add('strong',label+'  ·  LED 每 '+application.ledToggleMs+' ms 翻转');
    if (onlyLed) add('p','应用从 app.c 开始。主循环轮询计时器，驱动保存亮灭状态。');
    if (pages()) {
      add('p','单击切换计时、计数和通信状态。双击暂停或继续、加一或切换统计项。长按 2 秒清零当前页。');
      add('p','应用从 app.c 开始。板载灯独立计时，暂停秒表时仍会翻转。');
    }
    if (result.project) {
      if (!layered()) add('p', result.oledPins.scl === 'PB6'
        ? '已适配改版 · SCL 从 PB8 改为 PB6，SDA 从 PB9 改为 PB7。烧录前请核对实物接线。'
        : '原版接线 · SCL 接 PB8，SDA 接 PB9');
      const {source, stats} = result;
      add('p',result.project+' / '+source.schematicName+' / '+source.pageName+' · 接线核对通过 · '+
        stats.componentCount+' 个元件 · '+stats.netCount+' 条网络 · '+stats.connectedPinCount+' 个已连接引脚','good');
    } else if (onlyLed) {
      add('p','接线来源 · '+(result.example === 'PB6' ? 'PB6/PB7' : 'PB8/PB9')+' 教学网表。仅使用板载灯。');
    } else if (pages()) add('p','接线来源 · 内置教学网表。');
    else add('p',result.example ? '接线来源 · 内置示例网表，未修改 EDA 工程。烧录前请核对实物。' : '接线来源 · 实测接线契约');
    if (pages()) add('p','显示屏时钟线 '+result.oledPins.scl+'，数据线 '+result.oledPins.sda+' · PA0 按键 · PC13 板载灯');
    if (result.board && !result.warnings.length) add('p','开发板配置 · '+result.board+' · 当前契约没有待解释的警告。');
    for (const w of result.warnings) add('p',w.explanation ?? w.message);
    if (result.reserved) add('p',result.reserved+' 已预留 · 与当前教学板接线无冲突','good');
    if (result.plan) add('p',(result.plan.model || 'DeepSeek')+' · '+result.plan.summary);
    add('p',directory,'mono');
    if (build?.ok) {
      const bin = build.artifacts['firmware.bin'];
      add('p',bin.bytes+' 字节  ·  SHA256 '+bin.sha256,'mono');
      for (const [name,data] of Object.entries(firmware)) download(name,Uint8Array.from(atob(data), c => c.charCodeAt(0)));
    } else if (build) add('p',build.error+'，请查看编译日志。','error');
    else add('p','已生成工程。可在源代码页查看文件，或选择生成并编译来构建新工程。');
  }
}
function sourceHint() {
  let hint = project.selectedOptions[0]?.dataset.example ? '使用内置教学网表，不改动本地工程。'
    : project.value ? '每次生成都重新读取已保存的工程。接线检查通过后才解析需求。' : projectHint;
  if (layered() && !project.value) hint = '请选择教学网表或对应的本地工程。';
  if (layered() && !profile.value) hint = '请先在上方选择 STM32F103 Blue Pill 开发板配置。' + hint;
  $('#projectInfo').textContent = hint;
}
function updateControls() {
  document.querySelectorAll('.editor button,.editor select,textarea,#profile').forEach(c => c.disabled = busy);
  mode.disabled = busy || layered();
  $('#detect').disabled = busy || layered();
  $('#prepare').disabled = busy || layered() || !result?.buildId;
}
function reset() {
  result = error = pending = null;
  showPins();
  project.options[0].text = layered() ? '请选择教学网表或工程' : defaultSource;
  $('#presets').hidden = $('#deviceActions').hidden = layered();
  $('#deviceTitle').textContent = pages() ? '分层三页 · F103' : blink() ? '分层闪灯 · F103' : 'ST-Link · F103 64 KiB';
  $('#device').textContent = layered() ? '仅生成、编译和下载。此工程不提供设备操作。' : '编译通过后可备份。写入需要单独确认。';
  sourceHint();
  updateControls();
  tab = 'result';
  state.textContent = '等待生成';
  state.className = '';
  $('#hint').textContent = pages() ? '本地解析。输入“三页切换”默认每秒翻转一次板载灯。可指定 50～60000 整数毫秒，秒表周期不变。'
    : blink() ? '本地解析。翻转间隔为 50～60000 整数毫秒。亮灭一轮需要两个间隔。'
    : mode.value === 'ai' ? '多方案冲突时向 DeepSeek 请求建议，检查通过后发送需求原文。分别计费，请勿输入敏感信息。' : '本地解析，不联网。选择示例后可修改 LED 翻转间隔。';
  document.querySelectorAll('#presets button').forEach((b,i) => b.classList.toggle('selected',task.value === examples[i]));
  $('#screen').textContent = pages() ? 'SEC' : /按键计数/.test(task.value) ? 'KEY' : /显示运行|页面|三页/.test(task.value) ? 'SEC' : 'OLED OK';
  render();
}
async function submit(compile, expected = '') {
  if (busy) return;
  reset();
  if (!task.value.trim()) { error='请输入需求'; render(); return; }
  busy = true;
  updateControls();
  state.textContent = compile ? '正在构建' : '正在生成';
  render();
  try {
    const example = project.selectedOptions[0]?.dataset.example || '';
    const response = await fetch('/build', { method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({ target:target.value, task:task.value, ai:!layered() && mode.value==='ai', compile, project:example ? '' : project.value,
        example, reserved:reserved.value, expected, profile:profile.value }) });
    const data = await response.json();
    if (data.conflict) {
      pending = { conflict:data.conflict, compile };
      state.textContent = '等待选择 · 尚未生成';
      showPins(data.conflict.oledPins);
      content.scrollIntoView({block:'nearest'});
      return;
    }
    if (!response.ok) throw new Error(data.error || '请求未完成');
    result = data;
    showPins(data.oledPins);
    if (!blink()) $('#screen').textContent = ({frames:'OLED OK','button-count':'KEY'})[data.application.display] || 'SEC';
    state.textContent = !compile ? '已生成 · 未编译' : data.build.ok ? '编译通过 · 未烧录' : '编译失败';
    state.className = data.build?.ok === false ? 'error' : 'good';
  } catch(e) {
    error = e.message;
    state.textContent = '生成失败';
    state.className = 'error';
  } finally {
    busy=false;
    updateControls();
    render();
  }
}
document.querySelectorAll('#presets button').forEach((b,i) => b.onclick = () => { task.value=examples[i]; reset(); });
document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab=b.dataset.tab; render(); });
reserved.onchange = project.onchange = mode.onchange = task.oninput = reset;
target.onchange = () => {
  drafts.set(activeTarget, task.value);
  if (activeTarget === 'f103-oled') displayMode = mode.value;
  activeTarget = target.value;
  task.value = drafts.get(activeTarget);
  mode.value = layered() ? 'local' : displayMode;
  reset();
};
profile.onchange = () => {
  reset();
  $('#comparisonResult').replaceChildren();
};
$('#generate').onclick = () => submit(false);
$('#compile').onclick = () => submit(true);
async function hardware(route) {
  if (busy || layered()) return;
  busy = true;
  updateControls();
  const info = $('#device');
  info.textContent = route === '/detect' ? '正在检测…' : '正在读取两份 Flash 备份，请保持连接…';
  async function post(path,body) {
    const response = await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const data = await response.json();
    if (!response.ok) throw Error(data.error || '设备操作失败');
    return data;
  }
  let writing = false;
  try {
    const d = await post(route,route === '/detect' ? {} : {buildId:result.buildId});
    info.textContent = 'UID '+d.uid+' · '+d.voltage.toFixed(2)+' V';
    if (route === '/detect') return;
    info.textContent += ' · 备份 '+d.dir;
    if (d.same) { info.textContent += ' · 固件已一致，跳过写入'; return; }
    const bin = result.build.artifacts['firmware.bin'];
    const pins = 'OLED · SCL 接 '+result.oledPins.scl+'，SDA 接 '+result.oledPins.sda;
    if (!d.token || !confirm(info.textContent+'\n'+pins+'\n将覆盖当前程序并复位。请确认接线与目标板匹配。\n'+bin.bytes+' 字节 · SHA256 '+bin.sha256+'\n两分钟内确认写入？')) {
      info.textContent += ' · 已取消';
      return;
    }
    writing = true;
    state.textContent = '写入校验中，请勿断电';
    await post('/flash',{token:d.token});
    state.textContent = '已写入并校验';
  } catch(e) {
    if (writing) state.textContent = '写入状态未确认，目标可能已暂停';
    info.textContent += ' · '+e.message;
  } finally {
    busy = false;
    updateControls();
  }
}
$('#detect').onclick = () => hardware('/detect');
$('#prepare').onclick = () => hardware('/prepare');
reset();
const listProjects = setupComparison(()=>busy);
try {
  const response = await fetch('/projects',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
  if (!response.ok) throw Error();
  const names = await response.json();
  listProjects(names);
  for (const name of names) project.add(new Option(name+'.eprj3',name));
  projectHint = names.length ? '可选择本地 EDA 工程，当前使用实测接线。' : '未找到工程，请检查 PIN2CODE_EDA_ROOT 后重启服务。';
} catch {
  projectHint = '工程列表读取失败，请检查目录权限并刷新页面。';
}
sourceHint();
