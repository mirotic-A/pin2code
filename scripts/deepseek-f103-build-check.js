// Sends the observed wiring contract and tool results to the configured official
// DeepSeek endpoint. Executes local generation/compilation only; never flashes.
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { checkDeepSeek } from '../src/agent/deepseek.js';
import { runAgent } from '../src/agent/runner.js';

async function main() {
  try { process.loadEnvFile(resolve('.env')); } catch (e) { if (e.code !== 'ENOENT') throw new Error('Cannot load .env'); }
  const config = checkDeepSeek();
  if (!config.ok) throw new Error('DeepSeek local configuration invalid');
  if (new URL(config.endpoint).hostname !== 'api.deepseek.com') throw new Error('This acceptance run requires the official DeepSeek endpoint');
  const { directory, record } = await runAgent({
    input: fileURLToPath(new URL('../profiles/boards/f103-oled-observed.json', import.meta.url)),
    target: 'f103-oled', provider: 'deepseek', model: process.env.DEEPSEEK_MODEL,
    baseUrl: process.env.DEEPSEEK_BASE_URL, maxSteps: 8,
    outputDir: process.argv[2] ?? 'agent-runs/deepseek-f103-build',
    task: '请根据提供的实测接线契约生成 F103 OLED 固定测试工程，并实际调用编译工具验证。不要烧录。最终用中文报告工具证据、编译结果、产物路径和未验证事项。不要将历史实板验收说成本次已经实板验收。',
  }, { onProgress: text => process.stderr.write(`${text}\n`) });
  const generation = record.toolResults.find(r => r.name === 'generate_firmware' && r.result?.ok);
  const compilation = [...record.toolResults].reverse().find(r => r.name === 'compile_firmware' && r.result?.ok);
  let binaryHashMatches = false, vectorsMatch = false;
  if (compilation) {
    const bin = await readFile(join(compilation.result.buildDirectory, 'firmware.bin'));
    const vectors = compilation.result.vectors;
    vectorsMatch = bin.length >= 8 && bin.readUInt32LE(0) === vectors?.stackPointer &&
      bin.readUInt32LE(4) === vectors?.resetVector;
    binaryHashMatches = createHash('sha256').update(bin).digest('hex') === compilation.result.artifacts?.['firmware.bin']?.sha256;
  }
  const summary = {
    provider: record.provider, requestedModel: record.requestedModel,
    responseModels: [...new Set(record.turns.map(t => t.model))], status: record.status,
    tools: record.toolResults.map(t => ({ name: t.name, ok: t.result?.ok, code: t.result?.code })),
    verification: record.verification, compilation: record.compilation,
    binaryHashMatches, vectorsMatch, answerSource: record.answerSource,
    automatedChecksPassed: Boolean(record.status === 'answered' && generation && compilation && binaryHashMatches &&
      vectorsMatch && record.answerSource === 'compile_firmware' &&
      record.verification.compiled && !record.verification.flashed && !record.verification.hardwareTested),
    answerReview: 'pending-human-review',
  };
  await writeFile(join(directory, 'acceptance-summary.json'), JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify({ directory, ...summary, answer: record.answer ?? record.error }, null, 2));
  if (!summary.automatedChecksPassed) process.exitCode = 1;
}
main().catch(() => { console.error('DeepSeek F103 check failed; inspect local run records and configuration.'); process.exitCode = 1; });
