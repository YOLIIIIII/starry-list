# SL-006-B1-R2 隔离窗口观察

Windows debug 研究程序；不连接 SQLite，不是正式应用，不创建安装包。完整矩阵、实际结果及限制见 [R2 报告](../../docs/research/SL-006-B1-R2-RESTORE-ZORDER.md)。

从仓库根目录运行：

```powershell
.\scripts\sl006-r2-manual.ps1 -Build -Case normal
.\scripts\sl006-r2-manual.ps1 -Case b1
```

其他变体：poc-sequence、no-owner、owner-min、owner-tool、bottom。每轮使用唯一数据/profile 目录和三个自有 HWND，120 秒退出；不自动发送快捷键。无点击组必须在两次实体 Win+D 之间不点击采样按钮，后台每秒采集辅助窗状态。退出本轮后再开始下一轮。

`poc-sequence` 是机制重建，不能替代未修改的成功独立 PoC；`b1` 引用正式 R1 宿主模块，但只运行合成内容，不加载正式数据库/任务/初始化插件。观察脚本只执行自有窗 API 激活，不冒充物理鼠标、两次真实 Win+D 或中文 IME 验收。

原始日志在忽略的 `.cache/sl006-r2-*` 中，不公开上传。该程序从正式源码只读引用 desktop_host；不会被正式构建引用。原有 B1 恢复命令 `scripts/sl006-b1-dev.ps1 -Recover` 保留。
