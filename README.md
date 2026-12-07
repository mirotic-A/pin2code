# PIN2CODE

> 板级约束驱动的嵌入式固件 Agent

参赛话题：`#嘉立创EDA AI生态热身赛`

公开开发仓库：

```text
https://github.com/mirotic-A/pin2code
```

PIN2CODE 的目标是让嘉立创 EDA 工程成为固件开发的事实来源：从真实 `.eprj3`
工程读取 MCU、元件、引脚和网络，生成可审阅的 Board Contract，再据此生成、
修改并验证嵌入式代码。

## 当前阶段

项目已完成第一个技术纵切面：

- 通过嘉立创 EDA CLI 打开隔离测试工程；
- 从真实原理图导出 `JLCEDA` JSON 网表和 `Protel2` 文本网表；
- 从 `JLCEDA` 网表构建 Board Contract；
- 校验重复位号、单引脚网络等常见问题；
- 推断 MCU、传感器、显示屏、LED、按键和基础无源器件角色；
- 识别 I²C 总线的 SCL/SDA、MCU 引脚、端点、地址和证据；
- 识别按键/LED GPIO、有效电平及 3V3/GND 电源轨；
- 从 Board Contract 生成 STM32 HAL 板级头文件；
- 比较旧/新 Board Contract，分析 ECO 改版影响并定位源代码行；
- 使用真实网表样本运行自动化测试。
- 通过 `pin2code inspect` 直接从 `.eprj3` 工程生成 Board Contract。
- 建立公开 GitHub 仓库和连续开发提交。

目前尚未实现代码生成、模型接入和 Agent 工具循环，这些属于下一阶段。

## 核心链路

```text
.eprj3 工程
  -> 嘉立创 EDA CLI
  -> 真实网表
  -> Board Contract
  -> 固件生成与修改
  -> 规则检查、编译、测试
```

## 快速验证

环境要求：Node.js 22 或以上。

```powershell
node --test
```

当前测试使用
`fixtures/board-contract/minimal-netlist.json`，它来自真实嘉立创 EDA 工程：
两个 `Res_0603` 电阻、四个引脚、两个命名网络。

从真实工程生成 Board Contract：

```powershell
node src/cli.js inspect "C:/path/to/board.eprj3" --output board.json
```

也可以直接传工程文件夹；适配层会自动定位其中的 `.eprj3` 标记文件。
比赛演示和自动化测试还可以使用离线网表，避免每次启动 EDA：

```powershell
node src/cli.js inspect fixtures/board-contract/minimal-netlist.json
```

生成人类可读摘要：

```powershell
node src/cli.js inspect `
  fixtures/board-contract/mcu-sensor-netlist.json `
  --summary
```

生成 STM32 HAL 板级头文件：

```powershell
node src/cli.js generate `
  artifacts/board-contract/mcu-sensor-contract.json `
  --target stm32-hal `
  --i2c-timing I2C1=0x实际TIMINGR值 `
  --output-dir generated/stm32-hal
```

当前生成内容包括：

- MCU 型号与位号宏；
- I²C SCL/SDA 端口、引脚、网络和设备地址；
- 按键、LED 的端口、引脚和有效电平；
- 按键读取与 LED 控制的内联 HAL 函数；
- GPIO 端口时钟、I²C 复用引脚、按键上/下拉和 LED 初态初始化；
- `I2C_HandleTypeDef`、`PIN2CODE_I2C1_Init()` 和句柄获取函数；
- BME280 初始化、芯片 ID 校验、校准读取、温压湿测量和补偿；
- SSD1306 128×64 帧缓冲、初始化、清屏、像素、文本和刷新；
- BME280、OLED、按键和 LED 联动的两页应用主循环；
- 机器可读的生成报告。

复用功能来自显式的 MCU 能力 profile：

```text
profiles/devices/stm32g030f6p6.json
```

第一版不会猜测 I²C 时序或时钟树。未通过 `--i2c-timing` 提供验证过的
`TIMINGR` 数值时，`pin2code_i2c.c` 会主动触发编译错误，防止错误时序进入实板。

BME280 驱动会根据 Board Contract 自动绑定控制器、设备地址和 I²C 句柄：

```c
HAL_StatusTypeDef PIN2CODE_BME280_Init(void);
HAL_StatusTypeDef PIN2CODE_BME280_Read(PIN2CODE_BME280_Data *data);
```

测量结果保留 Bosch 原始定点单位：

- `temperature_c_x100`：温度 × 100
- `pressure_pa_q24_8`：气压 Pa × 256
- `humidity_rh_q22_10`：相对湿度 × 1024

SSD1306 驱动自动绑定 Board Contract 中的控制器和 `0x3C` 地址，提供：

```c
HAL_StatusTypeDef PIN2CODE_SSD1306_Init(void);
void PIN2CODE_SSD1306_Clear(void);
HAL_StatusTypeDef PIN2CODE_SSD1306_Refresh(void);
void PIN2CODE_SSD1306_SetPixel(uint8_t x, uint8_t y, bool on);
void PIN2CODE_SSD1306_DrawString(uint8_t x, uint8_t y, const char *text);
```

文本驱动使用 5×7 字体，支持大写英文、数字、空格、冒号、句点、百分号、
正负号和以 `~` 表示的度数符号。

应用层接口：

```c
HAL_StatusTypeDef PIN2CODE_App_Init(void);
void PIN2CODE_App_Poll(uint32_t now_ms);
```

生成应用每秒读取一次 BME280：

- 第 1 页显示温度和湿度；
- 第 2 页显示气压；
- 按键切页；
- LED 每次成功采样切换状态；
- 传感器读取失败时显示 I²C 错误页并关闭 LED。

目标工程需要提供毫秒 tick，并循环调用 `PIN2CODE_App_Poll(now_ms)`。

## 改版影响分析（ECO）

比较旧、新板级版本，并扫描现有代码：

```powershell
node src/cli.js eco `
  old-contract.json `
  new-contract.json `
  --generated-root generated/stm32-hal `
  --summary
```

输出包括：

- 破坏性、警告和新增变更；
- MCU、I²C、GPIO、地址和电源变化；
- 受影响的文件与准确行号；
- 是否必须重新生成代码；
- 修复建议。

当前扫描器识别 PIN2CODE 生成宏、旧端口/引脚组合和常见旧版宏命名。
后续可接入 C AST 分析，进一步识别跨多行的手写初始化逻辑。

## Board Contract

当前模型包含：

- 工程来源与网表版本；
- 元件位号、器件名、值、封装和符号；
- 每个引脚的编号、名称、所属网络；
- 按网络名分组的连接关系；
- 元件角色与角色判断证据；
- I²C 总线、GPIO 信号和电源轨约束；
- 可定位的结构化和电气诊断。

语义推断遵循“有证据才生成约束”的原则：

- I²C 地址只读取工程属性，不使用芯片默认地址猜测；
- 按键和 LED 的有效电平只读取工程属性，缺失时保持 `null` 并告警；
- I²C 总线必须能看到 SCL、SDA 和 MCU 侧引脚，否则降低置信度。

生成入口：

```js
import { buildBoardContract } from "./src/board-contract.js";

const contract = buildBoardContract(netlistText);
```

## 阶段性目标

1. 三个可运行测试案例：完整板、冲突板、改版板；
2. 支持一个 MCU 系列和一种 HAL；
3. 生成代码后执行编译和主机制例；
4. 支持至少一家模型厂商的可复现运行记录；
5. 完成实板演示、中文验收表和演示视频。

## 设计原则

- 第一版对 EDA 工程只读，不改写用户设计。
- 所有引脚和网络结论必须来自工程证据。
- 缺少证据时停止并向用户报告，不猜测连接。
- 生成结果必须可检查、可复现、可追溯。

详细开发过程见 [DEV_LOG.md](DEV_LOG.md)。
