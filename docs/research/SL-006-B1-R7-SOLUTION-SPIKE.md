# SL-006-B1-R7：桌面宿主替代方案实现

2026-11-07（Asia/Shanghai）。**Development / In Review — R7 A 结构检查通过，等待集中实体验收；正式 R3 的 Win+D 恢复阻断保留。**

本轮已构建可运行的独立 Tauri/WebView2 **候选 A：Shell-hosted Child**，不是新增一轮观察器配置。主窗从顶层普通窗口转换为桌面图标宿主的真正子窗口；不使用 R3 的 Progman Owner 或 alwaysOnBottom。编译、真实 SetParent/恢复、WebView2 内容与交互、外部恢复、销毁后重建和120秒回退均已有执行证据。五项物理体验仍须一次集中验收，不宣称 Win+D/Alt+Tab/中文 IME 已通过。

正式宿主、R2/R3、R5/R6及既有未提交修改保留；无数据库、备份、任务业务、视觉产品代码、权限或版本变更；无提交/推送/发布/安装包/B2。

## 成熟实现研究与许可边界

实际通过 GitHub 连接器读取 [Rainmeter PR #413](https://github.com/rainmeter/rainmeter/pull/413) 的说明、完整差异和合并信息（2025-04-09，merge `b1128fb21ee21a0370997f3fabf050915ff911a1`），以及本轮读取的 [master/Library/System.cpp](https://github.com/rainmeter/rainmeter/blob/master/Library/System.cpp) 和 [LICENSE](https://github.com/rainmeter/rainmeter/blob/master/LICENSE)。master 是会继续变化的研究来源，不把当前实现混作 PR 当年的全部内容。

PR 修的是 Windows 11 24H2 中 Win+D / 显示桌面按钮**隐藏皮肤**的问题，不是本项目第二键无法恢复其他窗。其记录指出：旧结构的 SHELLDLL_DefView 可能在顶层 WorkerW 下；新结构在 Progman 下，并可能有 Progman 子级 WorkerW。PR 对较新构建选择 Progman 作为参考宿主，并使前台事件处理识别该布局。它不是“给所有窗口 SetParent 即可”的补丁。

当前 System.cpp 识别默认 Shell、校验类名和进程，寻找包含 SHELLDLL_DefView 的图标宿主；以自身系统辅助窗口相对宿主的层级判断显示桌面状态，再调整自有辅助窗和 skin 的层级。还包含前台 WinEvent、100/250ms状态检测及有限重试。**R7 没有移植其层级调整、定时检测恢复策略、特性探测符号或 GPL 代码**，也不据其症状推导本项目根因。

仓库是 MIT，Rainmeter 源码头和许可证为 GPL v2。本轮仅做公开机制分析，原生模块根据下列微软 API 合同独立实现，没有复制函数、代码片段或引入 Rainmeter 库；没有把 GPL 源码改标 MIT。未来若要复用其代码，必须另作许可证兼容与分发评估，本轮不作授权承诺。

## R3 与 A 的核心差别

| 项目           | 冻结 R3                            | 隔离 R7 A                                              |
| -------------- | ---------------------------------- | ------------------------------------------------------ |
| 窗口类型       | 顶层 Owned Window，WS_CHILD=false  | 真正 Child Window，WS_CHILD=true、WS_POPUP=false       |
| 关系建立       | 自身 GWLP_HWNDPARENT=Progman       | SetParent(自己的 HWND, 验证后的图标宿主)               |
| Owner          | Progman                            | NULL，另用 GA_PARENT 回读真正 Parent                   |
| 层级           | Tao alwaysOnBottom 约束顶层窗口    | 在 Shell 自然层级内；自有 child 在图标视图之前         |
| 激活           | 仍可作为顶层前台窗；R6观测长期前台 | 自身不再是独立可激活顶层窗；没有 NOACTIVATE 限制输入   |
| 最小化/Alt+Tab | 运行时禁最小化、TOOL/清APP         | child样式去MIN及顶层框架、TOOL/清APP                   |
| 退出           | 解除 bottom、恢复 Owner/样式       | SetParent(NULL)、恢复原 STYLE/EXSTYLE/UISTATE/物理矩形 |

微软说明 GWLP_HWNDPARENT 对顶层窗设置的是 Owner，不能代替重设 Parent；GA_PARENT 查询排除 Owner。Owned Window 仍在顶层激活/层级体系中，因此 R6 的前台留存有机制上的可能性；**这不是双 Win+D 根因已确立的证据**。依据：[SetWindowLongPtr](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setwindowlongptrw)、[GetAncestor](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getancestor)、[Window Features](https://learn.microsoft.com/en-us/windows/win32/winmsg/window-features)。

## 独立实现

源码位于 [research/sl006-r7-probe](../../research/sl006-r7-probe/README.md)，独立 App ID `app.starrylist.research.r7`、debug断言、唯一 `.cache/sl006-r7-*` 日志及 WebView profile。不引用正式 desktop_host，不装 SQL、单实例或窗口恢复插件。依赖锁定 Tauri 2.12.3，锁文件内 Tao 0.37.1 / Wry 0.57.0 / WebView2-com 0.39.1，与既有 R5 一致。

### 宿主识别及附着

1. 只读 GetShellWindow，要求 Progman，核对所属进程镜像等于系统目录 explorer.exe，查询进程句柄用后关闭。
2. 检查 Progman 及同进程可见顶层/子级 WorkerW。选择**直接包含 SHELLDLL_DefView，且该视图包含 SysListView32**的宿主；验证 PID、类名和祖先关系。零个或多个候选都拒绝，不靠系统版本字符串猜测，也不创建 WorkerW。
3. 对自身窗口和宿主调用 GetWindowDpiAwarenessContext / AreDpiAwarenessContextsEqual；不相等则在任何附着前拒绝。API 不能直接按 context 句柄数值判相等。[微软比较规则](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-aredpiawarenesscontextsequal)。
4. 保存自身 STYLE、EXSTYLE、UISTATE和屏幕矩形；要求原窗无 Owner、非Child。隐藏自己，清WS_POPUP与顶层框架/MIN、设WS_CHILD，设TOOL/清APP/TOPMOST/NOACTIVATE，再对自己的 HWND 调用 SetParent。
5. 将物理屏幕矩形映射至宿主 client 区，超出已验证宿主范围则拒绝。仅定位自己的 child 为兄弟窗中的 HWND_TOP，带 NOACTIVATE/NOOWNERZORDER。不会把顶层窗口持续调到 HWND_BOTTOM，也不改变 Shell 自身的 Z-order。完整矩形覆盖自己所占区域，动态透明命中仍不做。
6. 有超时的 WM_QUERYUISTATE 只读宿主，再用 WM_UPDATEUISTATE 同步自己的子树；不向 Shell 发送 WM_CHANGEUISTATE。附着/恢复后通知自己的 WebView2 controller 祖先位置已变化，记录 HRESULT。依据：[SetParent](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setparent)、[WM_UPDATEUISTATE](https://learn.microsoft.com/en-us/windows/win32/menurc/wm-updateuistate)、[WebView2 Controller](https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2controller)。

SetParent 不自动改 CHILD/POPUP 位；微软特别提示跨进程 DPI 模式不一致可能强制重置子进程的 DPI。R7 不尝试事后强行修正 DPI 或附加输入线程，预检不兼容就留普通窗。相同 context 的通过只认证当前机器；不是混合 DPI/所有 Windows 的保证。

所有原生写操作入口先验证 HWND 存活、PID 为当前进程；Shell句柄只作为查询对象或 SetParent 的新父参数。没有向 Explorer 的 HWND 写样式/Owner/Parent/位置，没有特殊 Shell 消息、注入、注册表、系统快捷键或恢复其他应用。

### 串行、恢复及生命周期

所有模式切换投递 UI 主线程并持有宿主锁；原生回读失败回滚，失败保留快照供外部恢复。普通恢复先隐藏自身并解除 Parent，恢复原样式、UISTATE、矩形后非激活式显示；校验成功才清快照。启动始终普通，无模式持久化。

250ms安全检查只读当前 Shell 身份/关联/样式/DPI；正常时不写位置、不show、不focus。宿主失效、属性失配或120秒到期才走一次安全恢复。原生 Parent 会使子窗随父销毁，因此还保留隐藏的自有 Tauri `lifeline` 窗口：若 main HWND 已销毁，放弃该失效句柄，在 UI 线程重建普通 main，测试任务从同一 Rust 内存模型重载。没有操作 Explorer 来“验证重建”。

外部 `Recover` 通过本轮独立目录的 `recover.request` 通知，不依赖点击主窗。脚本限制目录到仓库 `.cache/sl006-r7-*`，验证 App ID、PID和可执行路径，并等待本轮日志确认成功恢复；5秒没有确认就明确报错，不静默声称成功。冻结 R3 的 `scripts/sl006-b1-dev.ps1 -Recover` 保留，**R7 和 R3 恢复命令各管自己的进程**。

UI包含测试任务文本、勾选和保存，状态仅保留本进程内存；退出/重启不保留。两个自有普通 `witness-*` 窗用于一次双键验收，正常出现在Alt+Tab；隐藏lifeline不显示。主窗销毁后编辑内容可重载，不代表未保存的DOM草稿会自动保存。

## 已实际执行的检查

本机只读识别结果是 `Progman → SHELLDLL_DefView → SysListView32`，Shell与候选窗口均匹配 Per-Monitor V2 context。没有套用“所有版本必为Progman”的假设。

| 实际原生状态                  | 普通模式            | A 附着               | 恢复后              |
| ----------------------------- | ------------------- | -------------------- | ------------------- |
| GA_PARENT 类                  | 桌面 #32769         | Progman              | #32769              |
| GW_OWNER                      | NULL                | NULL                 | NULL                |
| WS_CHILD / WS_POPUP           | false / false       | true / false         | false / false       |
| STYLE（代表样本）             | 0x14CF0000          | 0x56000000           | 0x14CF0000          |
| EXSTYLE（代表样本）           | 0x00040110          | 0x00000090           | 0x00040110          |
| MIN / TOOL / APP              | true / false / true | false / true / false | true / false / true |
| TOPMOST / NOACTIVATE          | false / false       | false / false        | false / false       |
| IsIconic / Visible            | false / true        | false / true         | false / true        |
| 自有 child / 图标视图兄弟排名 | 不适用              | **0 / 1**            | 不适用              |

自动化不是仅检查 SetParent 返回成功：回读 Parent/Owner/样式/DPI/兄弟顺序，比较 Shell/宿主/DefView/List 的原始 STYLE/EXSTYLE/Parent/Owner未变；比较自身恢复前后完整样式与矩形。WebView2初始化、内容、勾选/按钮和测试文本编辑通过 CDP，截图是自身 WebView 内容，不截取用户桌面。

执行证据：

- `.cache/sl006-r7-smoke-1794058715013`：真实 SetParent 后故障注入回滚、三次进入退出、WebView2编辑、独立文件恢复、附着HWND销毁后普通重建/内存保留、真实120秒回退、退出恢复均通过。客户端观测 **120940ms**；源日志进入/超时事件约120003ms，二者含不同轮询/IPC开销，不当作按键恢复时长。
- `.cache/sl006-r7-smoke-1794059085685`：补充完整UISTATE保存/恢复及状态读取后重跑通过；外部恢复已实际调用PowerShell脚本 `-Recover -InstanceDirectory`，不只直接写请求文件。自身 WebView2 `NotifyParentWindowPositionChanged` 返回均为 `Ok(())`。
- 初轮烟测曾在入口识别和setup未结束时提前读取startup上失败；增加主窗DOM定位和ready门禁后通过，没有降低原生断言。初轮Clippy的取模风格警告按建议修正，不放宽检查。
- Rust **7/7**：真Win32 Parent/Owner/样式恢复；销毁自有测试父窗会销毁其子窗且安全清理；真DPI-unaware与PMv2窗口的不匹配检测；Shell HWND写入口拒绝；候选零个/多个、未知类名及样式规则。
- `cargo build/test/clippy --locked --offline`、`rustfmt --check`，前端/脚本检查及最终扩展烟测的结果在下方最终记录。没有打包命令。

### 最终执行记录

最终扩展烟测 `.cache/sl006-r7-smoke-1794059269881/results.json` **10组检查通过**：增加12次快速并发IPC进入/退出请求、实际外部恢复脚本、全部自有HWND退出清理。最终原生进入至超时恢复源时间差 **120047ms**，客户端轮询观测 **120715ms**。原main、重建main、lifeline及两个辅助窗共5个已记录HWND，进程退出后均不再属于该PID。仍有1412警告，因此不将这个OS清理结果扩大为WebView2内部对象毫无风险。

实际启动 `scripts/sl006-r7-dev.ps1`、默认 `-Recover`（未指定目录）也通过；重启的新进程处于normal且内存测试任务为空。本地结果 `.cache/sl006-r7-launcher-check.json`。R7 crate最终build、fmt、Clippy `-D warnings`与7项Rust测试通过，未打包。全部烟测均未发送Windows快捷键。

诊断最终区分 `modeRequested` / `modeActual`，附着快照存在但原生校验失败时报告inconsistent，不以内部标记宣称成功；恢复错误保留明确文本。此后再次build/test/Clippy和不含长等待的9组烟测通过，`.cache/sl006-r7-smoke-1794059990661`；120秒行为仍以上一完整长测为证据。

全仓前端额外回归并非全绿：TypeScript和ESLint通过；首轮 `npm run check` 为 **208/216通过、8项超时**（App 7项5000ms、platform-appearance hook 1项10000ms），链式生产构建未执行。原生测试结束后用 `vitest run --maxWorkers=1` 全量复跑为 **206/216通过、App 10项5000ms超时**，材质9项此轮通过。失败没有断言差异，仍不能无证据统称机器负载或声称已修复；本轮未改这些源码/测试，未提高超时、跳过测试或变更配置。日志 `.cache/sl006-r7-frontend-check.log` / `sl006-r7-frontend-retry.log`。候选A的原生/合成UI结构门槛已通过，但不能把全仓前端验证记为通过。

随后独立执行TypeScript及Vite生产构建 **通过**，2526 modules，1m43s，见 `.cache/sl006-r7-final-build.log`；保留既有zod PURE注释警告。测试退出码1、构建退出码0分别记录。最终新脚本/合成UI/文档格式、PowerShell语法、本地链接和 `git diff --check` 通过；8项正式/R2/R5及恢复脚本保护文件开始/结束SHA256一致，记录 `.cache/sl006-r7-protected-verification.json`。没有继续重复测试或扩大到正式修复。

## 尚存风险与候选 B 的门槛

- 实体双 Win+D、实际Alt+Tab、物理点击遮挡和真实中文IME尚未由本轮运行证明。CDP可编辑中文字符串不是输入法候选框/组合输入通过；Child关系只是一个有机会满足五项要求的替代机制。
- Shell父子跨进程是高风险边界；Windows没有为第三方桌面组件保证Progman/WorkerW类树稳定。识别失败或不兼容应回普通，不能伪造支持。未测Win10、其他Win11构建、混合DPI、虚拟桌面和多显示器。
- 实际Explorer重建没有主动触发；本轮用**销毁自己的附着HWND**验证正常重建，用**销毁自己的测试父窗**验证Windows子窗销毁语义。它们不等同完整Explorer重建验收。可能丢失未保存输入、输入法上下文或位置；独立恢复仍需保留。
- 最新快测退出stderr仍记录 `Chrome_WidgetWin_0 Error=1412`。[微软定义](https://learn.microsoft.com/en-us/windows/win32/debug/system-error-codes--1300-1699-)为类注销时仍有窗口；可能涉及WebView2销毁顺序/异步清理，不能无调用栈归因于Child或声称修复。正常恢复、进程退出与OS窗口清理另行核查，不能据一次正常退出证明底层对象全无风险。
- Child整体占完整矩形，会盖住该矩形下的图标；其余桌面保持自然命中。本轮没有穿透掩码、正式日历、拖放弹层或B2布局集成。

A已通过本机结构和WebView2基本交互检查，没有发现必须用B绕过的阻断，因此本轮**优先交付A，不实现/擅自替换为分离编辑UX**。若集中实测证明A的真实输入或生命周期无法安全满足，再在R7范围评估B：原生Shell Child显示内存测试状态，正常顶层编辑窗仅在编辑时出现；需单独验证并由用户认可其非原位编辑差别。B目前只是有条件备选，不宣称已实现。

## 一次集中实体验收入口

从仓库根目录启动，首次加Build，只编译独立debug程序：

```powershell
powershell.exe -NoProfile -File scripts/sl006-r7-dev.ps1 -Build
```

1. 关闭上一轮研究程序。启动后看到合成任务窗和两个自有普通辅助窗；点击“进入 Child 桌面”。若显示识别、DPI或附着错误，本轮不验收，不强制执行，保留日志和普通模式。
2. **不点击任何中间窗口**，实体按下并释放一次 Win+D，等至少3秒，再按下并释放一次，等至少3秒。分别确认日历留存、两个普通辅助窗恢复；不使用救援键掩盖结果。
3. 两键结果已确认后，再看Alt+Tab：日历不出现，两个自有普通辅助窗出现属正常。让普通应用/辅助窗遮住日历的一部分，点击日历露出部分，确认它不盖过前方普通窗。
4. 在日历文本框用真实中文IME输入、候选选择、键盘移动/删除、勾选和保存；返回普通，确认文本仍在、窗口可最小化和正常进入Alt+Tab。程序120秒会自动回普通，不自动恢复其他软件。
5. 点击退出，关闭自己的辅助窗。五项逐项报通过/失败即可；无需新跑A/B/C/D观察器。若窗口不可点，用下列独立恢复。

```powershell
powershell.exe -NoProfile -File scripts/sl006-r7-dev.ps1 -Recover
```

日志路径由启动器打印，只含本轮原生信息/合成状态。自动检查可复跑 `node scripts/sl006-r7-smoke.mjs --watchdog`，需要Node>=22.12、已编译的研究exe；不会执行上述物理快捷键。正式R3依旧冻结，验收前不移植，不进入B2。

## 修改文件

- 新增研究crate：`Cargo.toml`/`Cargo.lock`/`build.rs`/`tauri.conf.json`/`.gitignore`/`README.md`，`src/main.rs`（UI线程协调、测试内存、外部恢复、lifeline）及 `src/native.rs`（独立原生宿主与测试）。
- 新增三份合成UI文件 `ui/index.html`、`probe.js`、`witness.html`，以及 `scripts/sl006-r7-dev.ps1` / `scripts/sl006-r7-smoke.mjs`。
- 本报告及需求池/路线图/验证记录续记。正式/R2等保护文件按本轮开始/结束字节哈希核对，未覆盖旧工作区。
