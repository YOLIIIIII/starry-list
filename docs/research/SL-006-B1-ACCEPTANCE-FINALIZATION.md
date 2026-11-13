# SL-006-B1 验收收尾与提交准备

2026-11-13（Asia/Shanghai）。**Accepted — Physical Acceptance Passed**。

用户明确确认R8正式日历六项实体行为通过；Win+D restoration blocker: **Resolved in R8 Child integration**。这关闭B1核心功能阻断，不声称已经解释旧Shell问题的内部因果。正式开发宿主冻结为 **WS_CHILD + SetParent**，R3 Owner/bottom仅作研究历史。父项SL-006仍In Review，**B2: Not Started**。没有正式发布、提交或推送。

## 审查结论与证据

- 当前lib.rs只在Windows debug编译desktop_child，并以path把desktop_host指向desktop_host_child.rs；旧desktop_host.rs不在正式主窗编译路径。R2/R4/R5研究crate仍引用旧文件，不能在提交时漏掉历史依赖或把它重新接回正式宿主。
- enabled要求显式开关及绝对测试目录；release不含Child模块。主窗模式切换主线程/锁串行，同一WebView正常切换；退出恢复Parent/样式/几何与原置顶偏好。窗口状态插件只记录普通模式坐标，Child单实例唤醒不show/focus。
- native.health_reason保留120秒超时，手动退出清快照；协调层保留Shell/显示器状态失配回普通及失效自身HWND重建。外部脚本的Recover仍发送--sl006-safe-normal，不依赖点击主窗。未增加循环置底、模拟按键或修改Shell。
- R8既有结果为Rust37/37、集成12组（实际120502ms回退）、生命周期5/5、TypeScript/Lint/生产构建及release check通过；本轮仅静态审查、文档/保护哈希/提交边界检查，不重新运行这些检查冒充新结果。
- 六项实体证据来自此次用户确认，不来自自动化。详细验收索引见 [VERIFICATION](../VERIFICATION.md)，历史自动化原件见 [R8](SL-006-B1-R8-CHILD-INTEGRATION.md)。R2–R7报告与源码不改写。
- 本轮收尾检查：178个非本轮目标的原有修改/未跟踪文件SHA一致，R8留存的18项研究/业务基线一致；文档本地链接和git diff --check通过，暂存区为空。候选未跟踪源文档扫描未发现Users/Projects本机绝对路径；确认12份研究gen/schemas生成文件需要从候选中排除。未清理、删除或覆盖这些已有生成物。

## 三项前端超时与归属

完整名称、逐项证据、待办状态以 [需求池的验证遗留](../PRODUCT_BACKLOG.md#sl-006-b1-收尾验证遗留2026-11-13) 为准。三项均为默认5000ms超时，不是断言失败；不能据此证明产品功能错误，也不能当作通过。

| 测试/功能 | 与B1回归的证据 | 开发提交与后续归属 |
| --- | --- | --- |
| App.test.tsx：SL-003 / 反复切换视图不重新请求原生材质、不累积主区或改变 surface | R7已有同类别；jsdom模拟platform，不执行Child原生路径，App业务/用例未改；没有证据证明由B1引入，也未证明所有B1关联均无影响 | 不单独阻断默认关闭的B1开发提交；SL-003独立测试稳定性缺陷Backlog |
| App.test.tsx：SL-003 / 外观模式保存并重新加载，失败保留原模式和错误反馈 | R8改代码前同组抽查已超时；集成后仍复现。可证明迁移前存在，不能证明底层原因已找到 | 同上，SL-003另一条验证缺陷，不能以保存实机通过替代该失败用例 |
| backup.test.ts：SL-024-D backup protocol / accepts exact count limit and rejects excess without truncation | 全量约7351ms超时；独立原配置14/14、该项723ms。业务和测试未改，无B1引入的直接证据；未证实只是机器负载 | 不单独阻断B1开发提交；SL-024-D独立测试稳定性缺陷Backlog，数据边界语义必须保留 |

三项均不阻断已完成的六项功能验收；开发提交建议接受有记录的测试债，最终由维护者确认提交范围。它们仍阻止“前端全绿/全部发布验证通过”声明，不豁免未来CI。没有放宽超时、删测、跳测或本轮修业务。原件为.cache/sl006-r8-frontend-all.log、timeout-baseline/after.log、backup-isolated.log；缓存不提交。

## 尚未关闭的发布风险

| 风险 | 已有保护/证据 | 剩余归属 |
| --- | --- | --- |
| 真实Explorer重建 | 自身父子销毁语义及主HWND失效重建已测；有类树/PID守卫 | 发布兼容验证；未主动重启Explorer。故障重建可能丢未保存草稿 |
| 跨进程DPI、混合缩放、多显示器/拓扑变化 | 附着前后context/实际DPI检查，失配回普通；拓扑注入测试 | 发布设备矩阵；真实切屏/缩放/Explorer重建尚未认证，不代表B1六项失败 |
| Chrome_WidgetWin_0 Error=1412 | 关闭/重启通过，退出日志仍出现 | WebView2生命周期维护，根因未定位，未宣称修复 |
| 全量前端三项超时 | 如上逐项留档 | SL-003 / SL-024-D验证债；不重开宿主研究 |
| 普通用户开放/模式持久化/备份兼容/动态穿透 | 当前debug门禁和完整区域保持 | 后续单独设计授权，不在B1收尾实施，不提前发布 |

## 建议提交范围（未暂存）

建议分两笔，先研究历史，再正式集成/验收；每笔均待用户确认，不运行git add -A。若合为一笔，仍严格按此清单筛选。

**A：研究历史与复现来源**（保持已有内容）：

- docs/research/SL-006-B1-DESKTOP-HOST.md及B1-R1至R7全部现有报告（含R5-COLLECTION-AUDIT）；docs/research/SL-006-WINDOWS-DESKTOP-RESIDENCY.md仅SL-006续记差异。
- src-tauri/src/desktop_host.rs：仅研究历史依赖。
- research/sl006-r2-probe、sl006-r4-probe、sl006-r5-probe、sl006-r7-probe：仅Cargo.toml、Cargo.lock、build.rs、tauri.conf.json、README.md、已有.gitignore、src/、ui/、capabilities/内源文件。
- research/sl006-r4-observer、sl006-r5-observer：Observer.cs和README.md。
- scripts/下现有sl006-前缀脚本（含测试脚本），但下述B中的sl006-b1-dev.ps1和sl006-r8-smoke.mjs归B；不包含缓存输出。

**B：正式Child集成与验收**（逐文件）：

```text
src-tauri/src/desktop_child.rs
src-tauri/src/desktop_host_child.rs
src-tauri/src/lib.rs
src-tauri/capabilities/default.json
src/App.tsx
src/platform.ts
src/desktop-host-debug.tsx
src/platform-lifecycle.test.ts
scripts/sl006-b1-dev.ps1
scripts/sl006-r8-smoke.mjs
docs/research/SL-006-B1-R8-CHILD-INTEGRATION.md
docs/research/SL-006-B1-ACCEPTANCE-FINALIZATION.md
docs/VERIFICATION.md
docs/PRODUCT_BACKLOG.md       # 仅SL-006状态/交接及SL-003/SL-024-D验证遗留
docs/ROADMAP.md              # 仅SL-006段与本次验证遗留摘要/日期
docs/DECISIONS.md            # 仅SL-006补充决策
docs/VALIDATION.md           # 仅SL-006研究/验证与收尾
```

App.tsx相对HEAD仅两处开发面板导入/挂载，属于B1；lib/platform/capability均为宿主/受控生命周期差异。四份共享文档还混有SL-023等旧修改，必须部分暂存，不能整文件带入。历史条目与B1决策/验证如需移入A，可按同ID内容分配，避免链接先后失效。

**不应纳入**：CHANGELOG.md、docs/USER_GUIDE.md目前只有SL-023修改；prototypes/galaxy/README.md、prototypes/galaxy/sl023b与sl023c、design-references、docs/screenshots/sl023b与sl023c、两份SL-023研究报告、scripts/galaxy-refined-*均属既有其他工作，保留。所有.cache/、.tools/、dist/、node_modules/、target/、测试库/profile、*.jsonl、诊断日志、截图输出、exe/安装包不提交。R2/R4/R5的gen/schemas/生成JSON目前**未被根ignore覆盖且在未跟踪清单中**，也须显式排除，不能整目录git add研究crate。保留源码锁文件，不把Cargo.lock误当缓存删除。

建议提交信息：

```text
docs(sl006): preserve desktop host research and R7 child spike
feat(sl006): integrate accepted R8 child desktop host behind dev gate
```

当前暂存区为空。真正获准提交前须再核对git diff --cached及逐个新增文件；按AGENTS.md执行git var GIT_AUTHOR_IDENT / GIT_COMMITTER_IDENT并核验本地身份，不修改全局Git配置，不在公开文档输出完整邮箱。本轮不commit/push/tag/release，也不修改远端分支。

## B2交接入口

详细范围见 [SL-006-B2](../PRODUCT_BACKLOG.md#sl-006-b2-交接not-started)。冻结当前Child基线与六项验收，不重新选择宿主。下一步是获单独授权后设计React布局到物理区域的契约（DPI/缩放、圆角、菜单/抽屉、拖动/缩放时机、完整区域降级及恢复入口），复用原生区域所有权、串行转换与回读接口。不要将固定800像素、CSS alpha或WS_EX_NOACTIVATE当作完整交互穿透方案；持久化与正式产品入口另行设计。**本轮未实施B2，等待Git提交确认。**
