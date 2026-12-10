# F103 独立启动测试

用途：验证 STM32F103C8T6 的启动、目标编译与后续烧录链路。
这是人工编写的独立测试工程，不是 Agent 或 Board Contract 生成的完整应用。
不包含 OLED、传感器、串口或 F103 HAL 生成适配。

## 编译

在仓库根目录的 PowerShell 执行：

```powershell
& .\firmware\f103-smoke\build.ps1
# 其他安装位置：
& .\firmware\f103-smoke\build.ps1 -CompilerBin 'D:\Keil_v5\ARM\ARMCC\bin'
```

需已安装且可用的 Keil ARM Compiler 5；脚本不下载编译器、不烧录。
输出位于被 Git 忽略的 build/：AXF 调试文件、BIN、HEX、链接映射。

## 行为与边界

- 从硬件复位状态启动，使用默认内部 HSI 8MHz，不依赖外部晶振。
- Flash 起点 0x08000000，限制 64KB；RAM 起点 0x20000000，限制 20KB。
- 使用 MicroLIB 初始化数据区和 BSS，预留 1KB 栈；默认异常处理为死循环。
- SysTick 轮询，每约 500ms 增加 heartbeat 并交替拉低/释放 PC13。
- PC13 使用 2MHz 开漏输出，不主动输出高电平，不改变 SWD 引脚。
- PC13 是待核验的板载灯候选脚，照片不能证明电气连接。若实板 LED 为限流后接至电源、PC13 灌电流，则预计每秒亮灭一次。
- 运行前应确认 PC13 外部连接；本工程不用于带未知负载的电路。没有闪灯也不能直接认定烧录失败，可检查 heartbeat。
- 未在实板运行，计时只作目测；不支持从未知时钟状态直接跳入 main。

依据：[ST RM0008](https://www.st.com/resource/en/reference_manual/rm0008-stm32f101xx-stm32f102xx-stm32f103xx-stm32f105xx-and-stm32f107xx-advanced-armbased-32bit-mcus-stm32f1-series.pdf)、
[F103x8/xB 数据手册](https://www.st.com/resource/en/datasheet/stm32f103r8.pdf)。

## 2026-12-09 编译记录

ARM Compiler 5.06 update 5 build 528，编译、链接与 BIN/HEX 导出成功。
BIN 548 字节；RAM 分配 1032 字节（含栈）；初始 SP 0x20000408，复位向量 0x08000145。
BIN SHA256：`cf2f995b80692593fc1bafc3d4bff0d88485dba7e96ca67ba2b8ce691c52b75a`。
本次未连接、暂停、复位或写入开发板。
下一步：确认可以替换原程序，先备份 64KB Flash，再烧录、校验和观察运行。

## 2026-12-09 首次实板运行

用户授权后，完整备份并校验原 64KB 主 Flash，再烧录本工程 HEX。
OpenOCD 返回 Verified OK；复位运行后 heartbeat 从 2 在两秒内增加至 6。
GPIOC_CRH 读回 0x44644444，符合 PC13 配置。程序保持运行；用户随后确认 LED 持续闪烁，独立闪灯测试验收通过。
备份和日志：D:/GPTData/2026-12-08/n-h/outputs/f103-backup-20261209-first-flash/。
备份只包含主 Flash；不包含选项字节、RAM 或外部器件内容。