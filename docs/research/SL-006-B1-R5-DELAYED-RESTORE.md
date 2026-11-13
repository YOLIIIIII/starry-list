# SL-006-B1-R5：退出桌面模式后的 Win+D 延迟恢复

2026-11-07（Asia/Shanghai）。**Development / In Review — Win+D 延迟恢复阻断**。本轮只审计和增加隔离观察设施，未修改正式 R3 宿主、成功 R2、真实数据库、业务/备份/美术；无 commit/push/发布或 B2。

## 现有实机证据

用户确认：重启 Windows、不运行 Starry 时双 Win+D 正常；R3 启动但不进入桌面也正常；进入后异常；手动返回普通后不能立即恢复；之后在尚未测定的时间又正常，无需重启。不能据此认为是点击、IME、bottom 置底失败或 Windows 永久损坏。

本轮实际读到本地既有 R4 日志，独立印证了“仍最小化”：

| R4 回合 | 第一次后 | 第二次后 | Win+Shift+M 后 |
| --- | --- | --- | --- |
| `.cache/sl006-r4-observer-e53d63a4ee184c62b5cc536479bedf6c` | ARM 后 3154ms：两窗 true / showCmd=2 | 7845ms：两窗 true / 2 | 12154ms：两窗 false / 1 |
| `.cache/sl006-r4-observer-1e1fec57eeb549f985aaf51a4e7e7be5` | 2451ms：两窗 true / 2 | 6117ms：两窗 true / 2 | 11729ms：两窗 false / 1 |

这是用户实体按键期间的原始辅助窗记录，不是本轮自动发送的按键。第一组对应本地时间约 18:00:09.801、18:00:14.492、18:00:18.801。可关联的 R3 宿主日志记录进入完成 18:00:01.644，普通恢复 18:00:40.989（另一次 18:00:41.073），早于该次进入的 120 秒门槛。这组旧观察器随后结束，缺少完整的退出后长时间实体按键序列，不能从它算出异常自动消失的时长。其他旧回合未能可靠关联宿主文件，不伪造对应关系。

## 延迟路径审计

| 路径 | 实际实现与证据 | 尚不能推出的结论 |
| --- | --- | --- |
| watchdog 创建 | lib.rs setup 在开发开关启用时创建一个常驻线程；每秒投递主线程 tick | 不是每次进入启动一个独立 120 秒 sleep 回调 |
| 起算 | Saved.since 在进入前保存快照时设为 Instant::now；tick 读取当前快照 elapsed>=120s | 计时从快照开始，不精确等于前端点击或进入完成时间 |
| 手动正常恢复 | restore 全部成功才 saved=None；tick 第一项检查 None 就返回 | 线程本身不取消，但旧进入的超时条件被逻辑解除 |
| 已排队 tick | 主线程执行时才拿 HOST 并查询当前 saved；没有捕获旧 Saved 的超时闭包 | 手动成功之后才执行的旧 tick 不会按旧状态再 restore |
| 恢复失败 | 任一步报错会保留 saved；tick 可因失配再次 restore，或达到 120 秒再恢复 | 若只看到“请求普通”而未完成，不能认为超时已取消 |
| 模式重入 | 新 enter 创建新快照/起算；重复 enter 已在桌面时只校验，不重置 since | 重复进入和“退出后重新进入”不能混为一轮 |
| 单实例 | 桌面中跳过 show/focus；普通模式会 show/focus；显式 Recover 会恢复、移位和聚焦 | 退出后再次启动相同程序是额外干预，须记录，不能算纯等待 |
| prepare/window-state | prepare 门禁在恢复插件前；启动只一次；插件事件更新存储位置/尺寸/关闭保存；未发现 120 秒延迟 restore 定时器 | 单次回读成功不足以排除消息晚到或插件的具体实机影响 |
| 前端 | 30 秒更新日期；0ms 日历键盘逻辑是 DOM focus；25ms 等待 pending 保存后关闭；备份导入/用户置顶可异步 setTop | 这些不是已发现的 120 秒窗口恢复；用户操作/导入仍应记录 |
| Tauri/Tao | 主线程 send_user_message 直接处理；Tao ThreadExecutor 同线程直接执行，跨线程才投递；框架 bottom 的 SetWindowPos 带 SWP_ASYNCWINDOWPOS，窗口位置消息仍可能继续到达 | API 返回并不等于所有 Win32/Shell 消息都已完成；没有代码证据证明某个长延迟来自它 |

目前没有发现“手动恢复成功后仍保存一个旧 120 秒恢复回调”的代码缺陷。**这不等于证明 watchdog 与用户观察到的恢复毫无关系**：必须先知道该轮是否确实恢复成功、是否重入或因失败保留快照，以及真实恢复时刻。没有证据，不修改正式实现。

## 进入和退出的完整顺序

进入：主线程/锁串行 → 校验 main HWND/无 CHILD/无既有区域/Progman 可用 → 保存原 Owner/EXSTYLE/最小化/置顶和 since → hide → 关置顶 → Tauri 禁最小化 → unminimize → 自身 Owner=Progman → Tauri bottom=true → show → TOOL/清 APP → 自身样式 refresh（NOZORDER）→ 原生校验和记录完成。底层区域保持完整。

手动返回：记录 requested=normal → bottom=false（先解除）→ hide → 清区域 → 恢复 Owner（原 Owner 已失效则置空）→ 恢复最小化 → 恢复扩展样式相关位 → 恢复进入前置顶 → unminimize → show → 最终 EXSTYLE/refresh → 检查 MIN/EXSTYLE/区域 → 成功才清快照 → normal-restored。失败保留快照与错误。显式 Recover 在此基础上额外移回可见位置并 focus；普通按钮不额外抢焦点。

自动返回调用同一个 restore；区别是触发来自 tick，记录 timeout-restored 和原因，没有用户点击。验证失配可早于 120 秒回滚，记录 mismatch 前后。关闭/退出也调用 normal，可能看到重复 normal-restored；应结合进程结束和请求日志，不把重复标签当作第二次真实模式转换。

## 180 秒统一被动时间轴

新增 [R5 observer](../../research/sl006-r5-observer/Observer.cs)、[启动](../../scripts/sl006-r5-observe.ps1)、[隔离目标](../../research/sl006-r5-probe/src/main.rs)、[单命令入口](../../scripts/sl006-r5-target.ps1) 和 [汇总器](../../scripts/sl006-r5-summary.mjs)。复制 R4 设施扩展，原 R4 记录和程序不覆盖。

观察器默认 ARM 后采集 180 秒，可设 180–600 秒；目标进程 240 秒退出，R3 120 秒策略不变。ARM 前后使用不重置的 Stopwatch，逐行带 UTC、观察器启动经过时间及 ARM 后经过时间。宿主源事件保留自己的 unixMs；新增合成源操作保留 utcMs/请求与完成。读取目录中的 `sl006-host-diagnostics.jsonl`，并自动合并同目录 `r5-target.jsonl`。历史事件按源 UTC 判时，不用“刚读取日志的时间”冒充事件发生时间。

持续读取 main HWND/PID、Owner、MIN/TOOL/APP、IsIconic、IsWindowVisible、placement、前台类别和自有窗排名。bottomRequested/Applied/Released 来自**最后一条宿主日志**，不是 Win32 bottom getter；同时保留该条源时间/收到时间，不能把过期状态当新回读。两个辅助窗继续独立采样 IsIconic/WindowPlacement。仅记录自有标签/排名，不保存私人窗口标题。

实体 Win+D 可以重复按“成对测试”：记录每次按下/释放、序号及奇偶；Win+Shift+M 明确标为救援干预并重置下一对计数。记录鼠标按下、相关 WinEvent/辅助窗 WM 及前台变化。工具没有全键盘文本记录，因此仍不能证明除此之外完全无用户活动。尤其不能把若干次按键/点击后的成功归因为纯粹时间自愈。

汇总器列出每对第二次按键后的两窗状态、源恢复事件及首次观察到成功、以及已记录失败后首次成功的经过时间；没有物理键时该时间为 null。它只回答“在该时刻看到了成功”，不估算准确自愈时间。退出后仍每 200ms 采样，即使原生宿主 tick 已因 saved=None 不再写日志。观察器不会定时 show/focus/置底/恢复目标或其他软件。

## A/B/C/D 隔离安排

各回合新进程、新 WebView profile，无 SQLite；引用未修改的 R3 宿主，两个普通辅助窗来自相同观察器。

| 组 | 行为 | 目的/边界 |
| --- | --- | --- |
| A | 始终普通，目标拒绝 enter | 普通基线。180 秒内仅在约定时间测试实体键 |
| B | 启动时进入后立即退出，转换期间不按键 | 判断是否必须在桌面模式实际按过 Win+D；之后第一次探测才开始按键 |
| C | ARM 后手动进入，做一次失败双键，再手动普通 | 保留手动退出前后的持续记录；返回按钮本身是显式鼠标干预 |
| D | ARM 后手动进入，不点击普通，等待 120 秒自动返回 | 自动返回路径；等待阶段不按键的回合与“先复现失败再等”的回合分开记录 |

B 的启动自动转换发生在观察器创建辅助窗之前，靠源 UTC 留下历史，不能冒充“辅助窗已存在时进出”的严格对照。需要控制这一因素时，用 C 启动、ARM 后立即手动进出且不按键，作为单独的 B-like 回合，不与启动自动 B 混算。

对“等待本身”的对照：B 和 D 应另开独立新回合，分别在退出后短时间/约60秒/约130秒才做**第一次**按键探测；每组只测一对，不先反复尝试或按 Win+Shift+M。实际时距从日志计算，不把手工目标时间当实测时长。C 内反复探测可定位首次观察成功，却不能排除探测本身修复了状态。用过 Win+Shift+M 的回合单独标记，不与无干预回合混用。

## 实际执行的检查

1. 读到并归一化上述 R4 实体按键日志，保留用户证明的 true/2 → true/2 → false/1 序列；并非仍称完全没有物理证据。
2. B 组无按键隔离观察：`.cache/sl006-r5-delay-1794049405282`，134 个一秒样本，实际跨度 **133082ms**。进入与普通恢复都有记录；之后 Owner 空、MIN=true、TOOL=false、TOPMOST=false 保持；没有 timeout-restored。证明本条无键路径中手动成功退出后旧期限没有再恢复窗口，**不证明 Win+D 已正常**。
3. D 组无按键/API 进入检查：`.cache/sl006-r5-auto-1794049588231`，136 样本跨度 **135096ms**，进入完成后 **120974ms** 记录 timeout-restored，bottomReleased=true；随后至少5个一秒样本保持普通 Owner/MIN/TOOL。证明此隔离路径的自动恢复实际发生，仍不解释实体键的迟延。API 进入仅是设施验证，不冒充真实快捷键结果。
4. R5 GUI 设施 `.cache/sl006-r5-smoke-1794049539928`：10 次三窗口读取，合并 host-source/target-source，经过时间在 ARM 不重置，实体键阶段为0；这是设施可用测试，不是恢复通过。
5. 新 crate 编译、2 项复用的原生资源/样式测试、Clippy 和格式检查通过；C# 编译、时间轴夹具测试、全仓 Lint、PowerShell 脚本语法解析、Markdown 本地链接与 diff 检查通过。正式软件不重建，正式源文件及成功 R2/R4 观察器的开始/结束字节哈希对照保留。

## 未排除的假设和修复门槛

尚未量到退出后异常消失的真实时间，也未取得包含完整“退出后多次实体键结果”的长日志。可能的边界包括：已解除自身属性但 Windows 桌面切换/最小化记忆仍残留；待处理窗口消息或外部事件；实际恢复失败/重入；后续按键、鼠标或激活改变状态；watchdog 与恢复仅时间相近。均未确定为根因。

主窗口属性已经普通，并不逻辑保证 Shell 的双 Win+D 行为同步恢复；反之用户感到“普通模式”也必须用原生属性和成功日志核实。确认一个原因需重复出现同一源事件/时序差异，并在独立回合控制其他干预。不能只按固定延时“再 restore 一次”掩盖问题。现阶段不修正式 R3。

## 最少步骤的用户入口

在仓库根目录用一个新 64 位 Windows PowerShell STA 进程运行，首次加 Build（仅编译隔离研究程序，不打包正式软件）：

```powershell
powershell.exe -NoProfile -STA -File scripts/sl006-r5-target.ps1 -Build -Case C
```

目标和观察器会自动打开，无需复制 PID/句柄。先点观察器 ARM，再在合成目标点进入，手动 Win+D 两次（每次释放，间隔至少3秒且不点击），观察失败后手动点返回普通；随后保持不操作一段已约定时间再探测一对。不要在未记录前使用 Win+Shift+M。观察结束或 180 秒后关闭两个观察窗；目标可点退出，或 240 秒退出。A/B/D 用同一命令换 Case、以后省略 Build，每轮先关旧回合。

需要复测现有正式 R3 时，仍可使用原 R4 目标启动器打印出的 PID/HWND，再改用 `scripts/sl006-r5-observe.ps1 -TargetPid ... -TargetHwnd ... -HostLog <该轮原生日志> -Seconds 180`。不得导入私人备份或连接真实数据库。运行 `node scripts/sl006-r5-summary.mjs <本轮passive.jsonl>` 输出归一化摘要；原始文件只留本地。

外部恢复 `.\scripts\sl006-b1-dev.ps1 -Recover` 保留，属于显式干预，日志中须注明。退出观察器只关闭自己的辅助窗，不自动恢复其他软件。主进程/观察器挂死时只确认并结束本轮独立研究进程；不操作 Explorer。完成本轮后停在诊断，等待长时间实体按键数据，不开始 B2。


## 最新 C 组采集审计续记

最新回合 ARM 成功，但 desktop期间两次按下触发旧采集器pending覆盖；旧汇总按全程奇偶错误跨越模式和两分钟配对。修正后：desktop无有效采集对；normal有一对完整关联但起始辅助窗已最小化，不具备正常基线；无成功恢复对。第二次normal是显式IPC而非watchdog/退出清理。仅修设施，详见 [完整采集审计](SL-006-B1-R5-COLLECTION-AUDIT.md)。正式R3和成功R2不变，状态继续Win+D延迟恢复阻断。
