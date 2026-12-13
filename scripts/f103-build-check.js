// Local acceptance harness: scripted decisions, real Agent tools and ARMCC processes.
// No model API requests, no board access. Arguments: [output-dir] [compiler-bin] [app] [project-or-netlist]
import { fileURLToPath } from 'node:url';
import { runAgent } from '../src/agent/runner.js';

const calls = ['generate_firmware', 'compile_firmware'];
const result = await runAgent({
  input: process.argv[5] ?? fileURLToPath(new URL('../profiles/boards/f103-oled-observed.json', import.meta.url)),
  target: 'f103-oled', app: process.argv[4], task: process.argv[4] ?? '生成并编译 F103 OLED 固定测试工程，不烧录。',
  outputDir: process.argv[2] ?? 'agent-runs/f103-build-check', compilerBin: process.argv[3],
}, { provider: { metadata: { provider: 'offline-acceptance', requestedModel: 'scripted-no-network' },
  async complete(history) {
    if (calls.length) {
      const name = calls.shift();
      return { message: { role: 'assistant', content: null, tool_calls: [{ id: name, type: 'function',
        function: { name, arguments: '{}' } }] } };
    }
    const outcome = JSON.parse(history.at(-1).content);
    return { message: { role: 'assistant', content: outcome.ok ? '真实编译通过，未烧录。' : '编译未通过，请查看报告。' } };
  } } });
console.log(JSON.stringify({ directory: result.directory, status: result.record.status,
  verification: result.record.verification, compilation: result.record.compilation }, null, 2));
if (!result.record.verification.compiled) process.exitCode = 1;
