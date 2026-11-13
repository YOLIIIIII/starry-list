# SL-006-B1 验收索引

2026-11-13（Asia/Shanghai）。当前仓库根目录及docs原先均无VERIFICATION.md；新增本索引，已有 [VALIDATION.md](VALIDATION.md) 的用户修改及历史保留。需求状态仍以 [PRODUCT_BACKLOG.md](PRODUCT_BACKLOG.md#sl-006) 为唯一权威。

- **SL-006-B1: Accepted — Physical Acceptance Passed**。
- **Win+D restoration blocker: Resolved in R8 Child integration**。
- 正式开发宿主：**WS_CHILD + SetParent**；R3 Owner/bottom仅作研究历史。
- **B2: Not Started**；开发门禁、120秒回退与外部Recover仍保留。

证据来源：本次用户明确确认R8正式Starry List开发版六项实机全部通过。包括第一次Win+D驻留、第二次恢复普通应用、Alt+Tab隐藏、普通窗口遮挡且点击不浮起、中文IME及任务编辑保存、返回普通模式可用并正常关闭。不要求重复六项验收，不推断未报告的具体系统版本、设备矩阵或操作时间。

此前自动化：Rust37/37、正式隔离集成12组、生命周期5/5、TypeScript/Lint/生产构建及release check通过；前端全量215/218仍有三项超时。以上是2026-11-07的既有结果，本轮没有重新运行构建或产品测试。

**全部发布验证未通过/未完成**：前端超时、真实Explorer重建、混合DPI/显示器变化、其他系统兼容和历史1412退出警告仍未闭环。未制作新安装包或发布。详见 [R8实现与原始验证](research/SL-006-B1-R8-CHILD-INTEGRATION.md)、[收尾、提交范围与B2交接](research/SL-006-B1-ACCEPTANCE-FINALIZATION.md)。
