# 全球新闻情报工作台1.2

**简体中文** | [English](README.en.md)

**全球新闻情报工作台1.2（Global News Intelligence Workbench v1.2）** — 本地运行、零第三方依赖的开源国际新闻情报工作台。

单文件网页 + 本地 Node 服务：聚合 **13 个官方新闻源 + 2 个 GitHub 社区源（共 15 源）**，按「科技竞争 / 能源碳议程 / 贸易供应链 / 地缘安全」四条主线做常态化监测；带世界热点地图、每日简报、传导链 / 议题脉络、关联条目与「我的收录」。全部数据留在本机，联网只为抓取公开来源。

![license](https://img.shields.io/badge/license-MIT-blue.svg)
![node](https://img.shields.io/badge/node-%3E%3D20-339933.svg)
![deps](https://img.shields.io/badge/dependencies-0-brightgreen.svg)
![platform](https://img.shields.io/badge/platform-Windows%20%7C%20Node.js-lightgrey.svg)

![工作台总览](docs/screenshot.jpg)

## 下载

- **Windows 免安装便携包（推荐，不需要装 Node.js）**：[news-workbench-v1.1.1-windows-x64-portable.zip](https://github.com/chlg1937/news-workbench/releases/download/v1.1.1/news-workbench-v1.1.1-windows-x64-portable.zip) — 解压后双击 `工作台.vbs` 即可（内置 Node.js 24 运行时，约几十 MB）。
- **项目主页**：<https://chlg1937.github.io/news-workbench/> ｜ **全部发布**：[Releases](https://github.com/chlg1937/news-workbench/releases/latest)。

## 功能特性

- **10 枚顶栏芯片**：总览 / 国内要闻 / 国际新闻 / 地缘热点 / 军事动向 / 工业领域 / 科技财经 / 简报快讯 / 聚焦追踪 / 我的收录；原「重大新闻」已分别并入国内要闻与国际新闻。
- **热点地图 3.0**：14 个热点按入库条目自动着色并显示条数；SVG 内置大洲与大洋注记、经纬刻度、主要海运航线与 5 个关键通道；支持放大层滚轮缩放 / 拖拽平移 / 聚焦热点带。
- **简报快讯**：每日简报与实时快讯合并为一个入口、两个页签。每日页按四条主线各取高风险 / 中风险要目，附热点态势对比（本地快照保留 14 天）并可导出 Markdown；实时页打开页面即抓 `/api/live`，停留每 3 分钟自动刷新，支持频道筛选、全文阅读与一键收进「我的收录」。快讯只读展示，不计入库内条数与板块统计。
- **研究视图**：深度库条目含风险等级、信源等级、传导链、议题脉络、聚焦追踪线；关联条目按标题公共实词 / 标签稀缺度 / 热点方向判定并写明理由。
- **v1.2 新鲜度升级（打开即新）**：
  - **时效门禁**：自动入包条目按发布日期保留 5 天、人工研判稿 7 天、低频栏目（海警 / 台海 / 外交 / 国防）30 天，超期自动归档并撤出新闻流；无时间戳条目不能绕过时效检查。首页与板块默认只显示新鲜稿，旧稿由「含旧稿」开关展开并标「旧稿」，卡片显示「今日 / 昨日 / N 日前」。
  - **默认口径调整**：五板块「含自动入包」默认开启（原先折叠），首页顶栏显示「近5日 N · 今日 +N · 更新版本时间」，「今日快讯」按钮直达今日实时快讯并显示条数。
  - **打开即新**：服务启动即抓一轮并每 30 分钟自动刷新（`NEWS_AUTO_REFRESH_MIN` 可调，0 关闭）；页面打开后查询 `/api/news/status`，距上次更新超过 30 分钟或数据包版本落后时静默刷新并载入，停留期间每 5 分钟巡检、切回页面 / 聚焦时复查。
  - **扩容与保底**：单次刷新上限由 14 提到 40，按板块保底（国际≥8、地缘≥5、军事≥5、工业≥8）与单源限流；新增人民网国际 / 国家统计局 / 国家发展改革委 3 源；同事件 6 小时后的后续进展以「进展追加」独立入包并挂 `updOf`；软稿过滤由白名单改为官方频道默认可入 + 黑名单剔除 + 评分排序。
  - **来源健康表**：`/api/news/status` 返回最近刷新、各源成功数 / 条数 / 错误与自动库日期分布，长期 0 条的源可据此替换。
- **聚焦追踪卡片化**：首页「聚焦追踪」栏与五板块同构（板块头 + 12 条追踪线芯片 + 三列卡片内滚），默认每线展示最新 1 条，点追踪线芯片看该线全部关联条目；点栏头 / 标题 / 「打开追踪台」仍进入追踪台做主题锁定与报告导出。
- **跨源互证与同题去重**：自动入包按标题 2-gram 相似度 + 数字签名 + 48 小时时间窗判定同事件；不同机构报道并入主条目的信源列表并在卡片标「互证 N」，同源或人工包已收录的同题直接跳过（一事实一卡片）。自动条目仍只同步官方标题与摘要、明确「未作研判」。
- **工业领域（实验版整合）**：紧凑栏含 8 子类 + 自动入包芯片；点栏头图标 / 标题 / 「全部 N 条 ›」/ 「展开全部」或顶栏「工业领域」芯片，打开共用板块大弹窗 #vdInd：子类筛选、展开全部 / 收起、含自动入包 / 含旧稿开关、本板块关键词搜索（命中高亮），点卡片进统一详情弹窗。原「装备专题」已折成「国内重大创新 / 能源装备」两个子类；原稿未标子类的研判稿按标签实验性归位（旁标 †）。
- **视图大弹窗**：科技财经 / 简报快讯 / 工业领域以接近全屏的大窗展示，主区域保持原样；科技财经两列（科技线 / 财经线），简报快讯两页签（每日简报 / 实时快讯），工业领域为完整工作台界面；国内 / 国际 / 地缘 / 军事四板块与工业领域共用同一个 #vdInd 板块大弹窗（头图、芯片、页脚随板块切换，弹窗内点其他板块顶栏芯片可直接换板块）。
- **详情逐级回退**：从板块大弹窗（或追踪台）点开条目详情时，详情窗缩小叠放并显示「← 返回「板块名」」面包屑；点返回或按 Esc 只关详情回到上一级，再按 Esc 才回主页面；从首页直接点开的详情不显示返回条。
- **联网更新**：页面右上「更新」按钮 → 服务端抓 15 源 → 自动筛稿入包（单次上限 40、板块保底）→ 重写 `news.js` → 页面刷新；服务端每 30 分钟也会自动跑一轮，页面打开时静默校验并载入最新包。
- **桌面模式**：Windows 下双击 `工作台.vbs` 以 Edge 应用窗口打开（无地址栏、无标签页）。

## 快速开始

需要 **Node.js 20+**（开发环境为 Node 22），无需 `npm install`。不想安装 Node？直接下载上面的 **Windows 免安装便携包**，解压后双击 `工作台.vbs` 就行。

```bash
node websearch_server.js        # 启动本地服务（默认 127.0.0.1:8756）
# 浏览器打开 http://127.0.0.1:8756/
```

或用 npm 脚本：

```bash
npm start                       # 同上
npm run verify                  # 静态回归（265 项断言）
npm run e2e                     # 端到端回归（需服务在线 + 本机 Edge，105 项）
npm run health                  # 只读数据体检 → health_report.json
npm run build:news              # 重建 news.js
```

Windows 桌面方式：

- 双击 `工作台.vbs`：检查 8756 服务，没起就隐藏拉起，再以 Edge `--app` 窗口打开；找不到 Edge 则退回默认浏览器。
- 双击 `启动联网检索服务.bat`：带控制台启动服务并打开浏览器。
- `start_websearch_hidden.vbs`：无窗口启动服务；如需开机自启，请在「启动」文件夹里放一个指向它的**快捷方式**（脚本按自身所在目录定位项目，直接复制到「启动」文件夹会找不到服务文件）。
- 三个启动器都会**优先使用同目录下的 `runtime\node.exe`**（便携包内置的运行时），找不到时才回退到系统 PATH / 默认安装位置的 Node.js。

> 端口可用 `node websearch_server.js 9000` 或环境变量 `PORT` 修改；服务默认只监听 `127.0.0.1`。
>
> GitHub 社区源默认匿名访问（60 次/小时，按出口 IP 共享）。如需提额至 5000 次/小时，可设置环境变量 `GITHUB_TOKEN`（或 `GH_TOKEN`，任意只读细粒度令牌即可），例如 PowerShell：`$env:GITHUB_TOKEN="github_pat_xxx"; node websearch_server.js`。令牌只在进程内存中使用，不写入仓库、快照或日志；不设置时自动沿用缓存 / `github_watch.json` 快照降级。

## 数据源

### 官方源（13 个）

央视新闻 / 中国新闻网 / 中国政府网 / 中国地震局 / 外交部 / 国防部网 / 中国军网 / 中国军网·战区 / 中国海警局 / 国务院台办 / 人民网国际 / 国家统计局 / 国家发展改革委。

频道：要闻 / 滚动 / 国内 / 国际 / 外交 / 国防 / 军事 / 台海 / 海警 / 财经 / 科技 / 社会 / 法治 / 政策 / 应急。快讯链接只允许落在上述官方域名内。

### GitHub 社区源（2 个，C 级信源）

- **GitHub 社区热榜**：通过 `api.github.com` Search API 查主题 `ai / semiconductor / energy` 内近 7 日有提交、按星标数排序的仓库（API 口径，不是官方 Trending 页面）。
- **GitHub 仓库动态**：11 个 AI / 芯片 / 能源重点仓库的 releases（近 30 日），如 vllm、transformers、pytorch、claude-code、triton、cutlass、llvm、rocBLAS、pvlib、EnergyPlus。

两类均只取 github.com 链接，标题带领域，摘要明示「社区自发布、非官方新闻事实」，归入「科技竞争」主线作观察信号。热榜缓存 30 分钟、releases 缓存 4 小时；未认证的 GitHub API 限额为 60 次/小时，额度不足时沿用 `github_watch.json` 快照降级。

## 工作原理

```
news_inbox.json（人工深度稿） ─┐
news_auto.json（自动入包）  ───┼─ make_news_pack.js ─ news.js ─ 页面启动自动并入
views_inbox.json（观察矩阵） ───┘
API 实时快讯（15 源）────────── auto_news.js（appendFromLive）── news_auto.json
```

- **页面**（`index.html`）是单文件应用：内置深度库基线（`window.DATA`）与全部样式和交互逻辑；启动后自动载入 `news.js` 更新包并按模式渲染。
- **服务**（`websearch_server.js`）只使用 Node 内置模块：
  - `GET /api/live` 聚合 15 源实时快讯（分源 + 源×频道保底、单源上限）；
  - `GET /api/news/refresh?fresh=1` 抓取 → 自动入包（过期清理 / 板块保底 / 进展追加）→ 调用生成器重写 `news.js`；服务端每 30 分钟自动执行一轮；
  - `GET /api/news/status` 最近刷新状态、来源健康表与自动库日期分布；
  - `GET /api/article` 按官方源白名单抓取正文；`/api/collect` 等接口维护「我的收录」。
- **自动入包**（`auto_news.js`）按官方频道默认准入 + 软稿黑名单 + 评分排序筛稿，按发布日期清理过期条目（自动 5 天 / 低频 30 天），写入 `news_auto.json`。
- **生成器**（`make_news_pack.js`）合并人工包、自动包与观察矩阵，产出带审计字段的 `news.js`。

## 目录结构

| 路径 | 说明 |
| --- | --- |
| `index.html` | 主页面（单文件，内置基线数据与全部交互逻辑） |
| `websearch_server.js` | 本地服务：实时快讯 / 联网更新 / 全文 / 收录 |
| `auto_news.js` | 自动入包筛选与 `news_auto.json` 增量写入 |
| `make_news_pack.js` | 更新包生成器与严谨性审计 |
| `news.js` | 更新包（`window.NEWS_UPDATE`），由生成器产出，页面启动自动并入 |
| `news_inbox.json` | 人工深度稿收件箱（事件、字段、标签、信源） |
| `views_inbox.json` | 观察矩阵：事件 → 多方观点 / 表态 |
| `tag_vocab.json` / `tag_norm.js` | 受控标签词表（260 词 + 别名归一） |
| `DATA_governed.json` | 内容治理后的基线数据导出 |
| `health_check.js` | 只读数据体检 → `health_report.json` |
| `verify_workbench.js` | 静态回归脚本（数据级 + 代码级断言） |
| `e2e_workbench.js` | 端到端回归（Edge headless + CDP 驱动真实页面） |
| `github_watch.json` | GitHub 社区源磁盘快照（API 限额 / 重启时降级用） |
| `collected.json` | 「我的收录」本地数据 |
| `工作台.vbs` / `start_websearch_hidden.vbs` / `启动联网检索服务.bat` | Windows 启动器 |
| `workbench.ico` | 程序图标 |
## 扩展与自定义

- **加一条人工深度稿**：编辑 `news_inbox.json` 的 `articles`（key 用 `u+MMDD+序号`），字段显式写全 `cat / region / date / risk / lvl / title / lede / sub / tags / org / url` 等，然后 `node make_news_pack.js` 重建 `news.js`。
- **加官方源**：在 `websearch_server.js` 的 `LIVE_SOURCES` 里加一个 `{ id, name, fn }`，并在 `e2e_workbench.js` 的官方域名白名单与 `auto_news.js` 的频道 / 源规则里同步登记。
- **调标签**：改 `tag_vocab.json`（受控词与别名），`tag_norm.js` 负责归一。
- **重新拍截图**：启动服务后，用任意浏览器访问 `http://127.0.0.1:8756/` 截图即可（端到端脚本的截图落在系统临时目录 `e2e_workbench.png`）。

## 内容口径

- 信源如实（机构名与链接归属一致）、一条一事、译名与用字按官方表述、字段显式、数字带时点与口径、事实与表态 / 预测分开写；**宁可少收不收，也不降门槛凑数**。
- 地名与称呼按官方表述（如「中国台湾地区」「台湾地区领导人」、外国领导人首次出现「职务＋国名＋姓名」、机构用全称）；`verify_workbench.js` 有专门断言守卫。
- 实时快讯来自官方源直连，**未经人工核编**，不替代研判结论；GitHub 条目一律标注社区源与 C 级信源。

## 测试与回归

```bash
node make_news_pack.js          # 重建 news.js
node --check news.js
node verify_workbench.js        # 258 项通过
node e2e_workbench.js           # 100 项通过（需 8756 服务在线、本机 Edge）
```

- 端到端脚本默认在常见安装路径查找 Edge，可用环境变量 `EDGE_PATH` 指定浏览器可执行文件；可用 `TEST_URL` 覆盖被测地址。
- 端到端流程中的「更新」步骤会真实重写 `news.js` / `news_auto.json` / `collected.json` / `github_watch.json`；如果工作区有未提交的自定义数据，测完请自行还原（例如 `git checkout -- news.js news_auto.json collected.json github_watch.json`）。

## 已知限制

- 启动器（`.vbs` / `.bat`）与桌面 `--app` 模式面向 Windows；核心页面与服务本身只依赖 Node.js，可在其他系统运行（手动执行 `node websearch_server.js`）。
- 桌面模式是 Edge 应用窗口，不是打包的独立可执行文件。
- 便携包里的 Node.js 运行时仅随 Release 附件分发（`runtime/` 已被 `.gitignore` 忽略），其许可证见包内 `runtime\LICENSE-node.txt`。
- 未设置 `GITHUB_TOKEN` 时 GitHub API 为匿名 60 次/小时（按出口 IP 共享），调试期频繁重启可能触发限额，此时以缓存 / `github_watch.json` 快照降级；设置只读令牌可提额至 5000 次/小时。
- 官方站点改版会导致个别源抓取失败；`/api/live` 会如实返回每个源的 `ok / n`，页面实时快讯视图展示十二源状态。
- 仓库内自带的新闻样本数据仅用于演示界面与回归测试，不是实时新闻服务。

## 数据与版权声明

- **代码**（页面、服务、脚本、样式）以 MIT 许可证开源，见 [LICENSE](LICENSE)。
- **新闻样本内容**（`news.js`、`news_inbox.json`、`news_auto.json`、`DATA_governed.json`、`views_inbox.json`、`collected.json`、`health_report.json` 等）摘自官方媒体与政府网站的公开报道，或来自 GitHub 公开 API，**版权归原发布方所有**，收录于此仅为演示与测试；不代表本项目立场，也不构成任何研判结论或投资建议。如需商用或公开发布衍生产品，请自行清空或替换为已获授权的数据，并遵守来源网站的服务条款与 robots 约定。
- 页面中的外链仅指向来源网站原文；抓取失败或无正文时页面不会伪造全文。

## 参与贡献

欢迎 Issue 与 PR：新增官方源、改进研判视图、修复抓取适配或补充测试断言都可以。提交前请跑一遍 `node verify_workbench.js` 与 `node e2e_workbench.js`，并保持「内容口径」一节里的严谨性约定。

使用体验、想法与展示：欢迎到 [Discussions](https://github.com/chlg1937/news-workbench/discussions) 交流；也欢迎看看 [v1.1.1 发布帖](https://github.com/chlg1937/news-workbench/discussions/2) 与 [v1.0.0 发布帖](https://github.com/chlg1937/news-workbench/discussions/1)。

## 许可证

[MIT](LICENSE) © 2026 chlg1937
