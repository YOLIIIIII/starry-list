# R4 无业务生命周期对照

由 R2 设施复制成独立 crate，不修改原 R2。`bottom` 首次 show 前禁最小化/Owner/bottom；`b1` 先普通 show 后调用未修改的 R3 宿主转换；`normal` 为合成普通窗。仅一个合成主窗，无 SQLite，两个普通辅助窗统一由外部 R4 观察器创建。

在仓库根目录运行 `scripts/sl006-r4-target.ps1 -Build -Case b1`。启动器打印精确观察命令。所有键由用户手工按，程序不会发送快捷键。详细 A/B/C/D 步骤和限制见 [R4 诊断](../../docs/research/SL-006-B1-R4-PASSIVE-RESTORE-DIAGNOSIS.md)。精确 R2 对照 B 使用原成功 R2 启动方式，不以此合成 `bottom` 冒充原型复测。
