# R4 被动观察器

完整工具说明、四阶段协议和当前六问答案见 [R4 诊断报告](../../docs/research/SL-006-B1-R4-PASSIVE-RESTORE-DIAGNOSIS.md)。

在 64 位 Windows PowerShell STA 中启动 `scripts/sl006-r4-observe.ps1`，必须提供目标自己报告的 HWND 和 PID。只创建自己的两个普通辅助窗，不读取私人标题，不发送键盘或窗口恢复操作。ARM 后物理按 Win+D、等待至少3秒、再 Win+D、等待至少3秒、Win+Shift+M；中间不点击。

输出在独立 `.cache/sl006-r4-observer-*`。真实按键缺失时结论必须未知；设施自测、API 激活或汇总器夹具不是双 Win+D 通过证据。正式目标的完整 WM 消息无法从外部无注入获得，WinEvent 不冒充 WM。
