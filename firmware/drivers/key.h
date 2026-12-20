#ifndef PIN2CODE_KEY_H
#define PIN2CODE_KEY_H

#include "key_input.h"

#ifndef KEY_CAPACITY
#define KEY_CAPACITY 8
#endif
#if KEY_CAPACITY < 1 || KEY_CAPACITY > 128
#error KEY_CAPACITY must be between 1 and 128
#endif

typedef struct {
    KeyEvent event;
    uint32_t at_ms; /* 手势最终确认时刻，非第一次按下时刻 */
} KeyRecord;

/* Zero-initialize one instance per button before enabling the tick. */
typedef struct {
    uint16_t changes, held, pending;
    uint8_t down;
    volatile uint8_t events[KEY_CAPACITY];
    volatile uint32_t times[KEY_CAPACITY];
    volatile uint8_t read_pos, write_pos;
    volatile uint32_t dropped;
} Key;

/* One producer (1 ms interrupt), one consumer (foreground) on Cortex-M3. */
/* 有时间要求时使用同一毫秒时基采样，按 [上次处理时刻, 本轮时刻] 领取。 */
void key_sample_at_ms(Key *key, int pressed, uint32_t now_ms);
KeyRecord key_pop_until(Key *key, uint32_t previous_ms, uint32_t now_ms);
/* 原来的无时刻接口仅和 key_pop 配对使用。 */
void key_sample_ms(Key *key, int pressed);
KeyEvent key_pop(Key *key);
uint32_t key_dropped(const Key *key);

#endif
