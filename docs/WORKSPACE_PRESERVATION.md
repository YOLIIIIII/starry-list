# 2026-12-06 工程现场保存与工作区隔离

原main保持1bc459c7、14个已跟踪修改、182个未跟踪文件；保存前暂存区为空。没有清理、移动、reset、stash或覆盖原文件。

仓库外私有保存1643文件、368902300字节，包括564个已跟踪文件、182个未跟踪文件及897个忽略的研究证据/历史快照文件；完整HEAD binary diff、暂存diff、状态和依赖索引另外保存。manifest记录相对路径、大小、SHA256、Git状态与任务归属；复制后两端校验，再次核验原文件与原状态一致。完整Git bundle已通过verify。保存目录不在源码树中，不提交、不上传。

共享需求/路线图/决策/验证/用户手册保存完整原件，不在原现场拆分。B2受控集成、几何/GDI依赖、Visual Fidelity两轮及失败/恢复证据保留；星河A/B/C、三参考图、PROVENANCE、原创资源、各轮截图和两份sl023c-before历史目录保留。未知归属cache/profile/个人备份留原位；没有读取真实数据库、个人JSON备份或私人壁纸。

## 依赖与保护边界

- B2前端直接依赖research/sl006-b2-probe/geometry.ts；原生lib依赖probe/src/geometry.rs与region.rs；ui/geometry.js为研究运行依赖。不可直接搬动整个research目录。
- 只建分支不能保护未提交成果，必须保留上述实际文件副本及校验清单。
- 本分支从已Push的1bc459c7建立，不带B2或星河B/C未提交代码与混合文档。

## 独立运行环境

- 分支codex/task-reschedule；工作区位于Codex worktrees目录的task-reschedule/starry-list。
- node_modules复用依赖包；Vite/test生成缓存改放本工作区.cache/vite。Rust依赖缓存可复用，构建输出固定.cache/reschedule-target。
- 预览叠加配置使用app.starrylist.sl018apreview，正式tauri.conf.json中的应用ID和版本不改；debug数据必须显式指定，原有生产ID拒绝测试启动门禁保留。
- 手工预览数据.cache/reschedule-manual-data，profile为.cache/reschedule-manual-profile；自动原生检查每轮使用唯一sl018a-native目录和其profile。均只有合成数据。
- 隔离开发入口：scripts/reschedule-preview.ps1 -Dev（需要Node/Rust工具链）；开发1438，浏览器静态预览须显式指定1439。自动CDP9258仅本轮测试启用，手工预览关闭CDP；任何端口占用时不终止占用者。
- 手工启动：scripts/reschedule-preview.ps1；重建用-Build -BuildOnly，可传-ToolchainRoot指向已有工具链所在工作区。本机路径仅保存在私有交接信息中。

## 后续提交与合并建议

本轮不暂存/提交/Push。仅审查SL-018-A源码、IPC/事务模块、测试、专用脚本、截图及这轮共识文档；不纳入原现场B2/星河B/C。原main仍脏时不要切分支合并或覆盖；用户批准提交后，可在另一干净集成worktree合并/挑选本分支，再单独处理原现场。提交前按AGENTS核验作者/提交者身份，提交授权不包含Push和发布。

## 2026-12-07 MAINT-001 / SL-018-A 集成保护续记

安全维护从远端1bc459c7另建独立 worktree；集成完整保留e5dc6b33、9c10fdc9和3ab3fdb，只有集成分支用于后续普通Push与构建。提交前原始main/HEAD/14修改/182未跟踪一致，1643原文件与本轮启动哈希一致、1643私有副本与原清单一致（368902300字节），bundle verify通过。没有清理B2/星河素材或历史快照；没有读取正式用户库或个人JSON内容。构建后保护复核见仓库外最终交付记录；不会为恢复旧哈希回滚外部自然变化。
