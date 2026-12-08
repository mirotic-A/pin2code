import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertBoardCanGenerate } from '../board-validation.js';

const exec = promisify(execFile);
const cli = fileURLToPath(new URL('../cli.js', import.meta.url));

const definition = (name, description, properties = {}, required = []) => ({
  type: 'function', function: { name, description,
    parameters: { type: 'object', properties, required, additionalProperties: false } },
});
export const toolDefinitions = [
  definition('inspect_board', 'Read actual board facts, diagnostics and evidence. No invented connections.'),
  definition('generate_firmware', 'Generate existing STM32 HAL templates. Does NOT compile, flash or implement arbitrary user logic. Timing comes only from operator configuration.'),
  definition('analyze_eco', 'Compare the operator-supplied previous board with the current board. Does not modify existing firmware.'),
];

export function createBoardTools(options, runDirectory) {
  let contract;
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
      // Reuse contract loader so both raw netlists and saved contracts are accepted.
      const { loadBoardContract } = await import('../cli.js');
      contract = await loadBoardContract(options.input, {
        schematicName: options.schematic, pageName: options.page,
      });
      const path = join(runDirectory, 'board.json');
      const { writeFile } = await import('node:fs/promises');
      await writeFile(path, JSON.stringify(contract, null, 2));
      return { ok: true, contract };
    }
    if (!contract) throw new Error('Inspect the board before using this tool');
    if (name === 'generate_firmware') {
      assertBoardCanGenerate(contract);
      // Each invocation gets an isolated destination; never overwrite user source files.
      const { mkdtemp } = await import('node:fs/promises');
      const destination = await mkdtemp(join(runDirectory, 'firmware-'));
      const args = ['generate', join(runDirectory, 'board.json'), '--output-dir', destination];
      if (options.profile) args.push('--profile', resolve(options.profile));
      for (const timing of options.timings ?? []) args.push('--i2c-timing', timing);
      await invoke(args);
      return {
        ok: true, directory: destination,
        report: JSON.parse(await readFile(join(destination, 'pin2code_generation.json'), 'utf8')),
        verification: { compiled: false, flashed: false, hardwareTested: false },
      };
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
