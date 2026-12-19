#include "app.h"
#include "led.h"
#include "timer.h"

#define BLINK_INTERVAL_MS 500u

static Timer blink = {0};

AppStatus App_Init(void) {
    /* 只在初始化时建立一次周期任务。 */
    TimerStatus status = Timer_Init(&blink, BLINK_INTERVAL_MS, TIMER_AUTO);
    return status == TIMER_OK ? APP_OK : APP_TIMER_ERROR;
}

AppStatus App_Update(void) {
    TimerResult result = Timer_Poll(&blink);
    if (result.status != TIMER_OK) return APP_TIMER_ERROR;

    /* 偶数个周期抵消，奇数个周期只翻转一次。 */
    if (result.count % 2u && LED_Toggle(LED_ONBOARD) != LED_OK)
        return APP_LED_ERROR;
    return APP_OK;
}
