# SL-018-A 体验精修（2026-12-06）

状态 **In Review**。用户已实际体验并认可改期/日期选择/编辑器/撤销/星星联动；本轮只改善弹窗文字和专注行入口，等待最终体验，不标Done，不发布。

## 局部字号实测

以下为WebView2计算CSS像素（非200%缩放后的物理像素）。沿用全局text-ui的11/12/14px，不改应用三档字号token。主标题/底部按钮不变；任务名称字重650→700。所有新增字号选择器限定.reschedule-dialog，共用日期组件的完整编辑器不受其影响。

| 内容 | 小字号：前→后 | 标准：前→后 | 大字号：前→后 |
| --- | --- | --- | --- |
|主标题|15 → 15|16 → 16|18 → 18|
|任务名称|11 → 13|12 → 14|14 → 16|
|原定日期|9.9 → 10.9|10.8 → 11.8|12.6 → 13.6|
|目标日期说明|9.9 → 10.9|10.8 → 11.8|12.6 → 13.6|
|快捷项|11 → 12|12 → 13|14 → 15|
|月份标题|11 → 12|12 → 13|14 → 15|
|星期|8.8 → 10.1667|9.6 → 11|11.2 → 12.6667|
|日期数字|11 → 13|12 → 14|14 → 16|
|日期变化|11 → 12|12 → 13|14 → 15|
|变化说明|8.8 → 10.1667|9.6 → 11|11.2 → 12.6667|
|确认按钮|11 → 11|12 → 12|14 → 14|

快捷项使用浅柔紫底、1px低对比边框、轻字重、适度间距，悬停和键盘焦点增强，目标日期相符时加深；任意日期按同一目标值重算选中，不新增第二套日期状态。原有任务/本地日期语义与确认后持久化不变。

## 专注任务行与响应式

专注行删除按钮左侧增加常驻CalendarDays（15px）按钮；title及可访问名称均“调整日期”。沿用原25px操作按钮外框，默认透明、悬停柔紫；stopPropagation防止触发其他行行为，复用requestReschedule/guard/原面板和事务。已完成/未完成均支持；Enter/Space、取消返回日历焦点经WebView2检查。移动后原行消失时沿用安全视图按钮焦点回退。

右侧保留上移、下移、调整日期、删除；阅读详情移除重复改期，只留编辑/收起与原内容。总览仍只有菜单入口。380px仍容纳原操作，不另做排序折叠，保留拖动/键盘排序；长标题可省略/换行，分类与长详情不改模型。自动检查按钮无重叠/越界、标题操作区域至少60px、固定新增栏可见。玻璃任务底贴未新增。

## 验证

- 最终产品代码：TypeScript、全仓ESLint、默认前端226/226（新增2条直达入口用例），Vite生产构建通过；原断言/超时保留。
- 早期定向18/18（原6项改期＋通知＋拖动）通过；不是以旧记录替代最终全量。
- 实际WebView2/IPC/合成SQLite：216/216布局组合，新增380×900窄高窗，其他980×680/980×480/760×620/500×620/380×480；三字号×三材质×两顶部×补水开关。
- 完成任务直达、Enter/Space、取消焦点、MOVE/组末/查看/撤销、写入拒绝保留、编辑器取消/复合修改/闰日、两日星星、V2恢复/补水、重启均通过。阅读入口断言随需求调整，原业务断言未放宽。
- 使用真实有效分类ID和长标题/长详情追加18/18布局检查，截图包含这些合成内容。字体来自before/after结果JSON；编辑器日期组件共用实现未修改。
- Rust、SQLite/schema、JSON、store/事务、5秒通知、B1/B2未改，因此本轮不重跑Rust编译/静态检查，不冒称本轮Rust新通过。
- 未测物理Windows鼠标、真实IME、读屏、多屏混合DPI、Explorer、安装升级；CDP点击/键盘与jsdom不能替代这些实体认证。现有IME/草稿测试随全量回归通过。

证据：[旧版18状态](../screenshots/sl018a/refinement/before/native-results.json)、[新版216状态](../screenshots/sl018a/refinement/after/native-results.json)、[有效分类补查18状态](../screenshots/sl018a/refinement/after/category-results.json)。原始日志留本工作区.cache，失败/停止轮不计通过。

## 前后对比（仅合成内容）

| 场景 | 修改前 | 修改后 |
| --- | --- | --- |
| 标准弹窗 | [前](../screenshots/sl018a/refinement/before/quick-980x680-standard.png) | [后](../screenshots/sl018a/refinement/after/quick-980x680-standard.png) |
| 大字弹窗 | [前](../screenshots/sl018a/refinement/before/quick-980x680-large.png) | [后](../screenshots/sl018a/refinement/after/quick-980x680-large.png) |
| 标准专注行 | [前](../screenshots/sl018a/refinement/before/row-980x680-standard.png) | [后](../screenshots/sl018a/refinement/after/row-980x680-standard.png) |
| 窄高大字行 | [前](../screenshots/sl018a/refinement/before/row-380x900-large.png) | [后](../screenshots/sl018a/refinement/after/row-380x900-large.png) |
| 窄矮大字弹窗 | [前](../screenshots/sl018a/refinement/before/quick-380x480-large.png) | [后](../screenshots/sl018a/refinement/after/quick-380x480-large.png) |

另有新版[完整编辑器](../screenshots/sl018a/refinement/after/editor-date.png)。已视觉检查标准弹窗、窄高/窄矮任务行；矩阵其余状态为自动几何验证。

## 预览与现场保护

旧源码/截图/预览在.cache/refinement-before保存，34文件含旧EXE已核验；原旧EXE也保留，未记录覆盖。为避免连接正在使用的旧预览，对比测试使用独立ID重新构建上一版前端dist；新版使用app.starrylist.sl018arefined独立debug标识和reschedule-refined-manual-data/profile。正式应用ID/版本没有修改。

新版为.cache/sl018a-preview/Starry-List-SL018A-refined-preview.exe，18119680字节，SHA256 `f3679803a5e1f793f413f303fc9753292d19707f25e2a4d7be0281f66b350e72`。原脚本scripts/reschedule-preview.ps1已指向新版，启动命令不变，无需安装。旧版08f20a...可回退；未清理数据或旧产物。

原main继续冻结；末次检查对照私有保存清单核验，不读取个人数据库/备份。现有33文件上一轮成果未重置或丢弃；本轮差异另存.cache/sl018a-refinement.patch及其manifest，全量候选继续更新sl018a-review.patch/manifest。无暂存/提交/Push/合并/Tag/Release，Git身份未改。

验收后建议：明确审查SL-018-A原实现＋本轮精修整体候选；授权提交后在干净集成worktree合入，原main的B2/星河混合成果单独处理，不能覆盖原现场。提交前按AGENTS核验身份；Push与发布另授权。


## 2026-12-07 SL-018-A 最终体验确认与交付门禁

用户已确认整体体验良好，只要求五个快捷按钮减1px，不要求再次独立体验。最终快捷字号11/12/14px（标准13→12），月份及其他字号不变，点击高度保留；审查修复快速键盘选日焦点交接与测试CDP占用隔离。

实现提交e5dc6b33018c5c0b0342c919ef7840f41b7d81a0；开发前端最终复跑226/226、Rust42/42及静态/构建、WebView2 216/216通过。集成前端226/226/构建通过，但独立npm ci/在线审计发现原锁文件12个开发依赖受影响条目（1 High/3 Critical），未解决安全门禁。已停止后续合并、Push、新提交CI和安装包；没有安装升级验收。**SL-018-A保持In Review，用户体验已确认，不等于工程交付Done。** SL-018父项不Done，其他状态不扩大。

未运行安装器，尚无新的日常体验安装包/SHA256。后续解除工具链安全门禁后继续集成/CI/打包；届时用户仍需导出JSON V2、正常退出旧版、复制完整数据目录再覆盖安装。SL-012仍P1，本轮只整理规则/实例/例外/幂等/事务/备份前置项，未开发；B2与星河未继续。

详见[最终审查与停止记录](SL-018-A-FINAL-REVIEW.md)。

## 2026-12-07 最终集成续记

保持已认可视觉及点击高度；最终快捷11/12/14px、月份12/13/15px已再次实测。MAINT-001 与 SL-018-A Done，正式安装升级尚未验收。历史停止记录保留，安全和原生最终结果见[本轮交付](SL-018-A-INTEGRATED-DELIVERY.md)。
