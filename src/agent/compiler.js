import { execFile } from 'node:child_process';
import { promisify, isDeepStrictEqual } from 'node:util';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';

const exec = promisify(execFile);
export const DEFAULT_COMPILER_BIN = 'D:\\Keil_v5\\ARM\\ARMCC\\bin';
const inputs = ['main.c', 'startup.s', 'memory.sct', 'pin2code_board.h', 'board-contract.json'];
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
    'F103 OLED 工程编译通过。未烧录，未实板验证。',
    '工程目录 ' + result.directory,
    '固件文件 ' + join(result.buildDirectory, 'firmware.bin'),
    'BIN 大小 ' + bin.bytes + ' 字节，SHA256 ' + bin.sha256,
    '初始栈指针 ' + hex32(stackPointer) + '，复位向量 ' + hex32(resetVector) +
      '，复位入口地址 ' + hex32(resetVector - 1) + '（已去除 Thumb 标志位）。',
    '编译报告 ' + result.reportPath,
  ].join('\n');
}
export async function snapshotSources(directory) {
  const result = {};
  for (const name of inputs) result[name] = hash(await readFile(join(directory, name)));
  return result;
}

// Fixed executable/argument list; never execute generated scripts or a shell.
export async function compileF103(directory, expectedSources, options = {}, dependencies = {}) {
  const run = dependencies.exec ?? exec;
  const buildDirectory = await mkdtemp(join(directory, 'build-agent-'));
  const compilerBin = resolve(options.compilerBin ?? DEFAULT_COMPILER_BIN);
  const report = { schemaVersion: '0.1', target: 'f103-oled', directory, buildDirectory,
    compilerBin, sourceHashes: expectedSources, startedAt: new Date().toISOString(),
    ok: false, verification: { compiled: false, flashed: false, hardwareTested: false }, steps: [] };
  const unchanged = async () => {
    if (!isDeepStrictEqual(await snapshotSources(directory), expectedSources)) {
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
    await step('armcc.exe', ['--cpu', 'Cortex-M3', '--c99', '--library_type=microlib', '-O1', '--debug', '--strict',
      '-I', directory, '-c', join(directory, 'main.c'), '-o', 'main.o']);
    await step('armasm.exe', ['--cpu', 'Cortex-M3', '--debug', join(directory, 'startup.s'), '-o', 'startup.o']);
    await step('armlink.exe', ['--cpu', 'Cortex-M3', '--library_type=microlib', '--scatter', join(directory, 'memory.sct'),
      '--entry', 'Reset_Handler', '--map', '--symbols', '--info', 'sizes', '--list', 'firmware.map', 'startup.o', 'main.o', '-o', 'firmware.axf']);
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
    report.ok = true; report.verification.compiled = true;
  } catch (error) {
    report.code = error.code ?? 'BUILD_VALIDATION_FAILED'; report.error = error.message;
  }
  report.finishedAt = new Date().toISOString();
  const reportPath = join(buildDirectory, 'compile-report.json');
  await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
  return { ...report, reportPath };
}
