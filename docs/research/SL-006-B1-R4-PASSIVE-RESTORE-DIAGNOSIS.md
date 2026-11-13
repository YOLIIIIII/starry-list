# SL-006-B1-R4：双 Win+D / Win+Shift+M 被动诊断

2026-11-07（Asia/Shanghai）。**Development / In Review — Win+D 恢复阻断**。本轮没有确定根因，没有修改正式实现或制作新正式构建，没有 commit/push/发布、真实数据访问或 B2。成功 R2 原型和 R3 宿主均保留。

## 六个问题的当前答案

1. **第二次 Win+D 后普通辅助窗口是否仍最小化？尚未取得用户物理按键期间的辅助窗读数，不能回答是。** 用户看到其他软件没有恢复，且 Win+Shift+M 能恢复，是重要现象；不能用“看不见”替代 IsIconic / WindowPlacement。新增观察器将直接记录第二次之后两个自有普通窗的这两项值。
2. **为什么 Win+Shift+M 能恢复？直接证据目前只有用户实机观察。** 微软将 Win+Shift+M 定义为恢复桌面最小化窗口，Win+D 是显示/隐藏桌面，属于不同操作（[微软快捷键说明](https://support.microsoft.com/en-gb/accessibility/windows/keyboard-shortcuts-in-windows)、[Windows 键盘提示](https://support.microsoft.com/en-au/windows/hardware/input-devices/windows-keyboard-tips-and-tricks)）。这支持“恢复路径可能不同”的调查方向，不能证明 Shell 内部状态机故障。须取得辅助窗第二次后仍 IsIconic=true、第三组按键后 false 的直接序列；即便取得，也只是状态变化和按键的对应证据，不是 Shell 内部因果证明。
3. **R2 与 R3 有什么真实 Win+D 事件差异？代码生命周期差异已确认；相同辅助窗下的实体按键事件差异还未取得。** R2 创建层禁最小化、首次 show 前 Owner/bottom；R3 普通启动后 hide、关置顶/禁最小化、Owner/bottom、再次 show、最后 TOOL/清 APP。不能只凭差异就认定根因。
4. **是否找到明确根因？没有。** 用户无鼠标点击两次 Win+D 仍失败，不能继续用点击取消桌面作为唯一解释；也不能预先归咎于 Owner/bottom/插件。
5. **是否有已证明安全的修复？没有。** 不修改 R3 正式行为，不加恢复其他软件、发送 Win+Shift+M、拦截快捷键、定时重排或抢焦点。已通过的 Alt+Tab 隐藏、点击保持底层、IME/任务编辑保留。
6. **还需用户做什么？在下面 A/B/C/D 中执行同一段物理按键，提供被动日志的归一化结果。** 中间不点击，工具自行采样。结果到齐后才能按差异决定最小修复。

## 新增工具与不变范围

- [Observer.cs](../../research/sl006-r4-observer/Observer.cs)：独立 Windows Forms 观察器创建两个自有普通窗，均可最小化、无 Owner/Tool/bottom。目标只接受精确 HWND + PID；没有 GetWindowText。读取窗口链时只保留 target/helper-a/helper-b 的标签/排名，不保存用户其他窗口标题或句柄。
- [观察启动](../../scripts/sl006-r4-observe.ps1)：64 位 Windows PowerShell STA；只能附着 Starry List 或指定研究进程；校验 HWND/PID，拒绝猜测目标。
- [R4 合成对照](../../research/sl006-r4-probe/src/main.rs) / [启动器](../../scripts/sl006-r4-target.ps1)：独立 App ID、进程及新数据/profile；无 SQLite 依赖。`bottom` 为首次 show 前配置的机制重建，`b1` 从普通 show 后调用**只读引用的 R3 desktop_host**完成转换，其他合成布局一致。D 不含业务、窗口恢复/单实例插件、透明材质；它是生命周期对照，不等于完整正式应用。
- [汇总器](../../scripts/sl006-r4-summary.mjs)：只对已采集阶段作答，缺阶段输出 null/complete=false，不用 API 激活或夹具数据补真实按键结果。
- [设施测试](../../scripts/sl006-r4-observer-smoke.mjs)：只测试真实窗口读取、消息记录、无按键仍为未知和自有窗清理，不发送任何系统快捷键。

正式 desktop_host/lib/platform/App、配置、现有恢复脚本，以及成功 R2 源码/启动脚本均未改动，开始/结束 SHA256 对照另保存在本地 `.cache/sl006-r4-baseline.json`。原有大量 B1/R1/R2/R3 和星河未提交工作全部保留。

## 四阶段采样如何工作

观察器创建两个普通辅助窗。用户把目标置于待测模式后，**只在序列开始前点击一次 ARM**。之后只手动按：

1. Win+D；释放所有键，等至少 3 秒。
2. 再按 Win+D；释放所有键，等至少 3 秒。
3. Win+Shift+M；释放所有键，等至少 3 秒后才能点击鼠标。

GetAsyncKeyState 每 25ms 只观察上述组合（不是系统热键注册/拦截，不记录输入文本）；组合释放约 300ms 后自动记录 after-first、after-second、after-shift-m。窗口状态每 200ms 被动记录，保留中间过程和动画结束后的连续状态。ARM 时采集 before-first，无需两次 Win+D 中途点击标记。漏检/多按/顺序异常会留记录，不能宣称该回合完整。

每个阶段记录辅助窗 IsIconic、GetWindowPlacement 返回值/flags/showCmd/normalRect、IsWindowVisible、真实排名、前台类别/是否目标或辅助窗、目标 Owner/Style/ExStyle/MIN/TOOL/APP/TOPMOST。辅助窗 WndProc 观察 WM_ACTIVATE、WM_SHOWWINDOW、WM_WINDOWPOSCHANGING、WM_WINDOWPOSCHANGED；保留位置 flags，不保存其他软件 hwndInsertAfter。

**正式目标 WM 消息的限制：** 外部观察器不能无注入读取其他进程的完整 WndProc，因此只使用 PID 过滤的 WINEVENT_OUTOFCONTEXT 只读订阅记录目标的 foreground/show/hide/location/minimize 等 WinEvent；这不是目标 WM 消息。完整 R3 不为本轮增设 hook/日志代码。R4 合成目标自己记录 0x46/0x47/激活/显示等原生消息和 DefSubclassProc 返回，并记录显式 show/bottom/转换操作；R3 现有宿主日志可补充 prepare、单实例、转换/恢复、watchdog。不能从外部事件反推它调用了哪个 API，不能把未知主动调用写成“没有调用”。

观察器 ARM 后不调用目标 show/hide/focus/restore/bottom；不会自动恢复任何软件。60 秒结束采样但不恢复目标或其他软件，只保留自有窗供手工关闭。R3 本来的 120 秒回退不变；应在进入后尽快 ARM、30 秒左右完成序列。若日志出现 timeout-restored，该回合混入恢复，须重开，不能当纯键盘比较。

## A/B/C/D 手工对照

每组先退出前一轮目标和两个观察辅助窗，用全新回合，不把上组最小化残留当新结果。两个辅助窗来自同一观察器实现与相同配置，属于观察器进程；目标是独立进程。ARM 点击使观察辅助窗成为前台，这是各组一致的起始条件；若 C 因此不复现，不能否认用户原现象，需要另控“第一键之前的前台窗口”这一变量。不得为了“清理”去操作其他用户软件窗口。

| 组 | 目标 | 当前实体按键证据 | 下一步 |
| --- | --- | --- | --- |
| A | R3 正式日历普通模式 | 用户已确认连续两次 Win+D 正常；同一辅助窗四阶段尚缺 | formal-normal，不进入桌面，运行观察器 |
| B | 未改动的 R2 成功 bottom | 用户此前确认全部通过；同一辅助窗四阶段尚缺 | 优先用原始 R2 启动脚本，精确附着其 main HWND |
| C | R3 正式日历桌面模式 | 用户确认第二次不恢复、Win+Shift+M 能恢复、无中途点击；同一辅助窗四阶段尚缺 | formal-desktop，先进入桌面再 ARM |
| D | 无业务的运行时转换合成窗 | 尚无本轮实体按键结果 | R4 b1；另跑 R4 bottom 作单因素生命周期对照 |

从仓库根目录打开目标：

```powershell
# A / C：现有 R3 debug exe，新建独立测试数据和 WebView profile，不重建正式应用
.\scripts\sl006-r4-target.ps1 -Case formal-normal
.\scripts\sl006-r4-target.ps1 -Case formal-desktop
# B：先退出上一回合，使用用户原来成功的未改动启动方式
.\scripts\sl006-r2-manual.ps1 -Case bottom
# D：只编译新的独立研究程序
.\scripts\sl006-r4-target.ps1 -Build -Case b1
# 首次显示前配置的合成对照，和 D 比较
.\scripts\sl006-r4-target.ps1 -Case bottom
```

新 R4 启动器会打印目标 PID 和来自目标自身日志的精确 HWND，并打印下一条观察命令。在另一个终端执行：

```powershell
powershell.exe -NoProfile -STA -File scripts/sl006-r4-observe.ps1 -TargetPid <目标PID> -TargetHwnd <目标自己的0x句柄>
```

**B 的拓扑限制：** 原始 R2 本身还会创建两个 Tauri 辅助窗，因此加上相同的外部观察器后，B 比 A/C/D 多两个窗口。本轮不修改成功原型去删窗；这不是严格单因素对照，不能凭 B/C 不同就认定首次 show 时机是根因。先取得 C 的两个固定观察辅助窗的四阶段读数；再以 R4 bottom（不带额外 Tauri 辅助窗）对 R4 b1 做相同窗数量的生命周期对照，原始 B 作为历史复现保留。额外窗因素需要后续独立控制，尚未排除。

B 的 PID 可从 `Get-Process sl006-r2-probe` 读取 Id（不要输出 MainWindowTitle）；main 的 HWND 从原型 `r2-created` / `sl006-host-diagnostics.jsonl` 的 hwnd 字段取得。工具强制核对 PID，不用私有窗口标题识别。R4 的 `original-bottom` 便利分支可直接启动现有 R2 exe，但它是新启动器；**不替代 B 的原始启动方式**。若原始与新启动器结果不同，启动参数/STARTUPINFO 也是待控变量，不能当作生命周期唯一因素。

正式模式需在目标启动后手动进入桌面，工具不会替用户点击。观察器编译/打开后再进入或重新进入桌面，避免耗尽 120 秒。ARM 前可以移动/准备自有窗口；第一键后不点击。日志保存在各自唯一 `.cache/sl006-r4-observer-*/passive.jsonl`。对每组运行汇总：

```powershell
.\.tools\node-v24.21.0-win-x64\node.exe scripts/sl006-r4-summary.mjs <本轮passive.jsonl>
```

汇总的 helpersStillMinimizedAfterSecond 来自两个辅助窗直接 IsIconic 读数，showCmd 单独列出；helpersRestoredAfterShiftM 同样只取实际读数。是否被桌面遮挡另看可见性、placement 和排名。请优先分享归一化汇总与阶段时间，不公开原始 HWND、私人路径、数据库或桌面截图。

## 生命周期审计与排除范围

源代码审计确认：prepare 一次性门禁在 window-state 恢复之前，桌面单实例唤醒跳过 show/focus；普通模式唤醒会调用 show/focus。Tauri/Tao bottom 对 WM_WINDOWPOSCHANGING 的事件驱动处理、正式主窗透明与材质/WebView 初始化、正常→桌面的 runtime hide/show、watchdog 与调试区仍是待比较变量。只读审计不能证明用户按键期间这些路径是否实际发生；需要对齐 UTC 日志及阶段读数。

R4 b1 没有业务/恢复/单实例插件、没有正式透明材质，若它与首次 show 前的 bottom 结果不同，优先缩小生命周期；若两者相同但 C 不同，再逐项加入/去除正式特有变量。当前不能宣称某插件、Owner 或 bottom 被排除，不能宣称是 Windows 环境故障。1412 退出日志继续独立保留，未证明与本缺陷有关。

## 本轮实际验证和停止点

- 新 C# 观察器在 64 位 Windows PowerShell STA 编译成功；全仓 ESLint、PowerShell 语法解析通过。
- 新 R4 crate debug 编译、Clippy `-D warnings`、2 项复用原生区域/样式测试通过；没有重建 R2 或正式应用。
- 汇总器夹具测试通过；明确不是按键结果。
- 真实 GUI 设施测试：`.cache/sl006-r4-smoke-1794043716870`，10 个真实三窗口采样、placement 成功，捕获辅助窗 0x46 消息，物理键阶段数 **0**。无实体键时汇总必须 complete=false、第二次后/Win+Shift+M 后结论 null。只有设施可用通过，没有 A/B/C/D 快捷键通过。
- 首次自动找目标失败，工具没有猜测或绕过 PID 保护；改用目标自己输出的精确 HWND 后设施测试通过。最终入口强制提供 HWND，取消自动选择。初次 Lint 的空 catch 问题局部修正后通过。失败记录没有计入通过。

本轮停止在诊断交付，等待四组实体按键日志；没有修复证据，因此正式实现不修改。若用户回来时主窗不可见，原有 `.\scripts\sl006-b1-dev.ps1 -Recover` 仍保留，只恢复自己的开发窗口。观察器退出只关闭自己的辅助窗，合成目标 120 秒自行退出；挂死时仅确认本轮 sl006-r4-probe/观察器进程后结束，不动 Explorer、其他应用或用户数据库。


## R5 实机日志及延迟线索续记

后续两组 R4 实际采样已证实辅助窗第二次后仍 true/2，Win+Shift+M 后 false/1；用户再发现手动退出后异常不立即消失、随后无需重启正常。前述“尚未取得”保留为R4交付时历史。最新源日志证据、时序审计和180秒入口见 [R5](SL-006-B1-R5-DELAYED-RESTORE.md)。正式宿主不因未证实的延迟假设而修改。
