# SL-006-B1-R5：最新 C 组采集完整性审计

2026-11-07。状态保持 **Development / In Review — Win+D 延迟恢复阻断**。本轮仅修复诊断设施，不改正式 R3、成功 R2 或原始日志，无 commit/push/B2。

审计原件：`.cache/sl006-r5-observer-ed5dd06ef5b245d882429a23c143cb61/passive.jsonl`（1171行），对应 `.cache/sl006-r5-target-C-7ba81cf8aca94a50ae5762f064f48b9d/` 中 `sl006-host-diagnostics.jsonl` 和 `r5-target.jsonl`。全部只读。以下时间均为 **UTC**，本地 Asia/Shanghai 加8小时。

## 1. ARM 成功，采样未覆盖完整180秒

observer-start：12:14:23.132685；ARM：**12:14:33.051605**，进程经过9954ms；before-first 基线也已写入。共747条 passive，最大相邻 passive 间隔270ms，没有桌面期间整段停采。观察器于12:17:17.218退出，ARM后164176ms，没有 observation-ended 标记：这是提前关闭，不是180秒采集完成。前一回合 baef… 没有 armed，不能与本轮混用。

## 2. desktop 期间确实观测到两次按下，第一组被覆盖

| 源/观察时间 | 直接记录 |
| --- | --- |
| 12:14:36.823 源时间 | 请求 enter |
| 12:14:37.021 源时间 | enter-completed，实际 desktop |
| 12:14:40.075738 | 第一次 manual-key-down-Win+D；此前40.046辅助窗均 false/1 |
| 12:14:41.043057 | 第二次 manual-key-down-Win+D，同时 overlapping-key-sequences |
| 12:14:41.646229 | 只留一个 release，sequence=1/dOrdinal=1 |
| 12:14:41.648236 | after-manual-key：两辅助窗 true/2，目标仍 desktop |
| 12:14:47.449 / 47.548 | 请求 normal / 完成 normal |

因此“desktop 期间没有按键”是不准确的；正确说法是**有两次组合按下观测，但没有完整的逐键释放/结果关联，不能认作有效 desktop pair**。

旧采集器只有一个 pendingCombo，必须组合释放、Win也释放并再等300ms后才计数。第二个组合在此前到来会覆盖第一个 pending，原代码虽记录 overlap，却继续用未清零的累计奇偶。可能的触发包括保持 Win 连按 D，或第二个组合到来早于释放等待窗口；日志不足以断言用户具体如何松键。25ms轮询也不能保证零漏检。该缺陷在采集器，不是正式宿主。

## 3. 12:16:55 的 normal 是显式 IPC 请求，不是退出或 watchdog

原始目标源日志：12:16:55.895 operationRequested=normal，55.915 operationCompleted=normal/success=true；宿主55.896 normal-restored。观察器55.780记录鼠标按下，相差约115ms。

Case C 没有程序自动调用 host_action(normal) 的路径；这个 operationRequested 标签位于显式 IPC 命令处理函数内。退出清理要先记录 exit-requested，实际在 **12:17:19.776**，比该请求晚约24秒；本轮没有 timeout-restored，手动正常恢复在14:47已清快照。因此55秒记录不来自退出清理或旧120秒watchdog。

最符合现有证据的是再次点击“返回普通”；但旧 IPC 没有记录按钮来源，不能排除其他显式 IPC 调用，不能绝对认定按钮。目标当时本来已 normal，这次 normal 是重复请求，无快照需要恢复；标签重复不代表第二次发生了实质桌面退出。

新隔离目标增加 `origin=ui-button/startup-case-B/unspecified-ipc`，仅用于追踪，不当作物理输入认证。正式宿主不改。

## 4. 旧汇总存在跨模式、跨长间隔错配

旧汇总取 dOrdinal 偶数为“第二次”，于是把 desktop 阶段41.646留下的一次计数，和两分多钟后 **12:16:58.807** 的 release（dOrdinal=2）拼成一组；真正后续 normal 的另一按下 **12:16:59.748551** / release **12:17:00.219540** 则作为奇数被忽略。它没有验证第一键存在、间隔或实际模式，不能用作桌面验收。

重算以原始按下边界分组后：

- desktop：40.075/41.043 两次观测，**无效采集**（缺第一释放/独立后采样，且overlap），结果未知。
- normal：16:58.338 / 16:59.748 两次按下，实际模式均 normal，配对后采样仍两窗 true/2，未观察到成功。
- normal 第一键前的16:58.142，两辅助窗**已经** true/2。故这组可以报告“normal期间仍最小化”，但不满足“先有两窗正常、再测显示桌面撤销”的基线。不能据此认作完整 normal 恢复验收，更不能算 desktop 验收。

没有成功对，也没有有效 desktop 对；这轮仍不能测出延迟自行消失的时间。它不推翻此前 R4 的完整失败证据，只校正本次采集和归属。

## 5. 只修诊断设施

- `research/sl006-r5-observer/Observer.cs`：组合释放时立即记录独立边界，允许 Win 仍按住；300ms结果采样使用独立队列/sequence，不再覆盖按键。新组合污染旧后采样时显式标记。增加 captureVersion=2、轮询间隙记录，ARM后明确显示 ARMED。没有发送/拦截系统按键。
- `scripts/sl006-r5-summary.mjs`：按两次实际按下配对，要求同模式、间隔不超过15秒、分别有释放与后采样；新数据核对sequence链接。跨模式、超长间隔、overlap、鼠标/模式请求干预、污染样本和轮询缺口拒绝为有效采集。模式由各按下/采样的主窗原生属性和最近宿主bottom记录共同判断；未知模式不计验收。
- 明确区分 `valid`（关联采集完整）和 `acceptanceEligible`（还有新鲜的两辅助窗非最小化基线）。输出实际 first/second/sample 模式、无效原因、ARM时间、按下/释放数和各模式有效计数。旧日志不能修复成未采到的物理事件。
- `research/sl006-r5-probe/src/main.rs` 与 UI 只增加隔离 IPC origin，成功原型和正式 R3 不变。

本轮重放结果：ARM=true；Win+D按下4、释放3、overlap1；完整关联 desktop=0、normal=1；**具备正常基线的 desktop/normal 验收对均为0**。normal对 restored=false，但 acceptanceEligible=false。

验证：C#纯边界夹具覆盖保持Win、释放D、快速第二组合及D→救援组合切换，不发送按键；汇总夹具覆盖跨模式/长间隔/缺释放/overlap拒绝、实际模式归属和逐键sequence。GUI无键设施仍验证真实窗口采样/日志合并，实体键数0；Rust编译/Clippy与全仓Lint通过。严格sequence规则加入时，旧测试夹具缺链接被正确拒绝，补齐v2链接后通过，没有放宽实现以通过测试。最终GUI无键设施 `.cache/sl006-r5-smoke-1794054711570`：10个三窗口样本、实体键0；C#纯边界夹具、汇总有效性夹具、原件重放、全仓Lint、Rust编译/Clippy/2原生测试通过。

## 下一次最少验收步骤

```powershell
powershell.exe -NoProfile -STA -File scripts/sl006-r5-target.ps1 -Build -Case C
```

只重建隔离研究目标。观察器点一次 ARM，确认 ARMED；目标进入desktop后，**完整按下并释放一次 Win+D，等至少3秒，再完整按下并释放一次，之后再等至少3秒再点返回普通**。v2允许保持Win，但本次建议完整松键以减少变量。第二键完成前不点鼠标或模式按钮。

保留观察器到180秒结束。若要单独测 normal，使用新回合、开始前确认两个辅助窗未最小化；不要用前次已最小化的残留当正常基线。不要自动恢复其他软件，也不要把按过救援键/重复normal后的成功说成纯等待恢复。交回新汇总的 collectionAudit、invalidPairs 和按模式分组结果即可；原始HWND/本机路径留本地。原有 `scripts/sl006-b1-dev.ps1 -Recover` 保留，不进入B2。
