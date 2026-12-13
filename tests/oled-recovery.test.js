import test from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { generateF103Oled } from '../src/generators/f103-oled.js';
import { buildBoardContract } from '../src/board-contract.js';

const exec = promisify(execFile);
for (const pins of ['PB8/PB9','PB6/PB7']) test(pins+' OLED backs off, resets scan state and recovers from bus and frame faults', async t => {
  try { await exec('gcc', ['--version']); }
  catch (e) {
    if (e.code === 'ENOENT') return t.skip('GCC required for host simulation');
    throw e;
  }
  const dir = await mkdtemp(join(tmpdir(), 'oled-host-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const contract = pins === 'PB6/PB7'
    ? buildBoardContract(await readFile(new URL('../fixtures/board-contract/f103-oled-pb67-netlist.json', import.meta.url),'utf8'))
    : JSON.parse(await readFile(new URL('../profiles/boards/f103-oled-observed.json', import.meta.url)));
  const { files } = await generateF103Oled(contract);
  // Stub GPIO and ACKs, retaining the generated scan, timeout, frame and retry code.
  const source = files['main.c'].split('int main(void)')[0]
    .replace(/^#define R\(a\) .+$/m, 'static uint32_t led;\n#define R(a) led')
    .replace(/^#define BSRR .+$/m, 'static uint32_t BSRR;')
    .replace(/^#define IDR .+$/m, 'static uint32_t IDR, device, nack;')
    .replace(/static int byte_out[^]*?\n}/, `static int byte_out(uint8_t value) {
        return oled_diag.stage==1 ? value==(device<<1) : !nack;
    }`);
  await writeFile(join(dir, 'pin2code_board.h'), files['pin2code_board.h']);
  await writeFile(join(dir, 'sim.c'), source + `
#include <assert.h>
#include <stddef.h>
static void tick(int n) { while(n--) service_display(); }
#ifdef PIN2CODE_BUTTON
static void samples(int level, int n) { while(n--) sample_button(level); }
#ifdef PIN2CODE_PAGES
static void click(void) { samples(1,60); samples(0,40); }
static void twice(void) { click(); click(); tick(1); }
static void next_page(void) { click(); samples(0,350); tick(1); }
static void reset_page(void) { samples(1,2500); samples(0,400); tick(1); }
#endif
#endif
int main(void) {
    assert(offsetof(Diagnostics, failures)==48);
    IDR=SDA; tick(1);
#ifdef PIN2CODE_UPTIME
    for (int i=0;i<999;i++) SysTick_Handler();
    assert(!led && !seconds);
    SysTick_Handler();
    assert(led==(1u<<29) && seconds==1);
    for (int i=0;i<1000;i++) SysTick_Handler();
    assert(led==(1u<<13) && seconds==2 && !oled_diag.frames);
#endif
    assert(oled_diag.error==2 && oled_diag.failures==1);
    IDR=SCL; tick(1); assert(!oled_diag.retries);
    tick(1); assert(oled_diag.error==1 && oled_diag.retries==1);
    IDR=SCL|SDA; device=0x3d; tick(4);
    assert(oled_diag.error==4 && oled_diag.count==1);
    device=0; tick(7); assert(oled_diag.retries==2);
    tick(1); assert(!oled_diag.count && !oled_diag.address && !oled_diag.ack[1]);
    device=0x3c; tick(8);
    assert(oled_diag.stage==3 && !oled_diag.error && oled_diag.frames==1);
    assert(oled_diag.recoveries==1 && oled_diag.last_error==4);
    assert(oled_diag.payload_bytes==1024);
#ifdef PIN2CODE_PAGES
    samples(1,19); samples(0,400); assert(active_page==0);
    twice(); assert(paused && !active_page && oled_diag.payload_bytes==23);
    led=1; SysTick_Handler(); assert(!timer_ms);
    twice(); assert(!paused);
    for(int i=0;i<1000;i++) { led=1; SysTick_Handler(); }
    tick(1); assert(oled_diag.displayed_value==1);
    reset_page(); assert(!timer_ms && !active_page);
    click(); samples(0,329); assert(!active_page);
    samples(0,1); tick(1); assert(active_page==1);
    twice(); assert(button_count==1 && oled_diag.displayed_value==1);
    reset_page(); assert(!button_count && active_page==1);
    next_page(); assert(active_page==2 && oled_diag.displayed_value==4);
    twice(); assert(show_recovery && oled_diag.displayed_value==1);
    reset_page(); assert(!oled_diag.displayed_value && oled_diag.recoveries==1);
    twice(); assert(!oled_diag.displayed_value && oled_diag.failures==4);
    nack=1; next_page(); assert(!active_page && oled_diag.error==3);
    nack=0; tick(2); assert(oled_diag.stage==3 && oled_diag.payload_bytes==1024);
    return 0;
#endif
#ifdef PIN2CODE_BUTTON
    samples(1,19); samples(0,30); assert(!button_count && !button_down);
    samples(1,100); samples(0,10); samples(1,10); samples(0,20);
    assert(button_count==1 && !button_down);
#endif
#ifdef PIN2CODE_UPTIME
    tick(1); assert(oled_diag.frames==1);
    seconds=3;
#endif
    nack=1; tick(1);
    assert(oled_diag.error==3 && oled_diag.stage==2 && oled_diag.frames==1);
    nack=0; tick(2);
    assert(oled_diag.recoveries==2 && oled_diag.frames==2 && !oled_diag.error);
#ifdef PIN2CODE_BUTTON
    assert(oled_diag.displayed_value==1);
    samples(1,1999); samples(0,20); assert(button_count==2);
#endif
    assert(oled_diag.payload_bytes==1024);
#ifdef PIN2CODE_UPTIME
    seconds=9;
#endif
    tick(1); assert(oled_diag.frames==3 && oled_diag.failures==5);
    assert(oled_diag.payload_bytes==5);
#ifdef PIN2CODE_BUTTON
    samples(1,1999); assert(button_count==2);
    samples(1,1); assert(!button_count && button_resets==1);
    samples(1,4000); samples(0,20); tick(1);
    assert(!button_count && button_resets==1 && !oled_diag.displayed_value);
    samples(1,50); samples(0,20); assert(button_count==1);
#endif
#ifdef PIN2CODE_UPTIME
    seconds=10; tick(1);
    assert(oled_diag.payload_bytes==11 && oled_diag.displayed_value==10);
    seconds=99; tick(1); seconds=100; tick(1);
    assert(oled_diag.payload_bytes==17 && oled_diag.displayed_value==100);
#endif
    return 0;
}`);
  const exe = join(dir, 'sim.exe');
  const timed = await generateF103Oled(contract, 'LED每1秒翻转，OLED显示运行时间');
  const button = await generateF103Oled(contract, '按键计数');
  const pages = await generateF103Oled(contract, 'OLED多功能页面');
  for (const header of [files, timed.files, button.files, pages.files].map(f => f['pin2code_board.h'])) {
    await writeFile(join(dir, 'pin2code_board.h'), header);
    await exec('gcc', ['-std=c99', 'sim.c', '-o', exe], { cwd: dir });
    await exec(exe, [], { cwd: dir, timeout: 5000 });
  }
});
