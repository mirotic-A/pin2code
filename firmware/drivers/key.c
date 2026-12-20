#include "key.h"

enum { DEBOUNCE_MS = 20, DOUBLE_MS = 350, LONG_MS = 2000 };

/* Positions span two laps. Equal slots on opposite laps mean full.
 * Each side owns one position and advances it after accessing the slot. */
static uint8_t advance(uint8_t pos) {
    return (uint8_t)((pos + 1u) % (2u * KEY_CAPACITY));
}

static void emit(Key *key, KeyEvent event, uint32_t now_ms) {
    uint8_t write = key->write_pos;
    if ((write + KEY_CAPACITY) % (2u * KEY_CAPACITY) == key->read_pos) {
        if (key->dropped != UINT32_MAX) ++key->dropped;
        return;
    }
    key->events[write % KEY_CAPACITY] = (uint8_t)event;
    /* 事件和时刻都写完后才发布位置。满队列绝不覆盖尚未领取的时刻。 */
    key->times[write % KEY_CAPACITY] = now_ms;
    key->write_pos = advance(write);
}

KeyRecord key_pop_until(Key *key, uint32_t previous_ms, uint32_t now_ms) {
    uint8_t read = key->read_pos;
    KeyRecord result = { KEY_NONE, 0 };
    uint32_t at;
    if (read == key->write_pos) return result;
    at = key->times[read % KEY_CAPACITY];
    /* 读取本轮时间后，中断仍可入队。未来的事件留到下一轮，允许毫秒回绕。 */
    if ((uint32_t)(at - previous_ms) > (uint32_t)(now_ms - previous_ms)) return result;
    result.event = (KeyEvent)key->events[read % KEY_CAPACITY];
    result.at_ms = at;
    key->read_pos = advance(read);
    return result;
}

KeyEvent key_pop(Key *key) {
    return key_pop_until(key, 0, UINT32_MAX).event;
}

uint32_t key_dropped(const Key *key) {
    return key->dropped;
}

/* Match the three-page firmware. The double-click countdown pauses
 * during a confirmed press, including a possible long press. */
void key_sample_at_ms(Key *key, int pressed, uint32_t now_ms) {
    uint8_t down = (uint8_t)(pressed != 0);
    if (!key->down && key->pending && !--key->pending)
        emit(key, KEY_CLICK, now_ms);
    if (down != key->down) {
        if (++key->changes < DEBOUNCE_MS) return;
        key->changes = 0;
        key->down = down;
        if (down) key->held = DEBOUNCE_MS;
        else if (key->held < LONG_MS) {
            if (key->pending) {
                key->pending = 0;
                emit(key, KEY_DOUBLE_CLICK, now_ms);
            } else key->pending = DOUBLE_MS;
        }
        return;
    }
    key->changes = 0;
    if (down && key->held < LONG_MS && ++key->held == LONG_MS) {
        key->pending = 0;
        emit(key, KEY_LONG_PRESS, now_ms);
    }
}

void key_sample_ms(Key *key, int pressed) {
    key_sample_at_ms(key, pressed, 0);
}
