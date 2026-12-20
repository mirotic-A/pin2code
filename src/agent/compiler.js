import { execFile } from 'node:child_process';
import { promisify, isDeepStrictEqual } from 'node:util';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { layeredTarget, targetInputs } from '../f103-targets.js';

const exec = promisify(execFile);
export const DEFAULT_COMPILER_BIN = 'D:\\Keil_v5\\ARM\\ARMCC\\bin';
const hash = data => createHash('sha256').update(data).digest('hex');
const hex32 = value => '0x' + value.toString(16).toUpperCase().padStart(8, '0');

// The model's original answer remains in turns. Report build facts directly.
export function formatBuildResult(result) {
  if (!result.ok || !result.verification?.compiled) {
    return ['编译未通过。', result.error ?? result.code, result.reportPath, '未烧录，未实板验证。'].filter(Boolean).join('\n');
  }
  const { stackPointer, resetVector } = result.vectors;
  const bin = result.artifacts['firmware.bin'];
  return [
    (layeredTarget(result.target)?.label ?? 'F103 OLED') + ' 工程编译通过。未烧录，未实板验证。',
    '工程目录 ' + result.directory,
    '固件文件 ' + join(result.buildDirectory, 'firmware.bin'),
    'BIN 大小 ' + bin.bytes + ' 字节，SHA256 ' + bin.sha256,
    '初始栈指针 ' + hex32(stackPointer) + '，复位向量 ' + hex32(resetVector) +
      '，复位入口地址 ' + hex32(resetVector - 1) + '（已去除 Thumb 标志位）。',
    '编译报告 ' + result.reportPath,
  ].join('\n');
}
// 工作台从生成器的内存结果建立基准，避免把写盘后的改动当作原始输入。
export function generatedHashes(files, target) {
  return Object.fromEntries(targetInputs(target).map(name => [name, hash(files[name])]));
}

export async function snapshotSources(directory, target = 'f103-oled') {
  const result = {};
  for (const name of targetInputs(target)) result[name] = hash(await readFile(join(directory, name)));
  return result;
}

export function checkF103Vectors(image, map) {
  if (image.length < 64 || image.length > 65536) throw new Error('F103 镜像长度异常');
  const sp = image.readUInt32LE(0);
  if (sp <= 0x20000000 || sp > 0x20005000 || sp % 8) throw new Error('初始栈指针异常');
  for (const [slot, name] of [[1, 'Reset_Handler'], [15, 'SysTick_Handler']]) {
    const vector = image.readUInt32LE(slot * 4);
    const symbol = map.match(new RegExp('^\\s*' + name + '\\s+(0x[\\da-f]+)\\s+Thumb Code', 'im'));
    if (!symbol || vector !== Number(symbol[1]) || !(vector & 1) ||
        vector === image.readUInt32LE(14 * 4) ||
        vector - 1 < 0x08000000 || vector - 1 >= 0x08000000 + image.length) {
      throw new Error('向量表第 ' + slot + ' 项未指向 ' + name);
    }
  }
  return image.readUInt32LE(60);
}

export { checkF103Vectors as checkBlinkVectors };

// Fixed executable/argument list; never execute generated scripts or a shell.
export async function compileF103(directory, expectedSources, options = {}, dependencies = {}) {
  const target = options.target ?? 'f103-oled';
  const units = targetInputs(target).filter(name => name.endsWith('.c'));
  const run = dependencies.exec ?? exec;
  const buildDirectory = await mkdtemp(join(directory, 'build-agent-'));
  const compilerBin = resolve(options.compilerBin ?? DEFAULT_COMPILER_BIN);
  const report = { schemaVersion: '0.1', target, directory, buildDirectory,
    compilerBin, sourceHashes: expectedSources, startedAt: new Date().toISOString(),
    ok: false, verification: { compiled: false, flashed: false, hardwareTested: false }, steps: [] };
  const unchanged = async () => {
    if (!isDeepStrictEqual(await snapshotSources(directory, target), expectedSources)) {
      throw Object.assign(new Error('Generated sources changed; generate again before compiling'), { code: 'SOURCE_CHANGED' });
    }
  };
  async function step(tool, args) {
    const item = { tool, args }; report.steps.push(item);
    try {
      const result = await run(join(compilerBin, tool), args, {
        cwd: buildDirectory, windowsHide: true, shell: false, timeout: 120000, maxBuffer: 1024 * 1024,
      });
      item.exitCode = 0; item.stdout = result.stdout ?? ''; item.stderr = result.stderr ?? '';
    } catch (error) {
      item.exitCode = error.code ?? null; item.killed = Boolean(error.killed);
      item.stdout = error.stdout ?? ''; item.stderr = error.stderr ?? '';
      throw Object.assign(new Error(`${tool} failed: ${error.killed ? 'timeout or terminated' : error.code ?? 'process error'}`), { code: 'COMPILER_FAILED' });
    }
  }
  try {
    await unchanged();
    await step('armcc.exe', ['--vsn']);
    const objects = ['startup.o'];
    for (const unit of units) {
      const object = unit.slice(0, -2) + '.o';
      await step('armcc.exe', ['--cpu', 'Cortex-M3', '--c99', '--library_type=microlib', '-O1', '--debug', '--strict',
        '-I', directory, '-c', join(directory, unit), '-o', object]);
      objects.push(object);
    }
    await step('armasm.exe', ['--cpu', 'Cortex-M3', '--debug', join(directory, 'startup.s'), '-o', 'startup.o']);
    await step('armlink.exe', ['--cpu', 'Cortex-M3', '--library_type=microlib', '--scatter', join(directory, 'memory.sct'),
      '--entry', 'Reset_Handler', '--map', '--symbols', '--info', 'sizes', '--list', 'firmware.map', ...objects, '-o', 'firmware.axf']);
    await step('fromelf.exe', ['--bin', '--output', 'firmware.bin', 'firmware.axf']);
    await step('fromelf.exe', ['--i32', '--output', 'firmware.hex', 'firmware.axf']);
    await unchanged();
    report.artifacts = {};
    for (const name of ['firmware.axf', 'firmware.bin', 'firmware.hex', 'firmware.map']) {
      const data = await readFile(join(buildDirectory, name));
      if (!data.length) throw new Error(`Empty build artifact: ${name}`);
      report.artifacts[name] = { bytes: data.length, sha256: hash(data) };
    }
    const binary = await readFile(join(buildDirectory, 'firmware.bin'));
    if (binary.length < 8 || binary.length > 65536) throw new Error('Invalid F103C8 image size');
    const sp = binary.readUInt32LE(0), reset = binary.readUInt32LE(4);
    if (sp <= 0x20000000 || sp > 0x20005000 || sp % 8 || !(reset & 1) ||
      reset - 1 < 0x08000000 || reset - 1 >= 0x08000000 + binary.length) throw new Error('Invalid Cortex-M3 startup vectors');
    report.vectors = { stackPointer: sp, resetVector: reset,
      stackPointerHex: hex32(sp), resetVectorHex: hex32(reset), resetEntryHex: hex32(reset - 1) };
    if (layeredTarget(target)) {
      const map = await readFile(join(buildDirectory, 'firmware.map'), 'utf8');
      report.vectors.sysTickVector = checkF103Vectors(binary, map);
      report.vectors.sysTickVectorHex = hex32(report.vectors.sysTickVector);
    }
    report.ok = true; report.verification.compiled = true;
  } catch (error) {
    report.code = error.code ?? 'BUILD_VALIDATION_FAILED'; report.error = error.message;
  }
  report.finishedAt = new Date().toISOString();
  const reportPath = join(buildDirectory, 'compile-report.json');
  await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
  return { ...report, reportPath };
}
