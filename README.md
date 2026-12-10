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

已实现模板式代码生成和第一版 Agent 工具循环，提供 DeepSeek、OpenAI、千问的
Chat Completions 工具调用适配。已通过 56 项本地测试；2026-12-08 使用 DeepSeek
官方 `deepseek-flash` 完成生成、缺少 MCU、ECO 三个真实 API 案例的自动检查。
OpenAI/千问尚未实测，目标 MCU 完整工程编译、自动修复、烧录和实板验收尚未完成。
模型自然语言回答仍需审阅，自动检查通过不等于完整工程验收。

### 首块实物验证板

优先使用用户已有的 Type-C STM32F103C8T6 核心板，暂不要求另购 F411。
2026-12-09 已通过 ST-Link / SWD 完成只读连接：Cortex-M3 r1p1、
SWD DPIDR `0x1BA01477`、DBGMCU_IDCODE `0x00006410`，
Flash 容量寄存器 `0x1FFFF7E0` 返回 `0x0040`（64KB）；探针报告电压约 3.27V。
这仅确认调试连接和报告的芯片信息，不代表 F103 固件适配已完成，亦不能据此鉴定芯片真伪。
本次未执行暂停、复位、擦除或烧录命令，原板程序未被覆盖。
已新增独立 [F103 启动测试工程](firmware/f103-smoke/README.md)，使用本机 Keil ARMCC 5
编译、链接并导出 BIN/HEX 成功（BIN 548 字节）。使用内部 HSI，提供 heartbeat 和
PC13 开漏闪灯候选测试；PC13 与实物 LED 的连接仍待验证。
该工程不是现有 G030 HAL 生成器的 F103 适配。2026-12-09 经用户授权，已备份并校验原 64KB Flash，
完成首次烧录、校验和复位运行；heartbeat 两秒内由 2 增至 6。用户已确认板载 LED 持续闪烁，
OLED 和 Agent 完整应用实板验收尚未完成。

## Agent 最小闭环

模型根据自然语言任务调用 `inspect_board`、`generate_firmware` 和 `analyze_eco`。
启动时先提取板级事实，避免模型在没有工程证据时回答。输出只写入本次运行的新目录。
模型不能自行指定文件路径、执行 Shell、修改时钟或猜测 I²C 时序。

此版本生成的是现有固定应用模板，不支持任意自然语言需求自动编程。
ECO 工具目前输出影响分析，不自动修改旧固件。运行状态 `answered` 仅表示模型已回答，
不代表需求全部实现；编译、烧录、实板验证状态独立记录，当前均为 `false`。

### 本地配置

在运行终端配置环境变量（不要把密钥写进命令参数或提交到 Git）：

| `--provider` | 密钥环境变量 | API 基础地址 |
| --- | --- | --- |
| `deepseek` | `DEEPSEEK_API_KEY` | 默认 `https://api.deepseek.com` |
| `openai` | `OPENAI_API_KEY` | 默认 `https://api.openai.com/v1` |
| `qwen` | `DASHSCOPE_API_KEY` | 必须按百炼控制台的地区/工作空间配置 |

通过 `--base-url` 或 `DEEPSEEK_BASE_URL` / `OPENAI_BASE_URL` / `QWEN_BASE_URL`
覆盖基础地址。地址应截止到 API 基础路径，不包含 `/chat/completions`，并使用 HTTPS。
`--model` 必须填写账户可用且支持工具调用的模型 ID，不默认选择模型。
`.env` 文件不会自动加载；可以使用 Node 的 `--env-file` 参数显式加载本地配置。

PowerShell 7 可以用隐藏输入设置密钥：

```powershell
$env:DEEPSEEK_API_KEY = Read-Host "DeepSeek API Key" -MaskInput
```

运行会将任务描述、板级约束和工具结果发送到所配置的模型服务。
`run.json` 保存任务、输入路径、模型返回的模型标识、用量、工具调用及错误，
`board.json` 保存本次板级事实。日志不保存认证请求头，并过滤当前使用的 API Key；
工程内容和模型回答仍可能包含项目资料，公开前应检查。

### 三个验收场景

#### DeepSeek 官方平台快速启动

1. 将 `.env.example` 复制为仓库根目录的 `.env`，本地填写 `DEEPSEEK_API_KEY`。
   不要覆盖已有 `.env`。模板使用 `deepseek-flash`，依据 2026-12-08 查询的
   [官方模型列表](https://api-docs.deepseek.com/quick_start/pricing/)；可修改 `DEEPSEEK_MODEL`。
2. 执行 `npm run deepseek:check`：仅检查本地配置，不联网、不打印密钥，
   通过不代表密钥有效、账户有余额或 API 已连接。
3. 执行 `npm run deepseek:smoke`：真实调用 API，运行一个生成案例，会产生 API 用量。
4. 执行 `npm run deepseek:acceptance`：真实调用 API，依次运行有效电平冲突和下述三个案例。

这些专用命令自动加载根目录 `.env`，已有进程环境变量优先。
每次验收创建 `agent-runs/acceptance-*/summary.json`，包含各案例自动检查、输入文件
SHA-256 和对应运行目录；底层 `run.json` 包含模型返回标识和用量。
自动检查依据生成文件、工具错误和 ECO 变化/代码行号，不依据模型自报成功。
最终回答是否准确仍需人工核对，不把这些检查等同于目标编译或完整工程验收。
默认网表仍为 STM32G030 fixture；F411 实板适配尚未实现。

新增有效电平冲突案例可单独运行：

```powershell
node src/agent/deepseek.js --case polarity-conflict
```

预期：读取 v2 网表，报告 D1、SW1 的 `GPIO_ACTIVE_LEVEL_CONFLICT`，生成工具返回
`BOARD_DIAGNOSTICS_ERROR` 和引脚/网络证据，不写固件，不自动更改原理图属性。
该新增案例于 2026-12-08 通过真实 DeepSeek `deepseek-flash` 自动检查，审阅确认回答
引用 D1/SW1 接线证据并正确说明阻断；运行目录只含记录，没有生成固件。
此前三案例的 API 实测属于新增规则前的版本，尚未在同一最终版本上整组重测四案例。

在仓库根目录运行，替换 `MODEL_ID`。以下命令是真实 API 运行入口，
并不表示已经完成厂商实测。切换三家厂商时保持代码版本、输入、任务和配置一致。

1. 正常生成：预期生成板级文件和现有传感器应用模板，明确报告未编译。

```powershell
node src/cli.js agent fixtures/board-contract/mcu-sensor-netlist.json --provider deepseek --model MODEL_ID --task "生成现有温湿度显示应用模板，列出缺失配置和验证状态" --output-dir agent-runs
```

2. 缺失条件：输入仅含电阻的真实网表，预期说明缺少 MCU，不能宣称生成成功。

```powershell
node src/cli.js agent fixtures/board-contract/minimal-netlist.json --provider deepseek --model MODEL_ID --task "尝试生成 STM32 固件；若条件不足，说明缺少什么，不要猜测" --output-dir agent-runs
```

3. 硬件改版：预期调用 ECO，报告引脚、电平或地址变化；不宣称已经迁移固件。

```powershell
node src/cli.js agent fixtures/board-contract/mcu-sensor-netlist-v2.json --previous fixtures/board-contract/mcu-sensor-netlist.json --generated-root fixtures/eco/legacy --provider deepseek --model MODEL_ID --task "分析这次硬件改版影响哪些代码，列出后续修复步骤" --output-dir agent-runs
```

I²C TIMINGR 只能通过用户提供的 `--i2c-timing I2C1=<已验证值>` 设置；不提供时，
生成代码保留编译阻断，防止把未验证时序带到实板。可用 `--max-steps 8` 设置模型轮次上限
（范围 1–30）。网络请求和工具执行均有超时。失败或超限时退出码为 1，并保留运行记录。

协议参考：[DeepSeek 工具调用](https://api-docs.deepseek.com/guides/tool_calls/)、
[OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)、
[千问兼容接口](https://help.aliyun.com/en/model-studio/qwen-api-via-openai-chat-completions)。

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

### 有效电平一致性检查

对两个引脚的 LED（明确标注 A/K 或 Anode/Cathode）和 `SW_Push` 常开按键，
当信号网直连唯一 MCU 引脚、另一端连接已识别电源轨时，核对声明的有效电平。
冲突产生 error 诊断，保留原始声明及接线证据，GPIO 置信度降为 low。
CLI 和 Agent 在写入固件前拒绝生成，并重新检查旧版保存的 Board Contract，
不能仅删除诊断或把错误计数清零来绕过接线核对。ECO 仍可分析错误板，以协助定位修改。

规则不穿越电阻或晶体管，不推断多脚 LED、智能灯珠、未知开关模块和间接接线。
声明缺失时仍告警，不能用推断值自动补齐。此项检查不代替封装引脚核对、
限流电阻检查、电压兼容检查或实板电气验收。
v2 fixture 保留其两处矛盾，兼用于 ECO 和异常处理测试，不应作为可直接制板的参考电路。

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

### OLED 实板检测进度

2026-12-09 新增 `firmware/f103-oled-smoke`，编译、烧录校验通过。
PB6/PB7 地址扫描遇到 SCL 拉高超时，尚未确认设备地址或发送显示初始化；
后续读回两线均高，故障原因待接线与电气检查。此项尚未通过实板验收。
用户随后确认 OLED 实际接线为 SCL→PB8、SDA→PB9，固件已同步并重新烧录。
重测发现 SDA 低，有限总线恢复未解决；尚待完整断电与接线核对，仍未通过 OLED 验收。

用户重接后再次复位检测，SDA 仍读低，未发现设备应答；主程序心跳正常。
模块曾偶发不显示是用户提供的历史信息，故障原因尚未确定，需隔离线材、供电和模块。
