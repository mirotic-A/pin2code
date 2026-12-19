#ifndef PIN2CODE_BLINK_APP_H
#define PIN2CODE_BLINK_APP_H

/* 应用只知道逻辑编号，实际引脚和有效电平由板级代码提供。 */
enum { LED_ONBOARD = 0 };
typedef enum { APP_OK = 0, APP_TIMER_ERROR, APP_LED_ERROR } AppStatus;

AppStatus App_Init(void);
AppStatus App_Update(void);

#endif
