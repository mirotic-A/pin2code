#ifndef PIN2CODE_OLED_H
#define PIN2CODE_OLED_H

#include <stdint.h>

typedef enum {
    OLED_OK, OLED_NOT_INITIALIZED, OLED_INVALID_ID, OLED_INVALID_CONFIG,
    OLED_INVALID_ARGUMENT, OLED_OUT_OF_RANGE, OLED_UNSUPPORTED_CHAR
} OledStatus;

typedef enum {
    OLED_NO_ERROR, OLED_BUS_BUSY, OLED_CLOCK_TIMEOUT, OLED_NO_ACK, OLED_WRONG_DEVICE
} OledError;

typedef struct {
    uint32_t frames, payload_bytes; /* 成功发送次数和最近一次的像素字节数 */
    uint32_t failures, retries, recoveries;
    OledError error, last_error;
    uint8_t online, pending;        /* 已完成开屏、有画面待发或发送中 */
} OledInfo;

/* 只在主循环使用。x 是像素列 0～127，page 是 8 像素高的行 0～7。
 * 5 列字形，字符间隔 1 列。数字左补零，宽度不足或绘制越界时不写入。
 * 文字支持大写字母、数字、空格、点、冒号、减号。 */
OledStatus OLED_Clear(uint32_t id);
OledStatus OLED_Border(uint32_t id);
OledStatus OLED_Text(uint32_t id, uint32_t x, uint32_t page, const char *text);
OledStatus OLED_Number(uint32_t id, uint32_t x, uint32_t page, uint32_t value, uint32_t width);
/* 仅提交快照。发送期间保留最新一次提交，未提交的修改对屏幕不可见。 */
OledStatus OLED_Submit(uint32_t id);
OledStatus OLED_GetInfo(uint32_t id, OledInfo *info);

#endif
