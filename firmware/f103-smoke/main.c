/* Standalone bring-up only; not output of the Board Contract generator.
 * RM0008 register map. Start from hardware reset, using reset-default HSI 8 MHz.
 * PC13 is a candidate onboard LED pin, NOT verified board wiring.
 * Open-drain 2 MHz avoids sourcing current on this restricted pin.
 */
#include <stdint.h>
#define REG32(a) (*(volatile uint32_t *)(a))
#define RCC_APB2ENR REG32(0x40021018u)
#define GPIOC_CRH   REG32(0x40011004u)
#define GPIOC_BSRR  REG32(0x40011010u)
#define SYST_CSR    REG32(0xE000E010u)
#define SYST_RVR    REG32(0xE000E014u)
#define SYST_CVR    REG32(0xE000E018u)

volatile uint32_t heartbeat;

int main(void)
{
    uint32_t ms = 0;
    heartbeat = 0;
    RCC_APB2ENR |= 1u << 4;
    (void)RCC_APB2ENR;
    GPIOC_BSRR = 1u << 13; /* Release PC13 before enabling output. */
    GPIOC_CRH = (GPIOC_CRH & ~(15u << 20)) | (6u << 20);
    SYST_RVR = 8000u - 1u;
    SYST_CVR = 0;
    SYST_CSR = 5u; /* Core clock, counter enabled, interrupt disabled. */
    for (;;) {
        if ((SYST_CSR & (1u << 16)) != 0u) {
            if (++ms == 500u) {
                ms = 0;
                ++heartbeat;
                GPIOC_BSRR = (heartbeat & 1u) ? (1u << 29) : (1u << 13);
            }
        }
    }
}
