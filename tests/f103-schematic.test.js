import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildBoardContract } from '../src/board-contract.js';
import { generateF103Oled } from '../src/generators/f103-oled.js';

const text = await readFile(new URL('../fixtures/board-contract/f103-oled-netlist.json',import.meta.url),'utf8');
const app = 'LED每隔1秒翻转一次，OLED多功能页面切换';

const revised = await readFile(new URL('../fixtures/board-contract/f103-oled-pb67-netlist.json',import.meta.url),'utf8');

test('PB6/PB7 changes both software I2C lines and GPIO configuration, leaving PB0..5 untouched',async () => {
  const board = buildBoardContract(revised);
  const {files,report} = await generateF103Oled(board,app);
  assert.deepEqual(report.configuration.oledPins,{scl:'PB6',sda:'PB7'});
  assert.match(files['pin2code_board.h'],/SCL \(1u << 6\)\s+#define PIN2CODE_SDA \(1u << 7\)/);
  assert.ok(files['main.c'].includes('R(0x40010C00u)=(R(0x40010C00u)&0x00FFFFFFu)|0x66000000u;'));
  assert.doesNotMatch(files['main.c'],/40010C04|PB8|PB9/);
  assert.equal(files['main.c'].split('(IDR>>PIN2CODE_SCL_BIT)&3').length-1,2);
  assert.match(files['pin2code_board.h'],/PIN2CODE_SCL_BIT 6u/);
  assert.equal(report.verification.hardwareTested,false);
  const original = await generateF103Oled(buildBoardContract(text),app);
  assert.deepEqual(original.report.configuration.oledPins,{scl:'PB8',sda:'PB9'});
  assert.match(original.files['main.c'],/40010C04u/);
});

test('reject mixed, swapped and misnumbered alternate pins',async () => {
  for (const edit of [
    p=>Object.assign(p[43],{number:'46',name:'PB9'}),
    p=>{p[42].net='OLED_SDA';p[43].net='OLED_SCL';},
    p=>p[42].name='PB5',
  ]) {
    const data = JSON.parse(revised);
    edit(data.components.U1.pinInfoMap);
    await assert.rejects(generateF103Oled(buildBoardContract(JSON.stringify(data)),app),/wiring mismatch/);
  }
});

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
