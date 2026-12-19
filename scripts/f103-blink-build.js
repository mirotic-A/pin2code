// 独立多文件编译检查。无模型请求、设备操作或烧录步骤。
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { DEFAULT_COMPILER_BIN, checkBlinkVectors } from '../src/agent/compiler.js';
import { exampleHeader } from '../firmware/f103-blink/board-config.js';

const exec = promisify(execFile);
const firmware = fileURLToPath(new URL('../firmware/', import.meta.url));
const example = join(firmware, 'f103-blink');
const drivers = join(firmware, 'drivers');
const cwd = join(example, 'build');
const bin = resolve(process.argv[2] ?? DEFAULT_COMPILER_BIN);
async function run(tool, ...args) {
  try {
    const result = await exec(join(bin, tool + '.exe'), ['--cpu', 'Cortex-M3', ...args],
      { cwd, windowsHide: true, timeout: 30000 });
    if (result.stderr) process.stderr.write(result.stderr);
  } catch (err) {
    throw new Error(err.stderr || err.message);
  }
}

const header = await exampleHeader();
await mkdir(cwd, { recursive: true });
await writeFile(join(cwd, 'blink_board.h'), header);
const objects = ['startup.o'];
for (const [dir, name] of [[example, 'main'], [example, 'board'], [example, 'app'],
  [drivers, 'led'], [drivers, 'timer']]) {
  const obj = name + '.o';
  await run('armcc', '--c99', '--library_type=microlib', '-O1', '--debug', '--strict',
    '-I', cwd, '-I', drivers, '-c', join(dir, name + '.c'), '-o', obj);
  objects.push(obj);
}
await run('armasm', '--debug', join(example, 'startup.s'), '-o', 'startup.o');
await run('armlink', '--library_type=microlib', '--scatter', join(firmware, 'f103-smoke', 'memory.sct'),
  '--entry', 'Reset_Handler', '--map', '--symbols', '--info', 'sizes', '--list', 'blink.map',
  ...objects, '-o', 'blink.axf');
await exec(join(bin, 'fromelf.exe'), ['--bin', '--output', 'blink.bin', 'blink.axf'],
  { cwd, windowsHide: true, timeout: 30000 });
const image = await readFile(join(cwd, 'blink.bin'));
const map = await readFile(join(cwd, 'blink.map'), 'utf8');
checkBlinkVectors(image, map);
console.log(`独立闪灯示例编译和链接通过，${image.length} 字节，已核对复位和系统节拍向量。未烧录。\n${cwd}`);
