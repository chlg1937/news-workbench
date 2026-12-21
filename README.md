# 全球新闻情报工作台 1.0

本地运行的国际新闻深度研究工作台：**单文件页面 + 本地 Node 服务 + 10 个官方源 + 2 个 GitHub 社区源 + 每日简报**。
按「科技竞争 / 能源碳议程 / 贸易供应链 / 地缘安全」四条主线做常态化监测，全部数据留在本机，联网只为抓取官方源与 GitHub 官方 API。

## 组成

| 模块 | 说明 |
| --- | --- |
| `监测台_标题滚动版_实测版.html` | 主页面（单文件，内置深度库基线 + 全部交互逻辑） |
| `websearch_server.js` | 本地服务 `127.0.0.1:8756`：实时快讯 `/api/live`、联网更新 `/api/news/refresh`、收录 `/api/collect`、全文 `/api/article` |
| `news.js` | 更新包（`window.NEWS_UPDATE`），由 `make_news_pack.js` 生成，页面启动自动并入 |
| `auto_news.js` | 自动入包：把官方源快讯按软稿过滤 / 频道门槛 / 时效窗口筛成候选条目 |
| `make_news_pack.js` | 合并 `news_inbox.json` + `news_auto.json` → 写 `news.js`（含审计字段） |
| `tag_vocab.json` / `tag_norm.js` | 受控标签词表（260 词 + 别名归一） |
| `health_check.js` | 只读数据体检 → `health_report.json` |
| `verify_workbench.js` / `e2e_workbench.js` | 静态回归（242 项断言）/ 端到端回归（真实浏览器，63 项） |
| `工作台.vbs` / `workbench.ico` | 桌面启动器（服务没起先隐藏拉起）+ 程序图标 |
| `github_watch.json` | GitHub 社区源磁盘快照（API 限额 / 重启时降级用） |

## 快速开始

需要 Node.js 22（Windows）。

```bash
node websearch_server.js          # 启动本地服务
# 浏览器打开 http://127.0.0.1:8756/
```

- **桌面程序**：双击 `工作台.vbs`（或桌面快捷方式）→ 以独立窗口打开（Edge 应用模式，无地址栏）。
- **联网更新**：页面右上「更新」按钮 → 服务端抓 12 个源（10 官方 + 2 GitHub 社区）→ 自动入包 → 重写 `news.js` → 页面刷新。
- **实时快讯**：页面打开即抓、停留每 3 分钟自动刷新；只读展示，不计入库内统计。

## 实时快讯源（12 个：10 官方 + 2 GitHub 社区）

官方站点：央视新闻 / 中国新闻网 / 中国政府网 / 中国地震局 / 外交部 / 国防部网 / 中国军网 / 中国军网·战区 / 中国海警局 / 国务院台办。

GitHub 社区源（C 级、非官方新闻事实）：
- **GitHub 社区热榜**：`api.github.com` Search API「主题 ai / semiconductor / energy 内近 7 日有提交、按星标数排序」。这是 API 口径的热榜，**不是**官方 Trending 页面；机构账号或 ≥5000 stars、描述完整、噪声过滤后入列。
- **GitHub 仓库动态**：11 个 AI / 芯片 / 能源重点仓库的 releases（近 30 日），如 vllm、transformers、pytorch、claude-code、triton、cutlass、llvm、rocBLAS、pvlib、EnergyPlus。

两类均只取 github.com 链接，标题带领域，摘要明示「社区自发布、非官方新闻事实」；热榜缓存 30 分钟、releases 缓存 4 小时，API 限额不足时沿用 `github_watch.json` 快照。

频道：要闻 / 滚动 / 国内 / 国际 / 外交 / 国防 / 军事 / 台海 / 海警 / 财经 / 科技 / 社会 / 法治 / 政策 / 应急。

## 页面视图

- 顶栏 13 枚芯片：总览 / 国内要闻 / 国际新闻 / 地缘热点 / 军事动向 / 重大新闻 / 工业领域 / 科技财经 / 实时快讯 / 每日简报 / 装备专题 / 聚焦追踪 / 我的收录
- **地图**：14 个热点着色联动、放大层（滚轮缩放 / 拖拽 / 焦点带）、海运航线、关键通道、经纬度读数
- **每日简报**：四条主线各取 3–5 条高/中风险条目 + 热点态势对比（每日快照存 localStorage，保留 14 天），可导出 Markdown
- **关联条目**：按标题最大公共实词片段 / 标签稀缺度 / 热点方向判强相关，逐条写明理由

## 数据流

```
news_inbox.json（人工深度稿） ─┐
news_auto.json（自动入包）  ───┼─ make_news_pack.js ─ news.js ─ 页面启动自动并入
views_inbox.json（观察矩阵） ───┘
API 实时快讯（含 GitHub 社区源）── auto_news.js（appendFromLive）── news_auto.json
```

## 回归口径

```bash
node make_news_pack.js       # 重建 news.js
node --check news.js
node verify_workbench.js     # 静态回归（全部通过）
node e2e_workbench.js        # 端到端（需 8756 服务在线 + 本机 Edge）
```

## 内容口径

信源如实、一条一事、译名与用字按官方表述、字段显式、数字带时点与口径、事实与表态/预测分开写；**宁可少收不收，也不降门槛凑数**。
GitHub 条目单独标注社区源与 C 级信源，一律归入「科技竞争」主线作观察信号，不冒充官方新闻或研判结论。
