import { execFile } from 'node:child_process';
import { promisify, isDeepStrictEqual } from 'node:util';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertBoardCanGenerate } from '../board-validation.js';
import { compileF103, snapshotSources } from './compiler.js';

const exec = promisify(execFile);
const cli = fileURLToPath(new URL('../cli.js', import.meta.url));

const definition = (name, description, properties = {}, required = []) => ({
  type: 'function', function: { name, description,
    parameters: { type: 'object', properties, required, additionalProperties: false } },
});
export const toolDefinitions = [
  definition('compile_firmware', 'Compile the latest project generated in this run. Only f103-oled with ARMCC 5 is supported. Returns actual process results and validated artifacts; never flashes hardware.'),
  definition('inspect_board', 'Read actual board facts, diagnostics and evidence. No invented connections.'),
  definition('generate_firmware', 'Generate the operator-selected stm32-hal or f103-oled template with the supplied application settings. Does NOT compile, flash or implement arbitrary user logic. Configuration comes only from the operator and board contract.'),
  definition('analyze_eco', 'Compare the operator-supplied previous board with the current board. Does not modify existing firmware.'),
];

export function createBoardTools(options, runDirectory, dependencies = {}) {
  let contract, generated;
  async function invoke(args) {
    try {
      return await exec(process.execPath, [cli, ...args], {
        windowsHide: true, timeout: 120000, maxBuffer: 8 * 1024 * 1024,
      });
    } catch (error) {
      let detail;
      try { detail = JSON.parse(error.stderr)?.error; } catch { /* Non-JSON process failure. */ }
      throw new Error(detail ? `${detail.code}: ${detail.message}` : 'Board tool failed or timed out');
    }
  }
  return async function execute(name, args) {
    if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).length) {
      throw new Error('These tools accept only an empty object; paths and timings are fixed by the operator');
    }
    if (name === 'inspect_board') {
      const previous = contract;
      contract = null;
      // Reuse contract loader so both raw netlists and saved contracts are accepted.
      const { loadBoardContract } = await import('../cli.js');
      const next = await loadBoardContract(options.input, {
        schematicName: options.schematic, pageName: options.page,
      });
      const path = join(runDirectory, 'board.json');
      const { writeFile } = await import('node:fs/promises');
      await writeFile(path, JSON.stringify(next, null, 2));
      contract = next;
      const changed = !isDeepStrictEqual(previous, contract);
      if (changed) generated = null;
      return { ok: true, contract, changed };
    }
    if (!contract) throw new Error('Inspect the board before using this tool');
    if (name === 'generate_firmware') {
      generated = null;
      assertBoardCanGenerate(contract);
      // Each invocation gets an isolated destination; never overwrite user source files.
      const { mkdtemp } = await import('node:fs/promises');
      const root = await mkdtemp(join(runDirectory, 'firmware-'));
      const destination = options.target === 'f103-oled' ? join(root, 'project') : root;
      const args = ['generate', join(runDirectory, 'board.json'), '--output-dir', destination];
      if (options.target) args.push('--target', options.target);
      if (options.app !== undefined) args.push('--app', options.app);
      if (options.profile) args.push('--profile', resolve(options.profile));
      for (const timing of options.timings ?? []) args.push('--i2c-timing', timing);
      await invoke(args);
      if (options.target === 'f103-oled') {
        generated = { directory: destination, sources: await snapshotSources(destination) };
      }
      return {
        ok: true, directory: destination,
        report: JSON.parse(await readFile(join(destination, 'pin2code_generation.json'), 'utf8')),
        verification: { compiled: false, flashed: false, hardwareTested: false },
      };
    }
    if (name === 'compile_firmware') {
      if (options.target !== 'f103-oled') throw new Error('Compilation currently supports only --target f103-oled');
      if (!generated) throw new Error('Generate an F103 project in this run before compiling');
      return await compileF103(generated.directory, generated.sources, options, dependencies.compiler);
    }
    if (name === 'analyze_eco') {
      if (!options.previous) throw new Error('ECO requires operator option --previous');
      const { loadBoardContract } = await import('../cli.js');
      const { analyzeEco } = await import('../eco.js');
      const previous = await loadBoardContract(options.previous, {
        schematicName: options.schematic, pageName: options.page,
      });
      return { ok: true, report: await analyzeEco(previous, contract, {
        generatedRoot: options.generatedRoot ? resolve(options.generatedRoot) : null,
      }) };
    }
    throw new Error(`Unknown tool: ${name}`);
  };
}
