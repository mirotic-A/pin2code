#include "board.h"

static void legacy_led_init(void) {
    HAL_GPIO_WritePin(GPIOA, GPIO_PIN_1, GPIO_PIN_RESET);
}

static void legacy_i2c_pin_setup(void) {
    const uint16_t old_i2c_pins = GPIO_PIN_6 | GPIO_PIN_7;
    (void)old_i2c_pins;
}

int main(void) {
    legacy_led_init();
    legacy_i2c_pin_setup();
    return 0;
}
