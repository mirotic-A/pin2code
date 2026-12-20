#include "oled_runtime.h"
#include <string.h>

static OledDevice *screens;
static uint32_t screen_count, next_screen;

OledStatus OLED_Init(OledDevice *devices, const OledConfig *configs, uint32_t count, uint32_t now_ms) {
    uint32_t i, j;
    if (!devices || !configs || !count) return OLED_INVALID_CONFIG;
    for (i = 0; i < count; ++i) {
        const SoftI2cBus *bus = configs[i].bus;
        if (!bus || !bus->line || !bus->read || configs[i].address7 != 0x3c)
            return OLED_INVALID_CONFIG;
        for (j = 0; j < i; ++j)
            if (configs[j].bus == bus) return OLED_INVALID_CONFIG;
    }
    for (i = 0; i < count; ++i) {
        OledDevice *d = &devices[i];
        memset(d, 0, sizeof *d);
        d->config = configs[i];
        d->phase = OLED_POWER_WAIT;
        d->since = now_ms;
        d->wait_ms = 100;
    }
    screens = devices;
    screen_count = count;
    next_screen = 0;
    return OLED_OK;
}

static OledStatus check_id(uint32_t id) {
    if (!screens) return OLED_NOT_INITIALIZED;
    return id < screen_count ? OLED_OK : OLED_INVALID_ID;
}

OledStatus OLED_Clear(uint32_t id) {
    OledStatus status = check_id(id);
    if (status == OLED_OK) memset(screens[id].canvas, 0, sizeof screens[id].canvas);
    return status;
}

OledStatus OLED_Border(uint32_t id) {
    uint32_t p, x;
    OledStatus status = check_id(id);
    if (status != OLED_OK) return status;
    for (x = 0; x < OLED_COLUMNS; ++x) {
        screens[id].canvas[0][x] |= 1u;
        screens[id].canvas[OLED_PAGES - 1][x] |= 128u;
    }
    for (p = 0; p < OLED_PAGES; ++p) {
        screens[id].canvas[p][0] = 255;
        screens[id].canvas[p][OLED_COLUMNS - 1] = 255;
    }
    return OLED_OK;
}

/* 沿用原三页的列字形，补齐其余大写字母和常用分隔符。 */
static const char chars[] = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ .:-";
static const uint8_t glyphs[][5] = {
    {62,81,73,69,62},{0,66,127,64,0},{98,81,73,73,70},{34,65,73,73,54},
    {24,20,18,127,16},{39,69,69,69,57},{60,74,73,73,48},{1,113,9,5,3},
    {54,73,73,73,54},{6,73,73,41,30},
    {126,9,9,9,126},{127,73,73,73,54},{62,65,65,65,34},{127,65,65,34,28},
    {127,73,73,73,65},{127,9,9,9,1},{62,65,73,73,122},{127,8,8,8,127},
    {0,65,127,65,0},{32,64,65,63,1},{127,8,20,34,65},{127,64,64,64,64},
    {127,2,12,2,127},{127,2,4,8,127},{62,65,65,65,62},{127,9,9,9,6},
    {62,65,81,33,94},{127,9,25,41,70},{38,73,73,73,50},{1,1,127,1,1},
    {63,64,64,64,63},{31,32,64,32,31},{63,64,56,64,63},{99,20,8,20,99},
    {3,4,120,4,3},{97,81,73,69,67},
    {0,0,0,0,0},{0,96,96,0,0},{0,54,54,0,0},{8,8,8,8,8}
};

OledStatus OLED_Text(uint32_t id, uint32_t x, uint32_t page, const char *text) {
    uint32_t i, n = 0;
    uint8_t indices[(OLED_COLUMNS + 1) / 6];
    OledStatus status = check_id(id);
    if (status != OLED_OK) return status;
    if (!text) return OLED_INVALID_ARGUMENT;
    if (page >= OLED_PAGES || x >= OLED_COLUMNS) return OLED_OUT_OF_RANGE;
    /* 先检查完整一行，失败时保留原画面。 */
    while (text[n]) {
        if (x + 6u * n + 5u > OLED_COLUMNS) return OLED_OUT_OF_RANGE;
        for (i = 0; chars[i] && chars[i] != text[n]; ++i) {}
        if (!chars[i]) return OLED_UNSUPPORTED_CHAR;
        indices[n++] = (uint8_t)i;
    }
    for (i = 0; i < n; ++i) {
        memcpy(&screens[id].canvas[page][x], glyphs[indices[i]], 5);
        if (i + 1 < n) screens[id].canvas[page][x + 5] = 0;
        x += 6;
    }
    return OLED_OK;
}

OledStatus OLED_Number(uint32_t id, uint32_t x, uint32_t page, uint32_t value, uint32_t width) {
    char digits[11];
    OledStatus status = check_id(id);
    if (status != OLED_OK) return status;
    if (width == 0 || width > 10) return OLED_OUT_OF_RANGE;
    digits[width] = 0;
    while (width) {
        digits[--width] = (char)('0' + value % 10u);
        value /= 10u;
    }
    if (value) return OLED_OUT_OF_RANGE;
    return OLED_Text(id, x, page, digits);
}

OledStatus OLED_Submit(uint32_t id) {
    OledDevice *d;
    OledStatus status = check_id(id);
    if (status != OLED_OK) return status;
    d = &screens[id];
    memcpy(d->images[d->active ^ 1u], d->canvas, sizeof d->canvas);
    d->queued = 1;
    d->info.pending = 1;
    return OLED_OK;
}

OledStatus OLED_GetInfo(uint32_t id, OledInfo *info) {
    OledStatus status = check_id(id);
    if (status != OLED_OK) return status;
    if (!info) return OLED_INVALID_ARGUMENT;
    *info = screens[id].info;
    return OLED_OK;
}

/* 发送中不能改当前快照。开始下一帧时，当前快照仍代表上次成功画面，
 * 因而可以先逐页比较，再交换索引。重连后原屏幕内容一律视为无效。 */
static void begin_frame(OledDevice *d, int full) {
    uint32_t p, first, end;
    uint8_t next = d->active ^ d->queued;
    for (p = 0; p < OLED_PAGES; ++p) {
        const uint8_t *a = d->images[d->active][p], *b = d->images[next][p];
        first = 0;
        end = OLED_COLUMNS;
        if (!full) {
            while (first < end && a[first] == b[first]) ++first;
            while (end > first && a[end - 1] == b[end - 1]) --end;
        }
        d->first[p] = (uint8_t)first;
        d->end[p] = (uint8_t)end;
    }
    d->active = next;
    d->queued = 0;
    d->page = 0;
    d->sent = 0;
    d->phase = OLED_SEND;
    d->info.pending = 1;
}

static void complete_frame(OledDevice *d) {
    if (d->sent) {
        ++d->info.frames;
        d->info.payload_bytes = d->sent;
    }
    if (!d->info.online && d->info.error != OLED_NO_ERROR) ++d->info.recoveries;
    d->info.online = 1;
    d->info.error = OLED_NO_ERROR;
    d->info.pending = d->queued;
    d->wait_ms = 0;
    d->phase = OLED_READY;
}

static void fail(OledDevice *d, OledError error, uint32_t now_ms) {
    d->info.online = 0;
    d->info.last_error = d->info.error = error;
    ++d->info.failures;
    d->phase = OLED_RETRY_WAIT;
    d->since = now_ms;
    if (d->wait_ms < 1000) d->wait_ms = 1000;
    else if (d->wait_ms < 4000) d->wait_ms *= 2;
}

static I2cStatus send_chunk(OledDevice *d) {
    uint8_t cmd[3];
    uint32_t page, x, n;
    I2cStatus status;
    while (d->page < OLED_PAGES && d->first[d->page] == d->end[d->page]) ++d->page;
    if (d->page == OLED_PAGES) {
        if (d->info.online) complete_frame(d);
        else d->phase = OLED_TURN_ON;
        return I2C_OK;
    }
    page = d->page;
    x = d->first[page];
    n = d->end[page] - x;
    if (n > OLED_CHUNK) n = OLED_CHUNK;
    cmd[0] = (uint8_t)(0xb0u | page);
    cmd[1] = (uint8_t)(x & 15u);
    cmd[2] = (uint8_t)(0x10u | (x >> 4));
    status = SoftI2c_Write(d->config.bus, d->config.address7, 0, cmd, sizeof cmd);
    if (status != I2C_OK) return status;
    status = SoftI2c_Write(d->config.bus, d->config.address7, 0x40, &d->images[d->active][page][x], n);
    if (status == I2C_OK) {
        d->first[page] = (uint8_t)(x + n);
        d->sent += n;
    }
    return status;
}

static void service(OledDevice *d, uint32_t now_ms) {
    /* 与原教学模板相同的 128×64 兼容命令，不据此判断实际控制器型号。 */
    static const uint8_t init[] = {
        0xae,0xd5,0x80,0xa8,0x3f,0xd3,0,0x40,0x8d,0x14,0x20,0x02,
        0xa1,0xc8,0xda,0x12,0x81,0x3f,0xd9,0xf1,0xdb,0x40,0xa4,0xa6
    };
    static const uint8_t on = 0xaf;
    I2cStatus status = I2C_OK;
    const SoftI2cBus *bus = d->config.bus;
    switch (d->phase) {
    case OLED_POWER_WAIT:
    case OLED_RETRY_WAIT:
        if ((uint32_t)(now_ms - d->since) < d->wait_ms) return;
        if (d->phase == OLED_RETRY_WAIT) ++d->info.retries;
        d->count = d->address = 0;
        memset(d->ack, 0, sizeof d->ack);
        status = SoftI2c_Clear(bus, &d->idle);
        if (status == I2C_OK) {
            d->phase = OLED_SCAN;
            d->scan = 8;
        }
        break;
    case OLED_SCAN:
        status = SoftI2c_Probe(bus, d->scan);
        if (status == I2C_OK) {
            ++d->count;
            d->address = d->scan;
            d->ack[d->scan / 32] |= 1u << (d->scan % 32);
        } else if (status == I2C_NACK) status = I2C_OK;
        else break;
        if (++d->scan == 0x78) {
            if (d->count != 1 || d->address != d->config.address7)
                fail(d, OLED_WRONG_DEVICE, now_ms);
            else d->phase = OLED_CONFIGURE;
        }
        break;
    case OLED_CONFIGURE:
        status = SoftI2c_Write(bus, d->address, 0, init, sizeof init);
        if (status == I2C_OK) begin_frame(d, 1);
        break;
    case OLED_SEND:
        status = send_chunk(d);
        break;
    case OLED_TURN_ON:
        status = SoftI2c_Write(bus, d->address, 0, &on, 1);
        if (status == I2C_OK) complete_frame(d);
        break;
    case OLED_READY:
        if (d->queued) begin_frame(d, 0);
        break;
    }
    if (status != I2C_OK) {
        OledError error = status == I2C_TIMEOUT ? OLED_CLOCK_TIMEOUT :
                          status == I2C_BUSY ? OLED_BUS_BUSY : OLED_NO_ACK;
        fail(d, error, now_ms);
    }
}

void OLED_Service(uint32_t now_ms) {
    if (!screens) return;
    service(&screens[next_screen], now_ms);
    if (++next_screen == screen_count) next_screen = 0;
}
