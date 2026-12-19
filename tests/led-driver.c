#include <assert.h>
#include <stddef.h>
#include "led_runtime.h"

/* 两盏模拟灯分别为低电平和高电平点亮。 */
static int levels[2];
static unsigned writes;

int LED_PortSupports(const LedConfig *config) {
    return config->port == 'B' && config->pin < 2;
}

void LED_PortWrite(const LedConfig *config, int high) {
    assert(LED_PortSupports(config));
    levels[config->pin] = high;
    ++writes;
}

void LED_PortInit(const LedConfig *config, int high) {
    LED_PortWrite(config, high);
}

int main(void) {
    LedDevice lights[] = {
        { { 'B', 0, LED_OPEN_DRAIN, LED_ACTIVE_LOW, LED_OFF }, LED_ON },
        { { 'B', 1, LED_PUSH_PULL, LED_ACTIVE_HIGH, LED_ON }, LED_OFF }
    };
    LedDevice bad[] = { lights[0], lights[1] };
    assert(LED_Set(0, LED_ON) == LED_NOT_INITIALIZED);
    assert(LED_Toggle(0) == LED_NOT_INITIALIZED);
    assert(LED_Init(NULL, 1) == LED_INVALID_CONFIG);
    assert(LED_Init(lights, 0) == LED_INVALID_CONFIG);
    bad[1].config.pin = 0;
    assert(LED_Init(bad, 2) == LED_INVALID_CONFIG);
    bad[1].config.pin = 2;
    assert(LED_Init(bad, 2) == LED_INVALID_CONFIG);
    bad[1] = lights[1];
    bad[1].config.mode = (LedMode)0;
    assert(LED_Init(bad, 2) == LED_INVALID_CONFIG);
    bad[1] = lights[1];
    bad[1].config.initial = (LedState)2;
    assert(LED_Init(bad, 2) == LED_INVALID_CONFIG);
    bad[1] = lights[1];
    bad[1].config.polarity = (LedPolarity)0;
    assert(LED_Init(bad, 2) == LED_INVALID_CONFIG);
    assert(writes == 0);

    assert(LED_Init(lights, 2) == LED_OK);
    assert(writes == 2 && levels[0] == 1 && levels[1] == 1);
    assert(LED_Toggle(0) == LED_OK);
    assert(levels[0] == 0 && levels[1] == 1);
    assert(LED_Toggle(1) == LED_OK);
    assert(levels[0] == 0 && levels[1] == 0);
    assert(LED_Set(0, LED_OFF) == LED_OK);
    assert(LED_Set(1, LED_ON) == LED_OK);
    assert(levels[0] == 1 && levels[1] == 1);

    /* 出错时没有额外写入，也不能替换已经生效的设备表。 */
    assert(LED_Set(0, (LedState)2) == LED_INVALID_STATE);
    assert(LED_Set(2, LED_OFF) == LED_INVALID_ID);
    assert(LED_Toggle(UINT32_MAX) == LED_INVALID_ID);
    assert(LED_Init(bad, 2) == LED_INVALID_CONFIG);
    assert(writes == 6);
    assert(LED_Toggle(0) == LED_OK);
    assert(LED_Toggle(1) == LED_OK);
    assert(levels[0] == 0 && levels[1] == 0);
    return 0;
}
