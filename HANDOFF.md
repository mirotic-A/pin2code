# HANDOFF · PIN2CODE 交接说明

> 面向接手的 AI agent 或人。读完这一份即可开工，不必先通读 2231 行的 `DEV_LOG.md`。
> 最后更新：2026-12-10。对应提交 `7869dbb` + 一批**尚未提交**的工作区改动。

---

## 0. 三十秒版本

PIN2CODE 是一个把嘉立创 EDA（`.eprj3`）工程当事实来源、自动生成 STM32 固件的 Agent，
参赛 `#嘉立创EDA AI生态热身赛`。**软件链路已经跑通**（56 项测试全绿，DeepSeek 真实 API
三案例验收通过），**卡在实板**：STM32F103C8T6 的 LED 心跳已验收通过，
但 OLED 的 I²C 总线起不来，两次改接线都没解决，原因尚未定位。

接手后的第一优先级不是写新功能，而是：**（1）把未提交的东西提交掉；（2）把 OLED 这个
硬阻塞查清楚，或者明确判定为硬件故障换模块。**

---

## 1. 开工前必做：确认基线

```powershell
cd D:\GPTData\pin2code
node --test
```

预期输出（2026-12-10 实测）：

```
# tests 56
# pass 56
# fail 0
# duration_ms 1386.3836
```

环境：Node **v22.22.0**（要求 ≥22），npm 10.9.4。**仓库无 `package-lock.json`、无
`node_modules`——本项目零运行时依赖，不需要 `npm install`。**

如果测试不是 56 全绿，先停下来查环境，不要在此基础上改代码。

---

## 2. ⚠️ 两个必须先知道的坑

### 坑 1：磁盘上有两份 pin2code，只有一份是活的

| 路径 | 状态 |
|---|---|
| **`D:\GPTData\pin2code`** | ✅ **活跃副本。所有工作在这里做。** 有 remote，24 个提交 |
| `D:\deepseekData\pin2code` | ❌ 旧副本，20 个文件，最后提交停在 2026-12-06。**不要在这里改任何东西** |

### 坑 2：工作区有一批未提交的改动，`DEV_LOG.md` 的 D30–D36 只在本地

`git status` 当前显示：

```
modified:   .gitignore      (+1 行，忽略 firmware/**/build/)
modified:   DEV_LOG.md      (+78 行 = D30~D36 全部记录)
modified:   README.md       (+26 行 = 实板验证进展)
Untracked:  firmware/       (f103-smoke/ 和 f103-oled-smoke/，各 5 个文件)
```

**HEAD 里的 `DEV_LOG.md` 只写到 D29。** 也就是说：如果只 clone 远程仓库，接手者会
完全看不到 2026-12-09 之后的所有实板工作（烧录、备份、OLED 排查）。

> **接手第一件事：`git add -A && git commit`，然后 `git push`。**
> 提交信息建议：`feat: add F103 board bring-up firmware and OLED diagnostics`
> 提交前先确认 `firmware/**/build/` 下的编译产物被 `.gitignore` 挡住（已被挡住）。
> **注意 `f103-backup-20261209-first-flash/original-flash-64k.bin` 不在仓库里**
> （在 `D:\GPTData\2026-12-08\n-h\outputs\`），那是原板 Flash 的唯一备份，
> 不要删除、不要覆盖。

---

## 3. 项目是什么 / 已经做完了什么

### 核心链路

```text
.eprj3 工程 → 嘉立创 EDA CLI → 真实网表 → Board Contract → 固件生成 → 规则检查/编译/测试
```

### CLI 四个子命令（`src/cli.js`，608 行）

```powershell
node src/cli.js inspect  <项目目录|网表|.eprj3>   # 输出 Board Contract JSON
node src/cli.js generate <contract|网表> --target stm32-hal --output-dir <dir>
node src/cli.js eco      <旧> <新> --generated-root <dir> --summary
node src/cli.js agent    <输入> --provider deepseek --model <id> --task "<文本>" --output-dir <dir>
```

### 已完成（有测试或真实运行证据）

- **从真实 `.eprj3` 读板级事实**：通过 JLCEDA CLI 导 `JLCEDA` JSON 网表 + `Protel2` 文本网表。
- **Board Contract 构建**（`src/board-contract.js` 248 行）：位号、器件、封装、引脚、网络、诊断。
- **语义推断**（`src/board-semantics.js` 487 行）：识别 MCU / 传感器 / 显示屏 / LED / 按键；
  推断 I²C 的 SCL/SDA/端点/地址；推断 GPIO 有效电平与电源轨。原则是**有证据才生成约束，
  缺失就保持 `null` 并告警，绝不猜**。
- **代码生成器**：STM32 HAL 板级头/初始化（`stm32-hal.js` 647 行）、BME280 驱动
  （`bme280.js` 319 行）、SSD1306 128×64 驱动（`ssd1306.js` 304 行）、
  两页应用主循环（`application.js` 260 行）。
- **ECO 改版影响分析**（`eco.js` 576 行）：对比新旧 contract，定位受影响文件和**具体行号**。
- **有效电平冲突规则**：对两脚 LED 和 `SW_Push` 按键核对声明电平与接线，
  冲突则产生 error 诊断并**阻断生成**。
- **Agent 工具循环**（`src/agent/`）：`inspect_board` / `generate_firmware` / `analyze_eco`
  三个工具，**三者都只接受空对象参数**（路径与时序由 CLI 固定，模型不能指定文件路径、
  不能执行 Shell）。启动时强制先 `inspect_board` 建立证据。`maxSteps` 1–30，默认 8。
  `verification: {compiled, flashed, hardwareTested}` 三者当前**全为 false**。
- **多厂商 provider**（`src/agent/provider.js`）：DeepSeek / OpenAI / 千问。
  强制 HTTPS、无凭据查询串、日志脱敏。
- **DeepSeek 真实 API 验收**：`deepseek-flash` 通过生成、缺 MCU、ECO + 有效电平冲突四案例。
  **OpenAI / 千问从未实测**。
- **公开仓库 + 24 个连续提交**：`https://github.com/mirotic-A/pin2code`

### 没做完的（原 DEV_LOG D29 的原始清单，仍然有效）

1. 目标 MCU 完整工程编译（生成的是片段，没有完整可编译工程）
2. 自动修复（ECO 只输出分析，不改代码）
3. 烧录工具化（现在是手工 OpenOCD + Keil）
4. 实板端到端验收（OLED 未通，Agent + 应用模板从未上过板）
5. OpenAI / 千问 provider 实测
6. 四个案例未在同一最终版本上整组重测

---

## 4. 断点：OLED 卡在哪（最重要的一节）

### 硬件环境

- 板子：Type-C **STM32F103C8T6** 核心板（Cortex-M3 r1p1，64KB Flash）
- 调试器：ST-Link / SWD，xPack **OpenOCD 0.12.0-7**
  - DPIDR `0x1BA01477`，DBGMCU_IDCODE `0x00006410`，Flash 容量寄存器读回 `0x0040`
  - 探针报目标电压约 **3.27V**
- 编译器：本机 Keil **ARMCC 5.06u5** + MicroLIB（`D:\Keil_v5\ARM\ARMCC\bin`）
- OLED：SSD1306 128×64，用户确认实际接线 **SCL→PB8、SDA→PB9**

### 已完成的实板里程碑

| 阶段 | 结果 | 证据 |
|---|---|---|
| SWD 只读连接 | ✅ | `outputs/stm32f103-probe-2026-12-09.log` |
| 原板 64KB Flash 备份 | ✅ | `original-flash-64k.bin`，SHA256 `2c881e59deea271728b93085677e32704def88481af206718d6be4baa88a9c17` |
| `firmware/f103-smoke` | ✅ **首次烧录成功**，板载 LED 持续闪烁，用户确认 | BIN 548 字节，SHA256 `cf2f995b80692593fc1bafc3d4bff0d88485dba7e96ca67ba2b8ce691c52b75a` |
| `firmware/f103-oled-smoke` | ❌ **两次都没过** | 能编译烧录，BIN SHA256 `03b1bd500a798f267ae2c04a46b2f7f506cc897d53ac4fc8e0dfcd6311c61c28` |

### OLED 诊断固件的机制（`firmware/f103-oled-smoke/main.c`）

软件 I²C，开漏 2MHz，GPIOB CRH 配为输出开漏。扫描 7 位地址 `0x08–0x77`，
只有**唯一**应答且地址是 `0x3C`/`0x3D` 时才尝试 SSD1306 初始化。

诊断结构 `oled_diag` 在 `0x20000000`，12 个连续 `uint32_t`：
`magic, stage, error, count, address, frames, idle, heartbeat, ack[4]`

- `stage`：1=初始化 2=扫描结束或中断 3=显示初始化+首帧已发
- `error`：0=无错 1=总线非空闲 2=SCL 拉高超时 3=发送 NACK 4=设备数量/地址不符

### 三次测量的原始数据（这是排查的关键材料）

| 轮次 | 接线 | stage | error | count | frames | idle | 判读 |
|---|---|---|---|---|---|---|---|
| D34 | PB6/PB7 | 2 | **2** | 0 | 0 | 3 | SCL 拉高超时，扫描中断 |
| D35 | PB8/PB9 | 2 | **1** | 0 | 0 | 1 | 总线非空闲，一开始就放弃 |
| D36 | PB8/PB9（用户重接） | 2 | **1** | 0 | 0 | 0 ⚠ | 同上，仍非空闲 |

> ⚠ **`idle` 字段在 error 路径上不可信**。D34 明明报 `error=2`（SCL 拉高超时）
> 却给出 `idle=3`（两线都高）；D36 报 SCL 高、SDA 低，却给出 `idle=0`（两线都低）。
> 两次都自相矛盾 → 发生 error 后程序提前退出，`idle` 停在旧值。
> **排查时一律以 `IDR` 现场读回为准，不要信 `idle`。** 这个 bug 本身也该在后续版本修掉
> （在每次 error 退出前更新 `idle`）。

D36 寄存器快照：`GPIOB CRH=0x44444466`、`IDR=0xFD32`、`ODR=0x310`。
解码后：PB8/PB9 的控制位都是 `6` = **输出开漏 2MHz**，且 ODR 的 bit8/bit9 都是 1
（软件已把两线释放为高），但 `IDR` 显示 **PB8 读高、PB9（SDA）读低**。

### 结论与含义

**软件把 SDA 释放了，线还是低。说明是板外的东西在拉低 SDA。**
`frames=0`、`count=0` 意味着从未确认过任何设备地址——所以
**不能据此判定 OLED 损坏，也不能据此判定 OLED 存在**。

### 已排除 / 未排除

- 已排除：软件没释放总线（ODR 证明已释放）；MCU 死机（heartbeat 从 5 增到 15）；供电整体异常（探针 3.2686V）
- 未排除：接线错误、杜邦线断/接触不良、**OLED 模块 VCC 实际未上电**、模块故障、共地不良、上拉电阻缺失

### 下一步该怎么查（按性价比排序）

1. **断电，把 OLED 整个拔掉，只留 ST-Link，复位重跑。**
   然后直接读 `IDR`（不要看 `idle`）：
   - 若 PB8/PB9 两位**都读高** → MCU 侧和到板边的线没问题，**故障在模块或模块那段线**。
   - 若仍有一位读低 → MCU 引脚或板子本身有问题，问题不在 OLED。
   > 这一步能把"模块故障"和"MCU 侧故障"一刀切开，先做这个，成本最低。
   > 注意本工程软件 I²C 依赖**内部上拉**，读数可能偏弱；若拔掉模块后读高但很脆，
   > 说明还缺外部上拉电阻（4.7kΩ 到 3V3），这本身也可能是 OLED 不通的原因之一。
2. **万用表测 OLED 模块 VCC-GND 的实际电压**（要测**模块引脚上**的电压，不是核心板 3.3V 引脚）。
   模块没上电时，I²C 引脚会通过 ESD 二极管把总线钳在低电平——这个现象和当前数据**完全吻合**，
   是头号嫌疑。
3. **测 SDA 对 GND 的电阻**：若远小于几百欧，说明有短路。
4. 换一组杜邦线、换一个 OLED 模块交叉验证。
5. 若模块确认正常，再怀疑 PB9 引脚本身（可换到别的引脚，改 `main.c` 的引脚掩码重测）。

> **DEV_LOG 里记着一条时间约束：12 月 20 日前若 I²C 仍未通，优先采购替代模块，
> 不要自己反复焊接。** 现在是 12-10，还剩 10 天，别在硬件上无限耗。

---

## 5. 建议的接手任务清单

### P0（不做会阻塞别人）

- [ ] **提交并推送当前工作区**（`DEV_LOG.md` D30–D36、`README.md`、`firmware/`、`.gitignore`）
- [ ] 按上一节第 1、2 步排查 OLED，把结果写进 `DEV_LOG.md` 新增 D37

### P1（技术债，风险低、收益明确）

- [ ] **F103 HAL 生成器适配**。当前 `generateStm32HalBoardHeader` / `generateStm32HalBoardInit` /
  `generateStm32HalI2cInit`（`src/generators/stm32-hal.js:299` / `:414` / `:556`）只校验
  `/^STM32/i`（同文件 `:111`），**没有 G030/F103 的专用分支**，生成的代码是按
  STM32G030 的 `TIMINGR` 体系写的，F103 用的是老式 `CCR/TRISE`。
  这是"生成器能出代码但上不了 F103 板"的根本原因。建议：加 device profile
  `profiles/devices/stm32f103c8t6.json`（目前 `profiles/devices/` 下只有 `stm32g030f6p6.json`），
  把 I²C 时序参数抽象成 profile 字段而不是硬编码 `TIMINGR`。
- [ ] **用 DSH 跑一遍四案例整组重测**，把 OpenAI / 千问也补上实测
- [ ] 排查 2026-12-08 的三案例实测与新增极性规则是否在同一版本上（README 自己承认"尚未整组重测"）

### P2（能力扩展）

- [ ] 目标工程完整编译（现在是代码片段，无链接脚本/启动文件/Makefile）
- [ ] ECO 自动改代码（当前只分析）
- [ ] 烧录工具化（把 OpenOCD 那套手工流程包成命令）

---

## 6. 硬约束：不要做的事

这些是项目自己立下的规矩，破坏了就失去参赛的"真实性"说服力：

1. **对 EDA 工程只读**，绝不改写用户的 `.eprj3` 或原理图。
2. **所有引脚/网络结论必须有工程证据**，缺证据就停下来报告，**不猜**。
   I²C 地址只读工程属性，不用芯片默认地址兜底。
3. **I²C `TIMINGR` 只能由用户 `--i2c-timing` 显式提供**，不提供时生成代码主动编译报错
   （`pin2code_i2c.c` 里的 `#error`）。这是故意的，别"顺手修好"。
4. **模型不能指定文件路径、不能执行 Shell、不能改时钟或猜时序**——
   `agent/tools.js` 里三个工具只收空对象，这是安全边界。
5. **不要把 API key 写进命令行参数或提交到 Git**。用环境变量或 `.env`（`.env` 已在 `.gitignore`）。
6. **不要为了让测试变绿而删诊断或把 error 计数清零**——README 明确禁止这种绕过。
7. `verification` 的 `compiled/flashed/hardwareTested` **必须如实填**，
   当前全是 `false`，没上板就不能改 true。
8. 提交信息保持现有的 conventional commits 风格（`feat:` / `docs:` / `test:`），
   一个提交一件事。Git 身份用项目级的 `PIN2CODE <pin2code@users.noreply.github.com>`。

---

## 7. 环境变量与验收命令

| 变量 | 说明 |
|---|---|
| `DEEPSEEK_API_KEY` | 必填于 `--provider deepseek` |
| `DEEPSEEK_BASE_URL` | 默认 `https://api.deepseek.com` |
| `DEEPSEEK_MODEL` | 模板里是 `deepseek-flash` |
| `OPENAI_API_KEY` / `OPENAI_BASE_URL` | `--provider openai` |
| `DASHSCOPE_API_KEY` / `QWEN_BASE_URL` | `--provider qwen`，base 必须显式 |

```powershell
npm run deepseek:check       # 只查本地配置，不联网
npm run deepseek:smoke       # 真实调用，产生 API 用量
npm run deepseek:acceptance  # 四案例全跑，输出 agent-runs/acceptance-*/summary.json
```

`.env` 不会自动加载，专用 npm script 会帮你加载；手动跑 CLI 时用 `node --env-file=.env`。

### ⚠️ 本地跑 DSH 的一个坑（已实测）

如果直接在这个仓库目录里跑 `dsh --profile headless "..."`，会报：

```
Error: dsh: D:\GPTData\pin2code\.env sets "DEEPSEEK_BASE_URL", which only the
launching environment may set (it decides how this process starts, where its
code and instructions load from, or how it reaches the network)
```

原因：DSH 拒绝从**项目级 `.env`** 读取 `*_BASE_URL` 这类启动期变量（防止仓库携带网络配置）。
而本项目的 `.env` 恰好写了 `DEEPSEEK_BASE_URL=https://api.deepseek.com`。

**实测结论：只有一种解法有效——把那一行从项目 `.env` 里删掉。**

| 尝试 | 结果 |
|---|---|
| 只删 `.env` 里的 `DEEPSEEK_BASE_URL` 行 | ✅ **成功**，`dsh headless` 正常返回 |
| 先 `export DEEPSEEK_BASE_URL=...` | ❌ 仍然报错（它检查的是文件本身） |
| 把变量写进 `D:\deepseek\dsh\.env` | ❌ 仍然报错（同上） |

所以：**删掉那一行**。它本来就是 DeepSeek provider 的默认值，纯冗余，删了不影响
`pin2code` 自己的任何功能。同理，如果你日后配了 `DEEPSEEK_MODEL` 之外的其他 `*_BASE_URL`，
也要从 `.env` 里挪走。

> `.env` 已被 `.gitignore` 忽略，不会进版本库，这个坑只影响本机把 DSH 开在此目录的情况。
> **`codex exec` 不受影响，已实测正常。**

### 两个 CLI 的非交互入口（已实测可用，2026-12-10）

| 工具 | 版本 | 非交互命令 |
|---|---|---|
| Codex | `codex-cli 0.174.0-alpha.17` | `codex exec "任务"`（还有 `exec resume` / `exec fork` / `exec review`） |
| DSH | `0.2.2-rc.5` | `dsh --profile headless "任务"`（加 `--json` 出结构化事件，`--session-id` 续会话） |

`codex exec` 常用参数：`--sandbox read-only`（只读）、`--cd <dir>`、`-c model="..."`。
两者都支持从 stdin 读任务（`... - ` 或直接管道）。

---

## 8. 关键文件地图

| 路径 | 行数 | 作用 |
|---|---|---|
| `src/cli.js` | 608 | 四个子命令入口 |
| `src/generators/stm32-hal.js` | 647 | **最大也最需要改**：HAL 生成，含 F103 适配缺口 |
| `src/eco.js` | 576 | 改版影响分析，定位到行号 |
| `src/board-semantics.js` | 487 | 元件角色与总线推断 |
| `src/eda-client.js` | 339 | 调嘉立创 EDA CLI 导网表 |
| `src/board-contract.js` | 248 | Board Contract 构建 |
| `src/agent/runner.js` | 103 | 工具循环主体 |
| `src/agent/tools.js` | 78 | 三个工具的 schema（只收空对象） |
| `src/board-validation.js` | 14 | 生成前置校验 |
| `tests/` | 1596 | 14 个测试文件，56 个用例 |
| `firmware/f103-smoke/` | — | ✅ 已验收的心跳固件（ARMCC 5） |
| `firmware/f103-oled-smoke/` | — | ❌ 未通过的 OLED 诊断固件 |
| `DEV_LOG.md` | 2231 | 完整开发日志，D01–D36，按天记 |

编译固件：`& .\firmware\f103-oled-smoke\build.ps1`（PowerShell，需要 Keil ARMCC 5）

实板日志都在 `D:\GPTData\2026-12-08\n-h\outputs\`：
`f103-smoke/`、`f103-oled-smoke/`、`f103-backup-20261209-first-flash/`、`stm32f103-probe-2026-12-09.log`

---

## 9. 怎么把活派出去（可直接复制的命令）

两个 CLI 都已实测能非交互跑（版本见第 7 节）。**建议先让它们只读分析，不要一上手就给写权限。**

### 方式 A：Codex（只读，先出方案）

```powershell
cd D:\GPTData\pin2code
codex exec --sandbox read-only "读取 HANDOFF.md 和第 4 节。先运行 node --test 确认 56 项通过。
然后只输出方案，不要改任何文件：
1) 针对 OLED 的 error=1 现象，给出按优先级排列的排查步骤，每步写明要执行的具体命令和判读标准；
2) 评估 F103 HAL 生成器适配需要改哪些文件、大致行数、有无破坏现有 56 项测试的风险。"
```

Codex 的会话可以续：`codex exec resume --last "接着上面的方案开始执行"`。

### 方式 B：DSH（headless，一条任务跑完就退）

```powershell
cd D:\GPTData\pin2code
# 前提：已按第 7 节「本地跑 DSH 的一个坑」把 .env 里的 DEEPSEEK_BASE_URL 删掉
dsh --profile headless --permission-mode read-only "读取 HANDOFF.md 和第 4 节，只输出 OLED 排查方案和 F103 适配评估，不要改文件"
```

要结构化结果加 `--json`；要继续同一会话加 `--session-id <id>`。

### 方式 C：两边并行，各做一件事（推荐）

在 Orca 里开两个 worktree，或者在两个终端里同时跑：

| 会话 | 任务 | 权限 |
|---|---|---|
| Codex | **硬件排查**：OLED I²C，产出可执行的排查步骤和判读标准 | read-only → 之后人工执行 |
| DSH | **软件**：F103 HAL 生成器适配的方案与影响面评估 | read-only |

这样做的好处是两个方向互不阻塞，且都能独立验证。

### 第一条指令（把这段直接贴给任一 agent）

> 读取 `D:\GPTData\pin2code\HANDOFF.md`，特别是第 2 节（两个坑）、第 4 节（OLED 断点）和第 6 节（硬约束）。
> 先运行 `node --test` 确认 56 项通过。然后：
> （1）把工作区的未提交改动按语义分成 2 个提交并 push；
> （2）给出 OLED I²C 阻塞的排查方案，重点是"拔掉模块后 IDR 两位是否都读高"和"模块 VCC 引脚实测电压"，
> 每步写明具体命令和判读标准；
> （3）评估 F103 HAL 生成器适配的改动范围，先给方案不要直接改代码。
> 严格遵守第 6 节的 8 条约束，尤其是不要为了让测试变绿而删诊断。
