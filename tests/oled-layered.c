#include <assert.h>
#include <string.h>
#include "app.h"
#include "board.h"
#include "runtime.h"
#include "oled_runtime.h"
#include "timer_runtime.h"
#include "oled_board.h"
#include "legacy_glyphs.h"

/* 从真实板级代码的置位/复位写入还原线路，按第九个时钟提供应答。
 * 测试不替换驱动中的起停、字节发送、地址探测和恢复逻辑。 */
static volatile uint32_t enable, low, high, bsrr, idr, control, reload, current;
static volatile uint32_t key_crl, key_bsrr, key_idr;
static volatile uint32_t led_crh, led_bsrr;
static uint32_t led_writes;
enum { LIGHT_OFF = 1u << 13, LIGHT_ON = 1u << 29 };
static const uint32_t scl = 1u << OLED_SCL_BIT, sda = 1u << OLED_SDA_BIT;
static uint32_t lines, stuck, release_after, rises, reads;
static int dirty, started, ack, nack_data, nack_on;
static uint32_t responding, starts, stops, probes, chunks, pixels, init_count, on_count;
static uint8_t packet[26], bit, byte, size, rejected, page, column;
static uint8_t panel[8][128];

static void finish_packet(void) {
    assert(size > 0 && bit == 1);
    if (size == 1) {
        assert(packet[0] == (8u + probes % 112u) * 2u);
        ++probes;
        return;
    }
    assert(packet[0] == 0x78 && size >= 3);
    if (rejected) return;
    if (packet[1] == 0x40) {
        uint32_t n = size - 2;
        assert(n <= OLED_CHUNK && column + n <= 128 && page < 8);
        memcpy(&panel[page][column], packet + 2, n);
        pixels += n;
        ++chunks;
    } else {
        assert(packet[1] == 0);
        if (packet[2] == 0xae) {
            assert(size == 26 && packet[25] == 0xa6);
            ++init_count;
        } else if (packet[2] == 0xaf) {
            assert(size == 3);
            ++on_count;
        } else {
            assert(size == 5 && (packet[2] & 0xf8) == 0xb0);
            page = packet[2] & 7;
            column = (uint8_t)(packet[3] | ((packet[4] & 15u) << 4));
        }
    }
}

static void apply_lines(void) {
    uint32_t old = lines;
    if (!dirty) return;
    dirty = 0;
    assert(!(bsrr & ~((sda | scl) | ((sda | scl) << 16))));
    lines = (lines | (bsrr & 0xffffu)) & ~(bsrr >> 16);
    if ((lines & scl) && (old & scl) && ((lines ^ old) & sda)) {
        if (!(lines & sda)) {
            assert(!started);
            started = 1;
            bit = byte = size = rejected = 0;
            ++starts;
        } else if (started) {
            finish_packet();
            ++stops;
            started = 0;
        }
    }
    if (!(lines & scl)) ack = 0;
    if ((old & scl) || !(lines & scl)) return;
    ++rises;
    if (release_after && rises == release_after) stuck = 0;
    if (!started) return;
    if (bit < 8) {
        byte = (uint8_t)((byte << 1) | ((lines & sda) != 0));
        ++bit;
        return;
    }
    assert(lines & sda);
    assert(size < sizeof packet);
    packet[size++] = byte;
    ack = size == 1 ? ((byte == 0x78 && (responding & 1u)) ||
                        (byte == 0x7a && (responding & 2u))) : 1;
    if (size == 3 && ((nack_data && packet[1] == 0x40) ||
                      (nack_on && packet[1] == 0 && byte == 0xaf)))
        ack = 0;
    if (!ack) rejected = 1;
    bit = byte = 0;
}

volatile uint32_t *OLED_Register(uint32_t address) {
    apply_lines();
    switch (address) {
    case 0x40021018u: return &enable;
    case 0x40010800u: assert(key_bsrr == 1 && control == 0); return &key_crl;
    case 0x40010808u: assert(control == 7); return &key_idr;
    case 0x40010810u: assert(enable & 4u); return &key_bsrr;
    case 0x40010c00u: assert(lines == (scl | sda)); return &low;
    case 0x40010c04u: assert(lines == (scl | sda)); return &high;
    case 0x40010c08u:
        ++reads;
        idr = lines & ~stuck & ~(ack ? sda : 0);
        return &idr;
    case 0x40010c10u: assert(enable & 8u); dirty = 1; return &bsrr;
    case 0x40011004u: assert(led_bsrr == LIGHT_OFF && control == 0); return &led_crh;
    case 0x40011010u: assert(enable & 16u); ++led_writes; return &led_bsrr;
    case 0xe000e010u: return &control;
    case 0xe000e014u: return &reload;
    case 0xe000e018u: return &current;
    default: assert(0); return &control;
    }
}

static OledInfo info(void) {
    OledInfo result;
    assert(OLED_GetInfo(0, &result) == OLED_OK);
    return result;
}

static void service(uint32_t now) {
    uint32_t before = starts, payload = pixels;
    OLED_Service(now);
    apply_lines();
    assert(!started && starts == stops && starts - before <= 2);
    assert(pixels - payload <= OLED_CHUNK);
}

static void until_frame(uint32_t now, uint32_t wanted) {
    unsigned i;
    for (i = 0; i < 200 && info().frames < wanted; ++i) service(now);
    assert(info().frames == wanted);
}

static void application(uint32_t now, AppStatus (*step)(void)) {
    Timer_BeginFrame(now);
    assert(step() == APP_OK);
    assert(Timer_EndFrame() == TIMER_OK);
}

/* 参考字形和文字排版取自原三页模板，逐字节核对模拟屏幕。 */
static void expect_screen(const char *label, const char *digits) {
    unsigned p, x;
    memset(frame, 0, sizeof frame);
    text(1, 20, "PIN2CODE");
    text(3, 20, label);
    text(5, 20, digits);
    for (x = 0; x < 128; ++x) { frame[x] |= 1; frame[896 + x] |= 128; }
    for (p = 0; p < 8; ++p) frame[p*128] = frame[p*128 + 127] = 255;
    assert(!memcmp(panel, frame, sizeof frame));
}

static void init_board(void) {
    uint32_t initial = 0xdeadbeefu;
    enable = 2;
    key_crl = initial;
    key_idr = 1;
    key_bsrr = 0;
    low = high = initial;
    led_crh = initial;
    led_bsrr = 0;
    assert(Board_Init() == APP_OK);
    assert(enable == 30 && control == 7 && reload == 7999 && current == 0);
    assert(led_crh == ((initial & ~(15u << 20)) | (6u << 20)) && led_bsrr == LIGHT_OFF);
    assert(key_crl == ((initial & ~15u) | 8u) && key_bsrr == 1);
    if (OLED_SCL_BIT == 6) {
        assert(low == ((initial & 0x00ffffffu) | 0x66000000u) && high == initial);
    } else {
        assert(high == ((initial & 0xffffff00u) | 0x66u) && low == initial);
    }
}

static void check_images(void) {
    uint32_t before;
    unsigned i;
    init_board();
    responding = 1;
    application(0, App_Init);
    service(99);
    assert(!starts && info().pending);
    service(100);
    for (i = 0; i < 112; ++i) {
        service(100);
        assert(probes == i + 1);
    }
    service(100);
    assert(init_count == 1 && !pixels);
    for (i = 0; i < 12; ++i) service(100);
    assert(pixels == 12 * 16 && !info().online);
    application(1000, App_Update);
    application(2000, App_Update);
    assert(OLED_Clear(0) == OLED_OK); /* 未提交的清空必须留在编辑区 */
    until_frame(2000, 1);
    assert(on_count == 1 && chunks == 64 && info().online && info().pending);
    assert(info().payload_bytes == 1024);
    expect_screen("SEC ", "0000000000");
    until_frame(2000, 2);
    expect_screen("SEC ", "0000000002"); /* 跳过尚未发送的 1 */
    assert(info().payload_bytes <= 5 && !info().pending);
    application(2000, App_Init);
    application(4000, App_Update);
    before = starts;
    for (i = 0; i < 5; ++i) service(4000);
    assert(info().frames == 2 && starts == before && !info().pending);
    assert(OLED_Text(0, 20, 3, "STOP") == OLED_OK);
    assert(OLED_Submit(0) == OLED_OK);
    until_frame(4000, 3);
    assert(info().payload_bytes <= 23);
    expect_screen("STOP", "0000000002");
    assert(OLED_Text(0, 20, 3, "KEY ") == OLED_OK);
    assert(OLED_Number(0, 20, 5, UINT32_MAX, 10) == OLED_OK);
    assert(OLED_Submit(0) == OLED_OK);
    until_frame(4000, 4);
    expect_screen("KEY ", "4294967295");
    assert(OLED_Text(0, 20, 3, "ERR ") == OLED_OK);
    assert(OLED_Submit(0) == OLED_OK);
    until_frame(4000, 5);
    expect_screen("ERR ", "4294967295");
    assert(OLED_Text(0, 20, 3, "REC ") == OLED_OK);
    assert(OLED_Submit(0) == OLED_OK);
    until_frame(4000, 6);
    expect_screen("REC ", "4294967295");
}

static void check_errors(void) {
    unsigned i;
    uint32_t before = starts, fault = UINT32_MAX - 400;
    OledConfig bad = { 0, 0x3c };
    OledDevice scratch;
    assert(OLED_Init(&scratch, &bad, 1, 0) == OLED_INVALID_CONFIG);
    assert(OLED_Clear(1) == OLED_INVALID_ID);
    assert(OLED_GetInfo(0, 0) == OLED_INVALID_ARGUMENT);
    assert(OLED_Text(0, 20, 3, 0) == OLED_INVALID_ARGUMENT);
    assert(OLED_Text(0, 20, 3, "KE?") == OLED_UNSUPPORTED_CHAR);
    assert(OLED_Text(0, 20, 3, "THIS IS A VERY LONG TEXT") == OLED_OUT_OF_RANGE);
    assert(OLED_Text(0, 124, 7, "X") == OLED_OUT_OF_RANGE);
    assert(OLED_Text(0, UINT32_MAX, 0, "X") == OLED_OUT_OF_RANGE);
    assert(OLED_Text(0, 0, 8, "X") == OLED_OUT_OF_RANGE);
    assert(OLED_Number(0, 20, 5, 0, 0) == OLED_OUT_OF_RANGE);
    assert(OLED_Number(0, 20, 5, 0, 11) == OLED_OUT_OF_RANGE);
    assert(OLED_Number(0, 20, 5, 100, 2) == OLED_OUT_OF_RANGE);
    assert(OLED_Submit(0) == OLED_OK);
    for (i = 0; i < 5; ++i) service(4000);
    assert(starts == before && info().frames == 6);
    assert(OLED_Number(0, 20, 5, 7, 10) == OLED_OK);
    assert(OLED_Submit(0) == OLED_OK);
    service(fault);
    service(fault); /* 第一段已写入，但还不能记作一帧成功 */
    nack_data = 1;
    service(fault);
    assert(info().error == OLED_NO_ACK && !info().online && info().pending);
    assert(info().failures == 1 && info().frames == 6);
    nack_data = 0;
    memset(panel, 0x55, sizeof panel);
    assert(OLED_Number(0, 20, 5, 8, 10) == OLED_OK);
    assert(OLED_Submit(0) == OLED_OK);
    service(fault + 999);
    assert(!info().retries);
    until_frame(fault + 1000, 7);
    assert(info().payload_bytes == 1024 && info().retries == 1 && info().recoveries == 1);
    assert(!info().error && info().last_error == OLED_NO_ACK);
    expect_screen("REC ", "0000000008");
    assert(OLED_Text(0, 123, 7, "X") == OLED_OK);
}

static void check_recovery(void) {
    unsigned i;
    init_board();
    application(0, App_Init);
    stuck = scl;
    reads = 0;
    service(100);
    assert(info().error == OLED_CLOCK_TIMEOUT && reads == 1001);
    stuck = sda;
    service(1099);
    assert(!info().retries);
    rises = 0;
    service(1100);
    assert(info().error == OLED_BUS_BUSY && rises == 10);
    rises = 0;
    release_after = 3;
    service(3099);
    assert(info().retries == 1 && rises == 0);
    service(3100);
    assert(!stuck && rises == 4);
    release_after = 0;
    responding = 2; /* 仅 0x3d */
    for (i = 0; i < 112; ++i) service(3100);
    assert(info().error == OLED_WRONG_DEVICE && info().failures == 3);
    service(7099);
    assert(info().retries == 2);
    responding = 3; /* 两台同时应答 */
    for (i = 0; i < 113; ++i) service(7100);
    assert(info().error == OLED_WRONG_DEVICE && info().failures == 4);
    responding = 0;
    for (i = 0; i < 113; ++i) service(11100);
    assert(info().error == OLED_WRONG_DEVICE && info().failures == 5);
    responding = 1;
    nack_on = 1;
    for (i = 0; i < 200; ++i) service(15100);
    assert(info().error == OLED_NO_ACK && info().failures == 6);
    assert(info().frames == 0 && !info().online);
    nack_on = 0;
    application(19100, App_Update);
    until_frame(19100, 1);
    assert(info().retries == 6 && info().recoveries == 1);
    expect_screen("SEC ", "0000000019");
    /* 恢复后下一次错误重新从 1 秒等待开始。 */
    application(20000, App_Update);
    nack_data = 1;
    service(20000);
    service(20000);
    assert(info().error == OLED_NO_ACK && info().failures == 7);
    nack_data = 0;
    service(20999);
    assert(info().retries == 6);
    until_frame(21000, 2);
    assert(info().retries == 7 && info().recoveries == 2);
    expect_screen("SEC ", "0000000020");
}

static void dummy_line(uint8_t pin, int release) { (void)pin; (void)release; }
static uint8_t blocked_clock(void) { return I2C_SDA; }
static uint8_t blocked_data(void) { return I2C_SCL; }

static void check_isolation(void) {
    static OledDevice displays[2];
    static const SoftI2cBus a = {dummy_line, blocked_clock}, b = {dummy_line, blocked_data};
    OledConfig configs[] = {{&a, 0x3c}, {&b, 0x3c}};
    OledInfo other;
    assert(OLED_Init(displays, configs, 2, 0) == OLED_OK);
    assert(OLED_Text(1, 0, 0, "A") == OLED_OK);
    assert(OLED_Submit(1) == OLED_OK);
    assert(OLED_GetInfo(1, &other) == OLED_OK && other.pending && !info().pending);
    configs[1].bus = &a;
    assert(OLED_Init(displays, configs, 2, 0) == OLED_INVALID_CONFIG);
    configs[1].bus = &b;
    configs[1].address7 = 0x3d;
    assert(OLED_Init(displays, configs, 2, 0) == OLED_INVALID_CONFIG);
    OLED_Service(100);
    assert(info().error == OLED_CLOCK_TIMEOUT);
    assert(OLED_GetInfo(1, &other) == OLED_OK && !other.failures && other.pending);
    OLED_Service(100);
    assert(OLED_GetInfo(1, &other) == OLED_OK && other.error == OLED_BUS_BUSY);
    assert(other.failures == 1 && info().failures == 1);
}

/* 只推进真实节拍中断，模拟前台尚未得到执行机会。 */
static void ticks(int pressed, uint32_t ms) {
    uint32_t before = starts, writes = led_writes, now = Board_Millis(), i;
    key_idr = pressed ? 0xfffeu : 0xffffu;
    for (i = 0; i < ms; ++i) SysTick_Handler();
    assert(Board_Millis() == now + ms && starts == before && led_writes == writes);
}

static void tap(void) { ticks(1, 60); ticks(0, 20); }
static void twice(void) { tap(); tap(); }
static void click(void) { tap(); ticks(0, 350); }
static void hold(void) { ticks(1, 2000); ticks(0, 20); }

static void foreground(void) {
    uint32_t before = starts, data = pixels;
    assert(Firmware_Update() == APP_OK);
    apply_lines();
    assert(!started && starts == stops && starts - before <= 2);
    assert(pixels - data <= OLED_CHUNK);
    assert(Key_Poll(KEY_USER) == KEY_NONE);
}

static void finish_display(void) {
    unsigned i;
    foreground();
    for (i = 0; i < 200 && (!info().online || info().pending); ++i) foreground();
    assert(info().online && !info().pending);
}

static void check_key_timing(void) {
    unsigned i;
    responding = 1;
    assert(Firmware_Init() == APP_OK);
    ticks(1, 19);
    ticks(0, 81);
    for (i = 0; i < 118; ++i) foreground();
    assert(!info().online && info().pending);
    ticks(0, 730);
    twice();
    assert(Board_Millis() == 990);
    ticks(0, 20);
    finish_display(); /* 刷屏时确认双击，前台晚了 20 毫秒，不能多算一秒。 */
    expect_screen("STOP", "0000000000");
    twice();
    ticks(0, 9);
    finish_display();
    expect_screen("SEC ", "0000000000");
    ticks(0, 1);
    finish_display();
    expect_screen("SEC ", "0000000001");

    twice();
    finish_display();
    expect_screen("STOP", "0000000001");
    ticks(1, 1999);
    finish_display();
    expect_screen("STOP", "0000000001");
    ticks(1, 1);
    finish_display();
    expect_screen("STOP", "0000000000");
    ticks(1, 2100);
    ticks(0, 20);
    twice();
    ticks(0, 999);
    finish_display();
    expect_screen("SEC ", "0000000000");
    ticks(0, 1);
    finish_display();
    expect_screen("SEC ", "0000000001");

    ticks(1, 2000);
    finish_display();
    expect_screen("SEC ", "0000000000");
    ticks(1, 2000); /* 持续按住不能重复清零 */
    ticks(0, 20);
    finish_display();
    expect_screen("SEC ", "0000000002");
    assert(!Board_KeyDropped());
}

static void check_pages(void) {
    assert(Firmware_Init() == APP_OK);
    ticks(0, 100);
    finish_display();
    tap();
    ticks(0, 349);
    finish_display();
    expect_screen("SEC ", "0000000000");
    ticks(0, 1);
    finish_display();
    expect_screen("KEY ", "0000000000");
    twice();
    twice();
    finish_display();
    expect_screen("KEY ", "0000000002");
    ticks(0, 2400); /* 秒表后台运行，计数页无须重画。 */
    foreground();
    assert(!info().pending);
    click();
    finish_display();
    expect_screen("ERR ", "0000000000");
    click();
    finish_display();
    expect_screen("SEC ", "0000000004");
    twice(); /* 4270 毫秒暂停，随后离开计时页。 */
    click();
    finish_display();
    expect_screen("KEY ", "0000000002");
    hold();
    finish_display();
    expect_screen("KEY ", "0000000000");
    click();
    click();
    finish_display();
    expect_screen("STOP", "0000000004");
    twice();
    ticks(0, 729);
    finish_display();
    expect_screen("SEC ", "0000000004");
    ticks(0, 1);
    finish_display();
    expect_screen("SEC ", "0000000005");
}

static void check_status_page(void) {
    assert(Firmware_Init() == APP_OK);
    ticks(0, 100);
    finish_display();
    click();
    twice(); /* 先翻到计数页，再加一。 */
    finish_display();
    expect_screen("KEY ", "0000000001");
    click();
    nack_data = 1;
    foreground();
    foreground();
    assert(info().error == OLED_NO_ACK && info().failures == 1);
    nack_data = 0;
    stuck = scl;
    ticks(0, 1000);
    foreground();
    assert(info().error == OLED_CLOCK_TIMEOUT && info().failures == 2);
    stuck = 0;
    ticks(0, 2000);
    finish_display();
    expect_screen("ERR ", "0000000002");
    twice();
    finish_display();
    expect_screen("REC ", "0000000001");
    hold();
    finish_display();
    expect_screen("REC ", "0000000000");
    assert(info().failures == 2 && info().recoveries == 1);
    click();
    click();
    finish_display();
    expect_screen("KEY ", "0000000001");
    click();
    finish_display();
    expect_screen("REC ", "0000000000"); /* 切页保留当前统计项。 */
    twice();
    finish_display();
    expect_screen("ERR ", "0000000000");

    twice();
    nack_data = 1;
    foreground();
    foreground();
    assert(info().failures == 3);
    nack_data = 0;
    ticks(0, 1000);
    finish_display(); /* 重新开屏后驱动才确认恢复。 */
    assert(info().recoveries == 2);
    finish_display(); /* 无须按键，下一轮应自动更新恢复次数。 */
    expect_screen("REC ", "0000000001");
    twice();
    finish_display();
    expect_screen("ERR ", "0000000001");
}

static void check_blink(void) {
    unsigned i;
    uint32_t writes;
    assert(Firmware_Init() == APP_OK);
    writes = led_writes;
    ticks(0, 999);
    finish_display();
    assert(led_writes == writes && led_bsrr == LIGHT_OFF);
    ticks(0, 1);
    finish_display();
    assert(led_writes == writes + 1 && led_bsrr == LIGHT_ON);
    twice();
    ticks(0, 840);
    finish_display();
    expect_screen("STOP", "0000000001");
    assert(led_writes == writes + 2 && led_bsrr == LIGHT_OFF);
    /* 六次单击转两圈，跨过两个翻转点。中间的灯和页面均无需输出。 */
    for (i = 0; i < 6; ++i) click();
    ticks(0, 419);
    foreground();
    assert(Board_Millis() == 4999 && led_writes == writes + 2 && !info().pending);
    ticks(0, 1);
    foreground();
    assert(led_writes == writes + 3 && led_bsrr == LIGHT_ON);
    for (i = 0; i < 6; ++i) click();
    ticks(0, 420); /* 再跨三个翻转点，实际只写一次。 */
    foreground();
    assert(Board_Millis() == 8000 && led_writes == writes + 4 && led_bsrr == LIGHT_OFF);
    assert(!info().pending && !Board_KeyDropped());
    expect_screen("STOP", "0000000001");
}

static void check_timer_wrap(void) {
    uint32_t start = UINT32_MAX - 499u, writes;
    init_board();
    writes = led_writes;
    application(start, App_Init);
    until_frame(start, 1);
    application(499, App_Update); /* 毫秒计数回绕，实际只过了 999 毫秒。 */
    assert(!info().pending && led_writes == writes);
    application(500, App_Update);
    until_frame(500, 2);
    expect_screen("SEC ", "0000000001");
    assert(led_writes == writes + 1 && led_bsrr == LIGHT_ON);
    application(2500, App_Update);
    until_frame(2500, 3);
    expect_screen("SEC ", "0000000003");
    assert(led_writes == writes + 1 && led_bsrr == LIGHT_ON);
}

static void check_backlog(void) {
    unsigned i;
    assert(Firmware_Init() == APP_OK);
    ticks(0, 840);
    twice(); /* 整秒边界暂停，仍领取已经到期的一秒。 */
    finish_display();
    expect_screen("STOP", "0000000001");

    assert(Firmware_Init() == APP_OK);
    stuck = scl;
    ticks(0, 100);
    foreground();
    assert(info().error == OLED_CLOCK_TIMEOUT);
    twice(); /* 260 毫秒暂停 */
    ticks(0, 1200);
    twice(); /* 1620 毫秒继续 */
    ticks(0, 760);
    stuck = 0;
    finish_display();
    assert(info().recoveries == 1);
    expect_screen("SEC ", "0000000001"); /* 260 + 760 = 1020 */
    ticks(0, 979);
    finish_display();
    expect_screen("SEC ", "0000000001");
    ticks(0, 1);
    finish_display();
    expect_screen("SEC ", "0000000002");

    assert(Firmware_Init() == APP_OK);
    for (i = 0; i < KEY_CAPACITY; ++i) click();
    twice(); /* 满时丢弃新的双击，不得把已排队的单击覆盖掉。 */
    assert(Board_KeyDropped() == 1);
    finish_display();
    expect_screen("ERR ", "0000000000"); /* 8 次单击后停在状态页。 */
    twice();
    finish_display();
    expect_screen("REC ", "0000000000");
    assert(Board_KeyDropped() == 1);
}

int main(void) {
    OLED_Service(0);
    assert(OLED_Submit(0) == OLED_NOT_INITIALIZED);
    assert(OLED_Clear(0) == OLED_NOT_INITIALIZED);
    check_images();
    check_errors();
    check_recovery();
    SysTick_Handler();
    assert(Board_Millis() == 1);
    check_isolation();
    check_key_timing();
    check_pages();
    check_status_page();
    check_blink();
    check_timer_wrap();
    check_backlog();
    return 0;
}
