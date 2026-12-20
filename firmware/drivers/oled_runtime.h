#ifndef PIN2CODE_OLED_RUNTIME_H
#define PIN2CODE_OLED_RUNTIME_H

#include "oled.h"
#include "soft_i2c.h"

enum { OLED_COLUMNS = 128, OLED_PAGES = 8, OLED_CHUNK = 16 };
typedef struct {
    const SoftI2cBus *bus;
    uint8_t address7;
} OledConfig;

typedef enum {
    OLED_POWER_WAIT, OLED_SCAN, OLED_CONFIGURE, OLED_SEND, OLED_TURN_ON,
    OLED_READY, OLED_RETRY_WAIT
} OledPhase;

/* 框架静态分配，应用只接触逻辑编号和公开接口。每块屏独占一条教学总线。 */
typedef struct {
    OledConfig config;
    OledInfo info;
    OledPhase phase;
    uint32_t since, wait_ms, sent;
    uint32_t ack[4];
    uint8_t idle, scan, count, address;
    uint8_t active, queued, page;
    uint8_t first[OLED_PAGES], end[OLED_PAGES];
    uint8_t canvas[OLED_PAGES][OLED_COLUMNS];
    uint8_t images[2][OLED_PAGES][OLED_COLUMNS];
} OledDevice;

/* 初始化时清空画面与诊断。表和总线对象须长期有效。 */
OledStatus OLED_Init(OledDevice *devices, const OledConfig *configs, uint32_t count, uint32_t now_ms);
/* 每次只推进一台屏的一个步骤。与应用共用本轮毫秒时间。 */
void OLED_Service(uint32_t now_ms);

#endif
