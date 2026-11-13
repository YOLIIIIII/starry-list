# SL-006-B1-R3：bottom 桌面模式最小移植

2026-11-07（Asia/Shanghai）。状态：**Development / In Review — 等待 B1-R3 正式日历实机验收**。本轮不进入 B2、不 commit/push、不创建安装包或发布；真实用户数据库未访问。

## 授权和成功方案的精确映射

用户明确确认 R2 `-Case bottom` 的六项实机行为通过：第一次 Win+D 日历留存、第二次恢复其他软件、Alt+Tab 隐藏、普通窗口自然遮挡、点击日历不越过前方普通窗、WebView2 按钮/键盘/中文 IME 正常。据此明确批准 R3 最小移植。这个证据属于研究原型；正式日历仍须重新体验。

实际读取 [R2 main.rs](../../research/sl006-r2-probe/src/main.rs) 与 [启动脚本](../../scripts/sl006-r2-manual.ps1) 后确认，bottom **确实设置 Progman Owner**。不能把它误读为“无 Owner + bottom”，也不能只给旧 R1 多加一个置底调用而保留其全部额外操作。

| 阶段 | 已通过的 R2 bottom | 正式 R3 对应 |
| --- | --- | --- |
| 准备 | 创建隐藏、minimizable=false 的合成窗 | 已显示的普通主窗先隐藏；关置顶，用 Tauri set_minimizable(false)，不永久改正式配置 |
| Owner | 首次 show 前设自身 Owner=Progman | 保存原 Owner，隐藏时设置自身 Owner=Progman |
| 层级 | Owner 后、show 前 set_always_on_bottom(true) | 同顺序调用同一 Tauri 正式接口；不增加原生置底定时器 |
| 显示/样式 | show 后 TOOL=true、APP=false，再 refresh | 同顺序应用并回读 MIN/TOOL/APP/Owner/TOPMOST |
| 焦点 | 进入步骤没有主动 focus | 无进入时抢焦点，输入策略不添加 NOACTIVATE |
| 旧 R1 额外操作 | 没有 set_skip_taskbar | 删除旧 R1 进入/退出中的 skip-taskbar 调用，按成功组合控制工具样式 |
| 返回普通 | 研究进程结束自有窗口 | 先 Tauri set_always_on_bottom(false)，再恢复 Owner/最小化/扩展样式/进入前置顶，最后 show 与样式回读 |

主要区别是普通主窗必须保持普通模式可最小化，因此运行时关闭能力，并检查实际 WS_MINIMIZEBOX；不能永久把 tauri.conf.json 配成不可最小化。正式窗口透明、可缩放、材质和完整日历区域均保持现状。

## 修改文件

- [desktop_host.rs](../../src-tauri/src/desktop_host.rs)：加入受控 bottom 请求状态，进入顺序与退出解除；失败注入放到 bottom 成功之后，验证约束能回滚；新增自有窗口实际顺序诊断和显式隔离测试辅助窗。
- [desktop-host-debug.tsx](../../src/desktop-host-debug.tsx)：显示 R3 / bottom 标识，继续展示原生状态与错误。
- [sl006-b1-dev.ps1](../../scripts/sl006-b1-dev.ps1)：R3 标识；修复原 finally 中重复创建旧数据目录/打印启动提示的问题，环境变量恢复只做恢复，保留 Recover。
- [sl006-b1-smoke.mjs](../../scripts/sl006-b1-smoke.mjs)：新增真实自有 HWND 层级验证、解除后可上浮验证、几何不变、并发重复转换；原故障/外部恢复/超时/重启检查保留。
- 需求池/路线图/决策/验证及研究文档只补充 R3；原有未提交工作全部保留。

`lib.rs`、`platform.ts`、`App.tsx` 本轮没有新增修改；审计其已有主线程 IPC、prepare 一次性门禁、单实例桌面模式跳过 show/focus、窗口状态插件启动跳过 main，沿用已有协调。没有增加 capability、依赖、数据库迁移、备份字段、任务/饮水/星星/星河/美术修改。

R2 成功源码及配置/启动脚本保持原字节。研究源码原本对宿主模块有 path 引用，因此它的 `b1` 变体未来重新编译会引用最新宿主；成功 `bottom` 分支自己的实现没有改动。本轮不重新构建/覆盖 R2 exe。

## 状态、诊断和恢复审计

所有转换在原有主线程 IPC 与 HOST 锁下串行执行；前端 busy 禁重复操作，后端仍验证重复进入与并发请求。保存快照才开始修改；故障后尝试逐项恢复并保留错误。解除 bottom 在所有 Owner/样式/置顶恢复之前执行；解除失败不允许清除恢复快照或继续声称普通模式完成。超时、退出和独立恢复共用同一恢复函数。

新增 bottomRequested、bottomApiApplied、bottomReleased，分别表达本轮请求与 Tauri 调用结果/恢复状态；**这些字段不是 Windows 的 bottom 原生样式位，也不是行为证明**。Tauri 没有 is_always_on_bottom getter，本轮没有伪造回读。实际层级由 ownZOrder 记录同进程 Tauri 窗口和显式测试辅助窗的全局排名（仅保存自有标签/排名，不记录其他应用标题或 HWND），foregroundIsMain 用于区分 API focus 与真实前台。

隔离测试创建两个由同进程拥有的 STATIC 普通辅助窗，能得到主窗与辅助窗的真实顺序；其创建/关闭只在 debug + 开发开关 + 独立测试数据目录下接受显式测试 IPC，普通用户没有测试 UI 入口。测试清理只关闭自己的辅助窗。正常日历运行没有辅助窗时 ownZOrder 不足以单独证明对所有其他软件的层级，必须依赖用户可见行为验收。

日志仍追加在独立测试目录 `sl006-host-diagnostics.jsonl`，包括请求/实际模式、Owner/HWND、MIN/TOOL/APP/TOPMOST、区域、bottom 状态、实际顺序、转换/失配前后与每秒采样。watchdog 每秒只诊断，120 秒恢复，不周期性设置 Z-order，不模拟快捷键，不操作用户其他软件。

默认关闭、仅 Windows debug 显式开关及绝对测试目录可进入；release 原生实验模块不编译。模式不持久化，启动默认普通；旧 always_on_top 设置继续有效。显示/隐藏导致 TOOL 样式失配时，沿用明确错误与回滚，不静默修补后宣称成功。完整窗口区域策略不变。

## 自动化验证

TypeScript、全仓 ESLint、Vite 生产构建通过（Zod 上游 PURE 注释提示保留）。前端 `npm test -- --maxWorkers=1 --testTimeout=15000`：16 文件 **216/216 通过**，未修改既有测试断言/超时配置文件；本轮命令显式使用 15 秒。Rust fmt、**29/29 测试**、Clippy `-D warnings`、release cargo check 通过；独立 identifier、嵌入前端的 debug/no-bundle 编译通过。release 未构建安装包，实验 Win32 模块不编译进入 release。

最终嵌入前端构建的 **13 组完整隔离检查全部通过**，包含实际等待 120 秒自动恢复；证据 `.cache/sl006-b1-1794040578348/evidence.json` 及同目录原生诊断日志。真实层级、普通恢复后的约束解除与几何不变、快速重复转换、外部 Recover、关闭重启等均重新执行。该结果不包含任何模拟系统快捷键。

本轮原型源码/配置/手工启动脚本与开始前基线逐字节相同；lib.rs/platform.ts/App.tsx 也与本轮基线相同。Markdown 本地链接、PowerShell 脚本语法解析及 git diff --check 通过。所有 GUI 运行均使用独立 `.cache/sl006-b1-*` SQLite/窗口状态/WebView profile；Rust 数据回归只使用内存或临时文件。没有访问正式用户库。

首轮隔离 quick 运行通过以下检查（本地 `.cache/sl006-b1-1794040270788/evidence.json`）：

1. 普通→桌面→普通，开发面板进入/返回，主区不被面板覆盖。
2. bottom 已启用后的故障注入，正常恢复 MIN/Owner/扩展样式并解除约束。
3. 两自有普通辅助窗在前；三轮 show/focus 后主窗仍在二者后方；返回普通后主窗确实可成为前台并升到辅助窗之前。外部位置/尺寸 roundtrip 相等。这比检查 API 返回值或 topmost=false 提供更多层级证据。
4. 延迟采样、原生 show、重复 prepare 门禁、单实例唤醒不意外改变桌面模式。
5. 原生样式失配先记录再回滚；隐藏/显示若重写工具样式则明确失败并恢复。
6. 五轮重复/幂等切换、完整区域 roundtrip，以及四个并发重复 enter/normal 请求。
7. 桌面/普通/置顶互斥，并恢复进入前原有置顶；外部 Recover 不需点击主窗口。
8. 桌面中正常关闭后重启普通、无开关拒绝进入。

这些是原生 HWND / API / WebView2 IPC 或 DOM 检查，不是物理鼠标或实体按键认证。正式主窗真实点击任务、双 Win+D、Alt+Tab、IME、遮挡/全屏/设备矩阵等待用户验收。研究原型实机通过不自动继承为正式产品通过。

## 正式日历验收入口

本轮保留独立 debug exe；最终构建完成后可以直接打开（仓库根目录 PowerShell）：

```powershell
.\scripts\sl006-b1-dev.ps1
# 从源码重建，仅 debug/no-bundle，不生成安装包
.\scripts\sl006-b1-dev.ps1 -Build
# 窗口不可见时，在另一终端恢复，不重建
.\scripts\sl006-b1-dev.ps1 -Recover
```

面板确认 revision=SL-006-B1-R3；进入后 Owner=Progman、minimizeBox=false、toolWindow=true、appWindow=false、topmost=false、bottomApiApplied=true、regionActive=false。120 秒到期会返回普通模式，测试每组行为前核对仍在桌面模式。

先测试连续两次 Win+D（中间不点击），其他软件应能恢复；再测点击日历后的遮挡顺序、Alt+Tab、快速新增/编辑抽屉/任务保存、中文 IME 和键盘、拖动/缩放、原位置尺寸恢复、置顶切换。再验证从另一终端 Recover、等待 120 秒及关闭重启。不要以 bottomApiApplied=true 代替这些观察。

恢复失败或事件循环挂死时，现有同进程机制不保证救援；仅确认独立 `.cache/sl006-b1-bin/starry-list.exe` 后结束该测试进程，再 Recover 普通启动，不操作 Explorer 或其他软件。1412 退出日志仍未定位，不依据正常退出码宣称修复。完成本轮后停下，不进入 B2。


## R4 用户复验续记（2026-11-07）

用户确认 R3 日历留存、Alt+Tab 隐藏、点击保持底层、中文输入/任务编辑通过；但无中途点击时第二次 Win+D 不恢复其他软件，Win+Shift+M 可恢复。普通模式连续两次 Win+D 正常。状态更新为 **Development / In Review — Win+D 恢复阻断**，详见 [R4 被动诊断](SL-006-B1-R4-PASSIVE-RESTORE-DIAGNOSIS.md)。原型曾通过不推翻此次正式实机失败，R4 未确定根因，不改正式实现。
