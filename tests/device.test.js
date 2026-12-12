import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { device } from '../src/studio/device.js';

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(),'studio-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const bin = Buffer.alloc(32);
  bin.writeUInt32LE(0x20005000);
  bin.writeUInt32LE(0x08000011,4);
  const meta = {bytes:32,sha256:createHash('sha256').update(bin).digest('hex')};
  const build = {build:{ok:true,artifacts:{'firmware.bin':meta}},firmware:{'firmware.bin':bin.toString('base64')}};
  const s = {time:0,uid:'12345678',writes:0,bin,build};
  const board = device(dir,async (cwd,cmd) => {
    if (cmd[0].startsWith('mdw')) return 'Target voltage: 3.3\n0xe0042000: 00006410\n0x1ffff7e0: 0040\n0x1ffff7e8: '+s.uid+' 11111111 22222222';
    assert.match(cmd[1],/0x12345678/);
    if (cmd.includes('reset halt')) {
      s.writes++;
      assert.deepEqual(cmd.slice(3,7),['verify_image before.bin 0x08000000 bin','flash write_image erase firmware.bin 0x08000000 bin','verify_image firmware.bin 0x08000000 bin','reset run']);
      return 'PIN2CODE_OK';
    }
    const backup = Buffer.alloc(65536);
    if (s.same) bin.copy(backup);
    await writeFile(join(cwd,'before.bin'),backup);
    if (s.bad) backup[0]++;
    await writeFile(join(cwd,'check.bin'),backup);
  },()=>s.time);
  board.register(build);
  return Object.assign(s,{board,prepare:()=>board.handle('/prepare',build),flash:d=>board.handle('/flash',d)});
}

test('only one confirmed write after two matching backups',async t=>{
  const s = await setup(t);
  const d = await s.prepare();
  assert.equal(s.writes,0);
  assert.deepEqual(await s.flash(d),{verified:true});
  await assert.rejects(s.flash(d));
  assert.equal(s.writes,1);
});
test('same firmware, mismatched backup and corrupt build cannot authorize writes',async t=>{
  const s = await setup(t);
  s.same = true;
  assert.equal((await s.prepare()).token,undefined);
  s.bad = true;
  await assert.rejects(s.prepare());
  s.build.firmware['firmware.bin']='AAAA';
  assert.throws(()=>s.board.register(s.build));
  await assert.rejects(s.prepare());
  assert.equal(s.writes,0);
});
test('reject expired, stale and swapped targets',async t=>{
  const s = await setup(t);
  const d = await s.prepare();
  s.time = 120000;
  await assert.rejects(s.flash(d));
  const stale = await s.prepare();
  s.board.clear();
  await assert.rejects(s.flash(stale));
  s.board.register(s.build);
  const fresh = await s.prepare();
  s.uid='12345679';
  await assert.rejects(s.flash(fresh));
  assert.equal(s.writes,0);
});
