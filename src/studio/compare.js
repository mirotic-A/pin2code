const $ = id => document.getElementById(id);
const panel = $('comparisonResult');
function node(parent,tag,text,cls='') {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  parent.append(el);
  return el;
}

function render(data) {
  panel.replaceChildren();
  const {before,after,changes} = data;
  const signals = ['OLED_SCL','OLED_SDA','KEY_N','LED_PC13'];
  const changed = signals.filter(k=>before.pins[k].number!==after.pins[k].number);
  const overview = node(panel,'section','','overview');
  node(overview,'h2',changed.length+' 条信号改接 · '+changes.length+' 行源码变化');
  const grid = node(overview,'div','','signals');
  for (const key of signals) {
    const a=before.pins[key], b=after.pins[key];
    const moved=changed.includes(key);
    const card=node(grid,'div','',moved?'moved':'');
    node(card,'small',key);
    node(card,'strong',moved ? a.name+' → '+b.name : a.name.split('-')[0]);
    node(card,'small',moved ? 'U1.'+a.number+' → U1.'+b.number : 'U1.'+a.number+' · 保持不变');
  }
  const builds=node(panel,'div','','grid');
  for (const [label,item] of [['改版前',before],['改版后',after]]) {
    const box=node(builds,'section','','buildCard');
    node(box,'small',label);
    node(box,'h2',item.source);
    if (item.bin) {
      node(box,'strong','编译通过 · '+item.bin.bytes+' 字节','good');
      node(box,'p',item.reference ? '与 '+item.reference+' 实板验证固件完全一致' : '未匹配到实板验证记录');
      node(box,'code','SHA-256  '+item.bin.sha256);
    } else node(box,'p',data.compile ? '编译失败 · '+item.error : '源码已生成 · 尚未编译',data.compile?'error':'');
    for (const w of item.warnings) node(box,'p',w.explanation ?? w.message);
    const details=node(box,'details','');
    node(details,'summary','工程目录');
    node(details,'code',item.directory);
  }
  const diff=node(panel,'section','','diff');
  node(diff,'h2','生成代码差异');
  if (!changes.length) node(diff,'p','两侧生成的固件源码一致。');
  let current;
  for (const change of changes) {
    if (current!==change.file) node(diff,'h3',current=change.file);
    for (const side of ['before','after']) {
      const row=node(diff,'div','',side);
      node(row,'span',change.line+(side==='before'?'  −':'  +'));
      node(row,'code',change[side]);
    }
  }
  const download=node(diff,'a','下载对比报告');
  download.href='data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(data,null,2));
  download.download='pin2code-comparison.json';
}

export function setupComparison(builderBusy) {
  let running=false;
  const controls=document.querySelectorAll('#comparison select,#comparison button,#builderTab,#profile');
  async function compare(compile) {
    if (running || builderBusy()) return;
    running=true;
    controls.forEach(el=>el.disabled=true);
    panel.replaceChildren();
    node(panel,'p',compile?'正在读取两侧接线并分别编译…':'正在核对接线并生成源码…','empty');
    try {
      const response=await fetch('/compare',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({before:$('before').value,after:$('after').value,compile,profile:$('profile').value})});
      const data=await response.json();
      if (!response.ok) throw Error(data.error || '对比失败');
      render(data);
    } catch(e) {
      panel.replaceChildren();
      node(panel,'p',e.message,'empty error');
    } finally {
      running=false;
      controls.forEach(el=>el.disabled=false);
    }
  }
  function switchView(show) {
    if (running || builderBusy()) return;
    $('comparison').hidden=!show;
    $('builder').hidden=show;
    $('builderTab').setAttribute('aria-pressed',String(!show));
    $('compareTab').setAttribute('aria-pressed',String(show));
    if (show && !panel.childElementCount) compare(false);
  }
  $('builderTab').onclick=()=>switchView(false);
  $('compareTab').onclick=()=>switchView(true);
  $('preview').onclick=()=>compare(false);
  $('verify').onclick=()=>compare(true);
  $('before').onchange=$('after').onchange=()=>panel.replaceChildren();
  return names=>{
    for (const id of ['before','after']) for (const name of names) $(id).add(new Option(name+'.eprj3',name));
  };
}
