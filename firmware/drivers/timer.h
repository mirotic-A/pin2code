#ifndef PIN2CODE_TIMER_H
#define PIN2CODE_TIMER_H

#include <stdint.h>

typedef enum {
    TIMER_UNINITIALIZED = 0, TIMER_STOPPED, TIMER_RUNNING, TIMER_PAUSED
} TimerState;

typedef enum { TIMER_MANUAL, TIMER_AUTO } TimerStartMode;

typedef enum {
    TIMER_OK = 0,
    TIMER_NULL_POINTER,
    TIMER_INVALID_PERIOD,
    TIMER_INVALID_MODE,
    TIMER_NOT_INITIALIZED,
    TIMER_INVALID_STATE,
    TIMER_ALREADY_RUNNING,
    TIMER_NO_FRAME
} TimerStatus;

/* 声明时用 Timer t = {0}，应用只通过接口操作计时器。 */
typedef struct {
    union {
        uint32_t last;      /* 运行时的计时基准 */
        uint32_t elapsed;   /* 暂停时未领取的全部毫秒数，含完整周期 */
    } time;
    uint32_t period;        /* 周期，单位为毫秒 */
    TimerState state;
} Timer;

typedef struct {
    TimerStatus status;
    uint32_t count;         /* 本次领取的完整周期数，出错时为零 */
} TimerResult;

/* 仅在主循环本轮时间有效时调用。失败时保留原状态和数据。 */
TimerStatus Timer_Init(Timer *timer, uint32_t period_ms, TimerStartMode mode);
TimerStatus Timer_Start(Timer *timer);    /* 只能从停止状态启动 */
TimerStatus Timer_Stop(Timer *timer);     /* 清除进度，保留周期，允许重复停止 */
TimerStatus Timer_Restart(Timer *timer);  /* 从当前时刻重新计时 */
TimerStatus Timer_Pause(Timer *timer);    /* 冻结进度 */
TimerStatus Timer_Resume(Timer *timer);   /* 接续进度，排除暂停时间 */

/* 未领取的运行时间须小于 2^32 毫秒。暂停前到期的周期仍可领取一次。 */
TimerResult Timer_Poll(Timer *timer);

#endif
