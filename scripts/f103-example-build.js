// 独立多文件编译检查。无模型请求、设备操作或烧录步骤。
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { DEFAULT_COMPILER_BIN, checkF103Vectors } from '../src/agent/compiler.js';

const exec = promisify(execFile);
const firmware = fileURLToPath(new URL('../firmware/', import.meta.url));

// 仅供仓库中的固定示例脚本使用。两者共用相同的启动向量、链接配置和检查。
export async function buildExample({ folder, variant = '', name, driverNames, headerName, header, binDir }) {
  const example = join(firmware, folder);
  const drivers = join(firmware, 'drivers');
  const cwd = join(example, 'build', variant);
  const bin = resolve(binDir ?? DEFAULT_COMPILER_BIN);
  async function run(tool, ...args) {
    try {
      const result = await exec(join(bin, tool + '.exe'), ['--cpu', 'Cortex-M3', ...args],
        { cwd, windowsHide: true, timeout: 30000 });
      if (result.stderr) process.stderr.write(result.stderr);
    } catch (err) {
      throw new Error(err.stderr || err.message);
    }
  }

  await mkdir(cwd, { recursive: true });
  await writeFile(join(cwd, headerName), header);
  const objects = ['startup.o'];
  for (const unit of ['main', 'board', 'app', ...driverNames]) {
    const dir = driverNames.includes(unit) ? drivers : example;
    const obj = unit + '.o';
    await run('armcc', '--c99', '--library_type=microlib', '-O1', '--debug', '--strict',
      '-I', cwd, '-I', drivers, '-c', join(dir, unit + '.c'), '-o', obj);
    objects.push(obj);
  }
  await run('armasm', '--debug', join(firmware, 'f103-blink', 'startup.s'), '-o', 'startup.o');
  await run('armlink', '--library_type=microlib', '--scatter', join(firmware, 'f103-smoke', 'memory.sct'),
    '--entry', 'Reset_Handler', '--map', '--symbols', '--info', 'sizes', '--list', name + '.map',
    ...objects, '-o', name + '.axf');
  await exec(join(bin, 'fromelf.exe'), ['--bin', '--output', name + '.bin', name + '.axf'],
    { cwd, windowsHide: true, timeout: 30000 });
  const image = await readFile(join(cwd, name + '.bin'));
  const map = await readFile(join(cwd, name + '.map'), 'utf8');
  checkF103Vectors(image, map);
  return { cwd, image };
}
