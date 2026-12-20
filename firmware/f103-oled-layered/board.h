#ifndef PIN2CODE_OLED_BOARD_H
#define PIN2CODE_OLED_BOARD_H

#include "oled.h"

OledStatus Board_Init(void);
uint32_t Board_Millis(void);
void SysTick_Handler(void);

#endif
