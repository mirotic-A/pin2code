# pin2code 开发日志

> 项目：板级约束驱动的嵌入式代码生成助手（嘉立创 AI 硬件工具生态赛 · AI Agent 赛道 #7）
> 规则：**只追加，不删改**。每次开发在这里新增一节，格式固定。
> 最后更新：2026-12-06

---

## 目录

| # | 日期 | 标题 | 状态 |
|---|---|---|---|
| D01 | 2026-12-06 | 项目立项与开发环境打通 | 🟡 进行中 |

---

## D01 · 2026-12-06 · 项目立项与开发环境打通

### 一、目标

把嘉立创EDA 专业版 + CLI 跑通，能对 `.eprj3` 工程做真实读写，为后续“从工程读硬件约束 → 生成嵌入式代码”打底。

### 二、环境事实（已确认，可直接引用）

| 项 | 值 |
|---|---|
| EDA 安装路径 | `D:\EDA\lceda-pro\lceda-pro.exe` |
| EDA 版本 | **JLCEDA Pro 4.1.126.e878aa07** |
| 运行模式 | `HALF_OFFLINE`（半离线，赛事推荐） |
| 内置扩展 | 仅 `eext-common`（通用扩展，全是渲染相关菜单） |
| 工程格式 | `.eprj3` = **文件夹**，与编辑器**双向同步** |
| 坐标单位 | **0.01 inch**（1 单位 = 10 mil = 0.254 mm） |
| Y 轴 | eprj3 本地文件 **Y 向上**（需写 `TYAxisDirection:"up"`）；编辑器内部 Y 向下 |
| 数据行格式 | `{"type":...,"ticket":...,"id":...}\|\|{...}`，行尾 `\|`+LF |

### 三、踩过的坑（血的教训，务必别重犯）

| # | 现象 | 真正原因 | 正确做法 |
|---|---|---|---|
| 1 | `lceda-pro --help` 没输出 | PowerShell 抓不到该程序的 stdout | **必须** `\| Out-String` 或 `Start-Process -RedirectStandardOutput` |
| 2 | 中文全是 `鏂囨。鏍?` | PowerShell 控制台按 GBK 解码 UTF-8 输出 | 用 `\| Out-String \| Set-Content -Encoding UTF8 文件` 存盘再读 |
| 3 | `EPERM / EISDIR` 写日志失败 | 早期在沙盒里直接跑 exe 污染了 `Documents\LCEDA-Pro\logs` 权限 | 只在**普通 PowerShell** 里跑 exe，不在沙盒跑 |
| 4 | `<sessionId>` 报“`<` 是为将来使用保留的运算符” | 尖括号是占位符，不能照抄 | 命令里**永远填真实值**，不给尖括号 |
| 5 | `"路径" functions ...` 报“意外的标记” | PowerShell 里引号路径前必须有 `&` | `& "路径" 参数` |
| 6 | `createDocument` 查不到 | **我猜的 API 名，实际不存在** | **先 `doc api --search` 查，绝不猜** |
| 7 | `invoke` 返回 `ok:true` 但操作没成功 | `ok:true` 只表示**代码跑完了**，不代表业务成功 | JS 里自己判断结果，失败就 `throw` |

### 四、已确认的 API（来自本机 4.1.126 实测）

```
DMT_Project        → openProject / createProject / getProjectInfo / getCurrentProjectInfo
                     getAllProjectsUuid / copyProject / deleteProject / moveProject
DMT_Schematic      → createSchematic / createSchematicPage
SCH_Document       → save
PCB_Document       → save
SYS_FileSystem     → getProjectsPaths / saveFile / saveFileToFileSystem
SYS_FileManager    → getProjectFile / getProjectFileByProjectUuid / importProjectByProjectFile
```

### 五、格式层硬约束（生成原理图时必须遵守）

1. **`COMPONENT` 与 `ATTR` 同生命周期**——新增元件必须同时写出它的 ATTR，删除也必须成组删。只删 COMPONENT 会留下悬空引用。
2. **`WIRE`/`BUS` 与其成员 `LINE`、`ATTR` 同理**，必须成组。
3. **`PART` 行只存在于 SYMBOL 文档**，SCH 文档里没有任何 PART 行。要看元件型号，得顺着 `COMPONENT` 的 `key:"Symbol"` 属性去符号文档里找。
4. **id 不一定是 16 位十六进制**——`CANVAS`/`NG_SETTING`/`META` 是固定单例名，还有 `ie0`/`ie1` 短串、`["NET",网络名]` 键式 id。**不要拿 16 位 hex 硬校验存量数据**。
5. **`TSchPin` 的 `rotation` 文件值 = 模型值 +180**。

### 六、CLI 执行逻辑（一句话版）

`lceda-pro.exe` 是**客户端本身**，每次执行都是「探测后台服务 → 有则发命令 → 自己退出」。
所有实际功能都走 `invoke`，把一段 **async JS 函数体** 送进编辑器沙盒，代码里直接用 `eda.*`，参数从 `__CLI__.args` 取，`return` 的东西包成 `{"ok":true,"value":...}` 回传。

### 七、当前进度

| 阶段 | 状态 | 备注 |
|---|---|---|
| EDA + CLI 可用 | ✅ | open/close/session/doc/functions 全通 |
| API 清单 | ✅ | 已确认关键类与方法 |
| `.eprj3` 格式理解 | 🟡 | 知道单位/Y轴/PART 跨文档，细节待补 |
| 新建工程验证 | ⬜ | 待验证 `DMT_Project.createProject` |
| 放元件验证 | ⬜ | API 待查 |
| 读约束卡 | ⬜ | — |
| 生成驱动代码 | ⬜ | — |

### 八、下一步

1. 查 `doc api --surface` 拿完整类列表，确定“放元件”的 API
2. 写第 0 号测试：建工程 → 放元件 → 保存 → 验证磁盘文件
3. 把立项书写成 README 定稿

### 九、决策记录

- **D-01**：选题定为 AI Agent 赛道 **#7 嵌入式开发 AI 助手**（用户 2026-12-06 决定，理由是「想通过比赛积累经验」）。
- **D-02**：日常操作使用 `open --path` 打开已有工程，**不每次新建**；新建只在测试用例隔离时用。
- **D-03**：大段 JS 一律用 `--code-file` 传，避免 Windows 命令行 32KB 限制报 `ENAMETOOLONG`。
- **D-04**：所有 CLI 输出统一存 `D:\deepseekData\eda_cli_logs\*.txt`（UTF-8），不靠终端回显，避免乱码和漏抓。

---

## D02 · 2026-12-06 · 技术底座核对与产品范围收敛

### 一、本阶段目标

确认 PIN2CODE 是否能通过嘉立创 EDA CLI 稳定取得“MCU、元件、引脚、网络”四类工程事实，并把产品范围收敛为可参赛、可验证的最小闭环。

### 二、比赛规则核对

来源：`https://oshwhub.com/activities/ai-hardware-tool-ecosystem`

| 项 | 结论 |
|---|---|
| 赛道 | AI Agent 赛道 |
| 报名与作品提交截止 | **2027-02-12** |
| AI Agent 要求 | 必须接入模型，可用云端 API、Agent 宿主或本地模型 |
| 仓库要求 | 赛事期间新建公开 GitHub 仓库，保留从立项开始的真实、连续开发记录 |
| 复现要求 | 至少 3 个可运行测试案例，README 写安装、运行命令和预期结果 |
| 演示要求 | 提供真实操作视频，展示输入、过程和可核验结果，并展示条件变化或异常处理 |
| 必填话题 | `#嘉立创EDA AI生态热身赛` |
| 模型兼容性 | 同一作品和同一组用例实测不同厂商可获兼容性加分，同厂商只计一次 |

### 三、本次确认的技术事实

1. 官方文档明确要求：所有命令、选项和 API 签名必须从本机版本的 `--help` / `doc` 动态查询，不能凭记忆猜测。
2. `lceda-pro.exe` 同时承担 GUI、CLI、本地桥接服务和 MCP Server；实际功能通过 `invoke` 在编辑器会话内执行 JS。
3. `.eprj3` 是文件夹工程，底层为增量日志文档；每条数据以 `外层一致性元数据 || 内层业务数据 |` 形式存储。
4. 原理图数据中的 `COMPONENT`、`ATTR`、`WIRE`、`LINE` 具有成组生命周期，直接改原始日志容易破坏引用完整性。
5. `SCH_Netlist.getNetlist` 已标记弃用，推荐改用 `SCH_ManufactureData.getNetlistFile`。
6. 默认 `JLCEDA` 网表返回 JSON，连接关系位于 `components[].pins`，没有顶层 `nets` 字段；`Protel2` 是另一套按网络分组的文本格式，不能混用解析器。
7. 读取网表和 `SCH_PrimitiveComponent` 前，必须先打开目标文档，并等待文档就绪。

### 四、产品范围决定

产品正式定位：

> **PIN2CODE：板级约束驱动的嵌入式固件 Agent。**

核心承诺：让原理图成为固件的事实来源，而不是让模型凭空猜引脚和外设配置。

第一版只做以下闭环：

```text
.eprj3 工程
  -> EDA CLI 读取真实工程
  -> Board Contract（板级结构化事实）
  -> Agent 生成/修改固件
  -> 规则检查 + 编译 + 测试
  -> 可追溯证据报告
```

### 五、范围裁剪

- 暂不投入时间研究“放置元件”、绘制原理图或修改 EDA 源数据。
- 第一版对 EDA 工程保持只读，避免写坏用户设计。
- 第一版聚焦读取 MCU、外设、引脚、网络、电源和有效电平等项目，再生成固件。
- 先支持一个 MCU 系列和一种固件框架，验证闭环后再扩展。

### 六、预期测试案例

| 编号 | 场景 | 验收目标 |
|---|---|---|
| T01 | 完整传感器样板 | 正确提取板级事实，生成代码并编译通过 |
| T02 | 引脚冲突或网络缺失 | 准确定位问题，拒绝臆造连接 |
| T03 | 原理图改版 | 识别受影响文件，完成增量修复并重新验证 |

### 七、当前状态

| 事项 | 状态 | 证据/备注 |
|---|---|---|
| 比赛规则核对 | ✅ | 官方活动页 |
| 产品定位 | ✅ | 板级约束驱动的固件 Agent |
| EDA 读取路径 | 🟡 | 已确定优先使用网表/画布 API，待真实工程实测 |
| Board Contract 模型 | ⬜ | 下一步建立 |
| CLI 快照命令 | ⬜ | 下一步实现 |
| 代码生成与验证 | ⬜ | 等待读取底座通过 |

### 八、下一步

1. 新建或选定一个最简单的真实 `.eprj3` 测试工程。
2. 通过 CLI 打开工程和原理图页，等待文档就绪。
3. 分别导出 `JLCEDA` 与 `Protel2` 网表并保留原始样本。
4. 根据真实输出确定 Board Contract 最小字段，禁止先猜格式。
5. 为网表快照建立固定 fixture 和单元测试。

### 九、新增决策

- **D-05**：产品定位正式定为“板级约束驱动的嵌入式固件 Agent”，区别于通用代码聊天助手。
- **D-06**：第一版不修改 EDA 工程，只读取工程并生成/验证固件。
- **D-07**：优先使用官方画布/网表 API，不把直接解析 `.eprj3` 原始日志作为主路径。
- **D-08**：`DEV_LOG.md` 作为唯一开发日志；后续进度、命令、证据、失败和决策统一追加在此文件。

---

## D03 · 2026-12-06 · 真实网表到 Board Contract 纵切验证

### 一、本阶段目标

从真实 `.eprj3` 测试工程取得元件、引脚和网络，构成第一版 Board Contract，并用自动化测试锁定实际格式。

### 二、实际执行结果

| 检查项 | 结果 | 证据 |
|---|---|---|
| CLI 版本 | ✅ `JLCEDA Pro 4.1.126.e878aa07` | `D:\deepseekData\eda_cli_logs\cli_help_20261206.txt` |
| 运行模式 | ✅ `HALF_OFFLINE` | `mode_query_20261206.txt` |
| 隐藏会话 | ✅ 已打开 | `open_headless_20261206.txt` |
| 隔离工程 | ✅ `PIN2CODE Fixture Probe A` | `init_fixture_project_20261206.txt` |
| 原理图图页 | ✅ `Schematic1 / P1` | 同上 |
| 元件与引脚 | ✅ 2 个电阻、4 个引脚 | `build_minimal_fixture_20261206.txt` |
| 网络导出 | ✅ 2 个网络，每种网表均正确 | 同上 |
| Board Contract 测试 | ✅ 4/4 通过 | `node --test` |

真实测试工程路径：

```text
C:\Users\32954\Documents\LCEDA-Pro\projects\PIN2CODE Fixture Probe A
```

测试工程中的连接关系：

| 网络 | 连接引脚 |
|---|---|
| `PIN2CODE_NET_A` | `R1-1`, `R2-1` |
| `PIN2CODE_NET_B` | `R1-2`, `R2-2` |

### 三、已确认的真实数据路径

1. `DMT_Project.createProject` 可以返回工程 UUID，但新工程初始状态为 `notLoaded`，此时直接 `waitForReady` 会失败。
2. 正确流程是先对返回的工程 UUID 调用 `DMT_Project.openProject`，再调用 `DMT_Project.waitForReady(projectUuid, timeoutMs)`。
3. 新工程创建后还需要显式创建原理图；`DMT_Schematic.createSchematic()` 会自动生成 `P1` 图页。
4. 读取网表前必须 `openDocument(page.uuid)`，再等待 `waitForDocumentReady(tabId, timeoutMs)`。
5. `SCH_ManufactureData.getNetlistFile(name, "JLCEDA")` 返回 `File`，可通过 `await file.text()` 直接取得 JSON。
6. `Protel2` 网表可用于独立交叉核对网络分组。

### 四、真实 JLCEDA 网表结构

已确认核心结构：

```text
root
  version
  projectId
  components
    <Unique ID>
      props
        Unique ID
        Designator
        DeviceName
        Value
        FootprintName
        Symbol
      pinInfoMap
        <引脚号>
          name
          number
          net
          pinClass
```

`components` 的连接关系位于每个元件的 `pinInfoMap`，不是顶层 `nets` 数组。

### 五、第一版 Board Contract

实现文件：

```text
src/board-contract.js
```

输出包含：

- `source`：网表格式、版本、工程 ID；
- `components`：元件身份、型号、值、封装、符号及引脚；
- `nets`：按网络分组的全部连接引脚；
- `diagnostics`：缺位号、重复位号、单引脚网络等问题；
- `stats`：元件、引脚、已连接引脚、网络和诊断计数。

固定真实样本：

```text
fixtures/board-contract/minimal-netlist.json
```

### 六、自动化测试

测试文件：

```text
tests/board-contract.test.js
```

执行命令：

```powershell
node --test
```

结果：

```text
tests 4
pass 4
fail 0
```

覆盖场景：

1. 从真实双电阻网表构建元件、引脚和网络；
2. 非法 JSON 返回稳定错误码 `INVALID_JSON`；
3. 重复位号产生可定位错误；
4. 单引脚网络产生警告。

### 七、环境问题记录

1. 当前 PowerShell 执行策略禁止直接运行 `npm.ps1`，但 `npm.cmd` 和 `node` 可用。
2. 通过当前 PowerShell 调用 CLI 的 `--args`，JSON 参数被错误解析为 `INVALID_ARGS`。
3. 诊断阶段改为把固定参数写入 `--code-file`，已成功完成创建和导出。正式 CLI 封装必须解决参数编码问题并增加集成测试。
4. 第一次创建命令留下了一个空壳工程 `PIN2CODE Basic Fixture`。该工程未用于后续验证，暂不删除，等待明确清理决定。

### 八、当前状态

| 事项 | 状态 |
|---|---|
| 真实工程读取 | ✅ |
| 元件/引脚/网络导出 | ✅ |
| Board Contract 模型 | ✅ 第一版 |
| 真实网表 fixture | ✅ |
| 自动化单测 | ✅ 4/4 |
| `inspect` 产品命令 | ⬜ |
| 代码生成 | ⬜ |
| AI Agent 工具循环 | ⬜ |

### 九、下一步

1. 增加 `pin2code inspect` 产品命令，输入网表文件并输出 Board Contract JSON。
2. 为 CLI 参数编码和错误信封建立集成测试。
3. 建立一个含 MCU、I²C 传感器和按键的真实测试工程。
4. 根据第二份真实工程补齐外设推断和证据字段。

### 十、新增决策

- **D-09**：`JLCEDA` JSON 网表作为 Board Contract 的主数据源，`Protel2` 仅作交叉验证。
- **D-10**：真实网表原始样本必须进入 fixture；没有 fixture 的解析规则不得进入产品路径。
- **D-11**：EDA 读取脚本固定输出到 `D:\deepseekData\eda_cli_logs\`，项目 fixture 只保存脱敏后的稳定样本。

### 十一、收尾记录

- 本次创建的隐藏 EDA 会话 `53cc0557-3788-46ed-91d6-fc4eb43d92e4` 已使用 `session close --destroy true` 正常关闭，未遗留后台窗口。
- 当前机器未安装或未把 Git 加入 `PATH`，因此尚未初始化本地仓库；安装 Git 后再建立比赛要求的连续提交记录。
- 推进工作暂时只记录在本文件，不提前创建远程 GitHub 仓库。

### 十二、项目与文件位置约定

- **D-12**：今后尽量把所有工程建在 D 盘，优先集中到 `D:\deepseekData\`；`D:\GPTData` 仅在比赛交付物、临时分析或当前协作工作区需要时使用。

---

## D04 · 2026-12-06 · `pin2code inspect` 端到端命令

### 一、本阶段目标

把 D03 的解析能力包装成第一个真实产品命令。用户应能直接传入 `.eprj3`
工程或离线网表文件，获得可审阅的 Board Contract。

### 二、已完成实现

| 能力 | 状态 | 实现位置 |
|---|---|---|
| CLI 入口与帮助 | ✅ | `src/cli.js` |
| 离线网表解析 | ✅ | `pin2code inspect <netlist-file>` |
| 真实工程读取 | ✅ | `pin2code inspect <project-dir>` |
| 自动启动隐藏 EDA 会话 | ✅ | `src/eda-client.js` |
| 自动定位 `.eprj3` 标记文件 | ✅ | `src/eda-client.js` |
| 等待工程与图页就绪 | ✅ | `src/eda-client.js` |
| 自动关闭并销毁会话 | ✅ | `finally` 清理路径 |
| JSON 文件输出 | ✅ | `--output <file>` |
| Board Contract 上下文 | ✅ | 工程路径、原理图名、图页名 |

### 三、命令示例

直接读取真实工程：

```powershell
node src/cli.js inspect `
  "C:/Users/32954/Documents/LCEDA-Pro/projects/PIN2CODE Fixture Probe A" `
  --schematic Schematic1 `
  --page P1 `
  --output artifacts/board-contract/fixture-a.json
```

读取离线网表：

```powershell
node src/cli.js inspect fixtures/board-contract/minimal-netlist.json
```

### 四、端到端验收结果

实际输出：

```text
Board Contract written to D:\deepseekData\pin2code\artifacts\board-contract\fixture-a.json
2 components, 2 nets, 0 errors
```

Board Contract 成功记录：

| 项 | 值 |
|---|---|
| 元件 | `R1`, `R2` |
| 器件 | `Res_0603` |
| 引脚 | 4 个 |
| 已连接引脚 | 4 个 |
| 网络 | `PIN2CODE_NET_A`, `PIN2CODE_NET_B` |
| 错误 | 0 |
| 警告 | 0 |
| 原理图 / 图页 | `Schematic1 / P1` |

产物：

```text
artifacts/board-contract/fixture-a.json
```

执行后查询会话状态，没有运行中的隐藏会话；已关闭的历史条目正常保留。

### 五、端到端过程中发现并修复的问题

1. **目录不能直接传给 `open --path`**
   - 实际 CLI 要求传工程内的 `<工程名>.eprj3` 标记文件。
   - 产品层现在允许用户传工程目录，并自动寻找唯一 `.eprj3` 文件。

2. **`open --path` 返回会话后工程尚未激活**
   - 立即读取 `getCurrentProjectInfo()` 会得到空值。
   - 读取脚本现在轮询当前工程，随后调用 `waitForReady(projectUuid, timeoutMs)`。

3. **隐藏会话必须回收**
   - `captureNetlistFromProject` 在 `finally` 中执行
     `session close --destroy true`，异常时同样清理。

### 六、自动化测试

```powershell
node --test
```

结果：

```text
tests 9
pass 9
fail 0
```

新增覆盖：

- CLI 从离线网表输出 Board Contract；
- CLI 将紧凑 JSON 写入指定文件；
- 缺少输入时返回稳定 `INVALID_ARGS`；
- 自动生成 EDA 提取脚本；
- 从工程目录定位唯一 `.eprj3` 标记文件。

### 七、当前状态

| 事项 | 状态 |
|---|---|
| `inspect` 产品命令 | ✅ |
| 真实 `.eprj3` 端到端读取 | ✅ |
| Board Contract 文件输出 | ✅ |
| 自动化测试 | ✅ 9/9 |
| MCU / I²C 外设识别 | ⬜ 下一步 |
| 固件代码生成 | ⬜ |
| AI Agent 工具循环 | ⬜ |

### 八、下一步

1. 创建含 MCU、I²C 传感器、按键、LED 和电源网络的第二块真实测试板。
2. 扩展 Board Contract，识别 I²C、UART、电源、复位、按键和 LED 等外设角色。
3. 为每个推断增加证据字段，区分“工程明确声明”与“规则推断”。
4. 输出人类可读的 `inspect` 摘要。
5. 完成后再进入固件代码生成。

### 九、新增决策

- **D-13**：`inspect` 同时支持 `.eprj3` 与离线 JLCEDA 网表，真实工程是主路径，离线网表用于稳定测试。
- **D-14**：CLI 对外允许传工程目录；`.eprj3` 标记文件解析封装在 EDA 适配层，不暴露给用户。
- **D-15**：每次自动启动 EDA 会话都必须在 `finally` 中销毁，禁止遗留后台窗口。
- **D-16**：Board Contract 中的每个外设推断后续都必须携带证据来源；没有证据时只能作为低置信度建议。

---

## D05 · 2026-12-06 · 正式报名立项完成

### 一、里程碑

用户已于 **2026-12-06** 完成嘉立创 AI 硬件工具生态热身赛报名立项，参赛赛道为 **AI Agent 赛道**。

### 二、立项后的项目边界

项目名称：**PIN2CODE**

核心定位：板级约束驱动的嵌入式固件 Agent。

首个开发阶段聚焦：

1. 从真实 `.eprj3` 工程读取板级事实；
2. 生成带证据来源的 Board Contract；
3. 根据开发目标生成和修改嵌入式代码；
4. 通过规则检查、编译和测试完成闭环；
5. 支持原理图改版后的增量修复。

### 三、状态变化

| 事项 | 立项前 | 当前 |
|---|---|---|
| 比赛报名 | ⬜ | ✅ 已完成 |
| 赛道 | 计划 AI Agent | ✅ AI Agent |
| 项目方向 | 探索中 | ✅ 已冻结 |
| 技术底座 | 验证中 | ✅ 真实工程读取跑通 |
| 公开开发仓库 | ⬜ | 下一步优先完成 |

### 四、下一步优先级

1. 安装并配置 Git，将项目建立为公开 GitHub 仓库。
2. 把当前开发记录和源码分成清晰的初始提交，保持真实性。
3. 建立含 MCU、I²C 传感器、按键和 LED 的第二块真实测试板。
4. 扩展 Board Contract 的外设角色和证据字段。
5. 开始第一版固件代码生成闭环。

### 五、决策

- **D-17**：2026-12-06 正式立项完成，后续以 AI Agent 赛道要求组织交付。
- **D-18**：立项后优先补齐公开仓库和连续提交记录，不再把报名事务与开发混在一起。

---

## D06 · 2026-12-06 · 本地 Git 开发历史建立

### 一、工具情况

系统 PATH 中没有 Git，也没有 GitHub CLI，但已找到 DeepSeek Harness 自带的可用 Git：

```text
D:\deepseek\dsh\dsh-ops\bash-ipc\bd399a72a2bc84f5e73aa477\bin\git.exe
```

版本：

```text
git version 2.56.0.windows.2
```

无需额外下载安装即可维护本地提交。

### 二、仓库初始化

- 分支：`main`
- Git 身份：项目级中性身份 `PIN2CODE`
- 提交邮箱：`pin2code@users.noreply.github.com`
- 远程仓库：尚未创建
- 当前工作区：干净

### 三、初始提交历史

| 提交 | 内容 |
|---|---|
| `62cdcbb` | `docs: establish PIN2CODE project charter` |
| `aa7318b` | `feat: build board contract from JLCEDA netlist` |
| `ae920f1` | `feat: add real project inspect command` |
| `5b08330` | `test: preserve EDA fixture discovery workflow` |

提交内容按文档、解析器、产品命令和 EDA 验证脚本拆分，能够体现真实开发过程。

### 四、当前阻塞

尚未获得公开 GitHub 仓库 URL 和账号授权，因此不能创建远程仓库或推送。

下一步需要：

1. 在本人 GitHub 账号创建公开空仓库；
2. 将仓库 URL 提供给项目；
3. 如希望提交归属个人账号，在首次推送前提供 GitHub 用户名或 noreply 邮箱。

### 五、新增决策

- **D-19**：优先使用机器上已有的 Git，不额外下载安装重复工具。
- **D-20**：本地提交按功能拆分，禁止把全部成品压在单个提交中。
- **D-21**：Git 作者身份在远程推送前可调整为用户本人的 GitHub 身份。

---

## D07 · 2026-12-06 · GitHub 远程仓库与作者身份绑定

### 一、远程仓库

用户已创建公开 GitHub 仓库：

```text
https://github.com/mirotic-A/pin2code.git
```

Git 作者身份已设置为：

```text
Name:  mirotic-A
Email: 251731622+mirotic-A@users.noreply.github.com
```

### 二、正式工作目录调整

由于 `D:\deepseekData` 在当前 Codex 环境中只有读取权限，Git 无法修改仓库元数据。
完整工程和 `.git` 已复制到同样是 D 盘的可写目录：

```text
D:\GPTData\pin2code
```

原目录 `D:\deepseekData\pin2code` 暂时保留作为备份，不再作为正式开发目录。

### 三、提交作者重写

现有 5 个提交已全部改为用户提供的 GitHub 作者身份，并保留原提交内容和时间：

| 新提交 | 内容 |
|---|---|
| `c57fcc0` | `docs: establish PIN2CODE project charter` |
| `2e0b363` | `feat: build board contract from JLCEDA netlist` |
| `881ce5d` | `feat: add real project inspect command` |
| `04676e6` | `test: preserve EDA fixture discovery workflow` |
| `d12281a` | `docs: record local repository bootstrap` |

远程 `origin` 已配置：

```text
fetch: https://github.com/mirotic-A/pin2code.git
push:  https://github.com/mirotic-A/pin2code.git
```

### 四、当前阻塞

Codex 环境禁止外部网络连接，无法执行 GitHub 连通性检查和 `git push`。
推送必须在普通 PowerShell 中由用户发起，并完成 GitHub 浏览器登录或双重验证。

### 五、用户本地推送命令

```powershell
$git = "D:\deepseek\dsh\dsh-ops\bash-ipc\bd399a72a2bc84f5e73aa477\bin\git.exe"
Set-Location "D:\GPTData\pin2code"
& $git status
& $git push -u origin main
```

首次推送可能自动打开浏览器，要求登录 GitHub。该登录必须由账号本人完成。

### 六、推送后要核验的内容

1. 仓库首页显示默认分支 `main`。
2. 提交列表中有上述 5 个提交。
3. 提交作者显示为 `mirotic-A`。
4. `README.md`、`DEV_LOG.md`、`src`、`tests` 和 fixtures 均可访问。
5. 仓库仍为 Public。

### 七、新增决策

- **D-22**：正式开发目录改为 `D:\GPTData\pin2code`，原 `D:\deepseekData\pin2code` 仅作备份。
- **D-23**：GitHub 提交身份使用用户提供的 noreply 邮箱，不暴露真实邮箱。
- **D-24**：远程推送由用户完成时，必须保留现有提交历史，不得使用网页上传覆盖为单个首次提交。

---

## D08 · 2026-12-06 · HTTPS 凭据失败与 SSH 切换

### 一、失败现象

使用 HTTPS 地址首次推送时，Git 尝试启动内置 Credential Helper Selector：

```text
fatal error - CreateFileMapping ... Win32 error 5
failed to execute prompt script (exit code 66)
fatal: could not read Username for 'https://github.com'
```

根因是 DeepSeek Harness 自带 Git 的 `sh.exe` / `bash.exe` 在当前 Windows 用户会话中
无法创建共享内存，导致凭据助手无法启动，与 GitHub 仓库无关。

### 二、解决方式

改用 Windows 自带 OpenSSH：

```text
C:\Windows\System32\OpenSSH\ssh.exe
```

远程地址已切换为：

```text
git@github.com:mirotic-A/pin2code.git
```

本地 Git 已配置：

```powershell
git config core.sshCommand "C:/Windows/System32/OpenSSH/ssh.exe"
```

这样不再依赖 HTTPS 凭据助手、Git 密码或访问令牌。

### 三、用户当前需要完成

1. 生成或选择一个 SSH 密钥；
2. 将公钥添加到 GitHub；
3. 验证 `ssh -T git@github.com`；
4. 执行 `git push -u origin main`。

### 四、新增决策

- **D-25**：本项目远程访问优先使用 SSH，不使用已损坏的内置 HTTPS 凭据助手。
- **D-26**：Git 的网络传输固定调用 Windows OpenSSH，避免调用 DeepSeek Harness 中异常的 `sh.exe` / `bash.exe`。

---

## D09 · 2026-12-06 · SSH 22 端口被代理拦截

### 一、失败现象

测试 GitHub SSH 和 Git 推送时均返回：

```text
Connection closed by 198.18.0.33 port 22
fatal: Could not read from remote repository.
```

`198.18.0.33` 是当前代理软件使用的虚拟出口地址，表示请求尚未到达 GitHub；
问题来自网络环境关闭或拦截了 SSH 默认的 22 端口。

### 二、解决方式

GitHub 官方提供 `ssh.github.com:443` 作为 SSH 备用入口。正式仓库地址已改为：

```text
ssh://git@ssh.github.com:443/mirotic-A/pin2code.git
```

Windows OpenSSH 配置保持不变：

```text
C:/Windows/System32/OpenSSH/ssh.exe
```

### 三、当前验证命令

```powershell
ssh -T -p 443 git@ssh.github.com
```

通过后执行：

```powershell
& $git push -u origin main
```

### 四、新增决策

- **D-27**：当前网络环境下 GitHub SSH 固定使用 `ssh.github.com:443`，不使用被拦截的 22 端口。

---

## D10 · 2026-12-06 · 首次公开仓库推送成功

### 一、结果

GitHub SSH over 443 验证成功：

```text
Hi mirotic-A! You've successfully authenticated, but GitHub does not provide shell access.
```

首次推送成功：

```text
Enumerating objects: 50, done.
Writing objects: 100% (50/50), 29.12 KiB
To ssh://ssh.github.com:443/mirotic-A/pin2code.git
 * [new branch]      main -> main
branch 'main' set up to track 'origin/main'.
```

公开仓库：

```text
https://github.com/mirotic-A/pin2code
```

### 二、当前基线

| 项 | 状态 |
|---|---|
| 公开 GitHub 仓库 | ✅ |
| 默认分支 | ✅ `main` |
| 远程跟踪 | ✅ `origin/main` |
| 提交作者 | ✅ `mirotic-A` |
| 首次推送 | ✅ 50 objects / 29.12 KiB |
| 工作区 | ✅ 干净 |
| 自动化测试 | ✅ 9/9 |

### 三、下次同步

本轮 README 和开发日志更新还需要再推送一次：

```powershell
$git = "D:\deepseek\dsh\dsh-ops\bash-ipc\bd399a72a2bc84f5e73aa477\bin\git.exe"
Set-Location "D:\GPTData\pin2code"
& $git push
```

### 四、新增决策

- **D-28**：每个功能里程碑完成后都提交并推送，不允许积压多个功能后一次性提交。
- **D-29**：正式仓库固定使用 `ssh.github.com:443`，并保持 `main` 跟踪 `origin/main`。

---

## D11 · 2026-12-06 · 外设语义与证据化 Board Contract

### 一、本阶段目标

把 Board Contract 从“元件、引脚、网络清单”升级为可用于生成固件的板级语义约束。

### 二、已实现能力

| 能力 | 状态 |
|---|---|
| MCU / 传感器 / 显示屏 / LED / 按键 / 电阻角色识别 | ✅ |
| I²C SCL/SDA 配对 | ✅ |
| I²C MCU 侧引脚定位 | ✅ |
| I²C 端点与显式地址提取 | ✅ |
| 按键 / LED GPIO 信号定位 | ✅ |
| 有效电平提取 | ✅ 仅使用工程属性 |
| 3V3 / GND / VCC / VDD / VBUS 电源轨识别 | ✅ |
| 角色、总线和信号证据 | ✅ |
| 缺失信息告警 | ✅ |

### 三、证据原则

1. 器件角色只根据 `DeviceName` 与器件类型规则推断。
2. I²C 地址只采用工程属性 `I2C Address` / `Address`，不使用芯片默认地址。
3. 按键与 LED 的有效电平只采用 `Active Level` / `Polarity` / `Active State`。
4. 缺少有效电平时输出 `UNKNOWN_ACTIVE_LEVEL`，保持 `activeLevel: null`。
5. I²C 引脚不完整、没有 MCU 引脚等情况必须产生诊断。
6. 所有总线、GPIO 和角色都携带结构化 `evidence`。

### 四、验证样本

新增语义验证样本：

```text
fixtures/board-contract/mcu-sensor-netlist.json
```

样本包含：

- `STM32G030F6P6`
- `BME280`
- `SSD1306 OLED`
- `LED_0603`
- `SW_Push`
- `Res_0603`

该样本目前是人工整理的可控语义 fixture，遵循 JLCEDA 网表结构；下一阶段需要用第二块真实 EDA 工程替换或交叉验证，不能把它宣传为真实板卡导入结果。

### 五、实际 Board Contract 输出

生成命令：

```powershell
node src/cli.js inspect `
  fixtures/board-contract/mcu-sensor-netlist.json `
  --output artifacts/board-contract/mcu-sensor-contract.json
```

输出：

```text
Board Contract written to artifacts\board-contract\mcu-sensor-contract.json
6 components, 6 nets, 0 errors
```

识别结果：

| 约束 | 值 |
|---|---|
| I²C 总线 | `I2C1_SCL / I2C1_SDA` |
| MCU 引脚 | `PB6 / PB7` |
| BME280 | `U2`, `0x76` |
| OLED | `U3`, `0x3C` |
| 按键 | `SW1`, `PA0`, 低有效 |
| LED | `D1`, `PA1`, 高有效 |
| 电源轨 | `3V3`, `GND` |

### 六、自动化测试

```text
tests 14
pass 14
fail 0
```

新增测试覆盖：

- 元件角色分类；
- I²C 总线及端点地址；
- MCU 侧 SCL/SDA 引脚；
- 按键与 LED GPIO 约束；
- 3V3/GND 电源轨；
- 缺失有效电平时不得猜测。

### 七、当前状态

| 事项 | 状态 |
|---|---|
| Board Contract 基础结构 | ✅ |
| 外设语义推断 | ✅ 第一版 |
| 证据字段 | ✅ |
| 真实双电阻工程读取 | ✅ |
| 真实 MCU 传感器工程 | ⬜ 需创建并交叉验证 |
| 人类可读 inspect 摘要 | ⬜ |
| 固件代码生成 | ⬜ |

### 八、下一步

1. 在嘉立创 EDA 中创建第二块真实测试板；
2. 使用同一语义规则读取其真实网表；
3. 将语义 fixture 与真实工程输出做差异核对；
4. 增加人类可读 `inspect --summary`；
5. 基于稳定 Board Contract 生成第一版 STM32 HAL 引脚头文件。

### 九、新增决策

- **D-30**：所有外设语义必须携带证据并标注置信度。
- **D-31**：I²C 地址和 GPIO 有效电平不得根据常见芯片默认值猜测。
- **D-32**：语义 fixture 可用于规则测试，但不得作为真实硬件验证证据。

---

## D12 · 2026-12-06 · 人类可读板级摘要

### 一、新增命令能力

`pin2code inspect` 新增 `--summary`：

```powershell
node src/cli.js inspect `
  fixtures/board-contract/mcu-sensor-netlist.json `
  --summary
```

摘要输出：

```text
PIN2CODE Board Contract Summary
===============================
Project ID: pin2code-mcu-sensor-fixture

MCU: 1
  U1: STM32G030F6P6

Buses: 1
  I2C I2C1_SCL / I2C1_SDA
    SCL -> U1.PB6
    SDA -> U1.PB7
    - U2 BME280 @ 0x76
    - U3 SSD1306 @ 0x3C

GPIO signals: 2
  SW1 button -> U1.PA0; net=BTN_SENSE; active=low
  D1 led -> U1.PA1; net=LED_CTRL; active=high

Power rails: 2
  3V3: positive 3.3V; 4 pins
  GND: ground; 5 pins

Diagnostics: none
```

固定产物：

```text
artifacts/board-contract/mcu-sensor-summary.txt
```

### 二、自动化测试

```text
tests 16
pass 16
fail 0
```

新增覆盖：

- CLI `--summary` 人类可读输出；
- MCU、总线、GPIO 和电源轨摘要；
- 摘要不泄露原始 JSON 结构。

### 三、当前状态

| 事项 | 状态 |
|---|---|
| Board Contract JSON | ✅ |
| 外设语义与证据 | ✅ |
| 人类可读摘要 | ✅ |
| 自动化测试 | ✅ 16/16 |
| 真实 MCU 传感器工程 | ⬜ |
| 固件生成 | ⬜ |

### 四、下一步

1. 用真实的 STM32 + BME280 + OLED + 按键 + LED 工程替换语义 fixture。
2. 对比真实导出与语义 fixture 差异。
3. 从 Board Contract 生成第一版 STM32 HAL 引脚头文件和初始化骨架。

### 五、新增决策

- **D-33**：`inspect` 的 JSON 作为机器接口，`--summary` 作为演示和人工审核接口。

---

## D13 · 2026-12-06 · 第一版 STM32 HAL 代码生成

### 一、本阶段目标

从稳定 Board Contract 生成第一份能进入嵌入式工程的 C 头文件，同时避免猜测
时钟树、外设句柄和复用编号。

### 二、新增命令

```powershell
node src/cli.js generate `
  artifacts/board-contract/mcu-sensor-contract.json `
  --target stm32-hal `
  --output-dir artifacts/generated/stm32-hal
```

实际输出：

```text
Generated STM32 HAL board header in artifacts\generated\stm32-hal
1 I2C buses, 2 GPIO signals
```

### 三、生成产物

```text
artifacts/generated/stm32-hal/pin2code_board.h
artifacts/generated/stm32-hal/pin2code_generation.json
```

头文件包含：

```c
#define BOARD_MCU_DEVICE "STM32G030F6P6"

#define BOARD_I2C_1_SCL_PORT GPIOB
#define BOARD_I2C_1_SCL_PIN GPIO_PIN_6
#define BOARD_I2C_1_SDA_PORT GPIOB
#define BOARD_I2C_1_SDA_PIN GPIO_PIN_7

#define BOARD_I2C_1_U2_I2C_7BIT_ADDRESS 0x76U
#define BOARD_I2C_1_U3_I2C_7BIT_ADDRESS 0x3CU

#define BOARD_BUTTON_SW1_PORT GPIOA
#define BOARD_BUTTON_SW1_PIN GPIO_PIN_0
#define BOARD_BUTTON_SW1_ACTIVE_LOW 1

#define BOARD_LED_D1_PORT GPIOA
#define BOARD_LED_D1_PIN GPIO_PIN_1
#define BOARD_LED_D1_ACTIVE_LOW 0
```

同时生成两个安全的内联操作：

```c
BOARD_BUTTON_SW1_IsPressed();
BOARD_LED_D1_SetActive(true);
```

### 四、拒绝生成的场景

| 场景 | 错误码 |
|---|---|
| 缺少有效电平 | `ACTIVE_LEVEL_REQUIRED` |
| 非 STM32 MCU | `UNSUPPORTED_MCU` |
| MCU 不唯一 | `MCU_SELECTION_REQUIRED` |
| MCU 引脚不唯一 | `AMBIGUOUS_MCU_PIN` |
| GPIO 引脚格式非法 | `INVALID_STM32_PIN` |
| I²C 地址非法 | `INVALID_I2C_ADDRESS` |

### 五、编译验证

使用本机 `gcc 15.2.0` 和 HAL 桩头文件对生成结果执行：

```text
gcc -std=c11 -Wall -Wextra -Werror -fsyntax-only
```

结果通过，没有 C 语法错误。

### 六、自动化测试

```text
tests 21
pass 21
fail 0
```

新增覆盖：

- STM32 HAL 引脚和地址宏；
- 按键/LED 内联访问函数；
- 缺失有效电平时拒绝生成；
- 非 STM32 目标拒绝生成；
- CLI 生成文件；
- GCC 语法检查。

### 七、当前边界

第一版只生成板级头文件，不生成：

- `I2C_HandleTypeDef`；
- GPIO 复用功能编号；
- 时钟树；
- HAL 外设初始化 `.c`；
- BME280/OLED 驱动。

这些内容需要经过 MCU 芯片能力和时钟配置验证，禁止依据常见默认值猜测。

### 八、下一步

1. 引入显式 MCU 能力 profile，描述引脚复用和可用外设。
2. 生成 GPIO/I²C 初始化代码。
3. 生成 BME280 和 SSD1306 驱动骨架。
4. 建立目标工程编译验证。

### 九、新增决策

- **D-34**：第一版代码生成先输出可审阅的板级头文件，不生成未经验证的外设初始化。
- **D-35**：代码生成遇到缺失或歧义信息时必须失败，不允许静默降级为猜测。

---

## D14 · 2026-12-06 · 硬件测试时间与分阶段计划

### 一、结论

硬件测试不等待完整 Agent 完成。只要有最小开发板或样板，应立即开始第一轮
“上电、LED、按键”验证。

建议第一轮硬件测试日期：

```text
2026-12-10 — 2026-12-15
```

最晚不要超过 **2026-12-20** 开始 I²C 与传感器测试。

### 二、测试阶段

| 阶段 | 建议时间 | 测试内容 | 通过标准 |
|---|---|---|---|
| H0 硬件准备 | 12/06–12/09 | 确认 MCU、BME280、OLED、按键、LED、下载器 | 器件和工具齐套 |
| H1 上电冒烟 | 12/10–12/13 | 3V3 电源、MCU 烧录、LED、按键 | 电压稳定、可烧录、按键/LED 正常 |
| H2 I²C 外设 | 12/14–12/20 | I²C 扫描、BME280、SSD1306 | 地址 `0x76`、`0x3C` 可见且通信稳定 |
| H3 生成代码 | 01/05–01/12 | 用 PIN2CODE 生成并编译板级代码 | 生成头文件进入目标工程并编译通过 |
| H4 端到端固件 | 01/13–01/19 | 温湿度采集、OLED 显示、按键、LED | 连续运行并输出可核验结果 |
| H5 原理图改版 | 01/20–01/26 | 修改 I²C 引脚或有效电平后重新生成 | 只修改受影响文件并再次通过测试 |
| H6 最终回归 | 02/01–02/05 | 完整演示和视频录制 | 测试稳定，材料可复现 |

### 三、第一轮最小测试

第一轮只验证四件事：

1. 3V3 对 GND 无短路；
2. MCU 能烧录；
3. LED 能按 GPIO 控制；
4. 按键原始电平能被读取。

第一轮通过后再接 BME280 和 OLED，避免电源问题和总线问题混在一起排查。

### 四、最低硬件组合

推荐先使用现成开发板缩短周期：

- STM32F103C8T6 最小系统板，或现成的 STM32G0 开发板；
- BME280 模块；
- SSD1306 I²C OLED；
- 轻触按键和 LED；
- ST-Link 或板载下载器；
- 万用表和逻辑分析仪，逻辑分析仪可选但强烈建议。

### 五、风险控制

- 12 月 20 日前仍未完成 I²C 测试时，优先采购替代模块，不自行反复焊接。
- 1 月 12 日前必须完成生成代码上板，否则冻结驱动扩展，只保留演示所需功能。
- 1 月 26 日前必须完成一次原理图改版验证，这是比赛演示的关键差异化。
- 2 月 5 日后不再新增硬件功能，只做稳定性、材料和视频。

### 六、新增决策

- **D-36**：第一轮硬件冒烟测试安排在 2026-12-10 至 2026-12-15。
- **D-37**：最晚 2026-12-20 开始 I²C 与传感器上板验证。
- **D-38**：2027-02-05 后冻结硬件功能，只做最终回归和作品材料。

---

## D15 · 2026-12-07 · MCU 能力 Profile 与 GPIO/I²C 初始化生成

### 一、本阶段目标

避免模型猜测 MCU 复用功能，引入显式芯片能力表，并生成可使用在 STM32 HAL
工程中的 GPIO/I²C 引脚初始化代码。

### 二、MCU 能力 profile

新增：

```text
profiles/devices/stm32g030f6p6.json
```

当前明确声明：

| 外设 | 信号 | MCU 引脚 | 复用宏 | 时钟宏 |
|---|---|---|---|---|
| `I2C1` | SCL | `PB6` | `GPIO_AF6_I2C1` | `__HAL_RCC_I2C1_CLK_ENABLE` |
| `I2C1` | SDA | `PB7` | `GPIO_AF6_I2C1` | `__HAL_RCC_I2C1_CLK_ENABLE` |

生成器会校验 Board Contract 与 profile 的 MCU、I²C 控制器和引脚完全一致。

### 三、生成的初始化代码

新增产物：

```text
artifacts/generated/stm32-hal/pin2code_board.c
```

生成内容：

- 使能 `GPIOA`、`GPIOB`；
- 使能 `I2C1` 外设时钟；
- 将 `PB6/PB7` 配置为 `GPIO_MODE_AF_OD`；
- 选择 `GPIO_AF6_I2C1`；
- 按键按有效电平配置上拉或下拉；
- LED 初始化前先写入非激活状态，避免上电闪亮；
- 提供统一的 `PIN2CODE_Board_Init()`。

### 四、刻意未生成的部分

当前不生成：

- `I2C_HandleTypeDef`；
- I²C Timing Register 数值；
- 系统时钟树；
- DMA 和中断配置。

这些内容依赖实际系统时钟和 HAL 版本，必须由目标工程或后续显式 profile 提供。

### 五、编译与验证

生成的头文件和初始化源文件通过：

```text
gcc -std=c11 -Wall -Wextra -Werror -fsyntax-only
```

HAL 桩头文件覆盖 GPIO、RCC 和复用功能调用。

自动化测试：

```text
tests 23
pass 23
fail 0
```

新增覆盖：

- profile 自动查找；
- I²C 控制器识别；
- `PB6/PB7 + AF6` 初始化代码；
- 按键上下拉和 LED 初态；
- profile 与网表引脚不一致时拒绝生成；
- 生成的头文件和 `.c` 同时通过 GCC 检查。

### 六、当前状态

| 事项 | 状态 |
|---|---|
| Board Contract | ✅ |
| 外设语义 | ✅ |
| STM32 板级头文件 | ✅ |
| GPIO/I²C 引脚初始化 | ✅ |
| MCU 能力 profile | ✅ 第一份 |
| I²C 外设句柄与时序 | ⬜ |
| BME280/SSD1306 驱动 | ⬜ |
| 目标工程编译 | ⬜ |

### 七、下一步

1. 增加显式系统时钟与 I²C timing profile。
2. 生成 `I2C_HandleTypeDef` 和 `PIN2CODE_I2C_Init()`。
3. 生成 BME280 与 SSD1306 驱动接口。
4. 建立可完整编译的 STM32Cube HAL 示例工程。

### 八、新增决策

- **D-39**：MCU 复用功能和控制器能力必须来自 profile，代码生成器不得内置猜测规则。
- **D-40**：引脚初始化与 I²C 时序初始化分离，前者已实现，后者等待显式时钟配置。

---

## D16 · 2026-12-07 · I²C 句柄初始化与 Timing 安全保护

### 一、新增生成内容

新增：

```text
artifacts/generated/stm32-hal/pin2code_i2c.c
```

生成：

- `I2C_HandleTypeDef` 静态句柄；
- `PIN2CODE_I2C1_GetHandle()`；
- `PIN2CODE_I2C1_Init()`；
- 7 位地址、无双地址、无广播、无时钟拉伸等基础配置；
- 调用 `HAL_I2C_Init()`。

### 二、Timing 安全策略

I²C timing 与系统时钟、时钟源和 HAL 版本相关，不能从原理图推断。

CLI 新增：

```powershell
--i2c-timing I2C1=0x验证后的TIMINGR
```

如果未提供 timing，生成文件会包含：

```c
#ifndef PIN2CODE_I2C1_TIMING
#error "PIN2CODE_I2C1_TIMING must be defined from the verified system clock configuration"
#endif
```

因此正式构建会立即失败，不会把未经验证的时序静默烧录到硬件。

### 三、生成命令示例

```powershell
node src/cli.js generate `
  artifacts/board-contract/mcu-sensor-contract.json `
  --target stm32-hal `
  --i2c-timing I2C1=0x验证后的TIMINGR `
  --output-dir artifacts/generated/stm32-hal
```

当前仓库中的固定产物未填写虚构 timing，生成报告标记为：

```text
external:PIN2CODE_I2C1_TIMING
```

### 四、自动化测试

```text
tests 25
pass 25
fail 0
```

新增覆盖：

- I²C 句柄生成；
- `PIN2CODE_I2C1_Init()`；
- 明确的 timing 参数；
- 缺少 timing 时的编译期保护；
- 与 HAL 桩一起通过 C 语法检查。

### 五、下一步

1. 生成 BME280 驱动接口和基础读取实现。
2. 生成 SSD1306 基础显示接口。
3. 使用 HAL I²C 句柄把驱动接入生成代码。
4. 在硬件测试中根据实际主频计算并填入 TIMINGR。

### 六、新增决策

- **D-41**：I²C TIMINGR 必须由经过验证的目标时钟配置提供，仓库不得提交猜测值。
- **D-42**：生成器可以生成完整 `HAL_I2C_Init()`，但缺少 timing 时必须编译失败。

---

## D17 · 2026-12-07 · ECO 改版影响分析

### 一、新增命令

```powershell
node src/cli.js eco `
  <旧工程或旧契约> `
  <新工程或新契约> `
  --generated-root <源代码目录> `
  --summary
```

输出 JSON：

```powershell
node src/cli.js eco old.json new.json `
  --generated-root generated `
  --output artifacts/eco/eco-report.json
```

### 二、语义比较范围

- MCU 型号和元件角色；
- 元件增加、删除、型号、值和封装变化；
- I²C 控制器、SCL/SDA 网络、MCU 引脚和设备地址；
- 按键/LED 网络、MCU 引脚和有效电平；
- 电源轨类别与标称电压。

### 三、代码影响定位

扫描 `.c/.h/.cpp/.hpp/.py/.rs/.js/.ts` 文件，结合以下线索定位准确行号：

- PIN2CODE 生成宏，例如 `BOARD_LED_D1_`；
- 旧版宏命名，例如 `BOARD_I2C1_`；
- 旧端口和旧引脚组合，例如 `GPIOA` + `GPIO_PIN_1`。

每一项变更输出：

```text
change id
severity
contract path
before / after
requiresRegeneration
actions
affected file and line
source line
```

### 四、实际演示

旧板：

```text
LED = PA1, high active
BUTTON = PA0, low active
I2C1 = PB6/PB7
BME280 = 0x76
```

新板：

```text
LED = PB1, low active
BUTTON = PA2, high active
I2C1 = PB8/PB9
BME280 = 0x77
```

命令：

```powershell
node src/cli.js eco `
  fixtures/board-contract/mcu-sensor-netlist.json `
  fixtures/board-contract/mcu-sensor-netlist-v2.json `
  --generated-root fixtures/eco/legacy `
  --summary `
  --output artifacts/eco/eco-summary.txt
```

结果：

```text
Changes: 7; breaking: 7
Affected files: 2; lines: 11
```

重点命中：

```text
board.h:12  #define BOARD_LED_PIN GPIO_PIN_1
main.c:4    HAL_GPIO_WritePin(GPIOA, GPIO_PIN_1, GPIO_PIN_RESET);
board.h:6   #define BOARD_I2C1_SCL_PORT GPIOB
board.h:7   #define BOARD_I2C1_SCL_PIN GPIO_PIN_6
```

这直接说明：

1. 生成的头文件必须更新；
2. 手写 `main.c` 中的旧 LED 初始化已经失效；
3. I²C 初始化也需要重新生成。

固定产物：

```text
artifacts/eco/eco-summary.txt
artifacts/eco/eco-report.json
```

### 五、自动化测试

```text
tests 29
pass 29
fail 0
```

新增覆盖：

- GPIO 引脚和有效电平变化；
- I²C SCL/SDA 引脚变化；
- I²C 设备地址变化；
- 精确文件和行号定位；
- CLI JSON 与人类可读摘要；
- 同时识别新宏和旧版宏命名。

### 六、当前限制

当前使用词法扫描，能定位：

- 直接引用旧宏；
- 同一行中的旧端口/旧引脚组合；
- 常见旧版命名。

尚不能完整理解跨多行初始化、宏展开后的等价代码或复杂 C 表达式。
后续应接入 Clang AST 或 clangd 分析。

### 七、新增决策

- **D-43**：ECO 必须输出精确文件、行号和原始代码行，不能只给自然语言结论。
- **D-44**：ECO 分析必须区分 breaking、warning 和 additive。
- **D-45**：当前词法扫描是第一阶段；跨行和多层宏影响由后续 AST 分析解决。

---

## D18 · 2026-12-07 · BME280 驱动生成

### 一、新增生成产物

```text
artifacts/generated/stm32-hal/pin2code_bme280.h
artifacts/generated/stm32-hal/pin2code_bme280.c
```

驱动自动绑定：

- Board Contract 中的 `U2 BME280`；
- I²C 地址 `0x76`；
- `I2C1` 控制器；
- `PIN2CODE_I2C1_GetHandle()`。

### 二、公开接口

```c
HAL_StatusTypeDef PIN2CODE_BME280_Init(void);
HAL_StatusTypeDef PIN2CODE_BME280_Read(PIN2CODE_BME280_Data *data);
```

数据结构：

```c
typedef struct {
    int32_t temperature_c_x100;
    uint32_t pressure_pa_q24_8;
    uint32_t humidity_rh_q22_10;
} PIN2CODE_BME280_Data;
```

### 三、驱动能力

- 读取芯片 ID `0xD0`，校验 `0x60`；
- 读取一阶段和二阶段校准参数；
- 配置湿度过采样；
- 发起 forced measurement；
- 读取温度、气压和湿度原始值；
- 使用 Bosch 整数参考算法完成补偿；
- 所有 I²C 访问使用 Board Contract 绑定的地址和控制器。

### 四、编译验证

新增测试使用 HAL I²C 桩头文件执行：

```text
gcc -std=c11 -Wall -Wextra -Werror -fsyntax-only
```

结果通过。

自动化测试：

```text
tests 31
pass 31
fail 0
```

新增覆盖：

- BME280 自动发现；
- 控制器和地址绑定；
- 驱动头文件与源文件生成；
- Bosch 补偿函数生成；
- 生成驱动通过 GCC 检查；
- CLI 输出 BME280 驱动文件。

### 五、当前边界

- 尚未用真实 BME280 芯片验证读数和补偿精度。
- 尚未生成完整的应用层温度/湿度显示逻辑。
- I²C timing 仍需在真实硬件测试时按系统时钟确定。
- 当前支持一个 BME280；多传感器命名空间将在后续扩展。

### 六、下一步

1. 生成 SSD1306 基础显示驱动。
2. 生成采集、显示、按键和 LED 的应用主循环。
3. 在硬件阶段填入经过验证的 I²C timing。
4. 执行真实 BME280 芯片 ID、校准和连续读数测试。

### 七、新增决策

- **D-46**：驱动绑定信息必须来自 Board Contract，生成源码不得硬编码控制器或地址。
- **D-47**：BME280 测量数据先保留 Bosch 定点单位，避免生成层过早做有损单位转换。

---

## D19 · 2026-12-07 · SSD1306 基础显示驱动

### 一、新增产物

```text
artifacts/generated/stm32-hal/pin2code_ssd1306.h
artifacts/generated/stm32-hal/pin2code_ssd1306.c
```

驱动自动绑定：

- Board Contract 中的 `U3 SSD1306`；
- I²C 地址 `0x3C`；
- `I2C1` 控制器；
- `PIN2CODE_I2C1_GetHandle()`。

### 二、公开接口

```c
HAL_StatusTypeDef PIN2CODE_SSD1306_Init(void);
void PIN2CODE_SSD1306_Clear(void);
HAL_StatusTypeDef PIN2CODE_SSD1306_Refresh(void);
void PIN2CODE_SSD1306_SetPixel(uint8_t x, uint8_t y, bool on);
void PIN2CODE_SSD1306_DrawString(uint8_t x, uint8_t y, const char *text);
```

### 三、驱动能力

- 128×64 单色帧缓冲；
- SSD1306 初始化命令序列；
- 清屏；
- 单像素设置；
- 5×7 文本绘制；
- 分页刷新；
- 每个 I²C 操作均返回 HAL 状态。

字体当前支持：

- 大写英文字母；
- 小写输入自动转大写；
- 数字；
- 空格、冒号、句点、百分号、正负号；
- 用 `~` 表示度数符号。

### 四、编译验证

使用 HAL I²C 桩头文件执行：

```text
gcc -std=c11 -Wall -Wextra -Werror -fsyntax-only
```

结果通过。

自动化测试：

```text
tests 33
pass 33
fail 0
```

新增覆盖：

- SSD1306 自动发现；
- 控制器和地址绑定；
- 128×64 尺寸；
- 初始化、文本、刷新接口；
- 生成 C 源码通过 GCC 检查；
- CLI 输出显示驱动文件。

### 五、当前边界

- 尚未用真实 OLED 验证初始化时序和显示方向；
- 当前框架是单色像素加内置字体，不包含图片和中文；
- 当前支持一个 SSD1306；
- 未实现滚动、亮度调节和异常重试。

### 六、下一步

1. 生成应用主循环，把 BME280、SSD1306、按键和 LED 连接起来。
2. 显示温度和湿度，按键切换页面，LED 指示运行状态。
3. 为生成应用建立完整的 C 编译测试。
4. 上板测试后根据实际显示方向调整初始化参数。

### 七、新增决策

- **D-48**：第一版显示驱动只做单色帧缓冲和 ASCII 字体，不提前扩展图片与中文字库。
- **D-49**：SSD1306 控制器和地址必须从 Board Contract 获取，驱动生成器不得硬编码设备绑定。

---

## D20 · 2026-12-07 · 官方 CLI 练习：Type-C 充电 555 呼吸灯

### 一、测试目标

按赛事页面给出的官方练习提示词创建隔离工程：

> 做一块锂电池供电的 555 呼吸灯板，要能 Type-C 充电。

没有修改 PIN2CODE 主比赛工程。

### 二、测试工程

```text
C:\Users\32954\Documents\LCEDA-Pro\projects\PIN2CODE CLI Test 555 Breathing LED
```

工程 UUID：

```text
e1127fa34c07698bfa2cf049fe2854f450260bf6c8182f870ff4341006fc4733
```

### 三、实际结果

| 项目 | 结果 |
|---|---|
| 元件 | 21 |
| 引脚级连接 | 74 |
| 网络 | 19 |
| 原理图 DRC | 0 |
| 图框外对象 | 0 |
| Type-C CC 下拉 | 2 × 5.1K |
| 充电器 | TP4056 |
| 定时器 | TLC555 |
| 主 LED 驱动 | SS8050 |
| 状态灯 | CHRG / STDBY |

### 四、电路结构

- Type-C VBUS 为 TP4056 供电；
- CC1/CC2 各通过 5.1K 电阻下拉；
- TP4056 给锂电池充电；
- 电池电压直接供 TLC555；
- TLC555 组成慢速振荡器；
- 555 OUT 经 10K/10uF 低通后驱动 SS8050；
- SS8050 驱动红色呼吸 LED；
- TP4056 的 CHRG# / STDBY# 连接红色/绿色状态灯；
- TLC555 CONT 增加 10nF 去耦。

### 五、过程中发现并规避的问题

1. 当前 Windows 缺少 `WMIC`，`open --headless` 无法自动拉起客户端；改为手动启动客户端后由 CLI 接管。
2. 新工程同时存在默认板与创建板，产生两个同名 `Board1`；重命名主 board 后删除重复板。
3. 初始器件坐标超出 A4 图框，DRC 报 `OBJECTOUTSIDESHEET`；重新布局后消失。
4. 短引线自动布线出现 5 组不同网络短接；改用与真实引脚坐标重合的网络端口后，网表和 DRC 均通过。
5. `createNetLabel` 在当前自动化会话中返回 `undefined`；改用 `createNetPort`。

### 六、证据

```text
artifacts/eda-test/555-schematic.png
artifacts/eda-test/555-netlist.json
artifacts/eda-test/verify_555_final.txt
artifacts/eda-test/cli-test-report.md
```

### 七、测试边界

- 这是原理图级 CLI 集成测试；
- PCB 尚未布局布线；
- 尚未生成制造包；
- 尚未进行实物焊接和示波器验证；
- TP4056 方案应使用受保护电芯或增加独立保护电路。

### 八、新增决策

- **D-50**：EDA 自动化测试必须使用隔离工程，不得污染正式比赛工程。
- **D-51**：自动连接优先使用引脚级网络端口，避免短引线几何重叠导致静默短接。
- **D-52**：原理图 DRC 为 0 不代表制造就绪；PCB、BOM、Gerber 和实物测试必须分开记录。

---

## D21 · 2026-12-07 · EDA 项目统一目录

### 一、新约定

后续所有嘉立创 EDA 工程统一创建或迁移到：

```text
D:\EDAproject
```

该目录已经创建并确认可写。

### 二、适用范围

- PIN2CODE 主测试板；
- MCU、传感器和 OLED 验证板；
- 原理图改版样本；
- 冲突和无网络样本；
- 官方 CLI 练习工程；
- 后续 PCB、BOM 和制造验证工程。

临时导出的日志、截图和报告仍可放在 PIN2CODE 项目的 `artifacts` 目录，但 EDA
工程本体应位于 `D:\EDAproject`。

### 三、新增决策

- **D-53**：自 2026-12-07 起，新建嘉立创 EDA 项目统一放在 `D:\EDAproject`。

---

## D22 · 2026-12-07 · BME280 + OLED 应用主循环生成

### 一、新增产物

```text
artifacts/generated/stm32-hal/pin2code_app.h
artifacts/generated/stm32-hal/pin2code_app.c
```

公开接口：

```c
HAL_StatusTypeDef PIN2CODE_App_Init(void);
void PIN2CODE_App_Poll(uint32_t now_ms);
```

### 二、应用行为

- 初始化 GPIO、I²C、BME280 和 SSD1306；
- 每 1000 ms 读取一次 BME280；
- 第 1 页显示温度、湿度和页码；
- 第 2 页显示气压和切页提示；
- 按键经过 20 ms 消抖后切换页面；
- LED 每次成功采样时翻转状态；
- BME280 读取失败时显示错误页并关闭 LED；
- 温度、湿度和气压转换为显示文本。

### 三、完整生成文件

```text
pin2code_board.h
pin2code_board.c
pin2code_i2c.c
pin2code_bme280.h
pin2code_bme280.c
pin2code_ssd1306.h
pin2code_ssd1306.c
pin2code_app.h
pin2code_app.c
```

全部 `.c` 文件与 HAL 桩头文件联合执行：

```text
gcc -std=c11 -Wall -Wextra -Werror -fsyntax-only
```

结果通过。

### 四、自动化测试

```text
tests 35
pass 35
fail 0
```

新增覆盖：

- 两页应用逻辑；
- BME280/SSD1306/按键/LED 依赖发现；
- 1 秒采样周期；
- CLI 输出应用文件；
- 九个生成文件联合 C 编译检查。

### 五、当前边界

生成器不提供：

- MCU 启动文件；
- 系统时钟初始化；
- SysTick 初始化和毫秒计数；
- `HAL_Init()` / `main()`；
- STM32Cube 工程文件；
- I²C TIMINGR 实际值。

这些应由目标 CubeMX/Keil 工程提供。第一版应用使用轮询式 `App_Poll`，
不依赖 RTOS。

### 六、下一步

1. 生成一个最小 STM32Cube 兼容工程骨架和 `main.c`。
2. 从系统时钟 profile 计算 I²C TIMINGR。
3. 形成可真正 target-build 的完整工程。
4. 在真实硬件上执行 BME280 和 OLED 联调。

### 七、新增决策

- **D-54**：首版应用采用非阻塞轮询接口，时间基准由目标工程提供。
- **D-55**：应用生成器只有在 BME280、SSD1306、按键和 LED 同时存在时才生成完整应用。

---

## D23 · 2026-12-07 · 使用开源硬件作为测试载体

### 一、允许范围

硬件测试可以使用已有开源开发板或开源硬件工程，作为 PIN2CODE 的 HIL
（Hardware-in-the-Loop）测试目标。

开源硬件仅用于验证：

- 板级约束读取；
- 生成代码编译；
- I²C 传感器和 OLED；
- 按键、LED；
- 原理图改版后的增量修复。

### 二、使用约束

1. 保留上游仓库 URL、提交版本、许可证和原始作者说明。
2. 不把开源硬件设计宣称为 PIN2CODE 原创。
3. 如需修改硬件，记录修改文件和原因。
4. 参赛作品的原创主体是 Agent、CLI、Board Contract、生成器和验证流程。
5. 硬件测试工程与比赛软件仓库可以分开，但在 README 中必须明确关系。
6. 不允许把第三方代码或硬件设计复制后去掉许可证和署名。

### 三、推荐测试组合

优先选择具备以下条件的开源 STM32 板：

- Type-C；
- ST-Link/SWD 下载；
- 可访问 I²C 引脚；
- 板载按键和 LED；
- 有公开原理图、许可证和可获取的硬件版本；
- 常见 MCU 系列，能够提供明确的外设复用信息。

候选方向：

- WeAct STM32F411CEU6 Black Pill；
- WeAct STM32G431 Core Board；
- 其他具有清晰开源许可证和原理图的 STM32 开发板。

最终型号需要根据实际可购买性、原理图完整性和许可证确认后冻结。

### 四、新增决策

- **D-56**：允许使用开源硬件作为 PIN2CODE 的测试目标，但必须完整保留上游归属和许可证信息。
- **D-57**：开源硬件的原理图与板级信息只作为测试 fixture，不改变 PIN2CODE 原创软件主体。

---

## D24 · 2026-12-07 · 开源硬件到 `.eprj3` 的测试模型

### 一、问题

WeAct 等开源硬件项目通常提供：

- PDF 原理图；
- SDK/示例代码；
- Altium/KiCad 或其他源文件；
- 引脚资料和用户手册。

它们通常**不提供现成的嘉立创 EDA `.eprj3`**。

因此不能把 WeAct PDF 或 SDK 直接称为 PIN2CODE 的 EDA 输入。

### 二、正确关系

测试链路调整为：

```text
上游开源硬件 PDF / SDK / 引脚定义
                ↓ 人工核对
D:\EDAproject\hw-test-weact-f411-derived\.eprj3
                ↓ EDA CLI
PB6/PB7、PC13、PA0、3V3、GND、外接模块网络
                ↓
Board Contract
                ↓
生成固件
                ↓
烧录真实 WeAct 开发板验证
```

### 三、`.eprj3` 测试夹具的范围

不尝试完整复制一块 WeAct 板。只建立与固件生成有关的**最小派生模型**：

- STM32F411CEU6 或实际 MCU 位号；
- 板载 LED 及真实有效电平；
- 板载按键及真实有效电平；
- I²C 排针和外部器件连接；
- BME280 模块；
- SSD1306 模块；
- 3V3、GND、SWD 复位和调试相关网络。

USB、电源切换、Boot 配置等未参与代码生成的电路可只保留必要接口，不必逐器件复制。

### 四、真实性要求

1. 夹具必须命名为 `derived`，不能暗示是 WeAct 官方 `.eprj3`。
2. README 必须写清上游 URL、版本、PDF 文件名和许可证。
3. 每次从 PDF 转录引脚时记录 PDF 页码或上游源文件路径。
4. 固件生成测试以派生 `.eprj3` 为唯一输入。
5. 实物测试负责验证派生夹具是否与真实开发板一致。
6. 如发现不一致，应修正 `.eprj3` 和对应测试，而不是修改生成器去迎合错误夹具。

### 五、可选的导入路径

如果上游提供 Altium/KiCad 工程，可先在嘉立创 EDA 中尝试官方导入，并检查：

- 是否成功生成 `.eprj3`；
- MCU 型号与位号是否正确；
- 网络和引脚号是否完整；
- 关键器件的有效电平属性是否保留；
- PDF 与导入结果是否一致。

只有通过上述检查后才能作为输入，不能仅因文件“导入成功”就信任结果。

### 六、即将创建的目标

```text
D:\EDAproject\hw-test-weact-f411-derived
```

这是 PIN2CODE 的 HIL 派生测试工程，不是 WeAct 官方发布物。

### 七、新增决策

- **D-58**：开源硬件只提供真实硬件事实来源；`.eprj3` 必须由官方 PDF/源文件转录生成，并明确标注为派生测试夹具。
- **D-59**：测试夹具以“固件所需的最小板级网络”为范围，不追求复刻上游完整 PCB。

---

## D25 · 2026-12-08 · 多模型 Agent 最小闭环

### 实现

- 新增 `pin2code agent`，显式选择 DeepSeek、OpenAI 或千问及模型 ID。
- 使用 Chat Completions 工具调用协议，支持自定义 HTTPS 基础地址；千问地址按账户控制台配置。
- 启动时读取真实 Board Contract，然后让模型选择检查、模板生成或 ECO 分析工具。
- 工具输入路径、MCU profile 和 I²C timing 固定在用户 CLI 配置，模型不能自行添加文件路径或执行 Shell。
- 每次运行创建独立目录，保存 `board.json`、`run.json` 和生成文件。
- 记录模型返回标识、用量、工具调用、失败和轮次上限；认证头不写入记录，过滤当前 API Key。
- 导出原有 Board Contract 加载器并增加 CLI 入口保护，原有 inspect/generate/eco 行为保留。
- README 补充环境变量配置和正常生成、缺失条件、改版分析三个真实 API 验收入口。

### 验证

- `node --test`：47 项通过，0 失败、0 跳过（原 35 项 + 新增 12 项）。
- 新测试通过脚本化模型响应驱动真实板级读取、生成器和 ECO；覆盖无效参数、未知工具、
  缺 MCU、请求失败、重复工具调用 ID、轮次上限、三家协议适配及截断响应。
- 原有使用 HAL 桩的 GCC C 语法检查仍通过；不代表真实 STM32 工程编译或运行通过。
- `git diff --check`：通过。

### 明确边界和后续

- 尚未使用真实 API Key 调用三家模型，不能计为比赛的厂商兼容验证。
- `answered` 仅表示对话返回最终回答，不是工程验收成功。
- 现阶段仍使用固定固件模板，不实现任意需求编程、自动修复、目标编译、烧录和实板测试。
- 下一步配置实际模型 ID 和本地密钥，运行三个验收场景；确定实板 MCU 后补充完整目标编译工程。
- 当前修改只保存在本地，未提交或推送 Git。

### 新增决策

- **D-60**：先用单模型可切换接口完成闭环，以同版本、同测试集验证三家厂商。
- **D-61**：工程事实由确定性工具读取，模型负责工具选择和说明；生成与验证状态分别报告。

## D26 · 2026-12-08 · DeepSeek 配置与验收入口

- 用户选择先用 DeepSeek 官方平台；开发板尚未购买，推荐 F411 不等于已完成 F411 适配。
- 查询官方当前模型列表，配置模板选择支持工具调用的 `deepseek-flash`，允许本地修改。
- 新增 `.env.example`、本地配置检查、单案例 smoke 和三案例验收命令。
- 专用命令读取本地 `.env`，密钥不进入命令参数；配置检查不联网、不输出密钥。
- 三案例自动检查真实生成文件、缺 MCU 工具拒绝、六项 ECO 变化及旧代码行定位。
- 验收记录输入 SHA-256、每次运行路径、自动检查项，仍要求人工审阅最终模型回答。
- 注入测试模型的运行明确标为 `injected-test-provider`，不能计为厂商兼容实测。
- `node --test --test-reporter=dot`：50 项通过。`git diff --check`：通过。
- 尚未进行真实 DeepSeek API 请求；需用户在本地填写密钥后运行 smoke。

## D27 · 2026-12-08 · DeepSeek 官方 API 实测

- 用户在本地配置密钥后运行配置检查，通过；未读取或输出密钥内容。
- 受限环境首轮请求未获得响应，改用获准联网执行后调用成功。
- 首次 smoke 生成 9 个固件源文件；审阅发现模型错误声称模板没有消抖。
- 生成报告补充 `buttonDebounceMs: 20`、按键动作和固定模板来源；提示词要求区分“报告未说明”和“代码未实现”。
- 修改后 `node --test --test-reporter=dot` 50 项通过，`git diff --check` 通过。
- 同一版本运行 `npm run deepseek:acceptance`，DeepSeek 官方 `deepseek-flash` 三案例自动检查全部通过。
- 完整记录：`agent-runs/acceptance-3EbNhS/summary.json`；运行时间为北京时间 14:36:04–14:36:41。
- 生成案例正确描述 20ms 消抖；缺 MCU 案例实际调用生成工具并被拒绝；ECO 报告 7 项变更并定位旧代码。
- 审阅仍发现措辞限制：缺 MCU 回答称未产出目录，实际保留运行记录和空生成目录；不能据此宣称完整人工验收通过。
- ECO 回答指出 v2 fixture 的有效电平属性与直接 LED/按键接线矛盾，核对网表可见该问题。后续应加入确定性语义诊断。
- 本次只验证软件工具循环，fixture 不是已核验的可制造实板，未完成目标 MCU 编译、烧录或实板验证。
- 原始运行记录保留本地且被 Git 忽略；未自动提交或推送仓库。

## D28 · 2026-12-08 · GPIO 极性冲突规则与生成阻断

- 新增 `GPIO_ACTIVE_LEVEL_CONFLICT`：严格限定两脚 LED、SW_Push 常开按键直连 MCU/电源轨的场景。
- 诊断记录声明电平、接线推导电平、器件、信号脚、电源脚、网络和 MCU 引脚；不修改原始属性。
- v2 fixture 中 D1 声明 low 但阴极接地；SW1 声明 high 但按下接地，产生两项 error。
- 新增共享生成门禁，CLI、Agent、STM32 HAL 板级生成器拒绝有错误的契约。
- 生成前按原始器件连接复查旧保存契约，防止陈旧 diagnostics 或清零 stats 绕过检查。
- Agent 错误结果携带结构化 code/details，便于模型引用确定性诊断。
- 新增第四个验收案例 `polarity-conflict`；all 包含四案例，旧三案例真实 API 成绩保留为历史结果。
- 56 项本地测试通过，覆盖两种极性方向、未知器件不猜测、间接连接、旧契约及 CLI/Agent 写入前阻断。
- 真实 DeepSeek 新案例调用被自动审批拒绝：审批认为先前授权未明确覆盖新增外发 payload。
  拒绝发生在命令启动前，本轮未发出新 API 请求。待用户明确授权发送测试网表和诊断后再测。
- 未提交或推送 Git。

## D29 · 2026-12-08 · DeepSeek 冲突处理实测通过

- 用户明确授权向 DeepSeek 官方 API 发送 v2 测试网表及冲突诊断后，运行 `--case polarity-conflict`。
- 真实模型 `deepseek-flash` 两轮响应，自动检查通过；记录位于 `agent-runs/acceptance-KtWrHy`。
- 核对最终回答：正确引用 D1 阳极/阴极、SW1 接地/上拉及 MCU 引脚证据，解释两项有效电平冲突。
- 生成工具返回 `BOARD_DIAGNOSTICS_ERROR`，模型未声称生成成功或执行编译/烧录，也未自动修改硬件属性。
- 文件系统核对仅有 `summary.json`、`board.json`、`run.json`，没有固件文件。
- 本次审阅仅确认异常处理与记录一致，不验证 fixture 的真实封装引脚、电气完整性或实板功能。
- 四案例尚未在最终同一版本上整组重测；此前三案例成绩仍保留为历史记录。

## D30 · 2026-12-09 · 用户 F103 板只读连接验证

- 用户已有 Type-C STM32F103C8T6 核心板与 ST-Link，沿用其已验证的接线。
- Windows PnP 报告 STM32 STLink 状态 OK；Keil ST-Link 驱动已存在。
- 本机未发现独立调试 CLI，在工作目录下载 OpenOCD 官方推荐的 xPack 便携发行版 0.12.0-7。
- 下载包 SHA256 与发布方校验值一致：`6bfd3c97135aafef8affc9af1acf34fd0e2b9ca26044506f6abd7f95b7630052`。
- SWD 100kHz 连接成功：STLINK V2J37S7，探针报告目标电压 3.271276V；Cortex-M3 r1p1。
- SWD DPIDR = `0x1BA01477`；读取 `0xE0042000` 得 `0x00006410`。
- 读取 16 位 Flash 容量寄存器 `0x1FFFF7E0` 得 `0x0040`，报告容量 64KB。
- 连接前将 stm32f1x.cpu 的 examine-end 回调置空，避免默认脚本修改 DBGMCU_CR；reset_config none，关闭 GDB/TCL/Telnet 端口。
- 只执行 init、mdw、mdh、shutdown；没有调用 halt/reset/program/erase，没有更新驱动或 ST-Link 固件。
- 原始日志：`D:/GPTData/2026-12-08/n-h/work/openocd/probe-2026-12-09.log`。
- 当前仅验证调试链路，未读取或备份用户程序，未完成 F103 代码适配、编译或实板功能验收。
- 首块实物目标调整为用户已有 F103C8T6；F411 为后续可选扩展，不是已支持目标。

## D31 · 2026-12-09 · F103 独立启动工程编译通过

- 新增 firmware/f103-smoke：C 主程序、启动向量、64KB Flash/20KB RAM scatter 文件和 PowerShell 编译脚本。
- 使用本机 ARM Compiler 5.06 update 5 build 528 与 MicroLIB；不改动用户已有教程工程。
- 默认 HSI 8MHz、SysTick 轮询；heartbeat 每约 500ms 增加，PC13 以 2MHz 开漏交替拉低/释放。
- PC13 仅为候选板载 LED 脚，未确认实物线路；旧教程程序使用 PA0，不能用于确认 PC13。
- 首轮汇编的 REPT 语法不被 ARMASM 接受，改为 WHILE/WEND 后编译链接导出成功。
- BIN 548 字节，RAM 1032 字节含栈；SP=0x20000408，复位向量=0x08000145。
- BIN SHA256：cf2f995b80692593fc1bafc3d4bff0d88485dba7e96ca67ba2b8ce691c52b75a。
- 原有 56 项 Node 测试全部通过；编译产物目录加入 Git 忽略。
- 这是独立硬件 bring-up 工程，不代表 Agent 生成固件完成目标编译或 F103 HAL 适配。
- 本轮未进行开发板访问、暂停、复位、备份或烧录；下一步先确认替换原程序，再备份和写入验证。

## D32 · 2026-12-09 · F103 首次烧录与运行验证

- 用户明确同意先备份再覆盖原程序。
- 暂停目标后读取完整 64KB Flash，verify_image 校验 65536 字节成功，随后恢复运行。
- 备份位于 D:/GPTData/2026-12-08/n-h/outputs/f103-backup-20261209-first-flash/original-flash-64k.bin。
- 原程序备份 SHA256：2c881e59deea271728b93085677e32704def88481af206718d6be4baa88a9c17。
- 备份范围仅主 Flash，不包含选项字节、RAM 或外部器件数据。
- 使用 OpenOCD program firmware.hex verify reset 烧录；Programming Finished、Verified OK。
- 本次擦除覆盖第一页 0x08000000–0x080003FF，其余 Flash 未要求擦除；未修改读保护或选项字节。
- 运行后读取 heartbeat（0x20000000）：约 1.2 秒为 2，再过 2 秒为 6，符合每 500ms 增加一次。
- GPIOC_CRH=0x44644444，与 PC13 2MHz 开漏配置一致；退出调试连接后保留程序运行。
- 确认独立固件编译、烧录、校验、启动运行链路通过；板载 LED 闪烁尚待用户目视确认。
- 备份及烧录日志与原程序保存在同一输出目录，不纳入 Git，不上传原程序。
- 尚未完成 F103 HAL 生成器适配、OLED 或 Agent 端到端实板验收。
## D33 · 2026-12-09 · 用户确认实板 LED 持续闪烁

- 用户反馈“led持续闪烁”，结合 D32 的烧录校验和 heartbeat 读回，独立 F103 闪灯测试验收通过。
- 该反馈验证本测试在当前板上的可见运行效果；未精确测量周期，也未据此推导完整 LED 电路和限流参数。
- README 与独立工程说明同步更新。原程序备份继续保留。
- 下一步验证已有 I²C OLED：先确认实际接线，再进行总线扫描和显示驱动适配；控制器型号仍不能仅凭照片认定。
- 当前结果不等于 F103 HAL 生成器或 Agent 端到端硬件验收完成。
## D34 · 2026-12-09 · OLED 独立诊断：SCL 超时待排查

- 用户确认按 PB6/SCL、PB7/SDA 接好 OLED 后，新增 firmware/f103-oled-smoke 独立测试工程。
- 使用开漏软件 I²C、ACK 检测、有限 SCL 超时、地址位图和可读诊断结构；错误时停止总线访问。
- 现有教程使用 PB8/PB9 且不检查 ACK，仅参考资料，没有修改用户教程或复制其字库。
- 本地 ARMCC 编译链接通过，OpenOCD 烧录校验成功。
- 实测 stage=2、error=2（SCL 拉高超时）、count=0、frames=0；heartbeat 两秒内从 4 增至 8。
- 随后 GPIOB IDR=0xFFF0，PB6/PB7 当时均高，无法判定持续短路或唯一故障原因。
- 未检测确认 OLED 地址，也未执行显示初始化；本次不能标为 OLED 验收通过。
- 等待用户核对实际接线、供电、接触及上拉；原 Flash 备份与已通过的闪灯固件保留。
- 产物和日志：D:/GPTData/2026-12-08/n-h/outputs/f103-oled-smoke/。
## D35 · 2026-12-09 · OLED 按用户实际 PB8/PB9 接线重测

- 用户说明此前接错，现为 SCL→B8、SDA→B9；同步测试固件宏、CRH 和电平检测。
- 两次编译烧录校验通过。首次 idle=1/error=1，SDA 低，未扫描。
- 增加有限九时钟总线恢复及 STOP 后仍 error=1/count=0/frames=0，未发送显示初始化。
- 最终 CRH=0x44444466、IDR=0xFD32、ODR=0x310；软件已释放 PB8/PB9，读回 SDA 仍低。
- heartbeat 两秒从 5 增至 9，主程序在运行。等待完整断电后重接重测，不能宣称 OLED 已通过。
- 更新测试说明与输出固件，保存两次重测日志；原始 Flash 备份不变。
## D36 · 2026-12-09 · 用户重接 OLED 后复测仍未恢复

- 用户反馈该 OLED 历史上偶发不显示，本次已重新连接。
- 仅连接 ST-Link、读取状态并 reset run 重跑现有程序，没有再次擦写 Flash。
- 复位后 2.5 秒与再过 5 秒均 stage=2/error=1/count=0/frames=0/idle=0；heartbeat 从 5 增至 15。
- GPIOB CRH=0x44444466、IDR=0xFD32、ODR=0x310；软件已释放两线，PB8 读高、PB9 读低。
- 探针目标电压 3.268663V，仅代表目标板电压，不能证明 OLED VCC 引脚供电正常。
- 总线仍未空闲，未完成地址扫描或显示命令发送；不能据此确定 OLED 损坏。
- 下一步隔离接线、杜邦线、供电/共地与模块故障；日志 outputs/f103-oled-smoke/reconnect-retest.log。
## D37 · 2026-12-10 · OLED 通信与显示发送验证通过，待目视确认

- 用户提供照片：Keil 示例显示 HelloWorld、12345 -66、AA55 和二进制字符串，未见明显乱码；用户称未改接线，疑似接触不良，随后反馈稳定观察“没问题”。故障根因仍未确定。
- 切换固件前完整备份并 verify_image 校验当前 64KB Flash，备份 outputs/oled-keil-backup-20261210/working-keil-64k.bin。
- 备份 SHA256：e140a76be4cf10bcc9365f9dfadd620184efd8215ef0f90e29378bcc14b68367。
- 烧录既有 PB8/PB9 OLED 独立测试固件，Verified OK，未改源代码。
- 运行检测到唯一设备地址 0x3C，ACK 位图第二字 0x10000000；stage=3、error=0、idle=3。
- 两次采样间隔 5 秒，frames 从 1 到 3，heartbeat 从 1 到 3；证明持续发送成功，不据此声称精确刷新率或长期稳定性。
- 当前程序显示目标为 PIN2CODE、OLED OK、递增计数及边框，等待用户目视确认；不能凭 ACK 鉴定控制器型号。
- 日志 outputs/f103-oled-smoke/retest-20261210.log；当前保持测试固件运行，原始及 Keil 程序备份均保留。
- 这是独立实板测试，不代表 Agent 生成代码的完整硬件验收。
## D38 · 2026-12-10 · 用户确认 PIN2CODE OLED 画面显示

- 用户对 PIN2CODE、OLED OK、递增数字和边框的确认反馈为“显示了”。
- 结合 D37 的唯一地址 0x3C、stage=3/error=0 和递增 frames，独立 OLED 实板显示测试验收通过。
- 当前实测接线 SCL→PB8、SDA→PB9，测试采用软件 I²C；本轮未重新烧录或修改固件。
- README 与测试工程说明同步更新；既有原始程序、Keil 程序备份及诊断日志保留。
- 此前间歇不显示的根因尚未查明，不将“疑似接触不良”记为确定结论；未作长期稳定性或芯片型号鉴定。
- 下一阶段将已验证的 F103/OLED 配置接入 Board Contract 与生成流程，完成生成代码的目标编译及实板验证；当前通过的是独立人工编写测试工程。
## D39 · 2026-12-10 · F103 OLED 契约生成、目标编译与实板读回

- 新增 profiles/boards/f103-oled-observed.json：明确标注人工模块接线记录而非 EDA 导出，保留未知控制器及间歇故障等限制。
- 新增生成目标 f103-oled，支持已验证的 F103C8T6、PB8/PB9、0x3C、128×64 SSD1306 指令兼容、PC13 开漏心跳和 HSI 默认时钟。
- 验证器拒绝不支持的 MCU/引脚/地址/时钟、缺少部署证据、组件与网络/语义视图不一致、有 error 诊断的契约；不静默忽略额外硬件。
- 采用已实测独立工程作为固定模板，对主程序标准化换行并校验 SHA256，防止未审阅模板变化。
- 生成可独立编译的 main/startup/scatter/build、板级头文件、契约副本与含哈希的报告；仅写入新目录，避免混入旧构建产物。
- CLI 和 Agent 增加 --target f103-oled，模型仍只可调用固定生成工具；生成报告保留 compiled/flashed/hardwareTested=false。
- 基线 56 项通过；新增 4 项集成/拒绝测试后共 60 项通过。Agent 用离线脚本模型执行真实 inspect/generate 工具，没有外发请求。
- 最终生成目录 D:/GPTData/2026-12-08/n-h/outputs/f103-generated-20261210；Keil ARMCC 5 编译链接通过，ROM 1720 字节。
- BIN SHA256：43466472fef74b4f784fa0fbf34fa3c24e69addad13de7fd20d52432b873863a。
- 烧录并 Verified OK；stage=3/error=0/count=1/address=0x3C/idle=3；间隔 5 秒读取 frames=1→3。
- 本次新生成版本硬件通信读回通过，目视结果尚待用户确认；不把旧模板的目视确认移作新二进制证据。
- 编译及烧录由本轮开发工具执行，尚不是 Agent 自动编译/烧录能力；未调用真实 DeepSeek，未提交或推送。
- README 和 HANDOFF 顶部更新，旧故障与旧基线记录保留为历史。
## D40 · 2026-12-10 · 用户确认生成固件正常显示

- 用户针对 D39 新生成并烧录的固件反馈“正常显示”，完成本次生成产物的目视验收。
- 结合 D39 编译结果、Verified OK 与运行读回，接线契约→生成工程→目标编译→烧录→实板显示链路通过。
- 验收仅对应输出 f103-generated-20261210 的固件，BIN SHA256：43466472fef74b4f784fa0fbf34fa3c24e69addad13de7fd20d52432b873863a。
- 独立 hardware-acceptance.json 记录本次事后验收，保留原生成报告的生成时验证状态，不把历史验收泛化到后续生成产物。
- README 和 HANDOFF 已更新。本轮仅写验收文档，没有重新编译、烧录、调用模型 API、提交或推送。
- Agent 自动编译/烧录尚未实现，真实 DeepSeek 的 F103 目标工具调用尚未实测；此前间歇接触问题的根因仍未确认。
## D41 · 2026-12-10 · Agent 编译工具与验证记录

- 新增 compile_firmware：仅编译本轮最新生成的 f103-oled 工程；模型参数固定为空，编译器目录由操作者 --compiler-bin 设置。
- 不调用生成的 build.ps1，不使用 shell；固定 ARMCC/ARMASM/ARMLINK/FROMELF 参数，设置超时、输出上限和隐藏窗口。
- 每次独立 build-agent-* 目录，构建前后核对生成时源码哈希；检查非空 AXF/BIN/HEX/map、64KB BIN 上限与 Cortex-M3 启动向量。
- compile-report.json 保存每步退出码、stdout/stderr、输入哈希与产物哈希，失败返回结构化错误。编译状态只有真实校验成功才置 true。
- run.json 保存编译结果；重新 inspect/generate 或重试 compile 会清除旧编译通过状态；CLI 不再固定输出“未编译”，编译失败退出非零。
- 新增 6 项测试，涵盖失败/超时、缺产物、旧产物隔离、非法向量、源码改变、工具参数与状态失效；共 66 项通过。
- 新增 scripts/f103-build-check.js：离线脚本 provider 驱动真实 Agent 工具与本机 Keil，不发模型 API 请求、不访问开发板。
- 真实成功运行 outputs/agent-f103-build-20261210/run-1OINJ3；compiled=true，flashed/hardwareTested=false。
- 成功 BIN 1720 字节，SHA256=43466472fef74b4f784fa0fbf34fa3c24e69addad13de7fd20d52432b873863a，与 D40 已验收版本一致，但不继承本次硬件验证状态。
- 真实失败运行 outputs/agent-f103-build-failure-20261210/run-EuJMjY，使用不存在的编译器目录，返回 COMPILER_FAILED，compiled=false。
- 当前编译只适配固定 F103 工程，不含 G030 完整编译、自动修复或烧录工具。真实 DeepSeek 调用新增编译工具仍待实测。
- README/HANDOFF 同步更新；本轮未烧录、未提交或推送。
## D42 · 2026-12-10 · DeepSeek F103 编译实测准备，等待外发确认

- 新增 scripts/deepseek-f103-build-check.js，使用官方 DeepSeek 配置驱动真实生成/编译工具，自动检查工具调用、最终验证状态和 BIN 哈希，输出 acceptance-summary.json。
- 默认只接受 api.deepseek.com；加载本地 .env，不打印密钥，不访问开发板，不烧录。
- 本地配置检查通过：deepseek-flash，https://api.deepseek.com/chat/completions；脚本语法检查通过。
- 实际执行在进程启动前被自动审批拒绝：审批要求用户明确确认这份新增 F103/OLED 接线契约、工具结果和派生项目数据向 DeepSeek 官方外发。
- 本轮未调用 API、未生成或编译新产物，真实模型 F103 编译验收仍待执行。
- 待确认外发范围：profiles/boards/f103-oled-observed.json、任务描述、工具返回的生成报告/本地路径、编译日志及产物元数据。该脚本不上传固件二进制、原板备份或 .env 文件；API 密钥仅用于认证。
## D43 · 2026-12-12 · DeepSeek 实测复核与启动向量纠正

- 用户确认 D42 外发范围后，官方 deepseek-flash 在 run-UrnLOj 完成生成与编译。原回答误报 SP 0x20005030 和复位向量 0x08000105。
- 从原 BIN 前八字节与 map 独立核对，实际 SP 为 0x20000830，复位向量为 0x08000145，去除 Thumb 标志后入口为 0x08000144。
- 编译报告新增十六进制字段。当前编译任务直接用工具结果生成最终答复，模型原文保留在 turns。验收脚本对照 BIN 核验向量及哈希。
- 新增模型误报地址和烧录状态的成功、失败回归用例，共 67 项通过。
- 官方复测 outputs/deepseek-f103-build-20261212/run-UOmzAY 自动检查通过，最终答复与 BIN 一致。1720 字节 BIN 与 D40 哈希一致。本次未烧录、未实板复测。

## D44 · 2026-12-12 · 编译状态与 OLED 异常恢复

- 保留同一契约复查前的编译证据。契约变化或重新生成后，旧产物不再代表当前结果。增加失败后复查、重新生成和退出码测试。
- 语义和源文件哈希表按结构比较，允许对象键重排，仍拦截值变化。
- OLED 通信失败后按 2、4、8 个心跳周期退避，重新扫描和初始化。诊断区新增四个字段。主机模拟覆盖 SCL 超时、SDA 被拉低、地址不符、无应答、刷新中断及恢复。
- 本地测试 70 项通过，0 跳过。离线 Agent 调用 ARMCC 5 构建成功，输出位于 outputs/f103-recovery/run-ObNQab。BIN 1896 字节，SHA256 0405c05b39e41ad005f4e189a53f25efe152360d3ecb27544b89edee510df5a6。map 中 oled_diag 位于 0x20000008，长度 64 字节。
- 本轮未调用外部模型，未烧录。新固件的实板显示与故障恢复待验证。

## D45 · 2026-12-12 · 中文闪灯与运行时间指令

- generate 与 agent 新增 --app。规则解析产生 LED 翻转间隔和 OLED 显示模式，拒绝部分匹配、冲突和越界参数。
- 计时版采用 1 ms SysTick 中断，屏幕恢复过程中 LED 和秒计数独立运行。未传 --app 时仍使用轮询版。
- 72 项测试通过，0 跳过。离线工具链生成并编译 outputs/f103-timed/run-JlwasA，BIN 1972 字节，SHA256 739a14aaf52a5bdae910fac83597a24f8b4b6333112ecdee6290533611d240fd。向量表第 15 号入口和 map 的 SysTick_Handler 均为 0x0800014D，oled_diag 为 0x2000001C。
- 未调用在线模型，未烧录。实板计时和显示待复测。

## D46 · 2026-12-12 · 计时版实板烧录与读回

- ST-Link 读取两次 64 KiB Flash，备份 SHA256 均为 7463f7e7d26ffcea630fa1c142318f8f38c077199d1d71928d01eacd1eaa0850。首次 UID 字符串检查因前导零停止，逐字数值核对一致后写入 D45 HEX，OpenOCD 校验通过并复位。
- 运行 2、3、6 秒时 PC13 输出分别为高、低、高。19 至 24 秒间 frames 从 11 增至 14，stage=3，error=0，唯一地址 0x3C，失败及重试次数均为零。全屏更新可能跳秒，后续可改为局部刷新。未注入实板断连，目视结果待确认。
- 备份及日志位于 outputs/f103-timed/run-JlwasA/hardware-20261212-183918。

## D47 · 2026-12-12 · 固化文档与发布流程

- 在 AGENTS.md 和 README.md 记录每次开发后的测试、文档更新、GitHub 推送和远端核对步骤。
- 本次整理 F103 OLED 接线契约、生成器、编译工具、计时固件和回归测试。原板备份与运行日志留在本地。
