#include "board.h"
#include "oled_runtime.h"
#include "oled_board.h"
#include <string.h>

#if (OLED_SCL_BIT != 6 && OLED_SCL_BIT != 8) || OLED_SDA_BIT != OLED_SCL_BIT + 1
#error Unsupported F103 display wiring
#endif
#if !defined(KEY_PA_BIT) || KEY_PA_BIT != 0 || KEY_ACTIVE_LOW != 1
#error Unsupported F103 button wiring
#endif

#ifdef OLED_HOST_TEST
volatile uint32_t *OLED_Register(uint32_t address);
#define REG32(a) (*OLED_Register(a))
#else
#define REG32(a) (*(volatile uint32_t *)(a))
#endif

#define RCC_APB2ENR REG32(0x40021018u)
#define GPIOA_CRL REG32(0x40010800u)
#define GPIOA_IDR REG32(0x40010808u)
#define GPIOA_BSRR REG32(0x40010810u)
#define KEY_MASK (1u << KEY_PA_BIT)
#define GPIOB_CFG REG32(OLED_SCL_BIT < 8 ? 0x40010c00u : 0x40010c04u)
#define GPIOB_IDR REG32(0x40010c08u)
#define GPIOB_BSRR REG32(0x40010c10u)
#define SCL (1u << OLED_SCL_BIT)
#define SDA (1u << OLED_SDA_BIT)

static volatile uint32_t milliseconds;
static OledDevice screen;
static Key button;

static void line(uint8_t pin, int release) {
    uint32_t mask = pin == I2C_SCL ? SCL : SDA;
    GPIOB_BSRR = release ? mask : (mask << 16);
}

static uint8_t read_lines(void) {
    uint32_t levels = GPIOB_IDR;
    return (uint8_t)(((levels & SCL) ? I2C_SCL : 0) | ((levels & SDA) ? I2C_SDA : 0));
}

void SysTick_Handler(void) {
    uint32_t now = ++milliseconds;
    int high = (GPIOA_IDR & KEY_MASK) != 0;
    key_sample_at_ms(&button, KEY_ACTIVE_LOW ? !high : high, now);
}
uint32_t Board_Millis(void) { return milliseconds; }

KeyRecord Board_TakeKey(uint32_t previous_ms, uint32_t now_ms) {
    return key_pop_until(&button, previous_ms, now_ms);
}

uint32_t Board_KeyDropped(void) { return key_dropped(&button); }

OledStatus Board_Init(void) {
    static const SoftI2cBus bus = { line, read_lines };
    static const OledConfig config = { &bus, OLED_ADDRESS7 };
    uint32_t shift = (OLED_SCL_BIT % 8u) * 4u;
    uint32_t key_shift = KEY_PA_BIT * 4u;
    OledStatus status;
    /* 启动时先准备队列和外接按键的内部上拉，再允许每毫秒采样。 */
    REG32(0xe000e010u) = 0;
    milliseconds = 0;
    memset(&button, 0, sizeof button);
    RCC_APB2ENR |= (1u << 2) | (1u << 3);
    (void)RCC_APB2ENR;
    GPIOA_BSRR = KEY_MASK;
    GPIOA_CRL = (GPIOA_CRL & ~(15u << key_shift)) | (8u << key_shift);
    /* 两组配置都是同一寄存器的相邻引脚。释放线路后再切换到开漏输出。 */
    GPIOB_BSRR = SCL | SDA;
    GPIOB_CFG = (GPIOB_CFG & ~(0xffu << shift)) | (0x66u << shift);
    status = OLED_Init(&screen, &config, 1, 0);
    if (status != OLED_OK) return status;
    REG32(0xe000e014u) = 7999u; /* 8 MHz，1 毫秒节拍 */
    REG32(0xe000e018u) = 0;
    REG32(0xe000e010u) = 7;
    return OLED_OK;
}
