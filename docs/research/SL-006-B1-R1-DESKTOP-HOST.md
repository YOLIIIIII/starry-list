# SL-006-B1-R1 桌面模式实机缺陷修复

2026-11-06（Asia/Shanghai）。**Development / In Review — 实机验收失败，修复后待重新验收**。用户反馈返回普通可用，Win+D 仍收起、Alt+Tab 仍出现。本轮没有进入 B2，没有 commit、push、安装包或发布；保留全部 B1 和星河既有工作区修改。

## 根因：已证实的缺口与尚未证实的现场路径

不能将用户的两项失败改写为通过。本轮没有用户失败瞬间的 HWND 日志；旧构建在本机进入后等待、重复 show 的回读仍为 Owner=Progman、MIN=false、TOOL=true、APP=false，**未重现用户失败瞬间**，因此不能声称已确定用户操作的唯一完整根因。

代码和回归确认的缺口：

1. **已显示的普通主窗直接变更 Shell 身份。** 成功原型的 `tauri.conf.json` 创建时 `minimizable=false`，Owner 在第一次 show 前建立，TOOL 在 show 后一次性设置。B1 的 main 已由 prepareWindow 显示为普通应用；之后没有先隐藏就改 Owner/扩展样式，也没有撤销已登记的任务栏身份。本轮在进入事务内先 hide，关闭置顶与最小化、建立 Owner，Tauri `set_skip_taskbar(true)` 后再 show，最后应用并回读 TOOL/APP。这个时序差异是本轮修复点；它对用户那次 Shell 缓存行为的具体影响仍须实机重验，不能把推测写成实测根因。
2. **重复 prepare 会退出桌面。** `src/platform.ts` 原 prepareWindow 每次恢复 window-state 并调用 setTop；B1 的 top 协调先调用 normal，因此再次 prepare 会恢复普通窗口，而不论传入 top 是 true 还是 false。R1 在任何恢复/置顶/show 前向后端申请一次性 prepare；ready 或正在准备时拒绝重入，避免重挂载/迟到初始化覆盖桌面模式。
3. **Tao 的整组样式重写与直接 Win32 样式不一致。** 本地锁定 Tao 0.37.1 的 `window_state.rs::WindowFlags::apply_diff` 在标志差异非空时从 `to_window_styles()` 写回 GWL_STYLE/GWL_EXSTYLE；ON_TASKBAR 会加入 APPWINDOW，生成器并不保留直接写入的 TOOLWINDOW。其 set_visible、set_minimizable、set_always_on_top 走此路径。不是每次 show 都会重写（无标志差异会提前返回），本轮旧构建单纯 show 对照也没有失配。最终构建的隔离 hide→show 测试实际捕获 Owner 正确、MIN=false、TOOL=false、APP=true 的失配，随后明确报错并回滚；因此确认了这类生命周期转换会覆盖原生工具样式，但不把它等同于用户那次失败操作。R1 不用定时重写样式掩盖问题；任意实际失配先记录原始状态再恢复普通模式并报错。
4. **“实际模式”原先取保存快照是否存在。** B1 status 的 desktop 来源是 saved.is_some()；tick 会恢复失配，但恢复前状态可能被丢弃，前端也可能短暂保留成功信息。R1 的 modeActual 由 Owner/样式/IsIconic/可见性计算，保留 recoveryPending 与 modeRequested；重复 enter、show、ready、status、延迟采样都校验，失配执行回滚且持久显示 lastError。

Tauri runtime-wry 2.12.1 的主线程 send_user_message 分支会直接执行窗口操作；没有把“所有 setter 都异步”当作根因。HWND 来自 main WebviewWindow.hwnd，进入前拒绝 WS_CHILD，不是 WebView2 子 HWND。原生材质模块只操作合成/DWM，没有发现它修改 Owner/MIN/TOOL/APP。单实例在桌面状态下跳过 show/focus；显式恢复参数仍可退出桌面。

## 修改文件与行为

| 文件 | 本轮修改 |
| --- | --- |
| [desktop_host.rs](../../src-tauri/src/desktop_host.rs) | 隐藏后切换身份、Tauri skip-taskbar 登记/恢复、最终原生回读；真实模式判断、失配日志与回滚、重复 prepare 门禁、生命周期诊断 |
| [lib.rs](../../src-tauri/src/lib.rs) | main-created、resize/focus、single-instance、top-applied 诊断；show 走协调接口，release 仍不包含实验模块 |
| [platform.ts](../../src/platform.ts) | window-state 之前申请 prepare，仅首次初始化可执行；show 经后端确认 |
| [desktop-host-debug.tsx](../../src/desktop-host-debug.tsx) | 显示 revision、请求/实际模式、lastError；出错即时撤销 UI 成功状态；Win+D 前后手工标记 |
| [sl006-b1-dev.ps1](../../scripts/sl006-b1-dev.ps1) | 提前创建独立测试目录保留首次诊断，启动提示 R1 与日志入口；Recover 保留 |
| [platform-lifecycle.test.ts](../../src/platform-lifecycle.test.ts) / [smoke](../../scripts/sl006-b1-smoke.mjs) | prepare 幂等/执行次序/恢复失败，以及真实窗口延迟/show/单实例/样式失配/回滚验证 |

正式配置、capability、数据库/迁移、domain、备份、日历视觉、任务业务与星河均未修改。普通模式仍可最小化，恢复原 Owner 和扩展样式，任务栏登记恢复；置顶操作先退出桌面再按原功能应用。完整区域策略不变，没有动态鼠标穿透。

## 诊断入口与隐私

每条记录至少包含 modeRequested、modeActual、hwnd、ownerClass、ownerVerified、minimizeBox、toolWindow、appWindow、minimized、windowVisible、topmost、regionActive；另含原始 style/exstyle、GW_OWNER、时间、进入后秒数、stage、lastError。Owner 同时用 GetWindow(GW_OWNER) 采样，写入仍是自身 GWLP_HWNDPARENT；句柄与样式只记录到忽略的本地目录，不能公开上传原始本机日志。

记录时机：main-created、prepare-start/completed/skipped、enter-requested/completed、每秒 delayed-sample、focus/resize、single-instance-ignored、top-applied、normal-restored、timeout-restored，以及失配回滚前后。原生调用期间重入的窗口事件用 try_lock 避免死锁；明确的转换记录和下一次延迟采样补足这些时刻，不声称记录每一条 Win32 消息。

调试面板有“记录 Win+D 前 / 后”；即便快捷键后点不到面板，每秒采样仍持续记录。日志追加在 `.cache/sl006-b1-manual-data/sl006-host-diagnostics.jsonl`；面板保留最近 128 条。120 秒到期自动回退会明确记录，不要把超时后的普通模式误认作仍在桌面模式。

## 自动化结果

- TypeScript、ESLint、Vite 生产构建通过（Zod 上游 PURE 注释提示保留）。
- 前端完整回归：16 文件 **216/216 通过**，含新增 3 项生命周期测试；命令 `npm test -- --maxWorkers=1 --testTimeout=15000`，未修改既有断言。
- Rust fmt、**29/29 测试**、Clippy `-D warnings`、debug 编译与独立 identifier 的 debug no-bundle 构建、release cargo check 通过；release 没有进入实验模式的原生模块。
- Windows/WebView2 **12 组隔离检查通过**：启动普通；开发面板进入/返回与主区不重叠；Owner 后故障回滚；延迟回读/show/重复 prepare 门禁/普通单实例唤醒；原生样式故障注入先记录再回滚；hide/show 实际样式覆盖后明确回滚；5 轮重复/幂等进入退出与区域 roundtrip；置顶互斥与进入前置顶恢复；外部 Recover；实际等待 120 秒自动回退；桌面模式正常关闭并重启普通；无开关拒绝进入。
- 本地原始证据：`.cache/sl006-b1-1793954692932/evidence.json` 及同目录 `sl006-host-diagnostics.jsonl`。包含 main-created、prepare-completed、enter-requested/completed、延迟样式与失配回滚前后；不公开原生句柄日志。
- Markdown 本地链接目标、git diff --check、PowerShell 启动脚本语法解析通过。已更新忽略目录中的验收 debug exe；不需要安装。


本轮使用独立 `.cache/sl006-b1-*` 数据目录和 WebView profile，Rust 数据测试使用内存/临时文件；未读取或修改真实用户库。成功的独立 Owner PoC 只读，main.rs 与 tauri.conf.json 的 SHA256 和 B1 报告一致，未修改它。

真实快捷键尝试的前台归属检查拒绝执行主测试，未取得 Win+D 通过证据；临时试验的清理分支误发一次恢复按键，已停止该试验，不将其作为验证结果。Alt+Tab 未执行，不会用原生样式断言替代用户实际选择器观察。

## 重新验收与恢复

关闭旧 B1 测试窗口后，在仓库根目录运行（仅 debug exe，不生成安装包）：

```powershell
.\scripts\sl006-b1-dev.ps1 -Build
# 后续打开已构建版本
.\scripts\sl006-b1-dev.ps1
# 主窗不可见时从另一终端执行
.\scripts\sl006-b1-dev.ps1 -Recover
```

打开调试区确认 `revision=SL-006-B1-R1`。在 120 秒内进入桌面，等至少 3 秒，确认 modeActual=desktop、Owner=Progman、ownerVerified=true、minimizeBox=false、toolWindow=true、appWindow=false、minimized=false、windowVisible=true、topmost=false、regionActive=false。

先点“记录 Win+D 前”，实际按 Win+D，观察是否仍可见；再按一次复原，并点“记录 Win+D 后”。测试 Alt+Tab 是否没有日历，同时检查 Explorer 自然遮挡、返回桌面、中文输入和任务编辑。任何失败保留日志，不上传私人数据库或桌面照片。超时、回滚或失败时实际模式必须显示普通/不一致及原因，不能显示桌面成功。最后返回普通，确认最小化、Alt+Tab、置顶、位置尺寸与任务编辑正常。

外部 Recover 与 120 秒回退保留。事件循环挂死时两者不能保证救援，可在任务管理器核对独立 `.cache/sl006-b1-bin/starry-list.exe` 后仅结束该测试进程，再 Recover 普通启动；不要操作 Explorer 或其他应用。1412 退出日志仍未定位，不能据本轮退出状态宣称修复。完成本轮后停在 R1，等待用户重新验收，不开始 B2。


## 2026-11-07 R2 用户复验续记

用户确认 Win+D 留存、Alt+Tab 隐藏已通过；但无点击及点击两组连续两次 Win+D 均不能恢复其他软件，点击日历会越过普通应用。当前状态更新为 **Development / In Review — Z-order 与 Win+D 恢复存在阻断缺陷**。R2 分开记录两项缺陷并仅做隔离调查，未获得七项全部通过的候选，不改正式宿主；详见 [R2 记录](SL-006-B1-R2-RESTORE-ZORDER.md)。本段不覆盖 R1 历史。
