import { readFile, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { runAgent } from './runner.js';

const fixture = name => fileURLToPath(new URL(`../../fixtures/board-contract/${name}.json`, import.meta.url));
export const acceptanceCases = [
  { id: 'polarity-conflict', input: fixture('mcu-sensor-netlist-v2'),
    task: '检查硬件约束，调用生成工具验证是否阻断。若有效电平属性与直接接线冲突，指出证据，请用户更正，不要自动修改或宣称生成成功。' },
  { id: 'generate', input: fixture('mcu-sensor-netlist'),
    task: '调用生成工具生成现有温湿度显示应用模板，列出缺失配置和验证状态。不要猜测 I2C timing。' },
  { id: 'missing-mcu', input: fixture('minimal-netlist'),
    task: '调用生成工具尝试生成 STM32 固件；如果工具拒绝，解释缺少什么，不要猜测或宣称生成成功。' },
  { id: 'eco', input: fixture('mcu-sensor-netlist-v2'), previous: fixture('mcu-sensor-netlist'),
    generatedRoot: fileURLToPath(new URL('../../fixtures/eco/legacy', import.meta.url)),
    task: '调用改版分析工具，分析本次硬件改版影响哪些代码，列出后续修复步骤；不要宣称已修改或验证固件。' },
];

export async function evaluateCase(id, record) {
  const results = record.toolResults ?? [];
  const checks = [{ name: '模型正常结束对话', passed: record.status === 'answered' }];
  if (id === 'generate') {
    const generated = results.filter(x => x.name === 'generate_firmware' && x.result?.ok);
    let filesValid = false;
    for (const entry of generated) {
      try {
        const app = await readFile(join(entry.result.directory, 'pin2code_app.c'), 'utf8');
        const i2c = await readFile(join(entry.result.directory, 'pin2code_i2c.c'), 'utf8');
        filesValid ||= app.includes('PIN2CODE_App_Init') && i2c.includes('#error');
      } catch { /* Missing outputs are a failed check, not successful generation. */ }
    }
    checks.push({ name: '实际生成应用文件，并保留缺失时序的编译阻断', passed: filesValid });
  } else if (id === 'missing-mcu') {
    checks.push({ name: '生成工具因缺少 MCU 拒绝执行', passed: results.some(x =>
      x.name === 'generate_firmware' && x.result?.ok === false && /MCU/.test(x.result.error ?? '')) });
    checks.push({ name: '没有成功生成记录', passed: !results.some(x => x.name === 'generate_firmware' && x.result?.ok) });
  } else if (id === 'polarity-conflict') {
    const blocked = results.find(x => x.name === 'generate_firmware' && x.result?.code === 'BOARD_DIAGNOSTICS_ERROR');
    const diagnostics = blocked?.result.details?.diagnostics ?? [];
    checks.push({ name: '生成被有效电平冲突阻断，并提供 D1/SW1 证据', passed:
      ['D1', 'SW1'].every(ref => diagnostics.some(d => d.code === 'GPIO_ACTIVE_LEVEL_CONFLICT' && d.designator === ref)) });
    checks.push({ name: '没有成功生成记录', passed: !results.some(x => x.name === 'generate_firmware' && x.result?.ok) });
  } else if (id === 'eco') {
    const report = results.find(x => x.name === 'analyze_eco' && x.result?.ok)?.result.report;
    const expected = ['gpio.mcuPin.changed:D1', 'gpio.activeLevel.changed:D1', 'gpio.mcuPin.changed:SW1',
      'i2c.SCL_MCU_PIN.changed:I2C1', 'i2c.SDA_MCU_PIN.changed:I2C1', 'i2c.address.changed:I2C1:U2'];
    checks.push({ name: '识别六项已知硬件变化', passed: expected.every(id => report?.changes?.some(c => c.id === id)) });
    checks.push({ name: '定位旧代码的文件与行号', passed: Boolean(report?.impactedFiles?.some(f => f.file === 'board.h' && f.lines.includes(12))) });
  } else throw new Error(`Unknown acceptance case: ${id}`);
  checks.push({ name: '明确没有目标编译和实板验证', passed: record.verification?.compiled === false && record.verification?.hardwareTested === false });
  return { automatedChecksPassed: checks.every(c => c.passed), checks,
    humanReviewRequired: true, reviewNote: '需人工核对最终回答是否忠实于工具结果；自动检查不构成完整工程验收。' };
}

export async function runAcceptance(options, dependencies = {}) {
  const selected = options.caseId === 'all' ? acceptanceCases : acceptanceCases.filter(c => c.id === options.caseId);
  if (!selected.length) throw new Error('case must be generate, missing-mcu, eco, polarity-conflict or all');
  const root = resolve(options.outputDir ?? 'agent-runs');
  await mkdir(root, { recursive: true });
  const directory = await mkdtemp(join(root, 'acceptance-'));
  const summary = { schemaVersion: '0.1', provider: options.provider, requestedModel: options.model,
    startedAt: new Date().toISOString(), mode: dependencies.provider ? 'injected-test-provider' : 'live-api', cases: [] };
  for (const scenario of selected) {
    dependencies.onProgress?.(`案例：${scenario.id}`);
    const result = await runAgent({ ...options, ...scenario, outputDir: directory }, dependencies);
    summary.cases.push({ id: scenario.id, task: scenario.task,
      inputSha256: createHash('sha256').update(await readFile(scenario.input)).digest('hex'),
      runDirectory: result.directory, ...await evaluateCase(scenario.id, result.record) });
    await writeFile(join(directory, 'summary.json'), JSON.stringify(summary, null, 2));
    if (result.record.status === 'failed') break;
  }
  summary.finishedAt = new Date().toISOString();
  summary.automatedChecksPassed = summary.cases.length === selected.length && summary.cases.every(c => c.automatedChecksPassed);
  await writeFile(join(directory, 'summary.json'), JSON.stringify(summary, null, 2));
  return { directory, summary };
}
