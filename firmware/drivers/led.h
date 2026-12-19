#ifndef PIN2CODE_LED_H
#define PIN2CODE_LED_H

#include <stdint.h>

typedef enum { LED_OFF, LED_ON } LedState;
typedef enum {
    LED_OK = 0,
    LED_NOT_INITIALIZED,
    LED_INVALID_ID,
    LED_INVALID_STATE,
    LED_INVALID_CONFIG
} LedStatus;

/* 仅限主循环调用。编号由板级配置决定，亮灭与物理电平无关。 */
LedStatus LED_Set(uint32_t id, LedState state);
LedStatus LED_Toggle(uint32_t id);

#endif
