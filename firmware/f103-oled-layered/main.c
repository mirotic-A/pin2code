#include "app.h"
#include "board.h"
#include "oled_runtime.h"
#include "timer_runtime.h"

volatile AppStatus app_status;

int main(void) {
    AppStatus (*step)(void) = App_Init;
    if (Board_Init() != OLED_OK) app_status = APP_DISPLAY_ERROR;
    while (app_status == APP_OK) {
        uint32_t now = Board_Millis();
        Timer_BeginFrame(now);
        app_status = step();
        if (Timer_EndFrame() != TIMER_OK) app_status = APP_TIMER_ERROR;
        if (app_status == APP_OK) OLED_Service(now);
        step = App_Update;
    }
    for (;;) { /* 应用编程错误可通过 app_status 查看，通信故障由驱动重试。 */ }
}
