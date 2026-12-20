#include "app.h"
#include "key_input.h"
#include "oled.h"
#include "timer.h"

static Timer second = {0};
static uint32_t seconds;
static int paused;
/* 本例只有计时页。单击只做调试计数，留待三页迁移时用于翻页。 */
volatile uint32_t single_clicks;

static AppStatus draw_value(void) {
    if (OLED_Number(DISPLAY_MAIN, 20, 5, seconds, 10) != OLED_OK ||
        OLED_Submit(DISPLAY_MAIN) != OLED_OK) return APP_DISPLAY_ERROR;
    return APP_OK;
}

AppStatus App_Init(void) {
    if (Timer_Init(&second, 1000, TIMER_AUTO) != TIMER_OK) return APP_TIMER_ERROR;
    seconds = 0;
    paused = 0;
    single_clicks = 0;
    if (OLED_Clear(DISPLAY_MAIN) != OLED_OK ||
        OLED_Border(DISPLAY_MAIN) != OLED_OK ||
        OLED_Text(DISPLAY_MAIN, 20, 1, "PIN2CODE") != OLED_OK ||
        OLED_Text(DISPLAY_MAIN, 20, 3, "SEC ") != OLED_OK) return APP_DISPLAY_ERROR;
    return draw_value();
}

AppStatus App_Update(void) {
    KeyEvent event = Key_Poll(KEY_USER);
    TimerResult result;
    int redraw = 0;
    if (event == KEY_CLICK) {
        ++single_clicks;
    } else if (event == KEY_DOUBLE_CLICK) {
        TimerStatus status = paused ? Timer_Resume(&second) : Timer_Pause(&second);
        if (status != TIMER_OK) return APP_TIMER_ERROR;
        paused = !paused;
        if (OLED_Text(DISPLAY_MAIN, 20, 3, paused ? "STOP" : "SEC ") != OLED_OK)
            return APP_DISPLAY_ERROR;
        redraw = 1;
    } else if (event == KEY_LONG_PRESS) {
        /* 重启清除整秒和不足一秒的余量。暂停时在同一时刻重新冻结。 */
        if (Timer_Restart(&second) != TIMER_OK ||
            (paused && Timer_Pause(&second) != TIMER_OK)) return APP_TIMER_ERROR;
        seconds = 0;
        redraw = 1;
    }
    /* 刚暂停的计时器仍可能有未领取的完整周期。 */
    result = Timer_Poll(&second);
    if (result.status != TIMER_OK) return APP_TIMER_ERROR;
    if (!redraw && !result.count) return APP_OK;
    seconds += result.count;
    return draw_value();
}
