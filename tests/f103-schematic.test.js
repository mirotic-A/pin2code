import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildBoardContract } from '../src/board-contract.js';
import { generateF103Oled } from '../src/generators/f103-oled.js';

const text = await readFile(new URL('../fixtures/board-contract/f103-oled-netlist.json',import.meta.url),'utf8');
const app = 'LED每隔1秒翻转一次，OLED多功能页面切换';

test('F103 export keeps schematic evidence and matches the tested firmware sources', async () => {
  const board = buildBoardContract(text);
  const {files,report} = await generateF103Oled(board,app);
  assert.equal(report.source.format,'jlc-eda-netlist');
  assert.equal(report.configuration.button.pin,'PA0');
  assert.deepEqual(JSON.parse(files['board-contract.json']),board);
  const observed = JSON.parse(await readFile(new URL('../profiles/boards/f103-oled-observed.json',import.meta.url),'utf8'));
  const reference = await generateF103Oled(observed,app);
  for (const name of ['main.c','pin2code_board.h','startup.s','memory.sct']) assert.equal(files[name],reference.files[name]);
});

test('F103 schematic rejects changed signal, address, button, LED and stale net evidence',async () => {
  for (const edit of [
    c=>c.U1.pinInfoMap[45].net='OLED_SDA',
    c=>c.J1.props['I2C Address']='0x3D',
    c=>c.SW1.pinInfoMap[3].net='3V3',
    c=>c.SW1.props['Active Level']='high',
    c=>c.U1.pinInfoMap[2].net='',
  ]) {
    const data = JSON.parse(text);
    edit(data.components);
    await assert.rejects(generateF103Oled(buildBoardContract(JSON.stringify(data)),app));
  }
  const board = buildBoardContract(text);
  board.nets[0].pins.pop();
  await assert.rejects(generateF103Oled(board,app),/wiring mismatch/);
});
