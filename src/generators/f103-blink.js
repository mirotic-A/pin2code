import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { blinkBoardConfig } from '../../firmware/f103-blink/board-config.js';
import { blinkTemplates } from '../f103-targets.js';
import { parseBlinkInterval } from './f103-oled.js';

export async function generateF103Blink(contract, request, profile) {
  const { header, configuration } = await blinkBoardConfig(contract, profile);
  const ledToggleMs = parseBlinkInterval(request);

  const files = {};
  for (const [folder, names] of Object.entries(blinkTemplates)) {
    for (const name of names) {
      const url = new URL('../../firmware/' + folder + '/' + name, import.meta.url);
      files[name] = (await readFile(url, 'utf8')).replace(/\r\n/g, '\n');
    }
  }
  const interval = /^#define BLINK_INTERVAL_MS \d+u$/gm;
  if (files['app.c'].match(interval)?.length !== 1) throw new Error('请检查闪灯模板的翻转间隔定义');
  files['app.c'] = files['app.c'].replace(interval, '#define BLINK_INTERVAL_MS ' + ledToggleMs + 'u');
  files['blink_board.h'] = header;
  files['board-contract.json'] = JSON.stringify(contract, null, 2) + '\n';
  const report = {
    schemaVersion: '0.1', target: 'f103-blink', template: 'f103-blink',
    application: { ledToggleMs, display: null }, configuration, source: contract.source,
    contractSha256: createHash('sha256').update(files['board-contract.json']).digest('hex'),
    files: Object.keys(files), verification: { compiled: false, flashed: false, hardwareTested: false },
    limitations: ['仅驱动 PC13 板载灯，不操作显示屏或按键。仅供生成、编译和下载。'],
  };
  files['pin2code_generation.json'] = JSON.stringify(report, null, 2) + '\n';
  return { files, report };
}
