import { createServer } from 'node:http';
import { device } from './device.js';
import { readFile, mkdir, mkdtemp, writeFile, readdir, lstat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { captureNetlistFromProject } from '../eda-client.js';
import { buildBoardContract } from '../board-contract.js';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProvider } from '../agent/provider.js';
import { planF103 } from '../agent/f103-plan.js';
import { generateF103Oled, validateF103Board } from '../generators/f103-oled.js';
import { compileF103, snapshotSources } from '../agent/compiler.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const contractPath = join(root, 'profiles/boards/f103-oled-observed.json');
const assets = new Map([['/', ['index.html','text/html']], ['/app.js',['app.js','text/javascript']], ['/style.css',['style.css','text/css']]]);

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

export async function build({ task, ai, compile, project = '' }, options = {}) {
  let contract;
  if (project) {
    const projectPath = (await projects(options)).get(project);
    if (!projectPath) throw Error('工程不可用，请刷新页面并重新选择');
    const capture = await (options.capture ?? captureNetlistFromProject)(projectPath);
    contract = buildBoardContract(capture.netlist.content,{
      projectPath, schematicName:capture.page.schematicName, pageName:capture.page.name
    });
  } else contract = JSON.parse(await readFile(contractPath, 'utf8'));
  if (ai) await validateF103Board(contract,true);
  const plan = ai ? await planF103(options.provider ?? createProvider({
    provider: 'deepseek', model: 'deepseek-flash', baseUrl: 'https://api.deepseek.com',
  }), task) : null;
  const app = plan?.app ?? task;
  const { files, report } = await generateF103Oled(contract, app);
  const parent = options.output ?? join(root, 'agent-runs/studio');
  await mkdir(parent, { recursive: true });
  const directory = await mkdtemp(join(parent, 'project-'));
  for (const [name, contents] of Object.entries(files)) await writeFile(join(directory, name), contents);
  const result = { directory, files, application: report.application, firmware: {},
    project, oledPins:report.configuration.oledPins,
    source:contract.source, stats:contract.stats, warnings:contract.diagnostics.filter(d=>d.severity==='warning'), plan };
  if (compile) {
    const report = await compileF103(directory, await snapshotSources(directory), options.compilerOptions ?? {});
    result.build = report;
    if (report.ok) {
      for (const name of ['firmware.bin','firmware.hex']) {
        result.firmware[name] = await readFile(join(report.buildDirectory, name), 'base64');
      }
    }
  }
  return result;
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
      if (req.method !== 'POST' || !['/projects','/build','/detect','/prepare','/flash'].includes(req.url)) return reply(404, {});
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
      if (req.url !== '/build') {
        busy = true;
        try { return reply(200,await board.handle(req.url,data)); }
        finally { busy = false; }
      }
      board.clear();
      if (typeof data?.task !== 'string' || !data.task.trim() || data.task.length > 160 ||
        typeof data.ai !== 'boolean' || typeof data.compile !== 'boolean' ||
        (Object.hasOwn(data,'project') && typeof data.project !== 'string') ||
        Object.keys(data).some(k=>!['task','ai','compile','project'].includes(k)))
        return reply(400, { error: '请填写 1 至 160 个字符的需求' });
      busy = true;
      try {
        const result = await build(data, options);
        board.register(result);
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
