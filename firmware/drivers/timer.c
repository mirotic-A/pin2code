#include "timer_runtime.h"

/* 同一轮所有计时器共用这个毫秒值。 */
static struct {
    uint32_t now;
    TimerStatus first_error;
    uint8_t active;
} frame;

void Timer_BeginFrame(uint32_t now_ms) {
    frame.now = now_ms;
    frame.first_error = TIMER_OK;
    frame.active = 1;
}

TimerStatus Timer_EndFrame(void) {
    if (!frame.active) return TIMER_NO_FRAME;
    frame.active = 0;
    return frame.first_error;
}

static TimerStatus fail(TimerStatus error) {
    if (frame.active && frame.first_error == TIMER_OK) frame.first_error = error;
    return error;
}

/* 先检查状态和周期，再读联合体成员或进行除法。 */
static TimerStatus check(const Timer *timer) {
    if (!timer) return fail(TIMER_NULL_POINTER);
    if (timer->state == TIMER_UNINITIALIZED) return fail(TIMER_NOT_INITIALIZED);
    if (timer->state != TIMER_RUNNING && timer->state != TIMER_PAUSED &&
        timer->state != TIMER_STOPPED) return fail(TIMER_INVALID_STATE);
    if (!timer->period) return fail(TIMER_INVALID_PERIOD);
    if (!frame.active) return TIMER_NO_FRAME;
    return TIMER_OK;
}

static void start_now(Timer *timer) {
    timer->time.last = frame.now;
    timer->state = TIMER_RUNNING;
}

TimerStatus Timer_Init(Timer *timer, uint32_t period_ms, TimerStartMode mode) {
    if (!timer) return fail(TIMER_NULL_POINTER);
    if (!period_ms) return fail(TIMER_INVALID_PERIOD);
    if (mode != TIMER_AUTO && mode != TIMER_MANUAL) return fail(TIMER_INVALID_MODE);
    if (!frame.active) return TIMER_NO_FRAME;

    timer->period = period_ms;
    timer->time.last = 0;
    timer->state = TIMER_STOPPED;
    if (mode == TIMER_AUTO) start_now(timer);
    return TIMER_OK;
}

TimerStatus Timer_Start(Timer *timer) {
    TimerStatus status = check(timer);
    if (status != TIMER_OK) return status;
    if (timer->state == TIMER_RUNNING) return fail(TIMER_ALREADY_RUNNING);
    if (timer->state != TIMER_STOPPED) return fail(TIMER_INVALID_STATE);
    start_now(timer);
    return TIMER_OK;
}

TimerStatus Timer_Stop(Timer *timer) {
    TimerStatus status = check(timer);
    if (status != TIMER_OK) return status;
    timer->time.last = 0;
    timer->state = TIMER_STOPPED;
    return TIMER_OK;
}

TimerStatus Timer_Restart(Timer *timer) {
    TimerStatus status = check(timer);
    if (status != TIMER_OK) return status;
    start_now(timer);
    return TIMER_OK;
}

TimerStatus Timer_Pause(Timer *timer) {
    TimerStatus status = check(timer);
    if (status != TIMER_OK) return status;
    if (timer->state != TIMER_RUNNING) return fail(TIMER_INVALID_STATE);
    timer->time.elapsed = frame.now - timer->time.last;
    timer->state = TIMER_PAUSED;
    return TIMER_OK;
}

TimerStatus Timer_Resume(Timer *timer) {
    TimerStatus status = check(timer);
    if (status != TIMER_OK) return status;
    if (timer->state != TIMER_PAUSED) return fail(TIMER_INVALID_STATE);
    timer->time.last = frame.now - timer->time.elapsed;
    timer->state = TIMER_RUNNING;
    return TIMER_OK;
}

static uint32_t poll_at(Timer *timer, uint32_t now) {
    uint32_t count, elapsed;
    if (timer->state == TIMER_STOPPED) return 0;
    if (timer->state == TIMER_PAUSED) {
        count = timer->time.elapsed / timer->period;
        timer->time.elapsed %= timer->period;
        return count;
    }

    /* 无符号减法处理回绕。基准只推进整数个周期，保留迟到的余量。 */
    elapsed = now - timer->time.last;
    count = elapsed / timer->period;
    timer->time.last += count * timer->period;
    return count;
}

TimerResult Timer_Poll(Timer *timer) {
    TimerResult result;
    result.status = check(timer);
    result.count = result.status == TIMER_OK ? poll_at(timer, frame.now) : 0;
    return result;
}
