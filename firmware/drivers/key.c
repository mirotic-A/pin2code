#include "key.h"

enum { DEBOUNCE_MS = 20, DOUBLE_MS = 350, LONG_MS = 2000 };

/* Positions span two laps. Equal slots on opposite laps mean full.
 * Each side owns one position and advances it after accessing the slot. */
static uint8_t advance(uint8_t pos) {
    return (uint8_t)((pos + 1u) % (2u * KEY_CAPACITY));
}

static void emit(Key *key, KeyEvent event) {
    uint8_t write = key->write_pos;
    if ((write + KEY_CAPACITY) % (2u * KEY_CAPACITY) == key->read_pos) {
        if (key->dropped != UINT32_MAX) ++key->dropped;
        return;
    }
    key->events[write % KEY_CAPACITY] = (uint8_t)event;
    key->write_pos = advance(write);
}

KeyEvent key_pop(Key *key) {
    uint8_t read = key->read_pos;
    KeyEvent event;
    if (read == key->write_pos) return KEY_NONE;
    event = (KeyEvent)key->events[read % KEY_CAPACITY];
    key->read_pos = advance(read);
    return event;
}

uint32_t key_dropped(const Key *key) {
    return key->dropped;
}

/* Match the three-page firmware. The double-click countdown pauses
 * during a confirmed press, including a possible long press. */
void key_sample_ms(Key *key, int pressed) {
    uint8_t down = (uint8_t)(pressed != 0);
    if (!key->down && key->pending && !--key->pending)
        emit(key, KEY_CLICK);
    if (down != key->down) {
        if (++key->changes < DEBOUNCE_MS) return;
        key->changes = 0;
        key->down = down;
        if (down) key->held = DEBOUNCE_MS;
        else if (key->held < LONG_MS) {
            if (key->pending) {
                key->pending = 0;
                emit(key, KEY_DOUBLE_CLICK);
            } else key->pending = DOUBLE_MS;
        }
        return;
    }
    key->changes = 0;
    if (down && key->held < LONG_MS && ++key->held == LONG_MS) {
        key->pending = 0;
        emit(key, KEY_LONG_PRESS);
    }
}
