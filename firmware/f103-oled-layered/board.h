#ifndef PIN2CODE_OLED_BOARD_H
#define PIN2CODE_OLED_BOARD_H

#include "oled.h"
#include "key.h"

OledStatus Board_Init(void);
uint32_t Board_Millis(void);
KeyRecord Board_TakeKey(uint32_t previous_ms, uint32_t now_ms);
uint32_t Board_KeyDropped(void);
void SysTick_Handler(void);

#endif
