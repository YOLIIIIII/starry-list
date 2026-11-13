# SL-006-B1-R7 A

独立 Windows debug Tauri/WebView2 Child 宿主候选，不包含正式日历或 SQLite。

仓库根目录执行 `powershell.exe -NoProfile -File scripts/sl006-r7-dev.ps1 -Build`。
外部恢复 `powershell.exe -NoProfile -File scripts/sl006-r7-dev.ps1 -Recover`。

自动检查 `node scripts/sl006-r7-smoke.mjs --watchdog`（Node >=22.12，先编译）；只操作自己的窗口和合成内容，不发送 Windows 快捷键。日志及 WebView profile 分离于 `.cache/sl006-r7-*`。

源码依据 Win32 官方 API 独立编写，MIT；未复制 Rainmeter GPL 代码或引入其库。详细来源、原生结果、风险和单次集中实体验收见 [R7 交付记录](../../docs/research/SL-006-B1-R7-SOLUTION-SPIKE.md)。
