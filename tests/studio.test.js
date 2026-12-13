import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { studio } from '../src/studio/server.js';

async function start(t, provider, capture) {
  const output = await mkdtemp(join(tmpdir(), 'pin2code-studio-'));
  const server = studio({ output, provider, capture, projectRoot:output, compilerOptions: { compilerBin: join(output, 'missing') } });
  t.after(async () => {
    server.close();
    await rm(output, { recursive: true, force: true });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  const post = (data, origin = url, route = '/build') => fetch(url + route, {
    method: 'POST', headers: { origin, 'content-type':'application/json' }, body:JSON.stringify(data)
  });
  return { url, post, output };
}
const local = { task:'LED每隔1秒翻转一次，OLED多功能页面切换', ai:false, compile:false };

test('comparison uses both netlists, reports actual differences and never registers flash images',async t=>{
  const {post,url}=await start(t,{complete:()=>assert.fail('comparison called AI')});
  const compare=(overrides={})=>post({before:'',after:'',compile:false,...overrides},url,'/compare');
  const result=await (await compare()).json();
  assert.equal(result.before.pins.OLED_SCL.name,'PB8');
  assert.equal(result.after.pins.OLED_SDA.number,'43');
  assert.equal(result.after.reference,null);
  assert.ok(result.changes.some(c=>c.before.includes('40010C04') && c.after.includes('40010C00')));
  assert.ok(result.changes.some(c=>c.file==='pin2code_board.h' && c.after.includes('PIN2CODE_SCL_BIT 6u')));
  assert.equal((await compare({after:'../outside'})).status,422);
  assert.equal((await compare({ai:true})).status,400);
  const failed=await (await compare({compile:true})).json();
  assert.ok(failed.before.error && failed.after.error);
  assert.equal(failed.after.bin,null);
  assert.equal(failed.after.buildId,undefined);
});

test('comparison reads selected project and detects unchanged wiring',async t=>{
  const content=await readFile(new URL('../fixtures/board-contract/f103-oled-netlist.json',import.meta.url),'utf8');
  const {post,url,output}=await start(t,null,async ()=>({page:{name:'P1'},netlist:{content}}));
  await mkdir(join(output,'Copy'));
  await writeFile(join(output,'Copy','Copy.eprj3'),'');
  const data=await (await post({before:'',after:'Copy',compile:false},url,'/compare')).json();
  assert.deepEqual(data.changes,[]);
  assert.deepEqual(data.before.pins,data.after.pins);
});

test('studio reopens listed projects, checks wiring before AI and keeps board data local', async t => {
  const fixture = JSON.parse(await readFile(new URL('../fixtures/board-contract/f103-oled-netlist.json',import.meta.url)));
  let calls = 0, reads = 0;
  const {url,post,output} = await start(t,{async complete(messages) {
    calls++;
    assert.doesNotMatch(JSON.stringify(messages),/PrivateBoard|f103-oled-example/);
    return {model:'test-model',message:{content:'{"display":"multi-page","ledToggleMs":1000}'}};
  }},async file=>{
    reads++;
    assert.equal(file,marker);
    return {netlist:{content:JSON.stringify(fixture)},page:{schematicName:'Main',name:'P1'}};
  });
  const project = 'PrivateBoard', marker = join(output,project,project+'.eprj3');
  await mkdir(join(output,project));
  await writeFile(marker,'');
  assert.equal((await post({},'https://example.com','/projects')).status,403);
  assert.deepEqual(await (await post({},url,'/projects')).json(),[project]);
  assert.equal((await post({...local,project:'../PrivateBoard'})).status,422);
  const first = await (await post({...local,project})).json();
  assert.equal(first.stats.connectedPinCount,12);
  assert.deepEqual(first.oledPins,{scl:'PB8',sda:'PB9'});
  assert.equal(first.source.pageName,'P1');
  const second = await (await post({...local,project,ai:true})).json();
  assert.equal(second.plan.model,'test-model');
  assert.equal(first.files['pin2code_board.h'],second.files['pin2code_board.h']);
  fixture.components.J1.props['I2C Address']='0x3D';
  assert.equal((await post({...local,project,ai:true,compile:true})).status,422);
  assert.equal(calls,1);
  assert.equal(reads,3);
  Object.assign(fixture,JSON.parse(await readFile(new URL('../fixtures/board-contract/f103-oled-pb67-netlist.json',import.meta.url))));
  const revised = await (await post({...local,project,ai:true})).json();
  assert.deepEqual(revised.oledPins,{scl:'PB6',sda:'PB7'});
  assert.notEqual(revised.files['pin2code_board.h'],first.files['pin2code_board.h']);
  assert.equal(reads,4);
});

test('studio serves only known assets and rejects external origins and build overrides', async t => {
  const { url, post } = await start(t);
  assert.match(await (await fetch(url)).text(), /固件工作台/);
  assert.equal((await fetch(url+'/.env')).status, 404);
  assert.equal((await post(local, 'https://example.com')).status, 403);
  assert.equal((await post({...local, compilerBin:'other'})).status, 400);
  assert.equal((await post({...local, task:' '})).status, 400);
  assert.equal((await post({...local, task:'温度显示'})).status, 422);
});

test('offline studio returns isolated source projects and keeps compiler failures separate', async t => {
  const { post } = await start(t, { complete: () => assert.fail('offline') });
  const first = await (await post(local)).json();
  assert.equal(first.application.display, 'multi-page');
  assert.equal(first.build, undefined);
  assert.equal(first.files['main.c'], await readFile(join(first.directory,'main.c'),'utf8'));
  const second = await (await post({...local, compile:true})).json();
  assert.notEqual(first.directory, second.directory);
  assert.equal(second.build.code,'COMPILER_FAILED');
  assert.deepEqual(second.firmware,{});
  assert.ok(second.files['main.c']);
});

test('AI studio uses the constrained planner and serializes concurrent work', async t => {
  const ready = Promise.withResolvers(), waiting = Promise.withResolvers();
  const { post } = await start(t, { async complete() {
    ready.resolve();
    await waiting.promise;
    return { message: { content: '{"display":"button-count","ledToggleMs":250}' } };
  } });
  const pending = post({...local, ai:true, task:'帮我用按键计数，灯每250毫秒切换'});
  await ready.promise;
  try { assert.equal((await post(local)).status,409); }
  finally { waiting.resolve(); }
  const result = await (await pending).json();
  assert.match(result.files['pin2code_board.h'], /PIN2CODE_BUTTON 1/);
  assert.equal(result.application.ledToggleMs,250);
});
