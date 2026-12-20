import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { layeredTarget } from '../f103-targets.js';

// 两种分层工程共用固定模板渲染。文件名、目录和板级头文件名都来自项目清单。
export async function renderLayered(target, contract, { header, configuration }, application, limitations) {
  const { templates, headerName } = layeredTarget(target);
  const files = {};
  for (const [folder, names] of Object.entries(templates)) {
    for (const name of names) {
      const url = new URL('../../firmware/' + folder + '/' + name, import.meta.url);
      files[name] = (await readFile(url, 'utf8')).replace(/\r\n/g, '\n');
    }
  }
  const interval = /^#define BLINK_INTERVAL_MS \d+u$/gm;
  if (files['app.c'].match(interval)?.length !== 1) throw new Error('请检查应用模板的翻转间隔定义');
  files['app.c'] = files['app.c'].replace(interval, '#define BLINK_INTERVAL_MS ' + application.ledToggleMs + 'u');
  files[headerName] = header;
  files['board-contract.json'] = JSON.stringify(contract, null, 2) + '\n';
  const report = {
    schemaVersion: '0.1', target, template: target,
    application, configuration, source: contract.source,
    contractSha256: createHash('sha256').update(files['board-contract.json']).digest('hex'),
    files: Object.keys(files), verification: { compiled: false, flashed: false, hardwareTested: false },
    limitations,
  };
  files['pin2code_generation.json'] = JSON.stringify(report, null, 2) + '\n';
  return { files, report };
}
