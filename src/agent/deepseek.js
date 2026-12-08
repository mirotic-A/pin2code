import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProvider } from './provider.js';
import { runAcceptance } from './acceptance.js';

export function checkDeepSeek(env = process.env) {
  const options = { provider: 'deepseek', model: env.DEEPSEEK_MODEL,
    baseUrl: env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com' };
  try {
    const provider = createProvider(options, env);
    return { ok: true, ...provider.metadata, networkTested: false };
  } catch (error) {
    // Only local validation errors; never print credential values or malformed URLs.
    return { ok: false, networkTested: false,
      error: error instanceof TypeError ? 'Invalid API base URL' : error.message };
  }
}

async function main(args) {
  try { process.loadEnvFile(resolve('.env')); } catch (error) { if (error.code !== 'ENOENT') throw new Error('Cannot load local .env'); }
  if (args.length === 1 && args[0] === '--check') {
    const result = checkDeepSeek();
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (!result.ok) process.exitCode = 1;
    return;
  }
  if (args.length !== 2 || args[0] !== '--case' || !['generate', 'missing-mcu', 'eco', 'polarity-conflict', 'all'].includes(args[1])) {
    throw new Error('Usage: node src/agent/deepseek.js --check | --case generate|missing-mcu|eco|polarity-conflict|all');
  }
  const check = checkDeepSeek();
  if (!check.ok) throw new Error(check.error);
  const { directory, summary } = await runAcceptance({ provider: 'deepseek', model: process.env.DEEPSEEK_MODEL,
    baseUrl: process.env.DEEPSEEK_BASE_URL, caseId: args[1], maxSteps: 8 }, {
    onProgress: text => process.stderr.write(`${text}\n`),
  });
  process.stdout.write(`自动检查：${summary.automatedChecksPassed ? '通过' : '未通过'}\n报告：${directory}\n仍需人工核对模型回答；未进行目标编译、烧录或实板测试。\n`);
  if (!summary.automatedChecksPassed) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(() => {
    process.stderr.write('DeepSeek 验证未启动或中断。请运行 npm run deepseek:check 检查本地配置，并检查运行目录中的记录。\n');
    process.exitCode = 1;
  });
}
