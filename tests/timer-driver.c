#include <assert.h>
#include <stddef.h>
#include "timer_runtime.h"

static void expect_poll(Timer *timer, TimerStatus status, uint32_t count) {
    TimerResult result = Timer_Poll(timer);
    assert(result.status == status);
    assert(result.count == count);
}

static void next_frame(uint32_t now) {
    assert(Timer_EndFrame() == TIMER_OK);
    Timer_BeginFrame(now);
}

static void expect_rejected(Timer *timer, TimerStatus error) {
    assert(Timer_Start(timer) == error);
    assert(Timer_Pause(timer) == error);
    assert(Timer_Resume(timer) == error);
    assert(Timer_Stop(timer) == error);
    assert(Timer_Restart(timer) == error);
    expect_poll(timer, error, 0);
}

static void validation(void) {
    Timer timer = {0};
    assert(Timer_Init(&timer, 500, TIMER_AUTO) == TIMER_NO_FRAME);
    assert(Timer_EndFrame() == TIMER_NO_FRAME);
    Timer_BeginFrame(1000);
    assert(Timer_Init(NULL, 500, TIMER_AUTO) == TIMER_NULL_POINTER);
    expect_rejected(NULL, TIMER_NULL_POINTER);
    assert(Timer_Init(&timer, 0, TIMER_AUTO) == TIMER_INVALID_PERIOD);
    assert(Timer_Init(&timer, 0, TIMER_MANUAL) == TIMER_INVALID_PERIOD);
    assert(Timer_Init(&timer, 1, (TimerStartMode)99) == TIMER_INVALID_MODE);
    expect_rejected(&timer, TIMER_NOT_INITIALIZED);
    assert(timer.state == TIMER_UNINITIALIZED);
    assert(Timer_EndFrame() == TIMER_NULL_POINTER); /* First error survives later calls. */

    Timer_BeginFrame(1000);
    assert(Timer_Init(&timer, 500, TIMER_AUTO) == TIMER_OK);
    next_frame(1400);
    assert(Timer_Init(&timer, 0, TIMER_MANUAL) == TIMER_INVALID_PERIOD);
    assert(Timer_Init(&timer, 1, (TimerStartMode)99) == TIMER_INVALID_MODE);
    assert(timer.state == TIMER_RUNNING && timer.period == 500 && timer.time.last == 1000);
    assert(Timer_EndFrame() == TIMER_INVALID_PERIOD);
    expect_rejected(&timer, TIMER_NO_FRAME);
    Timer_BeginFrame(1500);
    expect_poll(&timer, TIMER_OK, 1);

    /* Simulate corrupt fields: no division by zero or invalid union access. */
    timer.period = 0;
    expect_rejected(&timer, TIMER_INVALID_PERIOD);
    timer.period = 500;
    timer.state = (TimerState)99;
    expect_rejected(&timer, TIMER_INVALID_STATE);
    assert(Timer_EndFrame() == TIMER_INVALID_PERIOD);
}

static void launch_and_stop(void) {
    Timer automatic = {0}, manual = {0};
    Timer_BeginFrame(3000);
    assert(Timer_Init(&automatic, 500, TIMER_AUTO) == TIMER_OK);
    assert(Timer_Init(&manual, 500, TIMER_MANUAL) == TIMER_OK);
    assert(Timer_Stop(&manual) == TIMER_OK);
    expect_poll(&manual, TIMER_OK, 0);
    assert(Timer_Pause(&manual) == TIMER_INVALID_STATE);
    assert(Timer_Resume(&manual) == TIMER_INVALID_STATE);
    assert(Timer_EndFrame() == TIMER_INVALID_STATE);
    Timer_BeginFrame(3200);
    assert(Timer_Start(&manual) == TIMER_OK);
    next_frame(3500);
    expect_poll(&automatic, TIMER_OK, 1);
    expect_poll(&manual, TIMER_OK, 0);
    next_frame(3700);
    expect_poll(&manual, TIMER_OK, 1);

    next_frame(4600);
    assert(Timer_Stop(&manual) == TIMER_OK);
    assert(Timer_Stop(&manual) == TIMER_OK);
    assert(manual.state == TIMER_STOPPED && manual.period == 500);
    expect_poll(&manual, TIMER_OK, 0);
    assert(Timer_Resume(&manual) == TIMER_INVALID_STATE);
    assert(Timer_Pause(&manual) == TIMER_INVALID_STATE);
    assert(Timer_EndFrame() == TIMER_INVALID_STATE);
    Timer_BeginFrame(5000);
    assert(Timer_Start(&manual) == TIMER_OK);
    next_frame(5499);
    expect_poll(&manual, TIMER_OK, 0);
    next_frame(5500);
    expect_poll(&manual, TIMER_OK, 1);
    assert(Timer_EndFrame() == TIMER_OK);
}

static void restart_and_duplicate_start(void) {
    Timer normal = {0}, reset = {0};
    Timer_BeginFrame(0);
    assert(Timer_Init(&normal, 1000, TIMER_AUTO) == TIMER_OK);
    assert(Timer_Init(&reset, 1000, TIMER_MANUAL) == TIMER_OK);
    assert(Timer_Restart(&reset) == TIMER_OK);
    next_frame(800);
    Timer_Start(&normal); /* Simulate an application ignoring the error. */
    assert(Timer_Restart(&reset) == TIMER_OK);
    assert(Timer_EndFrame() == TIMER_ALREADY_RUNNING);
    Timer_BeginFrame(1000);
    expect_poll(&normal, TIMER_OK, 1);
    expect_poll(&reset, TIMER_OK, 0);
    next_frame(1800);
    expect_poll(&reset, TIMER_OK, 1);
    assert(Timer_Pause(&normal) == TIMER_OK);
    assert(Timer_Pause(&reset) == TIMER_OK);
    next_frame(5000);
    assert(Timer_Resume(&normal) == TIMER_OK);
    assert(Timer_Restart(&reset) == TIMER_OK);
    next_frame(5200);
    expect_poll(&normal, TIMER_OK, 1);
    expect_poll(&reset, TIMER_OK, 0);
    next_frame(6000);
    expect_poll(&reset, TIMER_OK, 1);
    assert(Timer_EndFrame() == TIMER_OK);
}

static void union_guards(void) {
    Timer timer = {0};
    Timer_BeginFrame(1000);
    assert(Timer_Init(&timer, 500, TIMER_AUTO) == TIMER_OK);
    next_frame(1900);
    assert(Timer_Pause(&timer) == TIMER_OK);
    next_frame(2500);
    assert(Timer_Pause(&timer) == TIMER_INVALID_STATE);
    assert(Timer_Start(&timer) == TIMER_INVALID_STATE);
    assert(timer.state == TIMER_PAUSED && timer.time.elapsed == 900);
    assert(Timer_EndFrame() == TIMER_INVALID_STATE);
    Timer_BeginFrame(5000);
    assert(Timer_Resume(&timer) == TIMER_OK);
    assert(Timer_Resume(&timer) == TIMER_INVALID_STATE);
    assert(timer.state == TIMER_RUNNING && timer.time.last == 4100);
    expect_poll(&timer, TIMER_OK, 1);
    expect_poll(&timer, TIMER_OK, 0);
    assert(timer.time.last == 4600);
    assert(Timer_EndFrame() == TIMER_INVALID_STATE);
}

static void write_back(void) {
    Timer timer = {0};
    Timer_BeginFrame(1000);
    assert(Timer_Init(&timer, 500, TIMER_AUTO) == TIMER_OK);
    next_frame(1600);
    expect_poll(&timer, TIMER_OK, 1);
    assert(timer.time.last == 1500);
    expect_poll(&timer, TIMER_OK, 0);
    assert(timer.time.last == 1500);
    next_frame(1900);
    assert(Timer_Pause(&timer) == TIMER_OK);
    assert(timer.time.elapsed == 400);
    assert(Timer_EndFrame() == TIMER_OK);
}

static void pause_across_wrap(void) {
    Timer timer = {0};
    Timer_BeginFrame(UINT32_MAX - 999); /* 1000 ms before wrap */
    assert(Timer_Init(&timer, 500, TIMER_AUTO) == TIMER_OK);
    next_frame(UINT32_MAX - 99);
    assert(Timer_Pause(&timer) == TIMER_OK);
    expect_poll(&timer, TIMER_OK, 1);
    assert(timer.time.elapsed == 400);
    next_frame(25);
    expect_poll(&timer, TIMER_OK, 0);
    assert(Timer_Resume(&timer) == TIMER_OK); /* Rebuilt base also wraps. */
    next_frame(124);
    expect_poll(&timer, TIMER_OK, 0);
    next_frame(125);
    expect_poll(&timer, TIMER_OK, 1);
    next_frame(1025);
    assert(Timer_Pause(&timer) == TIMER_OK);
    assert(Timer_Stop(&timer) == TIMER_OK);
    expect_poll(&timer, TIMER_OK, 0);
    assert(Timer_EndFrame() == TIMER_OK);
}

static void shared_clock(void) {
    Timer led = {0}, before = {0}, after = {0}, pending = {0};
    volatile uint32_t clock_ms = 1600;
    Timer_BeginFrame(0);
    assert(Timer_Init(&led, 500, TIMER_AUTO) == TIMER_OK);
    assert(Timer_Init(&before, 1000, TIMER_AUTO) == TIMER_OK);
    assert(Timer_Init(&after, 1000, TIMER_AUTO) == TIMER_OK);
    assert(Timer_Init(&pending, 1000, TIMER_AUTO) == TIMER_OK);
    next_frame(clock_ms);
    expect_poll(&led, TIMER_OK, 3);
    assert(led.time.last == 1500);
    assert(Timer_Pause(&before) == TIMER_OK);
    clock_ms = 2000; /* The simulated ISR advances between foreground calls. */
    expect_poll(&before, TIMER_OK, 1);
    expect_poll(&before, TIMER_OK, 0);
    expect_poll(&after, TIMER_OK, 1);
    assert(Timer_Pause(&after) == TIMER_OK);
    expect_poll(&after, TIMER_OK, 0);
    assert(before.time.elapsed == 600 && after.time.elapsed == 600);
    assert(Timer_Pause(&pending) == TIMER_OK);
    expect_poll(&led, TIMER_OK, 0);
    next_frame(clock_ms);
    expect_poll(&led, TIMER_OK, 1);
    expect_poll(&before, TIMER_OK, 0);
    next_frame(5000);
    assert(Timer_Resume(&before) == TIMER_OK);
    assert(Timer_Resume(&after) == TIMER_OK);
    assert(Timer_Resume(&pending) == TIMER_OK);
    next_frame(5400);
    expect_poll(&before, TIMER_OK, 1);
    expect_poll(&after, TIMER_OK, 1);
    next_frame(5500);
    expect_poll(&pending, TIMER_OK, 2);
    assert(pending.time.last == 5400);
    next_frame(6400);
    expect_poll(&pending, TIMER_OK, 1);
    assert(Timer_EndFrame() == TIMER_OK);
}

static void wraparound(void) {
    Timer timer = {0};
    Timer_BeginFrame(4294967200u);
    assert(Timer_Init(&timer, 50, TIMER_AUTO) == TIMER_OK);
    next_frame(104);
    expect_poll(&timer, TIMER_OK, 4);
    assert(timer.time.last == 104);
    expect_poll(&timer, TIMER_OK, 0);
    assert(Timer_Init(&timer, 1, TIMER_AUTO) == TIMER_OK);
    next_frame(103); /* UINT32_MAX ms later */
    expect_poll(&timer, TIMER_OK, UINT32_MAX);
    assert(Timer_Init(&timer, UINT32_MAX, TIMER_AUTO) == TIMER_OK);
    next_frame(101);
    expect_poll(&timer, TIMER_OK, 0);
    next_frame(102);
    expect_poll(&timer, TIMER_OK, 1);
    assert(Timer_EndFrame() == TIMER_OK);
}

/* Compare against total active time on a wider clock. Vary polling latency
 * and skip some polls, including across pause/resume and multiple wraps. */
static void long_run(void) {
    Timer timer = {0};
    uint64_t wall = 0, active = 0, consumed = 0;
    int running = 1;
    Timer_BeginFrame(0);
    assert(Timer_Init(&timer, 997, TIMER_AUTO) == TIMER_OK);
    for (uint32_t i = 1; i <= 100000; ++i) {
        uint32_t delta = (i * 7919u) % 1000000u;
        wall += delta;
        if (running) active += delta;
        next_frame((uint32_t)wall);
        if (i % 11 == 0) {
            assert((running ? Timer_Pause(&timer) : Timer_Resume(&timer)) == TIMER_OK);
            running = !running;
        }
        if (i % 4 == 0) {
            uint64_t due = active / 997;
            expect_poll(&timer, TIMER_OK, (uint32_t)(due - consumed));
            expect_poll(&timer, TIMER_OK, 0);
            consumed = due;
        }
    }
    assert(active > UINT32_MAX);
    assert(Timer_EndFrame() == TIMER_OK);
}

int main(void) {
    validation();
    launch_and_stop();
    restart_and_duplicate_start();
    union_guards();
    write_back();
    pause_across_wrap();
    shared_clock();
    wraparound();
    long_run();
    return 0;
}
