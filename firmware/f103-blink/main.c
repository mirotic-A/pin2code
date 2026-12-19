#include "app.h"
#include "board.h"
#include "timer_runtime.h"

/* 调试器可读取首次失败的模块。只有前台控制指示灯。 */
volatile AppStatus app_status;

static AppStatus run_frame(AppStatus (*step)(void)) {
    AppStatus status;
    Timer_BeginFrame(Board_Millis());
    status = step();
    if (Timer_EndFrame() != TIMER_OK) return APP_TIMER_ERROR;
    return status;
}

int main(void) {
    if (Board_Init() != LED_OK) app_status = APP_LED_ERROR;
    else app_status = run_frame(App_Init);
    while (app_status == APP_OK) app_status = run_frame(App_Update);
    for (;;) { /* 保留错误状态，不自动重试初始化。 */ }
}
