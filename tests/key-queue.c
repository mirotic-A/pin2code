#include <assert.h>
#include "key.h"

static void sample(Key *key, int pressed, int ms) {
    while (ms--) key_sample_ms(key, pressed);
}

static void tap(Key *key) {
    sample(key, 1, 60);
    sample(key, 0, 20);
}

static void gesture(Key *key, KeyEvent event) {
    if (event == KEY_LONG_PRESS) {
        sample(key, 1, 2200);
        sample(key, 0, 20);
    } else {
        tap(key);
        if (event == KEY_DOUBLE_CLICK) tap(key);
    }
    sample(key, 0, 350);
}

static void timed_tap(Key *key, uint32_t *tick) {
    unsigned i;
    for (i = 0; i < 60; ++i) key_sample_at_ms(key, 1, ++*tick);
    for (i = 0; i < 20; ++i) key_sample_at_ms(key, 0, ++*tick);
}

static void timed_queue(void) {
    Key key = {0};
    KeyRecord record;
    uint32_t tick = UINT32_MAX - 159u, previous = tick, first, i;
    timed_tap(&key, &tick);
    timed_tap(&key, &tick);
    assert(tick == 0);
    /* 主循环读完时间后中断才确认双击，不能在旧轮次取走。 */
    assert(key_pop_until(&key, previous, UINT32_MAX).event == KEY_NONE);
    record = key_pop_until(&key, UINT32_MAX, 0);
    assert(record.event == KEY_DOUBLE_CLICK && record.at_ms == 0);
    timed_tap(&key, &tick);
    for (i = 0; i < 350; ++i) key_sample_at_ms(&key, 0, ++tick);
    record = key_pop_until(&key, 0, tick + 20);
    assert(record.event == KEY_CLICK && record.at_ms == 430);
    for (i = 0; i < 2000; ++i) key_sample_at_ms(&key, 1, ++tick);
    record = key_pop_until(&key, 450, tick);
    assert(record.event == KEY_LONG_PRESS && record.at_ms == 2430);
    for (i = 0; i < 20; ++i) key_sample_at_ms(&key, 0, ++tick);
    previous = tick;
    first = tick + 160;
    for (i = 0; i <= KEY_CAPACITY; ++i) {
        timed_tap(&key, &tick);
        timed_tap(&key, &tick);
    }
    assert(key_dropped(&key) == 1);
    for (i = 0; i < KEY_CAPACITY; ++i) {
        record = key_pop_until(&key, previous, tick);
        assert(record.event == KEY_DOUBLE_CLICK && record.at_ms == first + i * 160u);
    }
    assert(key_pop_until(&key, previous, tick).event == KEY_NONE);
}

int main(void) {
    Key key = {0}, other = {0};
    const KeyEvent pattern[] = {KEY_CLICK, KEY_DOUBLE_CLICK, KEY_LONG_PRESS};
    unsigned i;
    timed_queue();
    sample(&key, 1, 19);
    sample(&key, 0, 500);
    assert(key_pop(&key) == KEY_NONE);
    tap(&key);
    sample(&key, 0, 349);
    assert(key_pop(&key) == KEY_NONE);
    sample(&key, 0, 1);
    assert(key_pop(&key) == KEY_CLICK);
    tap(&key);
    sample(&key, 1, 1999);
    assert(key_pop(&key) == KEY_NONE);
    sample(&key, 1, 1);
    assert(key_pop(&key) == KEY_LONG_PRESS);
    sample(&key, 1, 2500);
    sample(&key, 0, 500);
    assert(key_pop(&key) == KEY_NONE);

    for (i = 0; i < KEY_CAPACITY; ++i) gesture(&key, pattern[i % 3]);
    assert(key_dropped(&key) == 0);
    gesture(&key, KEY_LONG_PRESS);
    assert(key_dropped(&key) == 1);
    gesture(&other, KEY_DOUBLE_CLICK);
    assert(key_pop(&other) == KEY_DOUBLE_CLICK && key_dropped(&other) == 0);
    gesture(&key, KEY_CLICK);
    assert(key_dropped(&key) == 2);
    /* Keep the queue full across multiple wraps, then drain it. */
    for (i = 0; i < 600; ++i) {
        assert(key_pop(&key) == pattern[i % 3]);
        gesture(&key, pattern[(i + KEY_CAPACITY) % 3]);
    }
    for (; i < 600 + KEY_CAPACITY; ++i) assert(key_pop(&key) == pattern[i % 3]);
    assert(key_pop(&key) == KEY_NONE && key_dropped(&key) == 2);
    return 0;
}
