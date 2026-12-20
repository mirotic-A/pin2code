#include "app.h"
#include "oled.h"
#include "timer.h"

static Timer second = {0};
static uint32_t seconds;

static AppStatus draw_value(void) {
    if (OLED_Number(DISPLAY_MAIN, 20, 5, seconds, 10) != OLED_OK ||
        OLED_Submit(DISPLAY_MAIN) != OLED_OK) return APP_DISPLAY_ERROR;
    return APP_OK;
}

AppStatus App_Init(void) {
    if (Timer_Init(&second, 1000, TIMER_AUTO) != TIMER_OK) return APP_TIMER_ERROR;
    seconds = 0;
    if (OLED_Clear(DISPLAY_MAIN) != OLED_OK ||
        OLED_Border(DISPLAY_MAIN) != OLED_OK ||
        OLED_Text(DISPLAY_MAIN, 20, 1, "PIN2CODE") != OLED_OK ||
        OLED_Text(DISPLAY_MAIN, 20, 3, "SEC") != OLED_OK) return APP_DISPLAY_ERROR;
    return draw_value();
}

AppStatus App_Update(void) {
    TimerResult result = Timer_Poll(&second);
    if (result.status != TIMER_OK) return APP_TIMER_ERROR;
    if (!result.count) return APP_OK;
    seconds += result.count;
    return draw_value();
}
