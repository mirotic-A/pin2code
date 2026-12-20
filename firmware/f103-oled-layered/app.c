#include "app.h"
#include "key_input.h"
#include "led.h"
#include "oled.h"
#include "timer.h"

#define BLINK_INTERVAL_MS 1000u

typedef enum { TIMER_PAGE, COUNT_PAGE, STATUS_PAGE, PAGE_COUNT } Page;
typedef enum { SEC, STOP, KEY, ERR, REC, NO_LABEL } Label;
static const char *const labels[] = { "SEC ", "STOP", "KEY ", "ERR ", "REC " };

static Timer second, blink;
static Page page;
static uint32_t seconds, button_count, failure_base, recovery_base;
static int paused, show_recovery;
static Label last_label;
static uint32_t last_value;

static AppStatus draw_page(void) {
    Label label;
    uint32_t value;
    if (page == TIMER_PAGE) {
        label = paused ? STOP : SEC;
        value = seconds;
    } else if (page == COUNT_PAGE) {
        label = KEY;
        value = button_count;
    } else {
        OledInfo info;
        if (OLED_GetInfo(DISPLAY_MAIN, &info) != OLED_OK) return APP_DISPLAY_ERROR;
        label = show_recovery ? REC : ERR;
        value = show_recovery ? info.recoveries - recovery_base : info.failures - failure_base;
    }
    /* 只在显示内容变化时复制画面。四字符标签可覆盖上一页的 STOP。 */
    if (label == last_label && value == last_value) return APP_OK;
    if (OLED_Text(DISPLAY_MAIN, 20, 3, labels[label]) != OLED_OK ||
        OLED_Number(DISPLAY_MAIN, 20, 5, value, 10) != OLED_OK ||
        OLED_Submit(DISPLAY_MAIN) != OLED_OK) return APP_DISPLAY_ERROR;
    last_label = label;
    last_value = value;
    return APP_OK;
}

AppStatus App_Init(void) {
    if (Timer_Init(&second, 1000u, TIMER_AUTO) != TIMER_OK ||
        Timer_Init(&blink, BLINK_INTERVAL_MS, TIMER_AUTO) != TIMER_OK) return APP_TIMER_ERROR;
    page = TIMER_PAGE;
    seconds = button_count = failure_base = recovery_base = 0;
    paused = show_recovery = 0;
    last_label = NO_LABEL;
    if (OLED_Clear(DISPLAY_MAIN) != OLED_OK ||
        OLED_Border(DISPLAY_MAIN) != OLED_OK ||
        OLED_Text(DISPLAY_MAIN, 20, 1, "PIN2CODE") != OLED_OK) return APP_DISPLAY_ERROR;
    return draw_page();
}

static AppStatus handle_key(KeyEvent event) {
    if (event == KEY_CLICK) {
        page = (Page)((page + 1) % PAGE_COUNT);
    } else if (event == KEY_DOUBLE_CLICK) {
        if (page == TIMER_PAGE) {
            TimerStatus status = paused ? Timer_Resume(&second) : Timer_Pause(&second);
            if (status != TIMER_OK) return APP_TIMER_ERROR;
            paused = !paused;
        } else if (page == COUNT_PAGE) {
            ++button_count;
        } else {
            show_recovery = !show_recovery;
        }
    } else if (event == KEY_LONG_PRESS) {
        if (page == TIMER_PAGE) {
            /* 清除整秒和余量。暂停时在同一时刻重新冻结。 */
            if (Timer_Restart(&second) != TIMER_OK ||
                (paused && Timer_Pause(&second) != TIMER_OK)) return APP_TIMER_ERROR;
            seconds = 0;
        } else if (page == COUNT_PAGE) {
            button_count = 0;
        } else {
            /* 只重设本页的两个统计起点，保留驱动的累计诊断。 */
            OledInfo info;
            if (OLED_GetInfo(DISPLAY_MAIN, &info) != OLED_OK) return APP_DISPLAY_ERROR;
            failure_base = info.failures;
            recovery_base = info.recoveries;
        }
    }
    return APP_OK;
}

AppStatus App_Update(void) {
    KeyEvent event = Key_Poll(KEY_USER);
    AppStatus status = handle_key(event);
    TimerResult result;
    if (status != APP_OK) return status;

    /* 切页不停止计时。刚暂停时也要领取已到期的完整周期。 */
    result = Timer_Poll(&second);
    if (result.status != TIMER_OK) return APP_TIMER_ERROR;
    seconds += result.count;

    /* 框架先按确认时刻送入手势，最后用当前时刻送入一次空事件。
     * 只在最后一次更新输出，避免积压的手势造成连续补闪或提交过渡页。 */
    if (event != KEY_NONE) return APP_OK;
    result = Timer_Poll(&blink);
    if (result.status != TIMER_OK) return APP_TIMER_ERROR;
    if (result.count % 2u && LED_Toggle(LED_ONBOARD) != LED_OK) return APP_LED_ERROR;
    return draw_page();
}
