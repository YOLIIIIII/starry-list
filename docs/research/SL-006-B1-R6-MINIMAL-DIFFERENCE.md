# SL-006-B1-R6：Win+D 桌面模式最小差异定位

2026-11-07，**Development / In Review — Win+D 恢复阻断**。

本轮复核最新 A/C 原件与 R3/R5/R2 源码，只增加只读回放设施和记录。正式宿主、前端、成功 R2 原型、恢复脚本及原始日志均保留；没有实体按键自动化、数据库访问、提交、推送、发布或 B2。历史 [R5 调查](SL-006-B1-R5-DELAYED-RESTORE.md)、[采集审计](SL-006-B1-R5-COLLECTION-AUDIT.md) 不改写。

## 1. 原件和有效性

以下均为 2026-11-07 **UTC**，加 8 小时为用户本地时间。不是以观察器读取源文件的时间代替事件时间。

| 组  | 观察原件目录（`.cache/` 下）                         | 对应目标源目录（`.cache/` 下）                       |
| --- | ---------------------------------------------------- | ---------------------------------------------------- |
| A   | `sl006-r5-observer-57e30b62d27f4f8499edd36068d9a9e3` | `sl006-r5-target-A-944b723d32a149d3a61dae7d3fc45095` |
| C   | `sl006-r5-observer-863d34d9fd1242e0aba6bd72bfea2582` | `sl006-r5-target-C-e447f35b51bc426095c3ff500a730560` |

逐行读取两份 `passive.jsonl`，独立重算现有汇总，并直接检查对应 `r5-target.jsonl` / `sl006-host-diagnostics.jsonl`。A 372 行，C 382 行。原先目录里没有独立汇总文件，本轮重放输出留在 `.cache/sl006-r6-{A,C}-summary.json`，新增审计输出在 `.cache/sl006-r6-{A,C}-audit.json`。

| 项目                                        | A                              | C                                                       |
| ------------------------------------------- | ------------------------------ | ------------------------------------------------------- |
| ARM                                         | 12:51:15.4405968               | 12:49:04.3313964                                        |
| 捕获 Win+D 按下 / 释放                      | **1 / 1**                      | **2 / 2**                                               |
| 有效 normal / desktop 对                    | 0 / 0                          | 0 / **1**                                               |
| `valid` / `acceptanceEligible` / `restored` | 没有完整对，不填 true          | **true / true / false**                                 |
| 首键前新鲜基线                              | 两窗 false/1，距按下约36ms     | 两窗 false/1，距按下约196ms                             |
| 缺口                                        | 缺第二次按下、释放和关联后采样 | 本次双键区间完整，无 overlap、鼠标、模式请求或 poll-gap |

A 的用户实机结论是“双键正常”；仪器另有直接证据：两辅助窗和目标在 12:51:26.3967782 的 passive 样本均恢复为 false/1，并有对应恢复消息。但是**没有第二次实体键边界**，不能升级为 `valid=true / acceptanceEligible=true / restored=true` 的双键验收。也不能将该恢复自动归因为纯等待、某次未采到的按键或具体系统命令。

C 的两次按下为 **12:49:13.4105134 / 12:49:15.2916733**，各有 v2 释放、sequence 关联、独立后采样。首键前两窗正常；第二键后两窗仍 true/2。不是把普通模式、已最小化基线或早期覆盖日志算作 desktop 失败。

SHA256（原始 passive，便于本地重放对照）：

- A：`faf890f8f26459556b34d917a44b20cb5f37c304dc1693268a993a659803b763`
- C：`a8dcf13aba3dade907fcd4adbf3bf75dc355de534a1844e52a572e3cc7477cd9`

两轮均提前结束（ARM 后约41秒 / 27秒），不能回答退出后延迟恢复时间或120秒期限的行为。A 第二键缺失原因未确定；25ms `GetAsyncKeyState` 轮询不保证捕获每次短按，没有记录到 poll-gap 也不代表绝不漏键。不能据此宣称观察器导致了 C 的真实恢复失败。

## 2. 精确状态对照

记号：`iconic/showCmd`；排名为 `GetTopWindow`/`GW_HWNDNEXT` 采样所得，数值越大越靠后；只保留自有标签。跨进程回合的绝对排名不可直接当差值比较。前台查询与三窗口读取不是原子事务；表中“首键前”取其之前最后一个 passive，避免按下采样已经晚于 Shell 最小化。

| 采样                        | 前台类别 / 角色            | 目标 iconic/showCmd | helper-a / helper-b | 自有 Z-order（从前到后，带原排名） |
| --------------------------- | -------------------------- | ------------------- | ------------------- | ---------------------------------- |
| A 首键前 12:51:20.9007239   | WinForms / helper-a        | false/1             | false/1；false/1    | a43、b44、target56                 |
| A 首键后 12:51:21.3071233   | Progman / other            | true/2              | true/2；true/2      | b331、a334、target339              |
| A 第二键后                  | **没有关联样本**           | 未知                | 未知                | 未知                               |
| A 后续恢复 12:51:26.3967782 | Chrome_WidgetWin_1 / other | false/1             | false/1；false/1    | a43、b44、target49                 |
| C 首键前 12:49:13.2147604   | Tauri Window / target      | false/1             | false/1；false/1    | a50、b51、target342                |
| C 首键后 12:49:13.7925404   | Tauri Window / target      | false/1             | true/2；true/2      | b335、a338、target342              |
| C 第二键前 12:49:15.1992333 | Tauri Window / target      | false/1             | true/2；true/2      | b335、a338、target342              |
| C 第二键后 12:49:15.7025717 | Tauri Window / target      | false/1             | **true/2；true/2**  | b335、a338、target342              |

所有上述存活窗口 `IsWindowVisible=true`、placement 读取成功。可见位为 true 不等于未最小化或实际没有被遮挡。C 失败属于“仍最小化”，不是单凭 Z-order 推断被日历盖住。

| 原生属性                   | A 普通目标                      | C desktop 目标                | 两组普通辅助窗              |
| -------------------------- | ------------------------------- | ----------------------------- | --------------------------- |
| Owner                      | NULL                            | Progman（同一目标 HWND 保持） | NULL                        |
| MIN / TOOL / APP / TOPMOST | true / false / true / false     | false / true / false / false  | true / false / true / false |
| 正常 STYLE                 | `0x14CF0000`                    | `0x14CD0000`                  | `0x16CF0000`                |
| 最小化 STYLE               | `0x34CF0000`                    | 本次没有最小化                | `0x36CF0000`                |
| EXSTYLE                    | `0x00040110`                    | `0x00000190`                  | `0x00050100`                |
| 最近宿主 bottom API 状态   | false（启动 prepare-completed） | true（逐秒 delayed-sample）   | 不设置 bottom               |

上述样式差异精确对应 MIN 位、TOOL/APP 位及最小化位；没有在双键中发现 C 原生属性漂移。`bottomApiApplied` 是框架 API 请求成功的历史记录，**不是 Windows 的 bottom getter**。C 自有排名证明这些采样点目标靠后；不单用 topmost=false 声称底层成立。

### 消息和显式操作

| 阶段               | A                                                                                                                                | C                                                                                                                                                                                                        |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 首键之前           | ARM 留在 helper-a 前台                                                                                                           | 09.232 辅助窗失活；09.252 目标 WM_ACTIVATE=2；09.281 Focused(true)，随后点击进入                                                                                                                         |
| 进入转换           | 无                                                                                                                               | 请求09.360；hide 的 WM_SHOWWINDOW(0)09.405；WM_ACTIVATE(0)09.418；show 的 WM_SHOWWINDOW(1)09.478；WM_ACTIVATE(1)09.505；宿主 enter-completed09.543；包装操作完成09.693；Focused(false/true)09.699/09.701 |
| 首键附近           | 两辅助窗均 WM_WINDOWPOSCHANGING/CHANGED，坐标 -32000；目标同类位置消息 + WM_SIZE(1)；目标 WinEvent 0x16（MINIMIZESTART）、0x800B | 两辅助窗均位置消息及最小化坐标；目标没有在该区间记录到原生消息或目标 WinEvent；前台仍 target                                                                                                             |
| 两键之间至第二键后 | 无完整第二键区间                                                                                                                 | 没有显式 enter/normal/set_focus 操作；没有目标 WM_ACTIVATE、WM_SHOWWINDOW、WM_WINDOWPOSCHANGING/CHANGED；没有第二轮辅助窗位置消息；只有逐秒只读采样/校验                                                 |
| 后续               | 26.262起目标位置恢复、WM_SIZE(0)；目标 WinEvent 0x17（MINIMIZEEND），两辅助窗位置恢复                                            | 用户按钮 normal 请求19.836；宿主恢复19.957；包装完成19.978；在双键结果之后                                                                                                                               |

A 首键窗口取20.900–21.308；C 双键窗口取13.214–15.703。直接原始目标源文件与 passive 合并的源事件核对：区间内 A 8 行、C 2 行均能找到，无遗漏；C 两行是 passive-sample，没有原生消息。目标原生追踪只记录指定消息 ID、wParam 和 DefSubclassProc 前后，**没有 WINDOWPOS 完整参数、调用栈或 Shell 内部命令**，不能从“无目标消息”推出 Shell 一定未收到第二次组合。

重要区别是 **C 第一键后仍由日历保持前台**，不是“两键间突然发生一次新的激活”或用户点击日历；日志不支持将此次失败归因于两键间点击。A 第一键后前台变为 Progman。这个对照是强观察、弱因果。

## 3. 代码差异与候选触发条件

核对 [正式宿主](../../src-tauri/src/desktop_host.rs)、[R5 合成目标](../../research/sl006-r5-probe/src/main.rs)、[R2 bottom](../../research/sl006-r2-probe/src/main.rs)、正式 lib/platform/App 和本地锁定的 Tao Windows 源码。

- R5 A/C 使用同一 builder（初始 hidden、minimizable=true）、同一 R5 观察器和两个外部 WinForms 辅助窗。C 调用未修改 R3 宿主：hide → top=false → minimizable=false → unminimize → 自身 Owner=Progman → bottom=true → show → TOOL/清APP → NOZORDER 样式刷新 → 回读校验。A 不进入。
- R2 bottom 创建时 minimizable=false，首次 show 前绑定 Owner 和 bottom；首次 show 后 TOOL/清APP。随后创建两个同进程 Tauri 普通辅助窗。R5 C 是普通目标已 show、外部辅助窗已存在之后，由用户点击目标运行时转换。这同时改变了生命周期、前台和辅助窗拓扑；不能把 R2 成功、C 失败只归因于其中一个。
- 框架 bottom 的 flag diff 使用 `SetWindowPos(HWND_BOTTOM, SWP_ASYNCWINDOWPOS | NOMOVE | NOSIZE | NOACTIVATE)`；后续 WM_WINDOWPOSCHANGING 中 Tao 会在 ALWAYS_ON_BOTTOM 时改 hwndInsertAfter。这是事件处理，不是定时循环。正式 refresh 标志 `0x237` 含 NOZORDER/NOACTIVATE。API 名称和返回成功不能证明 Shell 内部状态或本次消息由谁发起。
- 进入时没有显式 set_focus，但原窗口已因按钮点击成为前台，hide/show 发生实际失活/激活。不能把未调用 set_focus 等同没有激活。
- C 失败在进入约4–6秒后，远早于120秒；没有 timeout-restored 或校验回滚。tick 此时只快照/校验；没有每秒 bottom/show/focus。不能据此解释为 watchdog 到期，也不能量出退出后自愈时间。
- R5 不装单实例/window-state 插件、没有正式 prepareWindow/材质/任务业务。故这些正式应用特有路径**不是复现本次合成 C 失败的必要条件**；并非排除它们在正式版产生额外影响。

按本轮信息价值排序（均未确立根因）：

| 候选                                                                    | 证据强度与边界                                                                                             | 能区分什么                                                                                 |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 1. 首键前前台为可驻留目标，且首键后仍保留前台，与双键恢复行为交互       | 前台差异有连续原生查询；仅一组 C，A 缺完整第二键；可能是结果而非原因                                       | 保持所有 desktop 属性及进入操作不变，只改变首键前用户选择的前台窗                          |
| 2. 已显示普通 HWND 运行时 hide/Owner/bottom/show 的转换历史影响后续处理 | 源码差异、C 进入时激活序列确实存在；未观察到 Shell 登记/内部状态；与候选1及辅助窗创建时序混杂              | 若前台控制不能区分，再考虑相同外部辅助窗下“首次 show 前配置”对“运行时转换”；本轮不批量实现 |
| 3. 最终 Owner/MIN/TOOL/bottom 的组合或某个属性                          | A/C 多项同时改变；R2 相似最终组合用户通过，缺同观察器的仪器化 R2 对；不能单独指认 Owner 或 bottom          | 尚无一项单变量开关结果；不先叠加/去除属性作为正式修复                                      |
| 4. desktop 与观察器辅助窗的交互                                         | A 用户观察正常且采到恢复，削弱“观察器单独必然导致失败”；但 A 非完整仪器对，Tauri/WinForms 与进程拓扑仍不同 | 不认定观察器无关，也不认定其就是原因；未来只有必要时才控制拓扑                             |
| 5. 超时、业务或两键间主动 show/focus                                    | 本次时段无相应源调用/消息，合成目标也复现                                                                  | 目前没有正面支持，不优先增加延时或样式操作                                                 |

尚不能选择 A（最终属性）、B（转换操作）、C（组合）、D（辅助窗交互）中的唯一原因。Shell 收到了什么命令、保存了哪些显示桌面恢复对象、哪个状态改变第二次处理，当前观察器不能直接测量。没有足够证据最小修复正式 R3。

## 4. 下一次只检验一个假设：首键前前台

**同一 R5 C 二进制、同一 R3 配置和同一观察器**；变体名 `C / helper-foreground`，只改变用户首键前的前台设置，既不改 Owner/bottom，也不增加窗口 API。现有 C 是目标前台的对照原件；这是诊断，不是限制用户点击或改变产品焦点策略的修复。

```powershell
powershell.exe -NoProfile -STA -File scripts/sl006-r5-target.ps1 -Build -Case C
```

1. 关闭上一轮研究进程，确认本轮两个辅助窗起初都未最小化。点 ARM，目标点进入 desktop。
2. **在第一次按键之前，点一次 helper-a 的空白处，让普通辅助窗成为前台。** 保持目标不变，不再点回目标。等待约1秒让被动基线采到前台；这不是两键之间的干预。
3. 手动完整按下释放一次 Win+D，至少等3秒，再完整按下释放一次，至少再等3秒。期间不点击、不用恢复快捷键、不切模式。观察日历是否驻留、两辅助窗是否恢复。
4. 两键采样结束之后才检查 Alt+Tab 隐藏、普通窗遮挡及点击日历不越过前方普通窗；单独记录结果。不要将这些后续交互用于解释双键结果。若辅助窗仍最小化，不要求程序自动恢复它们，缺少点击对照则记未测。
5. 返回普通或退出研究目标；外部正式恢复命令仍为 `.\scripts\sl006-b1-dev.ps1 -Recover`，若使用须记为后续显式干预。无键120秒回退保留。

对本轮打印的 passive 路径只读审计：

```powershell
node scripts/sl006-r6-audit.mjs <本轮passive.jsonl> --helper-foreground
```

使用 Node >=22.12；本仓库已有本地 Node24。`controlledExperimentEligible=true` 才表示：R5 规则下 valid/acceptanceEligible、实际模式 desktop、基线及逐键原生属性仍符合R3组合、首键前新鲜基线前台为 helper-a/b。它不是四项产品验收通过。输出逐键 native 快照、前台、原排名、底层 API 记录时间，以及恢复/驻留实测；Alt+Tab/点击始终要求手动证据。当前 C 原件在该新控制条件下为 false，因为前台是 target；其原始有效失败仍为 true，不被抹除。

若原生属性不一致、第二键漏采或前台控制未达成，这次实验无效，不解释成某属性的成功/失败。若同配置改为 helper 前台后恢复，候选1获得支持但仍需重复/反向对照，且不能把“先点别窗”作为产品修复；若仍失败，则降低“首键前必须是日历前台”的必要性判断，再决定生命周期对照。若第一键后又变成 target，则记录焦点转移过程，不能冒充“全程普通窗前台”。不一次要求七八种变体。

## 5. 设施、验证与剩余风险

新增 [只读审计](../../scripts/sl006-r6-audit.mjs) 与 [夹具](../../scripts/sl006-r6-audit.test.mjs)。复用现有 R5 汇总器原封不动的有效性判断；不修改采集器、观察器基线、R5/R2 目标或正式宿主。审计只读取文件并运行本地解析器，不启动 GUI、不发送系统键、不恢复/激活窗口。输出省略原始 HWND/PID，原件留本地。

本轮验证：

- R6 纯数据夹具3项通过：缺第二键的恢复不升级验收；有效桌面对仍需匹配前台控制；后续按下不能冒充缺失的第一后采样。
- 既有 R5 汇总有效性夹具通过；A/C 原件重放符合上表；原始源与合并日志在按键窗口内没有源行遗漏。
- 全仓 ESLint、3项夹具及R5既有夹具通过；新增脚本与文档格式、本地链接、diff 空白检查通过。正式宿主/lib/platform/App与成功R2源码/config/脚本共7文件字节哈希保持不变，原始passive哈希与上表一致；本地核对记录 `.cache/sl006-r6-verification.json`。没有正式 Rust/TS/业务改动，本轮不重复完整构建/GUI业务测试，不挪用历史编译结果。

本轮修改文件仅为新增R6报告、审计脚本及夹具，以及需求池/路线图/验证记录的R6续记。既有未提交修改完整保留，没有覆盖R2或R5历史。

没有新增物理按键、Alt+Tab、物理点击或中文 IME 测试；正式 R3 已获用户认可的 Alt+Tab、底层、IME和编辑行为保持原实现。本轮无合格最终替代方案，驻留之外的三个指标不能被忽略。120秒回退与独立 Recover 保留；`Chrome_WidgetWin_0 Error=1412` 未定位、未宣称修复。状态继续 **Development / In Review — Win+D 恢复阻断**。
