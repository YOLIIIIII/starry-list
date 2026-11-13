# SL-006-B1 桌面宿主受控集成

日期：2026-11-06（Asia/Shanghai）。状态：**Development / In Review — 实机验收失败，R1 修复待复验**。没有 Commit / PR / Issue、push、安装包、Tag 或 Release。

## 依据与范围

已实际访问用户指定的独立 Owner PoC，读取最终 `src/main.rs`、`tauri.conf.json`、`Run-Probe-AltTab-V1.ps1` 及其 Region / Style / Fixed 启动链。未把早期失败的 WS_MINIMIZEBOX 补丁当作最终方案。读取时 SHA256：

| 文件 | SHA256 |
| --- | --- |
| src/main.rs | 58D21E3C09F41FBC548813B431346D1D07E5B3ED5371ED2864301CC165FAC418 |
| tauri.conf.json | CBFEA01ABB3D02EF6E056C27CDF56EA99128A7D959A9905968701C1BDF640E96 |
| Run-Probe-AltTab-V1.ps1 | C7DC3F38E95DF4D44B7F5EFE5AC78F0411FEF820FF02C33AC662F691C709F233 |

用户报告在 Windows 11 / 200% DPI 实测 Progman Owner、Win+D、Alt+Tab、Explorer 自然遮挡、中文输入及退出恢复通过。这是独立原型的用户实测证据，不是本轮正式日历验收。旧 [SL-006-A 报告](SL-006-WINDOWS-DESKTOP-RESIDENCY.md) 的结论 C 及失败历史完整保留；新证据改变技术可行性判断，用户据此明确授权 B1。

开始前 git status 已存在 CHANGELOG、DECISIONS、PRODUCT_BACKLOG、ROADMAP、USER_GUIDE、VALIDATION、galaxy README 的未提交修改，以及 design-references、SL-023-B/C 报告/截图/原型和两个 refined 脚本。本轮没有清理、暂存、提交或覆盖这些工作；共用规划文档只局部补充 B1。

## 修改文件

- 新增 `src-tauri/src/desktop_host.rs`、`src/desktop-host-debug.tsx`、`scripts/sl006-b1-dev.ps1`、`scripts/sl006-b1-smoke.mjs` 及本报告。
- 修改 `src-tauri/src/lib.rs`、`src/platform.ts` 与 `src/App.tsx` 的窗口协调及开发入口。
- 局部同步 PRODUCT_BACKLOG、ROADMAP、DECISIONS、VALIDATION；旧研究报告只追加后续证据。其余既有工作未清理或纳入本任务。

## 原型到正式结构

| 原型机制 | B1 实现与区别 |
| --- | --- |
| 自身 GWLP_HWNDPARENT → Progman | [desktop_host.rs](../../src-tauri/src/desktop_host.rs) 保存 Owner，拒绝 WS_CHILD，校验宿主类名、句柄与 Owner 回读；不调用 SetParent、不修改 Shell |
| 创建层 minimizable=false | 正式配置保持原样；切换时 Tauri set_minimizable(false)，show 后读取 WS_MINIMIZEBOX，失败即回滚。这条运行时路径必须在正式主窗单独验证 |
| show 后 TOOLWINDOW / 清 APPWINDOW | 进入时先关置顶、禁最小化、设置 Owner、show，再设置扩展样式并刷新；校验 Owner / MIN / TOOL / APP / TOPMOST |
| SetWindowRgn 固定面板 | 默认无掩码，完整日历；开发按钮仅做当前完整物理窗口区域的设置、回读、立即清除。隐藏独立测试 HWND 验证窄矩形包含/排除点，未复制原型固定宽度 |
| 全局原子状态与超时退出 | UI 线程串行接口、保存快照、失败逐项恢复、失败快照保留重试；120 秒或宿主/样式失效后返回正常状态 |

[lib.rs](../../src-tauri/src/lib.rs) 仅负责 IPC 调度、生命周期、单实例恢复与 watchdog；[platform.ts](../../src/platform.ts) 在 prepareWindow 完成 show 后发 ready，置顶统一经后端协调。已有 always_on_top 不迁移、不新增 window_mode。退出桌面恢复进入前置顶偏好，点击置顶操作则先恢复再应用用户新值。

[desktop-host-debug.tsx](../../src/desktop-host-debug.tsx) 在页脚前提供可折叠开发区，占正常布局空间，不覆盖日历/编辑/设置；禁用环境隐藏且停止轮询。Owner、最小化、工具/APP 窗口、置顶、区域及错误均可查看。

Windows debug 编译时才包含宿主 Win32 模块；显式 `STARRY_LIST_DESKTOP_HOST=1` 且有绝对 `STARRY_LIST_TEST_DATA_DIR` 才可进入。release 不包含该模块，IPC 不能进入实验模式。普通配置、Cargo 依赖、capability 均未增加权限。没有修改 domain、数据库、迁移、备份协议、任务/星星/饮水/星河与日历视觉。

## 资源与恢复

仅处理从主窗口获得且仍存活的自身 HWND，恢复时再比对保存 HWND。Win32 零返回与 LastError 分开检查；SetWindowLongPtr 成功后回读。进入前遇到已有区域拒绝覆盖。HRGN 用 RAII 管理，SetWindowRgn 成功才转交 Windows；失败由 Drop 释放，读取副本单独释放。退出清空区域、恢复 Owner/最小化/扩展样式/置顶并回读；任一步失败仍尝试其他步骤，保留快照供重试。

桌面模式普通单实例唤起不 show / focus；`--sl006-safe-normal` 显式恢复可 show、unminimize、移回 (80,80) 并聚焦。关闭请求及应用退出前也尝试恢复。未持久化桌面模式，重启从正常模式开始。

开发验收启动（仓库根目录 PowerShell；本轮已保留隔离 debug exe，可直接省略 -Build 打开）：

```powershell
# 只构建隔离 identifier 的 debug exe，不创建安装包；关闭旧 B1 测试进程后运行
powershell -ExecutionPolicy Bypass -File scripts/sl006-b1-dev.ps1 -Build
# 以后打开同一个独立测试数据目录
powershell -ExecutionPolicy Bypass -File scripts/sl006-b1-dev.ps1
# 在另一终端恢复，不需要点击主窗口，也不需要重建
powershell -ExecutionPolicy Bypass -File scripts/sl006-b1-dev.ps1 -Recover
```

[启动脚本](../../scripts/sl006-b1-dev.ps1) 将独立标识构建复制到忽略的 `.cache/sl006-b1-bin/`，使用 `.cache/sl006-b1-manual-data/` 的 SQLite、窗口状态与 WebView profile。恢复启动关闭本次新进程的开关，若旧实例存在通过单实例参数恢复旧窗口；若不存在则普通启动。

事件循环或进程挂死时同进程 watchdog 与单实例参数不保证有效。此时仅在任务管理器确认 B1 独立 exe 的文件位置后结束该测试进程，再用 Recover 普通启动；不要结束 Explorer 或其他 Starry List 实例。本轮不主动执行 Explorer 重启。

## 可执行验证

使用仓库 Node 24 与本地 Cargo 缓存。测试库均为临时目录或内存；没有打开真实用户 starry-list.db。

实际结果：

- TypeScript、ESLint、前端生产构建通过；默认系统 Node 过旧导致首轮 ESLint structuredClone 设施失败，切换仓库 Node 24 后通过。
- 默认 5 秒超时的两轮 Vitest 各 212/213 通过，各有一个不同的既有 UI 测试超时（备份确认 / 字号重载）；未修改断言，最终使用单 worker / 15 秒超时复跑，**15 个文件、213/213 测试通过**（205.82 秒）。默认超时失败仍保留，不称默认 npm run check 全绿。
- Rust fmt、29 项测试（27 既有 + 2 原生 HWND 隔离测试）、Clippy `-D warnings`、debug 编译与独立 identifier 的 debug no-bundle 构建通过；release cargo check 通过，release 未生成安装包。
- 真实 Windows/WebView2 IPC：启动普通、Owner 后故障回滚、5 轮重复/幂等转换与区域 roundtrip、置顶互斥及进入前置顶恢复、第二实例外部救援、120 秒自动回退均通过。本地证据 `.cache/sl006-b1-1793939202398/evidence.json`。
- 补充 quick 运行重复上述转换（不再等待 120 秒），并通过桌面模式正常关闭/重启普通、无开关拒绝进入。本地证据 `.cache/sl006-b1-1793939406415/evidence.json`。
- 最终嵌入前端构建的 quick 检查也通过开发面板按钮进入/返回与 DOM 布局不覆盖 main；证据 `.cache/sl006-b1-1793939578841/evidence.json`。该按钮测试是 CDP/DOM 测试，不冒充物理鼠标认证。
- 首次 smoke 发现旧构建未包含最新 identifier 状态字段，标识断言中止；重新编译后再跑通过。失败不计通过。
- 这些是真实 HWND / IPC 状态验证；没有自动按 Win+D / Alt+Tab，没有执行真实中文 IME、Explorer 重启或认证完整日历交互。

可复现主命令：

```powershell
$env:PATH = "$(Join-Path (Get-Location) '.tools/node-v24.21.0-win-x64');$env:PATH"
$env:CARGO_HOME = Join-Path (Get-Location) '.cache/cargo'
npm run typecheck
npm run lint
npm test -- --maxWorkers=1 --testTimeout=15000
npm run build
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo test --manifest-path src-tauri/Cargo.toml --locked --offline
cargo clippy --manifest-path src-tauri/Cargo.toml --locked --offline -- -D warnings
cargo check --manifest-path src-tauri/Cargo.toml --release --locked --offline
# 独立标识 debug --no-bundle 构建后
node scripts/sl006-b1-smoke.mjs
```

[smoke 脚本](../../scripts/sl006-b1-smoke.mjs) 使用唯一 `.cache/sl006-b1-*` 数据目录与 WebView profile，通过真实 WebView2 IPC 检查启动普通模式、Owner 后故障回滚、重复/幂等切换、区域回读/清除、置顶互斥与恢复、外部恢复、120 秒自动回退。结果与原始日志只保存在忽略的本地 evidence.json；不截图私人桌面。新增 Rust 测试在隐藏的自建 HWND 验证区域几何及句柄转交/失败清理、样式回读与不变量拒绝，各重复 50 次。

## 用户本机待验收

每次进入前打开开发区；120 秒自动回退后可以重新进入。只用独立测试数据，不导入私人备份。

1. 普通启动：能最小化；打开/关闭置顶均正常；切换桌面时看到 Owner=Progman、minimizeBox=false、toolWindow=true、appWindow=false、topmost=false、regionActive=false。
2. Win+D 两次、Alt+Tab 切换、Explorer/浏览器自然遮挡、回桌面可见；记录真实观察，API 回读不代表通过。
3. 桌面模式中总览/专注、日历视图切换、快速新增、长任务编辑、中文输入法候选/组合、菜单/抽屉/设置/备份文件对话框、拖动与八方向缩放；检查无裁剪、焦点异常或草稿丢失。
4. 点区域接口验证后仍能操作所有控制；没有声称透明处可点桌面。返回普通后 Owner、最小化、工具样式和完整区域恢复；连续切换与置顶互斥。
5. 遮住主窗口后从另一终端执行 Recover；不点击主窗也能恢复。保持桌面模式等待超过 120 秒应自动恢复；关闭重启默认正常。
6. 其他显示器/混合 DPI、全屏、锁屏/解锁、休眠后恢复及不同 Windows 版本待验收。Explorer 自然异常与恢复仅在可丢弃的隔离环境测试，不在用户桌面主动重启 Shell。

## 已知风险与 B2

Progman Owner 依赖 Shell 实现，系统更新、Shell 异常与窗口销毁顺序仍有兼容风险；原型的创建层 minimizable=false 与正式窗口运行时切换存在差异，必须分别验收。watchdog 只检测并恢复，不持续设置 Z-order。扩展样式可能被后续 Tauri 操作重写，检测失配会降级普通模式。

既有 `Chrome_WidgetWin_0 Error = 1412` 尚未定位。1412 表示类仍有打开窗口时的类注销问题，可能涉及 WebView2 子窗/事件循环清理顺序；这只是调查假设，不能据此归因于 Owner 或宣称修复。B1 在退出前恢复自身状态有助于减少退出时的外部关联，但不能证明解决该日志。本轮隔离 smoke 正常退出的 stderr 为空，未捕获该错误，不能证明已修复。1412 数值已与本地锁定 Windows bindings 的 ERROR_CLASS_HAS_WINDOWS 常量核对。须对照无宿主/有宿主的正常退出日志、进程残留与下次启动，并单独排查原生材质和 WebView2 子窗销毁顺序。

B2 建议先设计布局到物理区域的映射及缩放/DPI/圆角/菜单弹窗生命周期，保留恢复入口与完整区域降级，单独验收实际透明处命中。持久化 window_mode、备份兼容与正式设置入口另行设计授权；先补足 B1 正式日历交互、Shell 生命周期和设备矩阵，再决定产品开放范围。


## B1-R1 实机缺陷续记（2026-11-06）

用户验收发现 Win+D 收起、Alt+Tab 仍出现，返回普通可用。前述 B1 自动化通过只覆盖当时的 API/原生属性检查，没有认证这两项。R1 增加入场隐藏/Owner/任务栏身份转换、prepare 一次性门禁、请求与真实状态区分、生命周期及延迟采样和失配回滚。完整根因边界、修复文件和重新验收步骤见 [R1 缺陷分析](SL-006-B1-R1-DESKTOP-HOST.md)。A 历史不覆盖，B1 不 Done，不进入 B2。


## 2026-11-07 B1-R3 当前开发续记

后续用户实机确认 R2 `bottom` 六项行为通过并批准正式 debug 主窗最小移植。R3 使用原型实际的 Progman Owner + 禁最小化 + Tauri bottom + show 后 TOOL 组合，退出首先解除 bottom；旧 R1 额外 skip-taskbar 不再叠加。当前状态 **Development / In Review — 等待 B1-R3 正式日历实机验收**；本报告前述结论是历史，不覆盖原实测/未验证记录。实现、验证和恢复入口见 [R3 记录](SL-006-B1-R3-BOTTOM-INTEGRATION.md)。未进入 B2，未发布。
