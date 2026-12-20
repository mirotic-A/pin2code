#ifndef PIN2CODE_OLED_APP_H
#define PIN2CODE_OLED_APP_H

enum { DISPLAY_MAIN = 0 };
enum { KEY_USER = 0 };
enum { LED_ONBOARD = 0 };
typedef enum { APP_OK, APP_TIMER_ERROR, APP_DISPLAY_ERROR, APP_LED_ERROR } AppStatus;
AppStatus App_Init(void);
AppStatus App_Update(void);

#endif
