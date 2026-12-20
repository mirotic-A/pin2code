import { exampleHeader } from '../firmware/f103-blink/board-config.js';
import { buildExample } from './f103-example-build.js';

const { cwd, image } = await buildExample({
  folder: 'f103-blink', name: 'blink', driverNames: ['led', 'timer'],
  headerName: 'blink_board.h', header: await exampleHeader(), binDir: process.argv[2],
});
console.log(`独立闪灯示例编译和链接通过，${image.length} 字节，已核对复位和系统节拍向量。未烧录。\n${cwd}`);
