# F103 OLED 独立接线检测

接线：OLED GND→GND、VCC→3.3V、SCL→PB8、SDA→PB9。
复用 f103-smoke 的 ARMCC 5 编译方式：`& .\firmware\f103-oled-smoke\build.ps1`。
使用独立软件 I²C、2MHz 开漏输出，依赖模块或外部上拉电阻。
不是 Agent 生成器输出，不修改原教程工程。

扫描非保留的 7 位地址 0x08–0x77，检查每个字节的 ACK 和 SCL 拉高超时。
只有唯一设备应答且地址为 0x3C/0x3D 时才尝试 SSD1306 128×64 初始化。
屏幕目标内容：PIN2CODE、OLED OK、递增计数与边框。
此初始化是兼容性试验，不依据地址推断真实控制器型号。
协议依据：[SSD1306 数据手册](https://www.olimex.com/Products/Modules/LCD/MOD-OLED-128x64/resources/SSD1306.pdf)。

## 调试结构

每次构建先在 firmware.map 中搜索 `oled_diag`，以符号地址为准。
共 18 个连续 uint32_t。前 12 个仍为 magic、stage、error、count、address、frames、idle、heartbeat、ack[4]。
随后为 failures（失败次数）、retries（重试次数）、recoveries（恢复次数）、last_error（最近错误）。
最后两项为 displayed_value（最近成功发送的计数值）和 payload_bytes（本次像素数据字节数，不含命令）。初始化和重连时重绘 1024 字节，正常运行只刷新变化的数字区域。秒数不变时不发帧。
stage：1=初始化，2=扫描结束或中断，3=显示初始化及第一帧发送通过。
error：0=无错误，1=总线非空闲，2=SCL 拉高超时，3=发送 NACK，4=设备数量/地址不符合预期。
ack 位图以 7 位地址编号；idle 低位是 SCL、次低位是 SDA。
发生错误后进入 stage=2，心跳继续。分别等待 2、4、8 个心跳周期（约 1、2、4 秒），
此后每 8 个周期重试一次。每次清空扫描结果，检查总线、扫描并重新初始化屏幕。
恢复后回到 stage=3，下次故障从最短等待开始。生成版只接受 0x3C。
此机制依赖可检测的通信错误，无法识别仍有 ACK 的黑屏。改接线前请断电。
frames 表示成功发送次数，不代表肉眼可见结果或控制器身份。

## 2026-12-09 实测：未通过 OLED 验收

- ARMCC 编译、链接、烧录及校验通过；BIN SHA256：03b1bd500a798f267ae2c04a46b2f7f506cc897d53ac4fc8e0dfcd6311c61c28。
- 首次两次诊断均为 stage=2、error=2、count=0、frames=0、idle=3；heartbeat 从 4 增加到 8。
- 地址扫描因 SCL 拉高超时中断，未确认任何应答，不能得出 OLED 不存在或损坏的结论。
- 随后读回 GPIOB CRL=0x66484444、IDR=0x0000FFF0、ODR=0x000000D0；PB6/PB7 当时均高，不是持续低电平。
- 尚未发送显示初始化命令，未验证 OLED 型号、地址或画面。
- 日志：D:/GPTData/2026-12-08/n-h/outputs/f103-oled-smoke/。
- 下一步核对供电、共地、SCL/SDA、接触与上拉，修正后复位重测。
- 用户原程序 64KB 备份以及已验收的 f103-smoke 固件均保留。


## PB8/PB9 重测

用户确认实际接线 B8/B9，已同步软件 I²C 的引脚掩码、GPIOB CRH 和输入检测位。
首次启动 idle=1（SCL 高、SDA 低），error=1，未开始地址扫描。
加入最多九个开漏时钟脉冲和 STOP 的恢复后仍 error=1、count=0、frames=0；idle=0。
读回 CRH=0x44444466、IDR=0xFD32、ODR=0x310，PB8 已释放但读为高、PB9 已释放但读为低。
采样时刻不同可导致 idle 与后续 GPIO 读回不同。尚不能判定接触、供电、上拉或模块故障。
待用户将开发板和 OLED 完全断电后重接、上电再测。当前没有确认任何设备地址或显示结果。
最终 BIN SHA256：f448ee034777b26ffd1e89f34fb29d73c329e47d9d55531b09eb484500368356。

用户重接后再次复位检测，SDA 仍读低，未发现设备应答；主程序心跳正常。
模块曾偶发不显示是用户提供的历史信息，故障原因尚未确定，需隔离线材、供电和模块。

### 2026-12-10 旧版实测（加入自动重试前）

用户 Keil 示例已正常显示并反馈稳定。备份该程序后切换 PB8/PB9 OLED 独立测试固件，
烧录校验通过，检测到唯一 7 位地址 0x3C；stage=3、error=0，frames 在两次采样间由 1 增至 3。
初始化与画面传输已通过；用户随后确认 PIN2CODE、OLED OK、计数及边框已显示，独立 OLED 实板测试验收通过。
此前故障根因尚未确定；地址应答不等于控制器型号鉴定或长期稳定性验收。
