# 嘉立创 EDA CLI 官方练习测试报告

日期：2026-12-07

## 测试目标

验证 AI Agent 能否通过嘉立创 EDA CLI 完成官方练习：

> 做一块锂电池供电的 555 呼吸灯板，要能 Type-C 充电。

## 测试工程

```text
C:\Users\32954\Documents\LCEDA-Pro\projects\PIN2CODE CLI Test 555 Breathing LED
```

工程为赛事期间新建的隔离测试工程，不影响 PIN2CODE 主项目。

## 电路组成

| 位号 | 器件 | 值/用途 |
|---|---|---|
| J1 | KH-TYPE-C-16P-T | USB Type-C 16P |
| U1 | TP4056-42-ESOP8 | 锂电池充电 |
| J2 | A2541HWV-2P | 锂电池连接器 |
| U2 | TLC555IDR | 555 定时器 |
| Q1 | SS8050 | LED 低边驱动 |
| D1 | LED_0603-R | 呼吸指示灯 |
| R1, R2 | Res_0603 | 5.1K Type-C CC 下拉 |
| R3 | Res_0603 | 2K 充电电流设置 |
| R4, R5 | Res_0603 | 47K / 10K 定时电阻 |
| R6 | Res_0603 | 220R LED 限流 |
| R7 | Res_0603 | 10K 基极电阻 |
| C1 | CAP_0603 | 1uF 电源去耦 |
| C2 | CAP_0603 | 10uF 定时电容 |
| C3 | CAP_0603 | 10uF 基极滤波 |
| C4 | CAP_0603 | 10nF CONT 去耦 |
| R8, R9 | Res_0603 | 1K 状态灯限流 |
| D2 | LED_0603-R | 充电状态指示灯 |
| D3 | LED_0603-G | 充电完成指示灯 |

## 验证结果

| 项目 | 结果 |
|---|---|
| 元件数量 | 21 |
| 引脚级连接 | 74 |
| 网络数量 | 19 |
| 原理图 DRC | 0 项 |
| 器件超出图框 | 0 |
| Type-C CC1/CC2 | 5.1K 下拉，已连接 |
| TP4056 输入 | USB_5V |
| TP4056 输出 | VBAT |
| 555 供电 | VBAT |
| 555 定时网络 | DISCHARGE / TIMER_CAP |
| LED 驱动 | TIMER_OUT -> R7/C3 -> SS8050 -> D1 |
| 状态指示灯 | CHRG/STDBY 已连接 |

## 关键网络

```text
USB_5V:  Type-C VBUS + TP4056 VCC/CE + 状态灯供电
VBAT:    TP4056 BAT + 电池座 + TLC555 + 呼吸灯
CC1:     Type-C CC1 -> R1 5.1K -> GND
CC2:     Type-C CC2 -> R2 5.1K -> GND
TIMER_CAP: TLC555 TRIG/THRES + R5 + C2
DISCHARGE: TLC555 DISCH + R4 + R5
TIMER_OUT: TLC555 OUT -> R7
BASE_DRIVE: R7 -> Q1 B + C3
CHRG_STATUS / STDBY_STATUS: TP4056 状态输出 -> 状态 LED
```

## 证据

- `555-schematic.png`：原理图渲染
- `555-netlist.json`：真实 JLCEDA 网表
- `verify_555_final.txt`：组件、网络和 DRC 原始结果

## 当前限制

本次验证完成的是原理图级 CLI 集成测试：

- PCB 尚未完成布局和布线；
- 尚未生成 Gerber/BOM 制造包；
- 呼吸效果通过 555 PWM 加 RC 滤波近似实现；
- TP4056 方案没有独立电池保护芯片，实际产品应使用受保护电芯或增加保护电路；
- 未进行实物电路焊接和示波器测量。

因此不能把本测试工程直接宣传为已完成量产验证的成品板。
