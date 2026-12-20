import { createServer } from 'node:http';
import { device } from './device.js';
import { boardProfile, describeBoard, validProfile } from '../board-profile.js';
import { checkReservation, examples, recommendResolution, reservable } from './gpio.js';
import { readFile, mkdir, mkdtemp, writeFile, readdir, lstat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { captureNetlistFromProject } from '../eda-client.js';
import { buildBoardContract } from '../board-contract.js';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProvider } from '../agent/provider.js';
import { planF103 } from '../agent/f103-plan.js';
import { generateF103Oled, validateF103Board } from '../generators/f103-oled.js';
import { generateF103Blink } from '../generators/f103-blink.js';
import { generateF103OledLayered } from '../generators/f103-oled-layered.js';
import { compileF103, generatedHashes } from '../agent/compiler.js';

const generators = new Map([
  ['f103-oled', generateF103Oled],
  ['f103-blink', generateF103Blink],
  ['f103-oled-layered', generateF103OledLayered],
]);

const root = fileURLToPath(new URL('../../', import.meta.url));
const contractPath = join(root, 'profiles/boards/f103-oled-observed.json');
const assets = new Map([['/', ['index.html','text/html']], ['/app.js',['app.js','text/javascript']], ['/compare.js',['compare.js','text/javascript']], ['/style.css',['style.css','text/css']]]);

async function projects(options) {
  const base = options.projectRoot ?? process.env.PIN2CODE_EDA_ROOT ??
    join(homedir(),'Documents','LCEDA-Pro','projects');
  const found = new Map();
  const entries = await readdir(base,{withFileTypes:true}).catch(e=>{
    if (e.code === 'ENOENT') return [];
    throw e;
  });
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const file = join(base,entry.name,entry.name+'.eprj3');
    if ((await lstat(file).catch(()=>null))?.isFile()) found.set(entry.name,file);
  }
  return found;
}

export async function build({ task, ai, compile, project = '', reserved = '', example = '', expected = '', profile = '', target = 'f103-oled' }, options = {}, fixture = null) {
  const generate = generators.get(target);
  if (!generate) throw Error('未知工程类型');
  if (target !== 'f103-oled') {
    if (ai) throw Error('分层工程只支持本地规则');
    if (profile !== 'bluepill') throw Error('请在开发板配置中选择 STM32F103 Blue Pill');
    if (!example && !project) throw Error('请选择示例网表或对应的本地教学工程');
  }
  if (example) fixture = examples.get(example);
  let contract;
  if (fixture) {
    contract = buildBoardContract(await readFile(join(root,'fixtures/board-contract',fixture),'utf8'));
  } else if (project) {
    const projectPath = (await projects(options)).get(project);
    if (!projectPath) throw Error('工程不可用，请刷新页面并重新选择');
    const capture = await (options.capture ?? captureNetlistFromProject)(projectPath);
    contract = buildBoardContract(capture.netlist.content,{
      projectPath, schematicName:capture.page.schematicName, pageName:capture.page.name
    });
  } else contract = JSON.parse(await readFile(contractPath, 'utf8'));
  const provider = () => options.provider ?? createProvider({
    provider: 'deepseek', model: 'deepseek-flash', baseUrl: 'https://api.deepseek.com',
  });
  if (ai || reserved || expected) {
    const deployment = await validateF103Board(contract, target !== 'f103-blink');
    if (expected && expected !== deployment.oledPins.scl) throw Error('接线已变化，请重新检查预留和方案');
    const conflict = checkReservation(deployment,reserved);
    if (conflict) {
      if (conflict.choices.length > 1) {
        const alternative = conflict.choices[1];
        const next = buildBoardContract(await readFile(join(root,'fixtures/board-contract',examples.get(alternative.example)),'utf8'));
        const target = await validateF103Board(next,true);
        if (target.oledPins.scl !== alternative.expected || checkReservation(target,reserved)) conflict.choices.pop();
        if (ai) await recommendResolution(conflict,provider);
      }
      return {conflict};
    }
  }
  const plan = ai ? await planF103(provider(), task) : null;
  const app = plan?.app ?? task;
  const { files, report } = await generate(contract, app, boardProfile(profile));
  const diagnostics = describeBoard(contract,profile,report.configuration);
  if (profile) {
    report.boardProfile = diagnostics;
    files['pin2code_generation.json'] = JSON.stringify(report,null,2)+'\n';
  }
  const hashes = compile ? generatedHashes(files, target) : null;
  const parent = options.output ?? join(root, 'agent-runs/studio');
  await mkdir(parent, { recursive: true });
  const directory = await mkdtemp(join(parent, 'project-'));
  for (const [name, contents] of Object.entries(files)) await writeFile(join(directory, name), contents);
  const result = { target, directory, files, application: report.application, firmware: {},
    project, example, reserved, oledPins:report.configuration.oledPins,
    source:contract.source, stats:contract.stats, board:diagnostics.board, warnings:diagnostics.warnings, plan };
  if (compile) {
    const report = await compileF103(directory, hashes, { ...options.compilerOptions, target }, options.compiler);
    result.build = report;
    if (report.ok) {
      for (const name of ['firmware.bin','firmware.hex']) {
        result.firmware[name] = await readFile(join(report.buildDirectory, name), 'base64');
      }
    }
  }
  return result;
}

const verified = new Map([
  ['60a3cc3c41b1010b4df789498edda71717b869c6e1e82a47b47f54696e3d225e','PB8/PB9'],
  ['35ed902d6cd96524d59df47c8531adefd8e2d11625a432778fcaf701eb0374ec','PB6/PB7'],
]);

async function compare({before,after,compile,profile},options) {
  const task = 'LED每隔1秒翻转一次，OLED多功能页面切换';
  async function side(project,fixture,label) {
    try {
      const r = await build({task,ai:false,compile,project,profile},options,project ? null : fixture);
      const board = JSON.parse(r.files['board-contract.json']);
      const mcu = board.components.find(c=>c.designator==='U1');
      const pins = Object.fromEntries(mcu.pins.filter(p=>p.net).map(p=>[p.net,{number:p.pinNumber,name:p.pinName}]));
      const bin = r.build?.ok ? r.build.artifacts['firmware.bin'] : null;
      return {files:r.files, summary:{source:project ? project+'.eprj3' : fixture, pins,
        directory:r.directory, board:r.board, warnings:r.warnings, bin, error:r.build && !r.build.ok ? r.build.error || r.build.code : null,
        reference:verified.get(bin?.sha256) ?? null}};
    } catch (e) { throw Error(label+' · '+e.message); }
  }
  const left = await side(before,'f103-oled-netlist.json','改版前');
  const right = await side(after,'f103-oled-pb67-netlist.json','改版后');
  const changes = [];
  // Both sides use the same fixed application and template, so source lines align.
  for (const file of ['pin2code_board.h','main.c','startup.s','memory.sct']) {
    const a = left.files[file].split('\n'), b = right.files[file].split('\n');
    for (let i=0;i<Math.max(a.length,b.length);i++) {
      if (a[i]!==b[i]) changes.push({file,line:i+1,before:a[i]??'',after:b[i]??''});
    }
  }
  return {task,compile,before:left.summary,after:right.summary,changes};
}

export function studio(options = {}) {
  const board = device(join(root,'agent-runs/studio'),options.runDevice);
  let busy = false;
  return createServer(async (req, res) => {
    const reply = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    };
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
    const host = '127.0.0.1:' + req.socket.localPort;
    if (req.headers.host !== host) return reply(403, {});
    try {
      if (req.method === 'GET' && assets.has(req.url)) {
        const [file, mime] = assets.get(req.url);
        res.setHeader('Content-Type', mime + '; charset=utf-8');
        return res.end(await readFile(new URL(file, import.meta.url)));
      }
      if (req.method !== 'POST' || !['/projects','/compare','/build','/detect','/prepare','/flash'].includes(req.url)) return reply(404, {});
      if (req.headers.origin !== 'http://' + host || req.headers['content-type'] !== 'application/json') return reply(403, {});
      let body = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 4096) return reply(413, { error: '请求过长' });
      }
      let data;
      try { data = JSON.parse(body); } catch { return reply(400, {}); }
      if (req.url === '/projects') return reply(200,[...(await projects(options)).keys()]);
      if (busy) return reply(409, { error: '已有任务正在执行，请稍后重试' });
      if (req.url === '/build') board.clear();
      if (!validProfile(data?.profile)) return reply(400,{error:'未知开发板配置'});
      if (req.url === '/compare') {
        if (typeof data?.before !== 'string' || typeof data.after !== 'string' ||
          typeof data.compile !== 'boolean' || Object.keys(data).some(k=>!['before','after','compile','profile'].includes(k)))
          return reply(400,{error:'请选择两份原理图'});
        busy = true;
        try { return reply(200,await compare(data,options)); }
        finally { busy = false; }
      }
      if (req.url !== '/build') {
        busy = true;
        try { return reply(200,await board.handle(req.url,data)); }
        finally { busy = false; }
      }
      if (data?.target !== undefined && !generators.has(data.target))
        return reply(400, { error: '未知工程类型' });
      if (typeof data?.task !== 'string' || !data.task.trim() || data.task.length > 160 ||
        typeof data.ai !== 'boolean' || typeof data.compile !== 'boolean' ||
        (Object.hasOwn(data,'project') && typeof data.project !== 'string') ||
        Object.keys(data).some(k=>!['task','ai','compile','project','reserved','example','expected','profile','target'].includes(k)))
        return reply(400, { error: '请填写 1 至 160 个字符的需求' });
      if ((data.reserved !== undefined && !['',...reservable].includes(data.reserved)) ||
          [data.example,data.expected].some(pin=>pin !== undefined && pin !== '' && !examples.has(pin)) ||
          (data.example && data.project)) return reply(400,{error:'GPIO 或接线来源无效'});
      busy = true;
      try {
        const result = await build(data, options);
        if (result.conflict) return reply(409,result);
        if (result.target === 'f103-oled') board.register(result);
        reply(200,result);
      }
      finally { busy = false; }
    } catch (e) { reply(422, { error: e.message }); }
  });
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  try { process.loadEnvFile(join(root, '.env')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  studio().listen(4173, '127.0.0.1', () => console.log('PIN2CODE http://127.0.0.1:4173/'));
}
