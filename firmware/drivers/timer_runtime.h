#ifndef PIN2CODE_TIMER_RUNTIME_H
#define PIN2CODE_TIMER_RUNTIME_H

#include "timer.h"

/* 仅供框架和主机测试使用。每轮前台更新（含初始化）配对调用，
 * 同一轮只取一次时间。不可嵌套，也不可在中断中调用。 */
void Timer_BeginFrame(uint32_t now_ms);
/* 即使应用忽略了返回值，也能在轮末得到本轮首个计时器错误。 */
TimerStatus Timer_EndFrame(void);

#endif
