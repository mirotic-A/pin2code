#include "led_runtime.h"

static LedDevice *devices;
static uint32_t device_count;

static int valid_state(LedState state) {
    return state == LED_OFF || state == LED_ON;
}

static int high_level(const LedConfig *config, LedState state) {
    return config->polarity == LED_ACTIVE_LOW ? state == LED_OFF : state == LED_ON;
}

LedStatus LED_Init(LedDevice *table, uint32_t count) {
    uint32_t i, j;
    if (!table || !count) return LED_INVALID_CONFIG;

    /* 先检查整张表，避免后面的配置有误时已改变前面引脚的电平。 */
    for (i = 0; i < count; ++i) {
        const LedConfig *config = &table[i].config;
        if (!valid_state(config->initial) ||
            (config->polarity != LED_ACTIVE_LOW && config->polarity != LED_ACTIVE_HIGH) ||
            (config->mode != LED_OPEN_DRAIN && config->mode != LED_PUSH_PULL) ||
            !LED_PortSupports(config)) return LED_INVALID_CONFIG;
        for (j = 0; j < i; ++j) {
            if (table[j].config.port == config->port && table[j].config.pin == config->pin)
                return LED_INVALID_CONFIG;
        }
    }
    for (i = 0; i < count; ++i) {
        const LedConfig *config = &table[i].config;
        LED_PortInit(config, high_level(config, config->initial));
        table[i].state = config->initial;
    }
    devices = table;
    device_count = count;
    return LED_OK;
}

static LedStatus check_id(uint32_t id) {
    if (!devices) return LED_NOT_INITIALIZED;
    if (id >= device_count) return LED_INVALID_ID;
    return LED_OK;
}

static void write_state(LedDevice *device, LedState state) {
    LED_PortWrite(&device->config, high_level(&device->config, state));
    device->state = state;
}

LedStatus LED_Set(uint32_t id, LedState state) {
    LedStatus status = check_id(id);
    if (status != LED_OK) return status;
    if (!valid_state(state)) return LED_INVALID_STATE;
    write_state(&devices[id], state);
    return LED_OK;
}

LedStatus LED_Toggle(uint32_t id) {
    LedStatus status = check_id(id);
    if (status != LED_OK) return status;
    write_state(&devices[id], devices[id].state == LED_ON ? LED_OFF : LED_ON);
    return LED_OK;
}
