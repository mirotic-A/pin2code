import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID, createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

const hash = b => createHash('sha256').update(b).digest('hex');
const capacity = 65536;
async function openocd(cwd, commands) {
  const exe = process.env.PIN2CODE_OPENOCD;
  if (!exe) throw Error('请设置 PIN2CODE_OPENOCD 并重启工作台');
  const args = ['-s',resolve(dirname(exe),'../openocd/scripts'),'-f','interface/stlink.cfg',
    '-c','transport select swd','-f','target/stm32f1x.cfg',
    ...['reset_config none','adapter speed 100','gdb port disabled','tcl port disabled',
      'telnet port disabled','stm32f1x.cpu configure -event examine-end {}','init',
      ...commands,'shutdown'].flatMap(s => ['-c',s])];
  const {stdout,stderr} = await promisify(execFile)(resolve(exe),args,{cwd,windowsHide:true,timeout:90000})
    .catch(() => { throw Error('OpenOCD 操作失败，请检查连接、目标身份和工具路径'); });
  return stdout + '\n' + stderr;
}

export function device(parent, run = openocd, now = Date.now) {
  let image, pending;
  async function probe(dir) {
    const log = await run(dir,['mdw 0xe0042000 1','mdh 0x1ffff7e0 1','mdw 0x1ffff7e8 3']);
    const uid = log.match(/0x1ffff7e8:\s*([a-f0-9]{8} [a-f0-9]{8} [a-f0-9]{8})\b/i)?.[1];
    const voltage = Number(log.match(/Target voltage:\s*([\d.]+)/)?.[1]);
    if (!uid || /^(0{8} ){2}0{8}$|^(f{8} ){2}f{8}$/i.test(uid) ||
        !/0xe0042000:\s*[a-f0-9]{5}410\b/i.test(log) || !/0x1ffff7e0:\s*0040\b/i.test(log) ||
        !(voltage >= 3 && voltage <= 3.6)) throw Error('未确认兼容的 64 KiB F103 目标及供电');
    return {uid, voltage};
  }
  function guard(uid) {
    return ['set u [read_memory 0x1ffff7e8 32 3]',
      'if {([read_memory 0xe0042000 32 1] & 4095) != 1040 || [read_memory 0x1ffff7e0 16 1] != 64 || ' +
      uid.split(' ').map((word,i) => '[lindex $u '+i+'] != 0x'+word).join(' || ')+'} {error {Target mismatch}}'];
  }
  return {
    clear() { image = pending = null; },
    register(result) {
      this.clear();
      if (!result.build?.ok) return;
      const bin = Buffer.from(result.firmware['firmware.bin'],'base64');
      const meta = result.build.artifacts['firmware.bin'];
      if (bin.length < 8 || bin.length > capacity || bin.length !== meta.bytes || hash(bin) !== meta.sha256)
        throw Error('固件校验失败');
      const sp = bin.readUInt32LE(), pc = bin.readUInt32LE(4);
      if (sp <= 0x20000000 || sp > 0x20005000 || sp%8 || !(pc%2) || pc<0x08000009 || pc>=0x08000000+bin.length)
        throw Error('固件向量异常');
      image = {id:randomUUID(),bin};
      result.buildId = image.id;
    },
    async handle(route, data) {
      const ticket = pending;
      pending = null;
      if (route === '/flash') {
        if (!ticket || data?.token !== ticket.token || now() >= ticket.until) throw Error('请重新备份并确认');
        const {dir,uid,backup} = ticket;
        if ((await probe(dir)).uid !== uid || hash(await readFile(join(dir,'before.bin'))) !== backup)
          throw Error('设备或备份已改变');
        await writeFile(join(dir,'firmware.bin'),image.bin,{flag:'wx'});
        const log = await run(dir,[...guard(uid),'reset halt','verify_image before.bin 0x08000000 bin',
          'flash write_image erase firmware.bin 0x08000000 bin','verify_image firmware.bin 0x08000000 bin',
          'reset run','echo PIN2CODE_OK']);
        if (!/^PIN2CODE_OK\s*$/m.test(log) || /^Error:/m.test(log)) throw Error('未确认写入校验成功');
        return {verified:true};
      }
      if (route !== '/detect' && (route !== '/prepare' || !image || data?.buildId !== image.id))
        throw Error('请重新编译');
      await mkdir(parent,{recursive:true});
      const dir = await mkdtemp(join(parent,'device-'));
      const board = await probe(dir);
      if (route === '/detect') return board;
      await run(dir,[...guard(board.uid),'dump_image before.bin 0x08000000 65536','dump_image check.bin 0x08000000 65536']);
      const before = await readFile(join(dir,'before.bin'));
      if (before.length !== capacity || !before.equals(await readFile(join(dir,'check.bin')))) throw Error('备份不一致');
      const same = before.subarray(0,image.bin.length).equals(image.bin);
      if (!same) pending = {dir,uid:board.uid,backup:hash(before),token:randomUUID(),until:now()+120000};
      return {...board,dir,same,token:pending?.token};
    }
  };
}
