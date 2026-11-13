# R5 隔离时序对照

无 SQLite。A始终普通；B启动进入后立即退出、不按键；C手动进入/复现/手动退出；D进入后等待原 R3 的120秒回退。目标240秒退出，外部相同的两辅助窗观察180秒。宿主通过 path 只读引用未修改的正式 R3 模块。

```powershell
powershell.exe -NoProfile -STA -File scripts/sl006-r5-target.ps1 -Build -Case C
```

观察器自动打开，ARM后再操作模式和手动按键。完整时序与限制见 [R5 诊断](../../docs/research/SL-006-B1-R5-DELAYED-RESTORE.md)。不使用 API/夹具或无按键检查冒充实体键恢复通过，不修改成功 R2 或正式宿主。
