#ifndef PIN2CODE_KEY_H
#define PIN2CODE_KEY_H

#include <stdint.h>

#ifndef KEY_CAPACITY
#define KEY_CAPACITY 8
#endif
#if KEY_CAPACITY < 1 || KEY_CAPACITY > 128
#error KEY_CAPACITY must be between 1 and 128
#endif

typedef enum { KEY_NONE, KEY_CLICK, KEY_DOUBLE_CLICK, KEY_LONG_PRESS } KeyEvent;

/* Zero-initialize one instance per button before enabling the tick. */
typedef struct {
    uint16_t changes, held, pending;
    uint8_t down;
    volatile uint8_t events[KEY_CAPACITY];
    volatile uint8_t read_pos, write_pos;
    volatile uint32_t dropped;
} Key;

/* One producer (1 ms interrupt), one consumer (foreground) on Cortex-M3. */
void key_sample_ms(Key *key, int pressed);
KeyEvent key_pop(Key *key);
uint32_t key_dropped(const Key *key);

#endif
