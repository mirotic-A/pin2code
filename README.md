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

## 目标验收表

面向需要核对原理图和固件的嵌入式开发者。先用嘉立创 EDA 导出的网表检查板级约束，再检查改版对已有代码的影响。下表区分两套硬件，F103 实板演示不能证明 G030 工程已在实板上运行。

| 目标 | 复现入口和预期结果 | 当前边界 |
| --- | --- | --- |
| 提取板级事实 | 下文的 `inspect` 读取本地 .eprj3，输出 MCU、网络、引脚和证据 | 需要嘉立创 EDA 专业版及本地工程。离线测试从导出的网表开始 |
| 生成 G030 固件模板 | 案例 1 从 v1 网表生成 HAL 引脚、地址和初始化代码 | 已通过主机检查，未完成整机验证 |
| 拦截错误接线声明 | 案例 2 发现 v2 的 D1、SW1 有效电平冲突并阻断生成 | 仅对有充分证据的连接判定 |
| 定位改版影响 | 案例 3 对比两版网表，定位受影响的源文件和行号 | 可以分析，尚不能自动修复并复验 |
| F103 OLED 改版适配 | 切换 PB8/PB9 与 PB6/PB7 两版原理图，重新生成并编译 | 两组均通过 ARMCC，改版已通过实板烧录校验及 SWD 通信检查 |
| 模型规划与目标编译 | 下文“用自然语言生成并编译”得到三页应用和 1000 ms 翻转间隔 | DeepSeek 已实测，F103 使用手工接线契约 |
| F103 原理图到固件 | 从 .eprj3 导出网表并生成、编译三页应用 | 工作台已分别验证本地规则和 DeepSeek 规划，均使用 ARMCC 5 |
| F103 分层闪灯 | 在工作台选择“仅板载灯（分层）”，查看应用、框架和驱动，编译成一份固件 | 两套教学网表已通过主机模拟和目标编译，未烧录或实板验证 |
| F103 分层三页 | 在工作台选择“三页应用（分层）”，生成包含计时、计数和通信状态的工程 | 两套接线均通过目标编译。PB6/PB7 默认固件通过实板烧录校验、三页交互与复位测试。PB8/PB9 分层版未上板 |
| 实板交互 | F103 单击翻页，双击暂停、计数或切换诊断，计数页长按归零 | 已目视验证。通信故障恢复仅在主机模拟 |

### 三个离线复现案例

安装 Git、Node.js 22 及 GCC，将可执行文件加入 PATH。项目无第三方 npm 依赖。以下命令不需要模型密钥、开发板或 EDA 客户端。

```powershell
git clone https://github.com/mirotic-A/pin2code.git
cd pin2code
node --test tests/stm32-hal-generator.test.js
node --test tests/gpio-polarity.test.js
node --test tests/eco.test.js
```

三条测试命令依次对应案例 1、2、3。2026-12-12 分别通过 8、6、3 项，均无跳过。输入位于 `fixtures/board-contract/`，旧代码位于 `fixtures/eco/legacy/`。模型验收另见下文 `npm run deepseek:acceptance`。

## 本地固件工作台

在项目根目录使用 Node.js 22 或以上版本运行 `npm run studio`，打开 [本地工作台](http://127.0.0.1:4173/)。也可以直接运行 `node src/studio/server.js`。在启动终端按 Ctrl+C 停止服务。

1. “工程类型”默认选中“显示屏工程（原模板）”。可使用实测接线契约、示例网表或本地 F103 教学工程，选择三页切换、运行计时、按键计数或 LED（指示灯）闪烁。原闪烁预设同时显示帧数。只使用板载灯时按下节操作。接线图仅显示配置，无法检测实物。
2. 点击“生成代码”即可浏览和下载源文件，无需 API 密钥和 Keil。每次请求会在 `agent-runs/studio/` 下新建独立工程，修改需求后页面清空旧结果，磁盘文件保留。
3. 点击“生成并编译”会重新生成工程，调用本机 `D:\Keil_v5\ARM\ARMCC\bin` 中的工具。编译通过后可下载 BIN、HEX 和报告。失败时可检查源代码和编译日志。

### 仅板载灯（分层）

1. 将“工程类型”切换到“仅板载灯（分层）”，在上方选择 `STM32F103 Blue Pill`（蓝色教学板）。接线来源选择 PB6/PB7 或 PB8/PB9 示例网表，也可选择与其中一版接线一致的本地教学工程。此入口需要核对教学原理图和板载灯配置，不能使用默认实测契约。
2. 保留“LED每隔500毫秒翻转一次”，或改为“LED每隔1秒翻转一次”。间隔范围为 50～60000 整数毫秒，完整亮灭一轮需要两个间隔。初始熄灭，主循环控制 PC13。仅使用本地规则，含显示或按键的需求会被拒绝。引脚预留仍按整份教学接线核对。
3. 选择“生成代码”，打开“源代码”页，默认显示 `app.c`（应用源码）。可切换查看 `blink_board.h`（板级配置）、驱动与启动文件。仅改间隔时，固件源码中只有应用文件变化。生成报告也会记录新间隔。
4. 选择“生成并编译”，工作台核对 15 个输入，分别编译 5 个 C 源文件并链接，检查复位和系统节拍向量。成功后可在结果页下载 BIN（二进制固件）和 HEX（十六进制固件），在编译日志页下载报告。此入口不提供设备检测、备份或烧录。

2026-12-19 在本机用两份示例网表构建，500 毫秒版本均为 1636 字节，与下文独立示例逐字节一致。50、1000 和 60000 毫秒也通过目标编译及主机模拟。工作台的本地工程重读使用模拟导出测试，分层闪灯尚未实板验证。

### 三页应用（分层）

1. 在“工程类型”选择“三页应用（分层）”，在“开发板配置”选择 `STM32F103 Blue Pill`（蓝色教学板）。接线来源选择 PB6/PB7、PB8/PB9 示例网表或接线相符的本地教学工程。默认实测接线契约不适用于这个入口。
2. 保留预填需求或输入“三页切换”，板载灯默认每秒翻转一次。也可输入“LED每隔500毫秒翻转一次，三页切换”，间隔须为 50～60000 毫秒的整数，只影响板载灯。秒表仍每秒计一次。单击可在计时、计数和通信状态间循环切换，完整手势见下方分层三页应用说明。
3. 点击“生成代码”，在“源代码”页从 `app.c`（应用源码）开始阅读。切换到 `oled_board.h`（板级配置）核对屏幕接线、按键和板载灯。换接线时，24 个构建输入中只有板级配置和接线契约变化。只改间隔时，只有应用源码变化。生成报告单独记录配置。
4. 点击“生成并编译”。工作台在编译前后核对 24 个输入，编译 8 个 C 源文件，链接后检查复位和系统节拍向量。编译通过后可下载 BIN（二进制固件）、HEX（十六进制固件）和编译报告。编译失败时可查看源码和日志。

分层工程仅用本地规则，不调用模型，不提供设备检测、备份或烧录。切换工程类型时分别保留需求文本，清空当前结果和下载链接。“改版对比”继续使用原模板。原模板单独输入“三页切换”时仍默认每 500 毫秒翻转一次。

2026-12-20 已核对两份示例网表和两份本地嘉立创教学工程副本的导出结果。每秒翻转一次时，PB6/PB7 固件为 5344 字节，PB8/PB9 为 5348 字节，分别与对应的独立构建逐字节一致。PB6/PB7 版本使用独立调试工具烧录，读回校验通过。

### 开发板配置与单端网络

在工作台选择「改版对比」，保留两份示例网表。开发板配置默认为「未指定」，两侧都会提示 `LED_PC13` 只有一个连接端点。选择「STM32F103 Blue Pill」后点击「对比源码」，两侧会解释 PC13 对应低电平点亮的板载 LED。也可以在「固件生成」选择示例网表或本地 F103 教学工程复现。默认的实测接线契约没有这条警告。

[开发板配置](profiles/boards/stm32f103-bluepill.json) 的 `resources` 数组只登记板载 LED。PA0 按键是外接器件，仍由接线契约描述。工作台核对 MCU 型号、网络名、唯一端点所属元件、引脚和固件配置。匹配时在生成报告 `pin2code_generation.json` 的 `boardProfile` 和对比报告中附上解释。原始契约的警告及计数保持不变，未匹配的单端网络仍需检查。

在显示屏工程（原模板）和改版对比中，板型只用于解释警告。两种分层工程还会使用板型核对 PC13 引脚和低电平点亮条件。程序无法检测实物，请按实际硬件选择。

### GPIO 预留与冲突处理

在「固件生成」选择接线来源，为其他外设独占预留一个 GPIO。当前仅核对 F103 教学板的 PB6、PB7、PB8、PB9、PA0 和 PC13。预留用于声明约束，不会生成其他外设的驱动，也无法探测实物或分析任意固件的引脚占用。

1. 保留默认 PB8/PB9 接线和三页应用，选择预留 PB8，点击「生成并编译」。工作台提示 PB8 与 OLED_SCL 冲突并暂停，此时尚未写入新工程。
2. 选择取消预留，或保留预留并改用 PB6/PB7 示例网表。后者将以完整的内置示例替代当前输入，不会改写本地 EDA 文件。请另行同步原理图，烧录前断电核对实际接线。PA0 按键和 PC13 板载灯接线固定，冲突时只能取消预留或返回调整需求。
3. 明确选择并确认后，工作台重新校验目标接线再生成。选择另一组示例后，预期显示 PB8 已预留，OLED 使用 PB6/PB7。编译与烧录仍分开操作。

本地规则模式可离线使用。在 DeepSeek 模式下，遇到两种可行方案时会额外发送固定的冲突描述，请模型推荐一项，可能计费。推荐请求不包含工程、具体引脚或需求原文。模型返回无效建议时仍可手选，模型不会自动确认。确认后应用规划仍需可用的模型服务。

### 工作台读取 EDA 工程

默认查找用户主目录下的 `Documents/LCEDA-Pro/projects/<工程名>/<工程名>.eprj3`。可在本地 `.env` 设置 `PIN2CODE_EDA_ROOT` 为工程集合目录后重启。新增工程后刷新网页。列表只展示一级子目录中的同名工程，当前仅支持下文的 F103 单页教学接线。多页工程默认打开第一页，不能据此确认其他页。

先在 EDA 保存修改，再在工作台选择本地工程，点击“生成并编译”。分层工程使用本地规则，原模板还可选择 DeepSeek AI。每次都重新导出网表，检查器件、引脚、地址和电平。检查失败时停止，不调用模型或回退到实测契约。切换来源会清空页面上的旧结果。工程名、页名、网络统计和警告显示在构建结果中，源代码页可查看 `board-contract.json`。

2026-12-13 使用下文自然语言三页需求通过工作台接口调用 `deepseek-flash`，并在浏览器使用本地三页预设复测。同一工程均得到 1000 ms 翻转间隔和 2744 字节 BIN，哈希与实板三页版一致。两次都未烧录。

### 原理图改版对比

在工作台打开 **改版对比**，默认用两份离线示例网表预览。也可以在「改版前」和「改版后」分别选择本机的嘉立创 EDA 工程，点击 **对比源码**。两侧固定生成同一个 STM32F103 三页 OLED 应用，LED 每秒翻转一次，不调用模型，也不烧录。

安装并配置 Keil ARMCC 5 后，点击 **对比并编译** 可查看每侧的编译结果、固件大小和 SHA-256。以下是两份本地工程的实测结果。

| 项目 | 改版前 | 改版后 |
| --- | --- | --- |
| OLED_SCL | PB8（U1.45） | PB6（U1.42） |
| OLED_SDA | PB9（U1.46） | PB7（U1.43） |
| 按键 / 板载 LED | PA0 / PC13 | PA0 / PC13 |
| 固件大小 | 2744 字节 | 2720 字节 |

本例共 6 行源码变化，涉及 `pin2code_board.h` 的引脚定义和 `main.c` 的 GPIO 初始化及注释。两份固件的 SHA-256 分别与对应的历史实板验证版本一致。该匹配只确认二进制内容，无法判断当前实物接线。导出的 JSON 报告包含本地路径，公开前请先检查。

### 可选的 ST-Link 操作（仅显示屏工程的原模板）

在根目录本地 `.env` 中设置 `PIN2CODE_OPENOCD` 为 xPack OpenOCD 0.12 可执行文件的绝对路径，保留配套脚本目录并重启服务。仅连接一块接线匹配的 STM32F103C8 开发板，关闭其他调试器。仅在可信本机使用，工作台没有本地用户身份认证。

1. “检测设备”通过 SWD 读取目标标识、容量和电压。设备 ID 和容量无法单独确认具体板型或外设接线。
2. 编译后选择“备份并检查”。工作台两次读取全部 64 KiB Flash，核对一致后在 `agent-runs/studio/device-*/before.bin` 保留原程序。若固件覆盖范围已一致，跳过写入。备份不含选项字节。
3. 有差异时核对 UID、备份位置与 BIN 哈希。确认会擦写涉及的 Flash 页并复位，页内其他数据可能丢失。两分钟后授权失效。写入前再次核对设备和原程序，写入后校验。失败时目标可能停机，请保留备份并先核查状态。

实板已验证检测、双读和相同固件跳过。PB6/PB7 改版通过本地脚本调用工作台的设备模块，完成备份、差异写入、校验和复位。此测试未操作网页确认弹窗。

可选的 DeepSeek AI 模式使用项目根目录 `.env` 中的 `DEEPSEEK_API_KEY`，修改配置后重启服务。每次提交均会将需求原文和固定功能说明发送给 DeepSeek 官方接口，可能计费。密钥、接线契约和编译日志不会作为提示词发送。请勿在需求中输入敏感信息。

## 当前进度

- 嘉立创 EDA 工程可导出网表、提取板级契约、检查连接、生成 STM32 HAL 模板并分析 ECO。G030 模板尚未完成整机验收。
- F103 OLED 命令行和网页工作台均支持指定教学原理图和实测接线契约。实板已确认秒数正常递增，按键版连续短按显示 1、2、3，长按后归零。断连恢复仅经过主机模拟。
- 工作台已支持分层闪灯和分层三页工程，保留显示屏工程的原模板及改版对比流程。
- 分层三页应用已整合按键、计时器、指示灯和 OLED（显示屏）驱动。也可使用下方脚本独立编译。两套接线均通过主机模拟和目标编译，实板验证仅覆盖 PB6/PB7 默认固件。
- DeepSeek 已跑通生成与编译调用。OpenAI、千问适配尚未实测。Agent 暂不支持任意应用生成、自动修复或烧录。

## 本地验证

使用 Node.js 22 或更高版本，在项目根目录执行。第一条运行测试，有 GCC 时会编译并运行显示故障、按键和计时器模拟。第二条使用本机 ARMCC 5 生成并编译固件。两条命令都不调用模型或访问开发板。

```powershell
node --test
node scripts/f103-build-check.js
```

构建脚本可依次指定输出目录和编译器目录。成功退出 0，失败退出 1。
诊断字段和接线见 [OLED 测试说明](firmware/f103-oled-smoke/README.md)。

### 分层闪灯示例（STM32F103C8T6）

这个独立示例使用教学板的 PC13 板载灯，初始熄灭，每 500 毫秒翻转一次。复位后使用内部 8 MHz 时钟。中断只递增毫秒计数，应用在主循环轮询。若首次更新在 1600 毫秒，已过三个周期，灯只翻转一次，下次仍在 2000 毫秒到期。错过偶数个周期时不补闪。

从 [app.c（应用）](firmware/f103-blink/app.c) 开始阅读。框架调用一次 `App_Init`（初始化），然后反复调用 `App_Update`（每轮更新）。应用只用逻辑编号 `LED_ONBOARD`（板载灯），无需访问寄存器或保存亮灭状态。

- [led.h（指示灯接口）](firmware/drivers/led.h) 提供 `LED_Set`（设置亮灭）和 `LED_Toggle`（翻转）。驱动按灯保存最后设置的逻辑状态，要求前台独占写入，不能据此判断实物是否发光。
- [板级配置检查](firmware/f103-blink/board-config.js) 默认读取 PB6/PB7 教学网表，与开发板和已记录的部署配置核对后生成引脚配置。板上使用 PC13、低电平点亮、2 MHz 开漏输出。[板级实现](firmware/f103-blink/board.c) 在启用输出前先释放引脚。示例不驱动显示屏或按键，不接受任意接线。
- [主循环](firmware/f103-blink/main.c) 每轮传入一次时间，出错时停止更新，可通过 `app_status`（应用状态）检查失败模块。中断不调用应用或驱动。

在项目根目录分别执行以下命令，均不连接开发板。

```powershell
node --test tests/f103-blink.test.js
node scripts/f103-blink-build.js
```

第一条检查两套教学网表及错误配置。装有 GCC（主机编译器）时还会模拟引脚寄存器、两种有效电平、重复轮询、逾期和时间回绕。第二条使用 ARMCC 5（目标编译器），可在命令末尾指定工具目录。脚本编译独立应用、板级代码及两个驱动，链接后核对镜像大小、栈指针、复位和系统节拍向量。输出位于 `firmware/f103-blink/build/`，不上传、不烧录。

### 分层三页应用（计时、计数、通信状态）

在项目根目录运行以下命令，均不访问开发板。第一条使用 GCC（主机编译器）模拟按键、计时、指示灯、两版总线和显示屏。第二条使用 ARMCC 5（目标编译器）生成两版独立固件，命令末尾可指定工具目录。

```powershell
node --test tests/key-queue.test.js tests/oled-layered.test.js
node scripts/f103-oled-layered-build.js
```

上电进入计时页。外接 PA0 对地常开按键，内部上拉，低电平按下。单击依次切换计时、计数、通信状态，再回到计时页。松开确认后等待 350 毫秒判定单击。切页保留计时进度、暂停状态、计数和选中的统计项。

| 当前页面 | 双击 | 长按约 2 秒，只触发一次 |
| --- | --- | --- |
| `SEC`（计时）或 `STOP`（暂停） | 暂停或继续，保留不足一秒的进度 | 清除整秒和余量，保持运行或暂停状态 |
| `KEY`（计数） | 加一 | 计数归零 |
| `ERR`（通信失败）或 `REC`（通信恢复） | 切换查看失败和恢复次数 | 同时清零两项显示值，驱动累计记录保留 |

**PB6/PB7 分层三页实板验证**　计时页的暂停、继续和长按清零均通过。切页后，运行中的秒表继续计时，暂停的秒表保留原值。计数页连续三组双击依次显示 1、2、3，长按可清零。暂停秒表时 PC13 仍闪烁。复位后从计时页重新计时，计数归零，通信页默认显示 `ERR`（通信失败次数）0。

通信页可切换两项统计，文字清晰无残影。两项原值均为 0，长按后仍为 0 且当前统计项不变。实板尚未验证非零通信统计清零、断线重连及计时精度。

PC13 板载灯初始熄灭，独立计时，每秒翻转一次。暂停秒表或切页均不影响灯。主循环停顿时灯保持原状态，恢复时按经过的完整周期数决定是否翻转。奇数次只翻转一次，偶数次不写引脚，下次翻转仍按原节拍执行。

[app.c（应用源码）](firmware/f103-oled-layered/app.c)按确认时刻处理手势，最后只在本轮当前时刻更新灯和提交画面。应用按逻辑编号绘制边框、标题、状态和十位数字，标签或数字变化时才提交。[显示屏公开接口](firmware/drivers/oled.h)只供主循环调用。

| 接口 | 作用 |
| --- | --- |
| `OLED_Clear`（清空）、`OLED_Border`（边框） | 修改编辑区，保留已提交的画面 |
| `OLED_Text`（文字）、`OLED_Number`（数字） | 从像素列 0～127、行号 0～7 指定的位置写入，每行高 8 像素。支持大写字母、数字、空格、点、冒号、减号。数字宽度 1～10，左补零。越界或宽度不足时返回错误 |
| `OLED_Submit`（提交画面） | 复制编辑区。发送期间连续提交时，当前帧发完后只处理最新提交 |
| `OLED_GetInfo`（读取状态） | 查看是否已开屏、有无待发画面、最近一次像素字节数、失败和恢复等计数 |

[驱动](firmware/drivers/oled.c)在主循环中由 `OLED_Service`（分步处理）推进。上电等候 100 毫秒后每次探测一个地址，要求仅有 0x3C 应答。每次最多发送 16 字节像素数据，另有定位命令。相同画面不重发，变化时每行只发送首尾变化列之间的区间。失败后等待 1、2、4 秒再重试，此后保持 4 秒。重连时重新发送 1024 字节再开屏。单次总线传输仍同步执行，未测实板最坏耗时。

[板级配置](firmware/f103-oled-layered/board-config.js)分别核对两份教学网表。[板级代码](firmware/f103-oled-layered/board.c)使用内部 8 MHz 时钟和开漏引脚，[软件 I²C（两线通信）](firmware/drivers/soft_i2c.c)负责应答、时钟超时和总线恢复。当前示例只使用一块 128×64 屏幕，沿用 SSD1306 兼容命令，未确认具体控制器。通信成功也无法判断屏幕是否可见。

两版产物位于 `firmware/f103-oled-layered/build/` 下对应的接线目录。2026-12-20 三页版 PB8/PB9 与 PB6/PB7 镜像分别为 5348 和 5344 字节。两版读写内存均为 4344 字节，含预留栈 1024 字节。单屏对象占 3160 字节，其中三份画面占 3072 字节。默认按键对象占 56 字节，两个计时器各占 12 字节。以上为链接报告数据，尚未测量实板运行时的栈峰值。

### 独立按键驱动（实验）

[key.c（手势驱动）](firmware/drivers/key.c)沿用三页模式的识别规则。启用节拍中断前，每个按键准备一个零初始化的 `static Key key;`。每个队列只用一对接口。

- 需要事件时刻时，每毫秒调用 `key_sample_at_ms`（按时刻采样）。前台通过 `key_pop_until`（按时间范围取出最早事件）获取手势和确认时刻。上次处理时间与本轮时间使用同一毫秒计数，间隔须小于 2 的 32 次方毫秒。读取本轮时刻后才确认的手势留给下一轮。
- 只需要事件类型时，可沿用 `key_sample_ms`（无时间采样）和 `key_pop`（取出最早事件）。空队列立即返回 `KEY_NONE`（无事件）。

分层示例中，[主循环](firmware/f103-oled-layered/main.c)按确认时刻依次调用应用，每个事件独立使用一轮计时，应用用 `Key_Poll(KEY_USER)`（领取用户按键事件）读取一次。处理完本轮已到达的事件后，按当前时刻再更新一次应用，最后推进一步刷屏。例如双击在 990 毫秒确认，前台在 1010 毫秒才处理，仍以 990 毫秒暂停。继续后再经过 10 毫秒即满一秒。

消抖 20 ms，松开确认后等待 350 ms 判定单击，期间确认第二次按下会暂停倒计时。长按约 2 秒只触发一次。默认可存 8 个事件，满时丢弃新事件，`key_dropped(&key)` 返回累计丢弃次数，达到 `UINT32_MAX` 后保持不变。调整容量时所有编译单元须统一定义 `KEY_CAPACITY`（1～128）。

安装 GCC 后可用 `node --test tests/key-queue.test.js` 单独模拟手势、队满和循环读写。未安装 GCC 时该测试跳过。

### 独立软件计时器（实验）

将 [timer.c](firmware/drivers/timer.c) 加入编译，头文件目录设为 `firmware/drivers`。应用只需 [timer.h](firmware/drivers/timer.h)。每个任务使用一个零初始化、跨轮保存的计时器，避免直接读写内部成员。

框架通过 [timer_runtime.h](firmware/drivers/timer_runtime.h) 在每轮开始时传入一次系统毫秒数，在轮末检查首个错误。仅限单线程前台配对调用，不可嵌套或在中断里操作计时器。下面的示例模拟两轮更新，演示如何按原有节拍控制指示灯。

```c
#include "timer_runtime.h"

int main(void) {
    Timer led = {0};
    TimerResult result;
    unsigned led_on = 0;

    Timer_BeginFrame(0);                    // 第一轮，启动 500 毫秒周期
    Timer_Init(&led, 500, TIMER_AUTO);
    if (Timer_EndFrame() != TIMER_OK) return 1;

    Timer_BeginFrame(1600);                 // 下一轮，已经过 3 个周期
    result = Timer_Poll(&led);
    if (Timer_EndFrame() != TIMER_OK) return 1;
    if (result.status == TIMER_OK && result.count % 2u) led_on ^= 1u;
    return led_on == 1u ? 0 : 1;           // 下次到期仍是 2000 毫秒
}
```

| 应用接口 | 行为 |
| --- | --- |
| `Timer_Init`（初始化） | 周期为非零的 32 位无符号毫秒数。`TIMER_AUTO`（自动）立即启动，`TIMER_MANUAL`（手动）等待启动。参数错误保留原配置。 |
| `Timer_Start`（启动） | 仅从停止状态启动。运行中重复启动返回 `TIMER_ALREADY_RUNNING`（已在运行）。 |
| `Timer_Stop`（停止） | 丢弃未领取的周期和余量，保留周期配置，允许重复停止。 |
| `Timer_Restart`（重新计时） | 初始化成功后可从任一状态清除进度，从本轮时刻重新运行。 |
| `Timer_Pause`（暂停）与 `Timer_Resume`（恢复） | 暂停冻结全部未领取进度。恢复接续原进度，排除暂停时间。两者重复调用均报错。 |
| `Timer_Poll`（轮询） | 返回 `status`（状态）和 `count`（完整周期数）。暂停后仍可领取此前到期的周期一次。停止或未到期时成功返回零次，出错时返回错误状态和零次。 |

每次先检查状态。未初始化、无有效轮次或非法状态下的操作会报错，计时器保持原样。无符号减法能跨越毫秒计数回绕，但未领取的有效运行时间（含此前余量）必须小于 2³² 毫秒，约 49.7 天。应用需定期轮询。

安装 GCC（主机编译器）后执行 `node --test tests/timer.test.js`，可单独运行[状态转换、跨回绕暂停和长期计数测试](tests/timer-driver.c)。缺少编译器时该测试会跳过。

## F103 OLED 生成目标

### 从嘉立创 EDA 教学原理图生成三页应用

下列示例使用从 PIN2CODE-F103-OLED 工程导出后精简的网表，保留所有已接引脚和必要属性。安装 ARMCC 5 后按本机位置修改编译器目录。要读取实际工程，将最后一个参数替换为本地 .eprj3 路径，需安装嘉立创 EDA 专业版。两种输入都在本地完成检查和编译，不烧录。

```powershell
node scripts/f103-build-check.js agent-runs/f103-eda "D:/Keil_v5/ARM/ARMCC/bin" "LED每隔1秒翻转一次，OLED多功能页面切换" fixtures/board-contract/f103-oled-netlist.json
```

仅测试网表及改线阻断可运行 `node --test tests/f103-schematic.test.js`。2026-12-13 从本地工程重新导出，读取 3 个元件、6 条网络、12 个已连接引脚，编译得到 2744 字节 BIN，SHA-256 与下文实板三页版一致。生成目录保留原始板级契约和生成报告。

| 原理图 | 固件约束 |
| --- | --- |
| U1 STM32F103C8T6 | PB8 接 OLED_SCL，PB9 接 OLED_SDA，PA0 接 KEY_N，PC13 接 LED_PC13 |
| J1 1X4P | 1 至 4 脚依次接 GND、3V3、OLED_SCL、OLED_SDA，属性 Module 为 OLED_MODULE，I2C Address 为 0x3C |
| SW1 Key_TH_6x6x4.5 | 用符号的 1、3 脚代表实物常开按键两端，接 KEY_N 和 GND，Active Level 为 low |

这是开发板固件接口示意图，省略板内电源、时钟和 LED 电路，不能直接制板。LED_PC13 因只画出 MCU 端会提示 SINGLE_PIN_NET。生成器逐一核对固定型号、位号、连线及上述属性，通过后沿用实测时钟和显示协议。

### OLED 改版复现

在原版工程副本中，将 U1 的 OLED_SCL 从 45 脚 PB8 移至 42 脚 PB6，OLED_SDA 从 46 脚 PB9 移至 43 脚 PB7，保留其他连接。保存后刷新工作台，选择副本并点击“生成并编译”。生成器按网表选择整组引脚，混接、反接或使用其他引脚会停止生成。原有工程和用户代码不会被改写。

| 输入 | SCL / SDA | 初始化位置 | 三页应用，LED 每秒翻转 |
| --- | --- | --- | --- |
| PIN2CODE-F103-OLED | PB8 / PB9 | GPIOB_CRH 低 8 位 | 2744 字节，已实板验证 |
| PIN2CODE-F103-OLED-PB67 | PB6 / PB7 | GPIOB_CRL 高 8 位 | 2720 字节，烧录、SWD 读回和目视检查通过 |

改版实板目视确认 SEC 秒数递增，单击松开可依次切换到 KEY、ERR。此次未重复验证双击、长按或断线恢复。

2026-12-13 改版实测使用三页应用，烧录前两次完整读取 64 KiB Flash，内容一致。复位后 GPIOB_CRL 为 `0x66484444`，扫描到一个应答地址 `0x3C`。间隔约 2.1 秒读取诊断区，帧计数和显示值均从 15 增至 17，错误、失败及重试计数均为 0。工作台默认实测契约仍为 PB8/PB9，使用改版时请选择带 `-PB67` 后缀的工程。

无本地 EDA 工程时可用精简网表复现。运行后核对生成目录中 `pin2code_generation.json` 的 `configuration.oledPins`、`pin2code_board.h` 的引脚掩码及 `main.c` 的 GPIO 初始化。

```powershell
node scripts/f103-build-check.js agent-runs/f103-eda "D:/Keil_v5/ARM/ARMCC/bin" "LED每隔1秒翻转一次，OLED多功能页面切换" fixtures/board-contract/f103-oled-pb67-netlist.json
```

2026-12-13 修正了 PB6/PB7 启动和故障恢复时的总线空闲检测。旧版（哈希开头 `353e15ca`）误读 PB8/PB9，可能导致黑屏，请重新生成。两版均为 2720 字节，不能按文件大小区分。本机 ARMCC 5 从改版工程与精简网表生成的修复版 BIN 均为 SHA-256 `35ed902d6cd96524d59df47c8531adefd8e2d11625a432778fcaf701eb0374ec`。

使用 `node --test tests/oled-recovery.test.js` 在主机上分别模拟两种接线的总线异常、重试和恢复。编译和模拟无需改线。实板仍接 PB8/PB9 时请使用原版固件。要验证改版，断开全部供电后将 SCL 改接 PB6、SDA 改接 PB7，保持电源、地线及按键原接法。重新上电后检查工作台的目标接线、固件哈希及备份，再确认烧录。启动后检查 SEC 秒数递增，单击切换至 KEY，再单击切换至 ERR。

### 用自然语言生成并编译

在项目根目录配置本地 `.env` 中的 `DEEPSEEK_API_KEY`，并安装 Keil ARMCC 5。下面的命令会调用一次模型接口，按服务商规则计费。它会在本机生成和编译工程，不连接开发板。

```powershell
node --env-file=.env src/cli.js agent profiles/boards/f103-oled-observed.json --target f103-oled --ai-build --provider deepseek --model deepseek-flash --base-url https://api.deepseek.com --output-dir agent-runs/ai-build --task "我想拿一个按键在秒表、计数和通信状态之间来回切换，板载灯亮一秒再灭一秒，帮我编译一下。"
```

此例的预期配置是 `multi-page` 和 `ledToggleMs=1000`。亮一秒、灭一秒对应两秒完整周期。可在运行目录的 `run.json` 中对照 `task`、`plan` 和 `verification`。本例已用 DeepSeek 和 ARMCC 5 验证，生成的 2744 字节 BIN 与实板验收的三页版逐字节一致。

`--ai-build` 只向模型发送固定功能说明和任务原文，请勿在任务中包含敏感数据。接线契约和编译输出保留在本机。模型只能选择帧计数、运行秒数、按键计数、三页切换中的一种，以及 50 至 60000 毫秒的 LED 翻转间隔。不可与 `--app` 同用。

模型报告需求不支持或有歧义、配置越界、板级约束不满足时停止生成。编译前会比对配置与生成报告。模型仍可能误解需求，编译成功只证明所选配置通过构建，烧录前请核对需求和配置。要完全离线生成，请使用下方的 `generate --app`。

### 用中文配置应用

在项目根目录运行下面的命令，可离线生成并编译应用。输出目录必须尚不存在。

```powershell
node src/cli.js generate profiles/boards/f103-oled-observed.json --target f103-oled --app "LED每隔1秒翻转一次，OLED显示运行时间" --output-dir artifacts/f103-timed
& .\artifacts\f103-timed\build.ps1
```

- `--app` 使用本地规则解析，可单独指定其中一项。未指定 LED 时每 500 毫秒翻转，未指定显示内容时保留帧计数。不传此参数继续使用原测试模式。
- 支持“让 LED 每隔一秒闪烁”“LED每250毫秒翻转一次”“OLED显示运行时间”。闪烁间隔指两次状态翻转之间的时间，范围 50 至 60000 毫秒。无法完整解析或重复指定同一项时停止生成。
- Agent 也接受相同的 `--app`，用 `--task` 指定生成或编译任务。应用参数可在生成报告的 application 字段核对。
- 实板预期为 PC13 每秒切换一次，完整亮灭周期两秒。OLED 显示 PIN2CODE、SEC 和十位运行秒数。计时从 SysTick 启动算起，复位后清零，精度取决于内部振荡器。

OLED 在初始化和重连时发送完整画面，运行时只发送有变化的数字区域。个位变化传输 5 字节像素数据，十位进位传输 11 字节，数字不变时跳过刷新。实板地址为 0x3C，采样期间成功发送的秒数从 52 连续递增到 64，无通信错误。启动时全屏绘制需要时间，首次显示可能落后于计时。

### 三页切换

使用下节相同的 PA0 对地常开按键和 PB8/PB9 OLED 接线。启动时进入计时页，单击按计时、计数、状态的顺序循环。松开约 350 毫秒后才翻页，双击请在这段时间内快速按下第二次。

| 页面 | 双击 | 长按 2 秒 |
| --- | --- | --- |
| SEC / STOP | 暂停或继续计时 | 秒数归零，保留暂停状态 |
| KEY | 加一 | 计数归零 |
| ERR / REC | 切换 OLED 通信失败次数和恢复次数 | 两项显示值归零，保留底层诊断记录 |

切换页面时计时器保持原有运行或暂停状态，计数也会保留。复位后重新开始。正常通信时 ERR 和 REC 都可以为 0。

实板已验证 SEC 暂停、单击翻页、KEY 双击加一和长按清零，以及 ERR 到 REC 的切换。

```powershell
node src/cli.js generate profiles/boards/f103-oled-observed.json --target f103-oled --app "LED每隔1秒翻转一次，OLED多功能页面切换" --output-dir artifacts/f103-pages
& .\artifacts\f103-pages\build.ps1
```

### 按键计数

断电后将常开按键接在 PA0（A0）与 GND 之间，OLED 保持 SCL 接 PB8、SDA 接 PB9。生成器检查接线契约中的 `deployment.button`，仅在选择按键模式时启用 PA0 内部上拉。

```powershell
node src/cli.js generate profiles/boards/f103-oled-observed.json --target f103-oled --app "LED每隔1秒翻转一次，OLED显示按键计数" --output-dir artifacts/f103-button
& .\artifacts\f103-button\build.ps1
```

单页模式显示 PIN2CODE、KEY 和十位计数。每毫秒采样一次，按下和松开均要求稳定 20 毫秒。短按松开后加一，持续按住 2 秒清零，松开不再加一。复位或断电会清空计数。需要同时使用计时和计数时，请选择三页切换模式。

验证时连续短按三次应看到 1、2、3，再长按两秒应回到 0。调试时可在链接映射文件中查找 `button_count`、`button_down` 和 `button_resets`，分别观察计数、消抖后的按下状态和长按清零次数。

### 默认测试模式

新增 `--target f103-oled`：从显式接线契约生成完整 ARMCC 5 工程。
当前支持已实测的 F103C8T6、PB8/PB9 软件 I²C、0x3C、SSD1306 指令兼容的
128×64 显示配置和 PC13 开漏心跳。它不是通用 F103 HAL 适配，也不生成任意应用。

```powershell
node src/cli.js generate profiles/boards/f103-oled-observed.json --target f103-oled --output-dir artifacts/f103-generated
& .\artifacts\f103-generated\build.ps1
```

输出目录必须尚不存在。工程包含主程序、启动文件、内存布局、构建脚本、板级头文件、
输入契约副本和生成报告；报告记录输入及模板哈希。编译需要可用的 Keil ARMCC 5，
路径可通过 `build.ps1 -CompilerBin` 指定。生成与构建命令均不自动烧录。

Agent 命令同样支持 `--target f103-oled`，由操作者指定，模型不能自行更改目标或接线。
`profiles/boards/f103-oled-observed.json` 是人工整理的模块接线记录，依据用户确认与
实板日志；不是嘉立创导出网表，也不是 MCU 封装引脚图。地址来源为实测 ACK，
显示协议来源为兼容性实测，不代表控制器型号鉴定。改接线需重新验证并扩展目标支持。

## Agent 编译工具

Agent 已增加 `compile_firmware`，先调用 `generate_firmware`，再编译本次运行最新生成的
`f103-oled` 工程。目标和编译器目录由操作者设置，工具只接受空参数，不接受模型给出的
文件路径或命令。默认编译器为 `D:\Keil_v5\ARM\ARMCC\bin`，可用
`--compiler-bin <目录>` 指定 ARMCC 5。其他生成目标暂不支持编译。

构建使用固定工具和参数直接启动进程，不执行生成目录的 PowerShell 脚本。
每次创建全新构建目录，检查生成时源文件哈希、工具退出状态、非空产物、BIN 容量及
启动向量，再记录产物 SHA256。失败会保存退出码和编译器输出，不会沿用旧产物报成功。

编译记录保存在 compile-report.json 和 run.json。复查同一份契约保留编译状态，契约变化、复查失败或重新生成会使当前结果失效。编译答复依据工具记录生成。默认工具循环保留模型原文在 turns，`--ai-build` 记录校验后的 plan。若结束时没有有效的编译成功记录，曾尝试编译的会话返回非零退出码。

运行 `node scripts/deepseek-f103-build-check.js` 会向 DeepSeek 官方接口发送接线契约、任务和工具结果，包括本地路径、日志和产物元数据。脚本使用本机 ARMCC 5，并校验 BIN 哈希和启动向量。

## Agent 最小闭环

模型根据自然语言任务调用 `inspect_board`、`generate_firmware` 、`compile_firmware` 和 `analyze_eco`。
启动时先提取板级事实，避免模型在没有工程证据时回答。输出只写入本次运行的新目录。
模型不能自行指定文件路径、执行 Shell、修改时钟或猜测 I²C 时序。

应用生成范围限于现有模板和上面列出的中文指令。
ECO 工具目前输出影响分析，不自动修改旧固件。运行状态 `answered` 仅表示模型已回答，
不代表需求全部实现；编译、烧录、实板验证状态独立记录，只有编译可由当前工具验证。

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

## 模型运行记录摘要

2026-12-12 在 F103 自然语言编译示例上，DeepSeek 官方接口请求和返回的模型标识均为 `deepseek-flash`，接口未提供更细的固定版本号。使用上文完整命令和同一任务，实测返回 `multi-page`、1000 ms，API 报告总用量 532 tokens，ARMCC 5 生成 2744 字节 BIN，SHA-256 为 `60a3cc3c41b1010b4df789498edda71717b869c6e1e82a47b47f54696e3d225e`。可在本地 `run.json` 核对 `plan.model`、`plan.usage` 和 `compilation.artifacts`。模型别名可能更新，用量和跨工具链的二进制哈希可能变化。

## 设计原则

- 第一版对 EDA 工程只读，不改写用户设计。
- 所有引脚和网络结论必须来自工程证据。
- 缺少证据时停止并向用户报告，不猜测连接。
- 生成结果必须可检查、可复现、可追溯。
