#include "board.h"
#include "oled_runtime.h"
#include "oled_board.h"

#if (OLED_SCL_BIT != 6 && OLED_SCL_BIT != 8) || OLED_SDA_BIT != OLED_SCL_BIT + 1
#error Unsupported F103 display wiring
#endif

#ifdef OLED_HOST_TEST
volatile uint32_t *OLED_Register(uint32_t address);
#define REG32(a) (*OLED_Register(a))
#else
#define REG32(a) (*(volatile uint32_t *)(a))
#endif

#define RCC_APB2ENR REG32(0x40021018u)
#define GPIOB_CFG REG32(OLED_SCL_BIT < 8 ? 0x40010c00u : 0x40010c04u)
#define GPIOB_IDR REG32(0x40010c08u)
#define GPIOB_BSRR REG32(0x40010c10u)
#define SCL (1u << OLED_SCL_BIT)
#define SDA (1u << OLED_SDA_BIT)

static volatile uint32_t milliseconds;
static OledDevice screen;

static void line(uint8_t pin, int release) {
    uint32_t mask = pin == I2C_SCL ? SCL : SDA;
    GPIOB_BSRR = release ? mask : (mask << 16);
}

static uint8_t read_lines(void) {
    uint32_t levels = GPIOB_IDR;
    return (uint8_t)(((levels & SCL) ? I2C_SCL : 0) | ((levels & SDA) ? I2C_SDA : 0));
}

void SysTick_Handler(void) { ++milliseconds; }
uint32_t Board_Millis(void) { return milliseconds; }

OledStatus Board_Init(void) {
    static const SoftI2cBus bus = { line, read_lines };
    static const OledConfig config = { &bus, OLED_ADDRESS7 };
    uint32_t shift = (OLED_SCL_BIT % 8u) * 4u;
    /* 两组配置都是同一寄存器的相邻引脚。释放线路后再切换到开漏输出。 */
    RCC_APB2ENR |= 1u << 3;
    (void)RCC_APB2ENR;
    GPIOB_BSRR = SCL | SDA;
    GPIOB_CFG = (GPIOB_CFG & ~(0xffu << shift)) | (0x66u << shift);
    REG32(0xe000e014u) = 7999u; /* 8 MHz，1 毫秒节拍 */
    REG32(0xe000e018u) = 0;
    REG32(0xe000e010u) = 7;
    return OLED_Init(&screen, &config, 1, Board_Millis());
}
