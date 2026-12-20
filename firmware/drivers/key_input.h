#ifndef PIN2CODE_KEY_INPUT_H
#define PIN2CODE_KEY_INPUT_H

#include <stdint.h>

typedef enum { KEY_NONE, KEY_CLICK, KEY_DOUBLE_CLICK, KEY_LONG_PRESS } KeyEvent;

/* 应用按逻辑编号领取本轮手势。没有事件或已领取时立即返回 KEY_NONE。 */
KeyEvent Key_Poll(uint32_t id);

#endif
