#include <assert.h>
#include "app.h"
#include "board.h"
#include "timer_runtime.h"

static volatile uint32_t clock_enable = 2, crh = 0xdeadbeefu, bsrr;
static volatile uint32_t control, reload, current = 1;
static unsigned writes;

/* 替换寄存器地址，实际执行板级初始化、引脚写入和系统节拍处理。 */
volatile uint32_t *Blink_Register(uint32_t address) {
    switch (address) {
    case 0x40021018u: return &clock_enable;
    case 0x40011010u:
        assert(clock_enable & (1u << 4));
        ++writes;
        return &bsrr;
    case 0x40011004u:
        assert(bsrr == (1u << 13)); /* 切换输出模式之前已释放引脚 */
        return &crh;
    case 0xE000E010u: return &control;
    case 0xE000E014u: return &reload;
    case 0xE000E018u: return &current;
    default: assert(0); return &control;
    }
}

static void step(uint32_t now, AppStatus (*update)(void)) {
    Timer_BeginFrame(now);
    assert(update() == APP_OK);
    assert(Timer_EndFrame() == TIMER_OK);
}

int main(void) {
    const uint32_t off = 1u << 13, on = 1u << 29;
    assert(Board_Init() == LED_OK);
    assert(clock_enable == 0x12u);
    assert(crh == ((0xdeadbeefu & ~(15u << 20)) | (6u << 20)));
    assert(control == 7 && reload == 7999 && current == 0);
    assert(writes == 1 && bsrr == off);
    Timer_BeginFrame(0);
    assert(App_Update() == APP_TIMER_ERROR);
    assert(Timer_EndFrame() == TIMER_NOT_INITIALIZED);
    step(Board_Millis(), App_Init);
    for (unsigned i = 0; i < 499; ++i) SysTick_Handler();
    step(Board_Millis(), App_Update);
    assert(writes == 1);
    SysTick_Handler();
    assert(Board_Millis() == 500 && writes == 1); /* 中断只计时 */
    step(Board_Millis(), App_Update);
    assert(writes == 2 && bsrr == on);
    step(1000, App_Update);
    assert(writes == 3 && bsrr == off);

    /* 从 1000 到 2600 跨三个周期，翻转一次，下一次仍在 3000。 */
    step(2600, App_Update);
    step(2600, App_Update);
    step(2999, App_Update);
    assert(writes == 4 && bsrr == on);
    step(3000, App_Update);
    assert(writes == 5 && bsrr == off);
    step(4200, App_Update);
    assert(writes == 5 && bsrr == off); /* 两个周期，无补闪 */
    step(4500, App_Update);
    assert(writes == 6 && bsrr == on);

    /* 模拟一次独立启动，首个到期时刻恰好跨越毫秒回绕。 */
    assert(LED_Set(LED_ONBOARD, LED_OFF) == LED_OK);
    step(UINT32_MAX - 199, App_Init);
    step(299, App_Update);
    assert(writes == 7 && bsrr == off);
    step(300, App_Update);
    assert(writes == 8 && bsrr == on);
    return 0;
}
