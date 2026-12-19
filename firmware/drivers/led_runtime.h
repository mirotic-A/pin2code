#ifndef PIN2CODE_LED_RUNTIME_H
#define PIN2CODE_LED_RUNTIME_H

#include "led.h"

/* 框架持有设备表，应用只使用 led.h（指示灯接口）。 */
typedef enum { LED_OPEN_DRAIN = 1, LED_PUSH_PULL } LedMode;
typedef enum { LED_ACTIVE_LOW = 1, LED_ACTIVE_HIGH } LedPolarity;
typedef struct {
    char port;
    uint8_t pin;
    LedMode mode;
    LedPolarity polarity;
    LedState initial;
} LedConfig;

typedef struct {
    LedConfig config;
    LedState state;  /* 驱动最后一次设置的逻辑状态 */
} LedDevice;

/* 数组下标即逻辑编号。表须长期有效，初始化后禁止外部修改。 */
LedStatus LED_Init(LedDevice *devices, uint32_t count);

/* 板级实现。校验阶段不操作硬件，配置时先预置电平再启用输出。 */
int LED_PortSupports(const LedConfig *config);
void LED_PortInit(const LedConfig *config, int high);
void LED_PortWrite(const LedConfig *config, int high);

#endif
