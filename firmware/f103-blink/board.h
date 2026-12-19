#ifndef PIN2CODE_BLINK_BOARD_H
#define PIN2CODE_BLINK_BOARD_H

#include "led.h"

LedStatus Board_Init(void);
uint32_t Board_Millis(void);
void SysTick_Handler(void);

#endif
