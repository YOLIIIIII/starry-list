# MAINT-001：开发工具链安全维护

审计及核对日期：2026-12-07（Asia/Shanghai）。维护基线为远端 main `1bc459c7`，使用独立 `codex/maint-001-toolchain-security` 工作区，未包含 SL-018-A。工程登记见 [维护记录](../ENGINEERING_MAINTENANCE.md)。

## 审计根因及范围

历史锁文件固定了当前已匹配安全公告的开发依赖。冷安装后执行完整 `npm audit --json`、生产 `npm audit --omit=dev --json`、`npm ls --all --json`，并逐项 `npm explain`；不是根据上一轮版本或告警数量直接推断。

| 范围                   | 修复前                                          | 干净重新安装后                           |
| ---------------------- | ----------------------------------------------- | ---------------------------------------- |
| 完整审计：受影响包条目 | 12（8 Moderate / 1 High / 3 Critical）          | 0                                        |
| 去重后的独立 GHSA 公告 | 10（按公告为 4 Moderate / 3 High / 3 Critical） | 0 匹配                                   |
| 生产依赖审计           | 0                                               | 0                                        |
| 完整实际依赖树         | 有效，但包含告警版本                            | 有效，无 invalid/missing/extraneous 问题 |

包条目的 severity 包含上层关联告警，不能当成公告逐项严重程度或独立漏洞数量。没有证据表明用户电脑遭到攻击。审计 0 只代表当次 npm 审计范围没有匹配到已知公告，不代表不存在未知风险，也不替代 Rust/操作系统安全评估。

## 版本与实际依赖路径

| 依赖                      | 原安装 | 修复后安装         | 公告严重程度               | 修复方式与路径                                                                                |
| ------------------------- | ------ | ------------------ | -------------------------- | --------------------------------------------------------------------------------------------- |
| cross-spawn               | 7.0.6  | 7.1.2              | Critical / High            | `eslint@9.39.5 → cross-spawn`，原父依赖兼容范围内重新解析                                     |
| ws                        | 8.22.0 | 8.23.1             | High                       | `jsdom@26.1.0 → ws`，原兼容范围内升级                                                         |
| vitest                    | 3.2.7  | 4.1.12（精确固定） | Moderate；关联 Critical    | 根 devDependency，必要最小主版本迁移                                                          |
| @vitest/mocker            | 3.2.7  | 4.1.12             | Moderate                   | 由 Vitest 官方依赖整体更新                                                                    |
| tinypool                  | 1.1.1  | 不再在树中         | Critical                   | 原 `vitest → tinypool`；Vitest 4 官方重写 pool，不再依赖 tinypool                             |
| typescript-eslint 家族    | 8.71.2 | 8.74.0             | 关联 Moderate              | `typescript-eslint → parser/plugin/utils → typescript-estree → minimatch`，父依赖同主版本更新 |
| 上述嵌套 minimatch        | 10.2.6 | 11.0.10            | Moderate                   | typescript-estree 官方声明的依赖范围升级；未强制覆盖传递依赖                                  |
| ESLint 路径的根 minimatch | 3.1.5  | 3.1.5              | 不在本次两个公告受影响区间 | 保留，无无关升级                                                                              |

以上均为开发依赖路径；Vitest 为直接依赖，其余问题包为传递依赖（typescript-eslint 本身是直接父依赖）。它们影响本机开发、测试或 CI，而非打包后 Tauri 桌面业务运行时。devDependency 仍可能接触源码、环境和 CI 权限，因此不豁免。ws 也通过实际 WebView2/CDP 自动化复验；生产 Rust WebView/IPC 不是 npm ws 服务。

没有使用 overrides、第三方 fork、手写补丁、豁免、审计阈值过滤或 `npm audit fix --force`，没有手改 integrity。没有删除实际需要的依赖或测试。React、Tauri、TypeScript、Vite、ESLint、jsdom、Tailwind 的直接解析版本不变；锁文件其余增删来自上述官方父依赖的必要依赖变化。

## 每项独立公告

下表范围列保留相关官方分支；本项目的具体安装与最终版本见上表。日期统一取 GitHub 官方 advisory-database 的 OSV `published` / `modified`（UTC），不混用上游先行披露日。HTML 页面可能先显示上游披露时间，例如 cross-spawn 11-28；其 GHSA DB 入库为 12-01 或 12-04。

| 官方公告                                                                           | DB 发布 / 最近更新（UTC）                   | 受影响 → 官方修复版本                                                 | 触发条件及本项目边界                                                                                                                                                   |
| ---------------------------------------------------------------------------------- | ------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)，Critical | 2026-12-01T02:58:48Z / 2026-12-01T02:58:48Z | `>=7.0.0 <7.1.0`、`<6.0.7` → 7.1.0 / 6.0.7                            | Windows cmd/batch 参数处理，攻击者可控参数可能命令注入。ESLint 子进程路径在 Windows 开发/CI 有关；升级到 7.1.2。                                                       |
| [GHSA-m6qr-m48x-3xhh](https://github.com/advisories/GHSA-m6qr-m48x-3xhh)，High     | 2026-12-04T00:14:09Z / 2026-12-04T00:14:09Z | `>=7.0.4 <7.1.0`、6.0.6 → 7.1.0 / 6.0.7                               | 引号前连续反斜杠逃逸导致额外参数；同一 ESLint 路径，修复条件同上。                                                                                                     |
| [GHSA-w3gc-668g-rf8f](https://github.com/advisories/GHSA-w3gc-668g-rf8f)，High     | 2026-12-04T19:52:52Z / 2026-12-04T19:52:52Z | `>=7.0.0 <7.1.1`、`<6.0.8` → 7.1.1 / 6.0.8                            | 非普通程序名/路径的 command 可绕过 batch 判断，结合不可信参数导致 Windows 注入；7.1.2 覆盖三个修复。                                                                   |
| [GHSA-5gmw-xhrv-c9v3](https://github.com/advisories/GHSA-5gmw-xhrv-c9v3)，Critical | 2026-10-05T22:50:01Z / 2026-10-05T22:50:01Z | `<2.1.1` → 2.1.1                                                      | 上游原型污染影响 worker options 中 execArgv/env，可能在开发/CI 执行代码；旧 Vitest worker 路径。Vitest 4 官方删除 tinypool 依赖。                                      |
| [GHSA-85c8-ppgw-ccpr](https://github.com/advisories/GHSA-85c8-ppgw-ccpr)，Critical | 2026-10-05T22:49:52Z / 2026-10-05T22:49:52Z | `<2.1.2` → 2.1.2                                                      | 已有原型污染时 pool.run options 继承 filename 可执行代码；无 options 的调用不是该路径。以官方 pool 迁移消除依赖，不强行把旧 Vitest 连接到 tinypool 2。                 |
| [GHSA-82fw-gwwq-j7x9](https://github.com/advisories/GHSA-82fw-gwwq-j7x9)，Moderate | 2026-09-08T20:46:45Z / 2026-09-08T20:46:45Z | `>=2.1.0 <4.1.11`；`>=5.0.0-beta.1 <5.0.0-rc.2` → 4.1.11 / 5.0.0-rc.2 | 独立 mockerPlugin/interceptor 暴露重定向注册 WebSocket 时可越过文件允许范围；当前 Node/jsdom 未公开该独立插件，不以低可达性豁免。vitest 与 mocker 两条报告去重计一项。 |
| [GHSA-qxg6-89mg-rqv8](https://github.com/advisories/GHSA-qxg6-89mg-rqv8)，Moderate | 2026-10-21T19:54:26Z / 2026-10-21T19:54:26Z | `>=2.1.0-beta.7 <4.1.12`；`>=5.0.0-beta.1 <5.0.3` → 4.1.12 / 5.0.3    | 未鉴权的 manual mock 注册可注入浏览器代码；当前非独立公开插件模式，仍更新至 4.1.12。                                                                                   |
| [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249)，Moderate | 2026-10-30T23:09:55Z / 2026-11-04T16:50:00Z | `>=7 <11.0.1` → 11.0.1                                                | 可控 glob 在 optimizationLevel≥2 时 CPU/内存放大；当前主要是受版本控制的 lint 文件模式，更新父依赖到 11.0.10。                                                         |
| [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4)，Moderate | 2026-12-01T18:06:47Z / 2026-12-01T18:06:47Z | `>=7.4.0 <11.0.8` → 11.0.8                                            | escape() 的 literal 过滤不正确，影响依赖其转义假设的 glob 边界；同一路径升级到 11.0.10。                                                                               |
| [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr)，High     | 2026-12-01T18:12:48Z / 2026-12-01T18:12:48Z | 本项目分支 `>=8 <8.23.0` → 8.23.0（其他分支见公告）                   | 对端持续 ping、背压条件下自动 pong 无界积累可 DoS；路径为 jsdom 测试 WebSocket，非正式桌面服务；8.23.1 后复验本地自动化连接。                                          |

## Vitest 3 → 4 兼容性预审

已读 [v4 迁移指南](https://v4.vitest.dev/guide/migration.html)、[v4.1.12 发布说明](https://github.com/vitest-dev/vitest/releases/tag/v4.1.12) 及上述安全公告。registry 的 3.x 最新仍为 3.2.7，不能解决本次组合问题；4.1.12 同时覆盖 mocker 两次修复并移除不安全 tinypool 路径，选择它而非直接跳至 5。

- 本机 Node 24.21.0/npm 11.19.0，CI Node 24；Vite 7.3.7 保留，满足 v4 的 Node≥20 / Vite≥6 和该发布包 engines/peer 要求。系统默认旧 Node 16 不支持当前工具链，不能用于验证。
- `vite.config.ts` 只有 jsdom 和 `src/**/*.test.{ts,tsx}` include；没有自定义 poolOptions、worker、setup、coverage、自定义环境或 browser provider。pool 重写不需项目配置迁移。
- 实际检查了 vi.mock/spy、resetModules、mockReset/restoreAllMocks、Date fake timers、Testing Library、隔离和 CI 命令；没有使用需要作为 new 构造器的 arrow mock 等不兼容形式。
- 没有更改 mock 语义、业务断言、超时、隔离或并发配置；默认配置下全部 218 项维护基线测试通过。
- 新增 `npm run audit:deps`（完整 + omit=dev，不设置忽略阈值）及 CI 对应步骤；保留所有原检查。

## 复现与维护基线验证

在独立工作区使用项目 Node 24，先冷 `npm ci --cache .cache/npm`，定向升级后再次 `npm ci --cache .cache/npm --no-audit`，随后单独执行两个在线完整 JSON 审计，完整树、各问题包 explain/ls。日志保存在本地忽略的 `.cache/`，不提交机器路径、测试库或私有日志；最终锁文件可从 registry 安装，不依赖修改私有缓存。

| 检查                                             | 实际结果                                                                                      |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| 干净 npm ci / 全量与生产 audit / npm ls --all    | 通过；两次审计均 0；完整树有效                                                                |
| TypeScript / ESLint / Vite 生产构建              | 通过                                                                                          |
| 默认前端全量（Vitest 4.1.12）                    | 16 文件、218/218；无兼容性代码调整                                                            |
| Rust fmt / test --locked / Clippy -- -D warnings | 通过，37/37 Rust 测试                                                                         |
| 隔离 Tauri debug / WebView2 原生链路             | 构建通过；原生 desktop-smoke 25/25（自建 Edge 真实失焦、IPC/SQLite、重启）；CDP 9259 预检通过 |
| Vite 开发模式                                    | Node 24、独立端口 1439，HTTP 200 与入口资源通过                                               |

一次前端命令误选系统 Node 16，在 ESLint 缺少 structuredClone 时失败；保留失败日志后明确改用 Node 24。正式 Node 24 全量一次通过，没有靠重复运行或提高超时隐藏失败。上游 Zod 注释提示和 ESLint 9 支持周期警告不是本次漏洞豁免或构建失败；不因此扩大升级范围。Rust lockfile 未改，未宣称完成 cargo-audit 或整个 Rust 生态安全认证。

## 隔离与交付边界

维护基线原生构建只使用测试 identifier、独立数据库/profile/构建目录及端口；连接前拒绝已占用 CDP 端口，仅操作测试自建进程。正式能力配置、应用标识、SQLite v2/JSON V2、版本号及 B1 开发门禁不变。禁止运行会读取正式数据库的 release-smoke。物理鼠标、真实中文 IME、混合 DPI/多屏、Win10/其他 GPU、B1 六项实体复验、安装升级/卸载不在本次自动化认证范围。

独立维护提交通过后，再合并 SL-018-A 的实现与用户审查两笔提交，最终集成需重新执行全套检查。历史安全阻断记录保留，在最终交付记录追加解决结果；维护基线通过不代表集成、远端 CI、安装包自动通过。未创建 Tag/Release，不执行或上传安装器，不清理原始研究现场。

维护基线原生结果为 `.cache/maint-desktop-smoke.log` 及该脚本输出的独立 results.json；25 组包含连续新增、草稿、删除撤销、编辑抽屉、JSON、两种顶部、字号/外观和窗口尺寸重启持久化。运行的是临时脚本副本，仅替换本轮独立可执行文件/端口/输出目录并补端口占用拒绝，没有改业务断言；正式原脚本保持原样。

日期复核补充：本次直接核验 GitHub 官方 advisory-database 各公告 OSV 的 published/modified。上表已统一为 DB 时间（UTC）；HTML 顶部的上游披露日与 DB 入库/更新时间不是同一字段。官方原始 JSON 路径为 `github/advisory-database` 的 `advisories/github-reviewed/YYYY/MM/GHSA-ID/GHSA-ID.json`；例如 [w3gc 官方数据](https://raw.githubusercontent.com/github/advisory-database/main/advisories/github-reviewed/2026/12/GHSA-w3gc-668g-rf8f/GHSA-w3gc-668g-rf8f.json)。完整原始 JSON 只缓存本地，不改公告或审计数据。
