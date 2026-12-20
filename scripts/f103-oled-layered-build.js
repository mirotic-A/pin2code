import { readFile } from 'node:fs/promises';
import { oledHeader } from '../firmware/f103-oled-layered/board-config.js';
import { buildExample } from './f103-example-build.js';

for (const [variant, source] of [['PB8-PB9', 'f103-oled-netlist.json'], ['PB6-PB7', 'f103-oled-pb67-netlist.json']]) {
  const netlist = await readFile(new URL('../fixtures/board-contract/' + source, import.meta.url), 'utf8');
  const { cwd, image } = await buildExample({
    folder: 'f103-oled-layered', variant, name: 'oled', driverNames: ['oled', 'soft_i2c', 'timer', 'key', 'led'],
    headerName: 'oled_board.h', header: await oledHeader(netlist), binDir: process.argv[2],
  });
  console.log(variant + ' 三页分层示例编译链接和向量检查通过，' + image.length + ' 字节，未烧录。\n' + cwd);
}
