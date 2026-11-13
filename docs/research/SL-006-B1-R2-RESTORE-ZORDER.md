# SL-006-B1-R2：Win+D 恢复与激活上浮的隔离观察

2026-11-07（Asia/Shanghai）。**Development / In Review — Z-order 与 Win+D 恢复存在阻断缺陷**。本轮停在隔离调查，没有向正式宿主移植候选方案，没有 B2、commit、push、安装包或发布。

## 用户证据与本轮边界

用户已确认正式版本 Win+D 后日历留存、Alt+Tab 不显示，长期保持 Owner=Progman、MIN=false、TOOL=true、APP=false、TOPMOST=false。这更新了 R1 的待复验结论，但不等于整体验收。

用户两组真实测试：A 连续两次 Win+D，中间完全无点击，其他软件仍不能恢复；B 第一次 Win+D 后点击日历，再次 Win+D，也不能恢复。**不能继续把缺陷仅归因为点击取消 Show Desktop。** 点击日历越过普通窗口是另一项独立缺陷。

本机此前已有前台归属检查拒绝快捷键测试的记录。本轮遵守不模拟系统快捷键的约束，没有调用 keybd_event、SendInput、ToggleDesktop，也没有向真实应用发送 show/hide/restore。因而没有安全取得新的“两次真实 Win+D”证据，按门槛停止正式代码修改。下面 API 激活证据不替代物理点击，更不替代 Win+D 或中文 IME。

开始时 git status 中已有 B1/R1 代码、规划/验证文档及星河原型/截图等修改，全部保留。已重读 B1/R1 模块、入口、恢复流程及研究历史；成功独立 PoC 只读，main.rs SHA256 `58D21E3C09F41FBC548813B431346D1D07E5B3ED5371ED2864301CC165FAC418`，tauri.conf.json SHA256 `CBFEA01ABB3D02EF6E056C27CDF56EA99128A7D959A9905968701C1BDF640E96`，与前轮一致。

## 独立设施

新增 [research/sl006-r2-probe](../../research/sl006-r2-probe/src/main.rs)、[观察脚本](../../scripts/sl006-r2-observe.mjs) 和 [手工启动脚本](../../scripts/sl006-r2-manual.ps1)。独立 App ID/进程、WebView profile、唯一 `.cache/sl006-r2-*` 目录；没有 SQLite 依赖或任务持久化。每轮三个自有 HWND：合成日历 main、普通 helper-a、helper-b。辅助窗没有 Progman Owner、工具样式或禁最小化。每轮确认进程正常退出后再启动下一轮，没有把上轮最小化残留当新结果。

`b1` 变体通过 path 引用现有 desktop_host，复用真实 R1 转换函数，但运行于合成主窗，**不是完整正式应用回归**；未调用正式 lib.rs 或数据库。`poc-sequence` 仅重建创建层禁最小化、首次 show 前 Owner、show 后 TOOL 的机制；没有原型几何区域/同一配置/同一最终二进制，**不冒充成功独立 PoC 本身**。

每次采样读取三个自有窗的 IsIconic、GetWindowPlacement 返回值/flags/showCmd/normalRect、Owner、Style/ExStyle、可见性、是否前台；读取全局窗口链仅用于自身窗口排名，不保存其他应用标题或句柄。前台仅记录类名及是否自有。自有 HWND 的只读 subclass 记录 WM_SHOWWINDOW、WM_ACTIVATE、WM_MOUSEACTIVATE、WM_SYSCOMMAND、WM_SIZE、WM_WINDOWPOSCHANGED，始终调用 DefSubclassProc，不改变消息结果；WM_NCDESTROY 移除 subclass。另记录 Tauri 事件和设施主动 set_focus 操作，避免把本程序激活请求当作 Shell 自发行为。不声称能记录 Explorer 内部回调。

每秒被动采样，120 秒退出本轮；B1 变体调用原有 tick 与正常退出恢复。无定时 HWND_BOTTOM/show/focus，无 NOACTIVATE 策略，无 Explorer HWND 修改。

## 矩阵和实际读数

本地证据：`.cache/sl006-r2-1794037513605/observations.json`、各变体 `r2.jsonl` 和 stderr.log。下列箭头表示三个自有 HWND 中从前到后顺序；初始均为 B→A→main，程序依次请求 A、B、main 激活后再采样。辅助窗最终均 IsIconic=false、GetWindowPlacement.showCmd=1；这只证明本轮没有快捷键的激活测试中它们正常，不是“Win+D 已恢复”。

| 要求的对照 | 实际设施/原生属性 MIN / TOOL / APP | 最后 API 激活后的顺序；前台 | 两次真实 Win+D |
| --- | --- | --- | --- |
| 1 普通 Tauri | normal：true / false / true | main→B→A；main | 未验证 |
| 2 成功的独立原型 | 原目录未改、未在本轮运行；额外 poc-sequence 对照 false / true / false | 序列重建：main→B→A；main | 原型本身连续两次恢复未验证；旧用户证据只覆盖日历留存等项目 |
| 3 正式 B1/R1 | b1 复用 R1 模块：false / true / false；完整正式进程未运行 | main→B→A；main | 正式实机 A/B 失败，来自用户；新设施未验证 |
| 4 无 Progman Owner，其余安全属性 | no-owner：false / true / false | main→B→A；main | 未验证 |
| 5 Owner + 禁最小化 | owner-min：false / false / true | main→B→A；main | 未验证 |
| 6 Owner + 禁最小化 + ToolWindow | owner-tool：false / true / false | main→B→A；main | 未验证 |
| 7 加 alwaysOnBottom 候选 | bottom：false / true / false | B→A→main；前台不是本轮三个窗 | 未验证 |

**激活上浮路径得到真实 HWND 顺序证据**：R1 模块、Progman 变体和无 Owner 变体都在 API 激活后升到两个原本在前的普通辅助窗之前；都没有 TOPMOST。这说明非置顶不提供“激活后保持后方”的保证，且 Progman 并非上浮的唯一必要条件。物理点击命中露出部分的完整链仍未执行，保留用户点击证据，不把 API 激活写成鼠标实测。

bottom 变体保住顺序，但最终 main 没有成为前台；不能据此推断中文 IME 必然失败，也不能认证键盘输入正常。七项验收未同时满足，所以不移植。

## Win+D 恢复：四种解释仍待判别

| 类别 | 所需证据 | 本轮结论 |
| --- | --- | --- |
| A 辅助窗仍最小化 | 第一次后和第二次后 helper IsIconic=true、placement.showCmd 最小化 | 没有真实键序列，不能判断；保留用户“其他软件不能恢复”现象 |
| B 已恢复但被遮挡 | helper 非最小化，同时 Z-order/前台/位置可解释遮挡 | 尚未取得两次键后读数，不能把“看不见”当最小化 |
| C Owner/激活影响 Show Desktop 状态 | 正常、无 Owner、Owner/MIN/TOOL 对照的键后差异 | 未验证；用户 A 排除了“点击是唯一必要原因”，未排除 Owner 或其他窗口消息机制 |
| D 系统/环境异常 | 同一环境普通窗基线也无法撤销，且独立回合可重复 | 正常窗两次快捷键基线尚缺，不能归咎系统或 Starry 的某一 API |

设施在无点击组中只需手工开始标记，然后连续按两次 Win+D（中间等至少 2 秒，不点击任何地方）；后台一秒采样保留中间窗口状态，第二次之后才标记结束。不能为了采样第一次后状态而点击面板破坏 A 组条件。本轮尚无这段手工数据。

## 技术分析及候选路线

1. Progman Owner 不是普通应用之下的层级锁。Win32 对 owned window 的约束是保持在 owner 上方，不承诺保持在其他普通应用下方；[Window Features](https://learn.microsoft.com/en-us/windows/win32/winmsg/window-features) 和 [SetWindowPos](https://learn.microsoft.com/windows/win32/api/winuser/nf-winuser-setwindowpos) 支持这一点。本轮 API 激活顺序进一步证明当前实现不满足产品目标，但不能从文档推导 Windows Show Desktop 的内部切换状态。
2. 锁定 Tao 0.37.1 的 `event_loop.rs` 在 WM_WINDOWPOSCHANGING 中，若 ALWAYS_ON_BOTTOM 则改该自有窗的 hwndInsertAfter=HWND_BOTTOM。这是事件驱动框架行为，不是本程序周期置底。新组合已显示层级可能保留，**还没有输入与双 Win+D 的通过证据**。下一条值得隔离验证的是不依附 Progman、禁最小化、工具窗与框架 bottom 的组合，不能当作已支持的替代实现。
3. R2 没有修改 WM_MOUSEACTIVATE 返回值。微软 [WM_MOUSEACTIVATE](https://learn.microsoft.com/en-us/windows/win32/inputdev/wm-mouseactivate) 区分激活、不激活及是否丢弃鼠标消息；MA_NOACTIVATE 会阻止鼠标激活，仅“按钮还可点”不足以证明中文 IME/键盘编辑可用。不能用 WS_EX_NOACTIVATE 或统一 MA_NOACTIVATE 绕过输入门槛。
4. 单次非激活式定位没有持续层级约束。SL-006-A 已有单次 HWND_BOTTOM 后激活上浮的实测，见 [A 历史报告](SL-006-WINDOWS-DESKTOP-RESIDENCY.md)。本轮没有重测新的属性组合，不扩大历史结论。拒绝周期置底、恢复其他应用或拦截系统快捷键作为修复。

当前**没有证据充分且同时满足七项的替代方案**。保留可回退的 B1/R1，不强行改正式窗口。若继续，应在专用/可丢弃桌面补齐普通基线、精确原型、完整 B1 与上述组合的两次实体快捷键及物理点击/IME，再决定是否可最小移植；WorkerW/新 Shell 路线没有新增证据，不因本次阻碍直接进入开发。

## 复现与恢复入口

在仓库根目录（先关闭旧研究回合）：

```powershell
# 构建及手工回合；无安装包，每次新数据目录
.\scripts\sl006-r2-manual.ps1 -Build -Case normal
.\scripts\sl006-r2-manual.ps1 -Case owner-tool
.\scripts\sl006-r2-manual.ps1 -Case bottom
# 其余 Case: poc-sequence / b1 / no-owner / owner-min
# 仅启动/状态/API 激活观察；不会自动按键或点击
.\.tools\node-v24.21.0-win-x64\node.exe scripts/sl006-r2-observe.mjs
# 既有正式开发入口的独立恢复保持可用
.\scripts\sl006-b1-dev.ps1 -Recover
```

研究回合“退出本轮”或 120 秒会关闭自己的三个窗；B1 变体先尝试返回普通。挂死时只结束 `sl006-r2-probe.exe` 的本轮进程，不结束 Explorer 或其他 Starry List 实例。不对其他应用发恢复命令。只分享归一化结果，不公开本机路径、数据库、私人桌面截图或原始 HWND 日志。

## 验证记录

7 个变体各独立启动/退出，原生属性、API 激活前后、辅助窗 placement 及事件记录已执行；所有两次真实 Win+D、Alt+Tab、物理点击、中文 IME 和精确原型本轮复测保持未验证。新增设施 debug 编译、Rust fmt、Clippy `-D warnings`、2 项复用的原生区域/样式隔离单元测试通过；7 回合进程退出码均为 0，7 组初始窗均未最小化，84 次窗口 placement 查询返回值均为 1。首次 ESLint 检出新增独立 HTML 脚本缺少浏览器 global 声明，局部添加声明后全仓 ESLint 复查通过。PowerShell 启动脚本语法解析、Markdown 本地链接与 diff 检查通过。

B1 隔离回合正常退出时再次捕获 `Failed to unregister class Chrome_WidgetWin_0. Error = 1412`，保留在本地 stderr.log。进程退出码 0 不代表这条清理错误已解决；本轮未定位其因果关系，不能把它直接当作 Win+D 恢复或层级异常的原因。正式业务源码本轮未编辑，因此不重建或重跑完整业务测试，不把旧测试通过当本轮功能验收。


## 2026-11-07 R3 用户实机验收续记

用户明确确认 `-Case bottom` 六项行为通过：第一次 Win+D 留存、第二次恢复其他软件、Alt+Tab 隐藏、普通窗自然遮挡、点击不越过原本在前普通窗、按钮/键盘/中文 IME 正常。此后用户正式授权 R3 最小移植。上文的失败、限制及“本轮未验证”是 R2 当时实际记录，完整保留；后续实机证据补足了当时门槛，不回写为 R2 自动化通过。正式日历验收另见 [R3 开发记录](SL-006-B1-R3-BOTTOM-INTEGRATION.md)。成功的 bottom 研究源码不修改。
