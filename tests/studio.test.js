import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { studio } from '../src/studio/server.js';

async function start(t, provider) {
  const output = await mkdtemp(join(tmpdir(), 'pin2code-studio-'));
  const server = studio({ output, provider, compilerOptions: { compilerBin: join(output, 'missing') } });
  t.after(async () => {
    server.close();
    await rm(output, { recursive: true, force: true });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  const post = (data, origin = url) => fetch(url + '/build', {
    method: 'POST', headers: { origin, 'content-type':'application/json' }, body:JSON.stringify(data)
  });
  return { url, post };
}
const local = { task:'LED每隔1秒翻转一次，OLED多功能页面切换', ai:false, compile:false };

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
