#include "board.h"
#include "app.h"
#include "led_runtime.h"
#include "blink_board.h"

/* 仅适配已核对的 F103 教学板。主机测试替换寄存器访问，保留相同初始化逻辑。 */
#ifdef BLINK_HOST_TEST
volatile uint32_t *Blink_Register(uint32_t address);
#define REG32(address) (*Blink_Register(address))
#else
#define REG32(address) (*(volatile uint32_t *)(address))
#endif

#define RCC_APB2ENR REG32(0x40021018u)
#define GPIOC_CRH   REG32(0x40011004u)
#define GPIOC_BSRR  REG32(0x40011010u)
#define SYST_CSR    REG32(0xE000E010u)
#define SYST_RVR    REG32(0xE000E014u)
#define SYST_CVR    REG32(0xE000E018u)

static volatile uint32_t milliseconds;
static LedDevice lights[] = {
    [LED_ONBOARD] = { BLINK_LED_CONFIG, LED_OFF }
};

int LED_PortSupports(const LedConfig *config) {
    return config->port == 'C' && config->pin == 13 &&
           config->mode == LED_OPEN_DRAIN && config->polarity == LED_ACTIVE_LOW;
}

void LED_PortWrite(const LedConfig *config, int high) {
    GPIOC_BSRR = 1u << (config->pin + (high ? 0u : 16u));
}

void LED_PortInit(const LedConfig *config, int high) {
    uint32_t shift = (config->pin - 8u) * 4u;
    RCC_APB2ENR |= 1u << 4;
    (void)RCC_APB2ENR;
    LED_PortWrite(config, high);
    /* 开漏输出，2 MHz，保留同一寄存器内其他引脚的配置。 */
    GPIOC_CRH = (GPIOC_CRH & ~(15u << shift)) | (6u << shift);
}

void SysTick_Handler(void) {
    ++milliseconds;
}

uint32_t Board_Millis(void) {
    return milliseconds;
}

LedStatus Board_Init(void) {
    LedStatus status = LED_Init(lights, sizeof lights / sizeof lights[0]);
    if (status != LED_OK) return status;
    SYST_RVR = BLINK_CLOCK_HZ / 1000u - 1u;
    SYST_CVR = 0;
    SYST_CSR = 7u;
    return LED_OK;
}
