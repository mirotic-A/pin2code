#include "runtime.h"
#include "board.h"
#include "oled_runtime.h"
#include "timer_runtime.h"

static uint32_t previous_ms;
static KeyEvent pending;

KeyEvent Key_Poll(uint32_t id) {
    KeyEvent event;
    if (id != KEY_USER) return KEY_NONE;
    event = pending;
    pending = KEY_NONE;
    return event;
}

static AppStatus run_frame(uint32_t at_ms, KeyEvent event, AppStatus (*step)(void)) {
    AppStatus status;
    pending = event;
    Timer_BeginFrame(at_ms);
    status = step();
    if (Timer_EndFrame() != TIMER_OK) return APP_TIMER_ERROR;
    return status;
}

AppStatus Firmware_Init(void) {
    AppStatus status = Board_Init();
    if (status != APP_OK) return status;
    previous_ms = 0;
    return run_frame(0, KEY_NONE, App_Init);
}

AppStatus Firmware_Update(void) {
    uint32_t now = Board_Millis(), i;
    AppStatus status;
    /* 先按确认时刻依次处理本轮之前的手势，再将计时推进到本轮采样值。
     * 每个时刻独立开、关计时帧，最多处理一队事件，不追着新中断循环。 */
    for (i = 0; i < KEY_CAPACITY; ++i) {
        KeyRecord record = Board_TakeKey(previous_ms, now);
        if (record.event == KEY_NONE) break;
        status = run_frame(record.at_ms, record.event, App_Update);
        if (status != APP_OK) return status;
    }
    previous_ms = now;
    status = run_frame(now, KEY_NONE, App_Update);
    if (status == APP_OK) OLED_Service(now);
    return status;
}

#ifndef OLED_HOST_TEST
volatile AppStatus app_status;

int main(void) {
    app_status = Firmware_Init();
    while (app_status == APP_OK) app_status = Firmware_Update();
    for (;;) { /* 应用编程错误可通过 app_status 查看，通信故障由驱动重试。 */ }
}
#endif
