# SL-006-B1-R8：正式集成 Child Desktop Host

2026-11-07开发记录；2026-11-13验收更新（Asia/Shanghai）。**SL-006-B1: Accepted — Physical Acceptance Passed**。

用户在R8正式日历确认六项全部通过：驻留、双Win+D恢复、Alt+Tab隐藏、遮挡/点击不浮起、真实中文输入与任务保存、返回普通并正常关闭。**Win+D restoration blocker: Resolved in R8 Child integration**。冻结WS_CHILD + SetParent；B2: Not Started。未宣称全量前端、兼容矩阵和发布验证通过；[收尾与提交范围](SL-006-B1-ACCEPTANCE-FINALIZATION.md)。下述2026-11-07自动化与当时待验收表述保留开发时点证据，当前状态以本段为准。

2026-11-07开发时点：用户已确认R7 Candidate A六项通过并授权迁移；当时完成正式日历集成与自动化，正式日历实体行为待验收。2026-11-13用户已确认正式R8六项通过，B1核心功能验收关闭；此新证据独立于R7及自动化，不代表全部发布验证完成。

## 迁移边界与结构

先执行git status，读取现有正式/R7源码、需求池/路线图/决策、插件实现和验证记录后实施。旧 `desktop_host.rs` 保留原文；R2–R7研究实现和报告不覆盖。新增原生核心与正式协调层，lib通过模块路径切换到新协调层，不把原型main.rs覆盖到正式应用。

| 文件 | 本轮作用 |
| --- | --- |
| `src-tauri/src/desktop_child.rs` | 从已验收R7原生实现移植；Shell识别、DPI校验、Child转换、回读/回滚、区域底层接口及9项原生测试 |
| `src-tauri/src/desktop_host_child.rs` | 正式UI主线程串行协调、准备门禁、置顶恢复、正常窗口状态保存、WebView通知、120秒保护、Shell/显示器失效回退 |
| `src-tauri/src/lib.rs` | 选用新模块；注册数据库后才创建lifeline；单实例/退出协调；开发态插件自动采集置空；隔离App ID保护 |
| `src/platform.ts` | 初始化恢复改走受控Rust入口；最小化/调整尺寸先恢复普通模式，不在Child上执行框架样式操作 |
| `src/desktop-host-debug.tsx` | 保留原开发面板，标记R8 Child，恢复异常提示可见；不重画日历 |
| `src-tauri/capabilities/default.json` | 移除前端直接window-state插件权限；通过现有window_host受控恢复，未新增宽权限 |
| `src/platform-lifecycle.test.ts` | 初始化顺序/重复准备/失败处理及窗口操作前恢复，5项测试 |
| `scripts/sl006-b1-dev.ps1` | 保留同一开发/Recover入口；R8独立exe、App ID、数据与profile；内部BuildOnly用于自动化 |
| `scripts/sl006-r8-smoke.mjs` | 正式应用独立数据集成烟测，不发送系统快捷键 |
| `docs/PRODUCT_BACKLOG.md`、`docs/ROADMAP.md`、`docs/DECISIONS.md`、`docs/VALIDATION.md` | 追加正式Child迁移、证据、待实体验收状态；历史不删除 |

SQLite schema/迁移、Settings/备份JSON版本、domain、任务组件、星星/饮水/星河、美术、生产tauri.conf.json和依赖未变。`always_on_top`仍有效，不新增持久化window_mode。App.tsx业务流程保持本轮开始时的字节内容。

### R7 → 正式应用差异

| 项目 | R7 | 正式R8处理 |
| --- | --- | --- |
| 创建 | 合成620×450、无装饰、不透明WebView | 使用原980×680配置、透明/无装饰、既有材质及尺寸/位置恢复；不永久禁最小化 |
| Window关系 | 自己的WS_CHILD + SetParent到验证图标宿主 | 相同结构/顺序；不使用Progman Owner或alwaysOnBottom |
| Shell选择 | Progman与同进程WorkerW的实际DefView/List类树 | 保留，必须唯一匹配、PID/类/直接父链及Explorer镜像验证；不创建WorkerW |
| 转换 | 隐藏自身→Child样式→SetParent→UISTATE→定位/显示→回读 | 保留；普通/置顶进入前先保存正常状态并关闭临时置顶，退出恢复原置顶语义 |
| WebView | 同一个合成页面，异常时重建 | 正常切换保持同一主WebView和React树；故障销毁才重建普通主窗、重载已保存SQL任务 |
| 坐标 | 屏幕物理矩形映射到Shell client | 保留，越界拒绝；DPI/拓扑变化回普通并保守定位，不静默继续旧坐标 |
| 状态插件 | 没有 | 开发宿主开启时自动采集flags为空；只在原生确认普通窗口时显式保存原格式 |
| 恢复 | 文件请求+lifeline | 使用已有单实例Recover参数；隐藏about:blank lifeline只用于异常重建，无第二个日历/数据库前端 |

普通切换前后实际HWND、页面标记和未保存编辑抽屉保持；不销毁/重载主WebView、不重新加载任务。隐藏/显示引发的既有焦点处理仍保留。Child没有NOACTIVATE；本轮没有通过禁焦点牺牲IME，也没有主动聚焦/恢复其他软件。

## 进入、退出与保护

进入：准备完成且非最大化/全屏→确认/保存正常窗口状态→记录原置顶→临时关置顶→验证自身顶层无Owner、Shell类树与身份→核对DPI context及实际DPI数值→保存样式/UISTATE/物理矩形→隐藏自身→设置WS_CHILD、清WS_POPUP/顶层框/MIN，TOOL/清APP/TOPMOST→仅对自己的HWND SetParent→同步自己的UISTATE→映射并定位自身child到图标视图前方→验证Parent、Owner=NULL、样式、DPI、范围→通知自己的WebView2祖先位置变化。

退出：隐藏自己→SetParent(NULL)→恢复完整STYLE/EXSTYLE/UISTATE/原物理矩形→非激活式显示→原生校验通过才清快照→恢复进入前置顶状态→通知WebView2→显式保存正常位置。失败保留可重试状态、明确报错。新主窗口默认走普通初始化，仅沿用原有置顶偏好，不恢复Child。

模式命令统一主线程/锁串行；实际模式由原生Parent/Owner/STYLE/EXSTYLE等决定，不能仅靠ACTIVE标记。面板同时保留请求/实际模式、Parent类/句柄、Owner、CHILD/POPUP、MIN/TOOL/APP、DPI/context、可见/最小化、区域、兄弟排名和错误/回退原因。`bottomApiApplied=false`，没有底层bottom循环。

Win32/COM可能重入窗口回调，协调层使用try_lock拒绝转换中的重入，避免在同一UI线程等待自身锁；正常IPC由UI线程顺序执行。关闭请求若未能恢复普通状态则阻止关闭并记错，不销毁仍待恢复的窗口。置顶恢复尚未通过原生回读时标为inconsistent/recoveryPending，保留原置顶值供普通/Recover重试，不伪报转换成功。

### window-state与单实例

审计锁定插件发现：filter/denylist只影响window-ready注册，不是运行时暂停接口；插件退出还会遍历缓存更新窗口状态。R8不以临时denylist假装隔离。

仅当Windows debug、显式 `STARRY_LIST_DESKTOP_HOST=1` 且设置绝对测试目录时，将插件自动flags置空（包括退出自动采集），保留其缓存/文件格式和初始化恢复。Rust只在已准备、非转换、非Child、Owner=NULL、HWND有效时显式save(位置/尺寸/最大化)。进入前及正常恢复后保存，Child的移动/缩放不写入普通状态。

前端直接save/restore插件权限移除，避免普通IPC绕过Child保护；初始化restore经window_host，只在prepare门禁内运行。开发门禁关闭及release构建仍用原插件自动采集flags；release没有Child原生模块，环境变量或普通IPC不能启用。

普通单实例唤醒沿用show/focus；Child状态跳过show/focus并记录。显式Recover才解除Parent并恢复普通状态，不需要点击不可见主窗。其后按可用显示器保守定位，保存校验后的正常坐标。最大化/全屏不强行迁移，明确要求先还原普通大小。

### Shell、DPI及退出

每秒安全检查仅在显式开发门禁下存在，检查当前Shell身份/类树、样式、DPI与显示器拓扑，不依赖R4/R5/R6观察器。正常情况下不写位置、show、focus或Z-order；只有超时、失配才回普通。不发送特殊Shell消息，不写Shell窗口属性、不操作Explorer进程。

当前窗口与宿主必须同时满足DPI context比较相同、DPI数值非零且相同；SetParent后再次验证。附着中变化则回普通，不将API成功视为DPI没有变化。不同缩放的跨屏附着保守拒绝。显示器变化后普通窗口尽量落在可用工作区；极小工作区只保证标题控制可达，不承诺自动重排日历。

Shell父窗销毁可能连带销毁自己的child。隐藏lifeline保持事件循环，失效HWND不再写入，随后按原主窗配置重建普通WebView；数据库状态已注册，保存任务可重载。**未保存的DOM草稿在这种故障重建下可能丢失**，面板外显示提示。正常切换不会走此重建路径。

正常关闭会先退出Child；实际主窗销毁且已非Child时标记shutdown并退出进程，不被lifeline留在后台，也不让已排队tick重新建窗。异常Child销毁才保留lifeline重建。

## 集成中发现并修复的问题

1. **数据库注册竞态**：早期把lifeline创建放在Database管理前，创建WebView2可能重入处理主页面IPC。原件 `.cache/sl006-r8-smoke-1794062603417/failure.json` 中Rust load_snapshot已成功，而DOM停留“重试连接/等待本地数据库”。将Database注册移到任何新增WebView创建前，随后重复启动/异常重建/重启验证通过；没有加盲目延时或重试业务来掩盖。
2. **普通关闭被lifeline阻止退出**：早期集成烟测出现normal close timeout。补上正常Destroyed退出及shutdown标记；异常Child销毁仍可重建，两个路径分别验证。
3. **额外区域门禁不适用**：迁移时额外增加的“存在区域就拒绝进入”在快速恢复/重入中误拒绝。R7原机制不改日历区域，已移除此新增门禁，保留原生区域回读和受控完整区域接口。区域位不被虚报为CSS透明穿透；不实现B2。
4. **独立构建入口**：普通cargo build可能使用devUrl/生产identifier，不作为验收构建。增加启动前隔离ID保护，测试数据配生产identifier会在单实例/数据库初始化之前拒绝；正式开发入口使用Tauri debug/no-bundle和独立ID。内部增量构建只复用已构建前端，不跳过源代码验证。
5. **置顶恢复原生失配**：收尾重复烟测曾出现框架已设置true、原生TOPMOST仍false，记录在 `.cache/sl006-r8-smoke-1794064358061` / `1794064570064`。强制框架false→true也未稳定消除；Tao的apply_diff同时改EXSTYLE并调用带ASYNCWINDOWPOS的层级操作，不能把缓存或返回成功当实际Z-band证明。现在记录进入前原生置顶位；进入前/返回普通后，先用Tauri同步偏好，再对自己的无Owner普通HWND执行**一次**同步HWND_TOPMOST/NOTOPMOST恢复并回读，成功才清恢复状态。该操作不用于Child，不定时、不激活、不动其他HWND，位置尺寸保持；不是桌面bottom机制。依据 [SetWindowPos文档](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setwindowpos) 的普通层级接口实现，新增原生10轮置顶/解除、几何保持及Child/Shell拒绝测试，正式烟测增加3轮真实图钉偏好往返。

## 实际自动化结果

主要完整记录 `.cache/sl006-r8-smoke-1794062845228/results.json`：**12组通过**。

- 正式React日历启动；创建、读取、编辑抽屉、保存测试任务，并独立查询临时SQLite确认description。
- 未保存description跨normal→Child→normal→Child保持，页面标记未重置；同一主WebView保留。
- 轻玻璃/毛玻璃/阅读设置及既有原生材质调用后，Parent/样式仍满足Child；不绕过系统策略的既有降级行为。
- prepare重复跳过，直接restore/save插件IPC被拒，重复show及单实例唤醒保持Child；Child期间window-state.json原文不变。
- SetParent后失败注入回滚；4轮区域/进入退出；12次快速IPC串行；样式失配回滚。
- 普通/置顶/Child互斥，恢复入前置顶；显示拓扑失配注入安全回普通（没有实际改显示器）。
- 外部恢复；销毁自己的main HWND后重建普通React，已保存任务仍在，没有重启Explorer。
- 实际等待 **121340ms** 观测到120秒保护回普通，原生属性通过；手动恢复清快照，旧超时不会再按旧状态恢复。
- Child中正常关闭、重启普通状态和原几何位置；测试任务仍在；关闭开发开关拒绝进入。

代表原生读数（本机Shell宿主为Progman，不代表所有Windows固定如此）：

| 项目 | Child | 返回普通 |
| --- | --- | --- |
| Parent类 | Progman | #32769（desktop） |
| Owner | NULL | NULL |
| CHILD / POPUP | true / false | false / false |
| MIN / TOOL / APP | false / true / false | true / false / true |
| TOPMOST / bottom | false / 未使用 | false / 未使用 |
| STYLE / EXSTYLE | 0x56000000 / 0x00000090 | 0x14CF0000 / 0x00040110 |
| 物理矩形 | [80,80,1600,1280] | [80,80,1600,1280] |

补充 `.cache/sl006-r8-smoke-1794063208784`：11组短测，增加真实UI置顶设置/恢复及直接调用原PowerShell Recover脚本。最终DPI数值预检后的构建短测 `.cache/sl006-r8-smoke-1794063594009` 同样11组通过；本机Shell DPI为192。120秒逻辑未因该预检改变，长等待证据仍以上一完整记录为准。

**交付构建最终回归**：置顶同步修正后短测 `.cache/sl006-r8-smoke-1794064935209` 11组通过；随后 `.cache/sl006-r8-smoke-1794064992315/results.json` **12组全部通过**，实际等待 **120502ms** 安全回普通。该最终回合额外连续3次Child→原置顶模式，立即校验真实TOPMOST与框架偏好均true、物理几何不变；仍涵盖真实图钉按钮、临时SQL、PowerShell Recover、插件拒绝、快速IPC、异常自身HWND重建、关闭/重启及关闭门禁。最终 `.cache/sl006-r8-final-smoke.log`、原生jsonl和results.json保留；前述失败原件也保留，不以早期偶然通过覆盖缺陷。正式启动脚本指向本次构建。

### R7的10项超时复核

R7原记录206/216中的10项均在App.test.tsx，都是5000ms超时：视图/外观切换2项、连续新增3个日期参数项、字号/重载1项、周范围/行内失败保护1项、导入确认/等待2项、星星多步骤快照1项。它们是大量连续DOM/user-event交互，不是Rust、Parent或系统按键测试；App测试替换platform仓储/原生调用，Web场景不会运行Child原生模块。

| 本轮实跑 | 结果与解释 |
| --- | --- |
| 改正式代码前，同组3项抽查 | 2通过、外观保存/重载1项5000ms超时；证实迁移前存在 |
| 集成后相同3项 | 材质策略项通过；两外观交互项超时；还出现超时拆除环境后React scheduler的window未定义错误，未记全绿 |
| 最终全量默认配置 | **215/218通过，3项超时**：相同两外观项，以及backup最大条目边界项；没有删除/扩大超时/跳过正式用例 |
| backup单独原配置 | **14/14通过**，最大条目项约723ms；全量时约7351ms超时 |
| R8生命周期专项 | **5/5通过**：初始化顺序、重复准备、失败仍显示及minimize/resize前恢复、恢复失败不执行框架操作 |

结论：**旧超时类别可复现，但具体失败数量/名称不稳定**。R7→本轮从10到3不代表已修复；backup另跑成功也不抹去全量失败。至少外观保存项在迁移前已失败，相关业务/用例字节未改、原生路径在这些测试中不执行，没有证据将其归因为Child集成。尚未查明这些纯JS交互/并行运行的底层性能原因，不武断认定只因机器负载。R8新引入的真实数据库初始化、关闭与区域门禁问题另按上节修复，未归入“旧超时”规避。

日志：`.cache/sl006-r8-timeout-baseline.log`、`sl006-r8-timeout-after.log`、`sl006-r8-frontend-all.log`、`sl006-r8-backup-isolated.log`。正式App测试、domain、backup逻辑不改；全量前端**未全绿**，保留为验收/后续维护风险。

### 编译与检查

TypeScript、全仓ESLint、生产Vite构建通过（2526 modules、既有zod PURE注释提示保留）。最终Rust测试 **37/37**（原业务27、原生9、恢复坐标策略1），rustfmt检查、Clippy all-targets / -D warnings及release cargo check通过。正式可运行构建使用Tauri debug/no-bundle；release只做编译检查，不打包、不运行生产数据。日志：`.cache/sl006-r8-build.log`、`sl006-r8-topfix-build.log`、`sl006-r8-final-rust.log`、`sl006-r8-final-fmt.log`、`sl006-r8-final-clippy.log`、`sl006-r8-release-check.log`。

最终前端复核：`.cache/sl006-r8-final-tsc.log`、`sl006-r8-final-eslint.log`通过，`sl006-r8-final-lifecycle.log` 5/5；生产前端内容未在后续原生修正中改动。18项R2–R7研究源码/报告、旧R3宿主与业务/用例/配置SHA基线一致，App.tsx与迁移前哈希一致；PowerShell语法、文档链接和git diff --check通过。没有提交、推送、发布、真实用户数据读写。

## 未验证边界

- **2026-11-13用户已确认正式R8六项实机全部通过**。不再重复要求验收；自动化证据与此次用户实体证据分别记录，未扩大到其他系统或设备矩阵。
- 实际Explorer重启/崩溃没有主动触发；已验证的是自身HWND销毁重建、原生自有父子销毁语义及守卫。瞬间跨进程销毁仍有竞态，故障重建可能丢未保存草稿，不保证原位输入上下文恢复。
- 不认证Win10/不同Win11 Shell布局、混合DPI、跨显示器附着、虚拟桌面；匹配不可靠直接普通回退，不降级为旧Owner/bottom。
- 开发健康检查最差约1秒后发现外部变化；不是持续调层/抢焦点。Child之外不采集普通窗口的复杂全局观察数据。
- `Chrome_WidgetWin_0 Error=1412`退出警告仍在本轮stderr出现，未宣称修复；正常关闭/重启已通过，但不据此保证WebView2内部对象清理完全无风险。
- 日历仍为完整窗口矩形；无布局透明命中掩码、无新持久化字段，不进入B2。

## 唯一正式开发版入口与集中验收

仓库根目录执行，首次加Build；只生成独立debug exe，不制作安装包：

```powershell
powershell.exe -NoProfile -File scripts/sl006-b1-dev.ps1 -Build
```

使用独立ID `app.starrylist.sl006r8`，数据/profile在 `.cache/sl006-r8-manual-data`，exe在 `.cache/sl006-r8-bin`。旧B1/R2–R7数据和验证记录不覆盖；不导入私人备份。日历底部打开“SL-006-B1 开发验证”，确认R8 Child / ready后进入。

以下为当时一次集中验收步骤（2026-11-13用户确认通过，保留步骤作历史，不要求重复）：

1. 进入后，手动完整按下释放Win+D，等至少3秒，再按下释放一次；**两键之间不点击或切换**。分别确认日历驻留、其他软件恢复。
2. 两键完成后检查Alt+Tab无日历；普通应用遮挡它，点击日历露出部分，不应越过普通应用。
3. 使用真实中文IME选词、移动光标和编辑任务，保存到本轮测试库；不把CDP输入字符串当IME验收。
4. 返回普通模式，确认正常最小化/Alt+Tab/编辑/关闭。进入前已有置顶偏好时恢复该偏好，不修改其持久化语义。
5. 正常关闭；如需核对持久保存，用同一脚本不加Build再次打开查看测试任务。全程无需R4/R5/R6观察器或多组变体。

120秒仍会自动回普通。若不可点，从另一终端使用同一入口恢复：

```powershell
powershell.exe -NoProfile -File scripts/sl006-b1-dev.ps1 -Recover
```

Recover使用已构建R8，不重新编译、不依赖点击主窗。若实体验收失败，只报告对应步骤与面板错误/本轮独立日志，不扩大为新的全面机制研究。当前已更新为 **Accepted — Physical Acceptance Passed**；本轮只准备提交，不提交、推送或发布。
