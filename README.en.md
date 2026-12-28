# Global News Intelligence Workbench 1.2

[简体中文](README.md) | **English**

**Global News Intelligence Workbench** is a local-first, open-source news intelligence dashboard. It aggregates **13 Chinese official news sources and 2 GitHub community feeds (15 total)**, organizes items along four tracks (tech competition, energy & carbon, trade & supply chains, geopolitics), and gives you a hotspot map, daily briefings, live wires, research views and a local collection list. Everything stays on your machine; the network is used only to fetch public sources.

![license](https://img.shields.io/badge/license-MIT-blue.svg)
![node](https://img.shields.io/badge/node-%3E%3D20-339933.svg)
![deps](https://img.shields.io/badge/dependencies-0-brightgreen.svg)
![platform](https://img.shields.io/badge/platform-Windows%20%7C%20Node.js-lightgrey.svg)

![Workbench overview](docs/screenshot.jpg)

## Download

- **Windows portable ZIP (v1.1.1, ~35 MB, no Node.js installation needed)**: [news-workbench-v1.1.1-windows-x64-portable.zip](https://github.com/chlg1937/news-workbench/releases/download/v1.1.1/news-workbench-v1.1.1-windows-x64-portable.zip) — unzip, then double-click `工作台.vbs` (the bundled Node.js 24 runtime is included). If VBScript is disabled, double-click `启动联网检索服务.bat` instead.
- **Project homepage**: <https://chlg1937.github.io/news-workbench/>
- **All releases**: [Releases](https://github.com/chlg1937/news-workbench/releases/latest)

The UI is primarily in Chinese (zh-CN).

## Highlights

- **6 unified workbench sections** — domestic, world, geopolitical hotspots, military, industry and focus tracking — sharing compact cards, filter chips and a full section modal. Opening an item from a section modal shows a stepped detail window with a "← Back to section" button and breadcrumb; Esc steps back one level at a time.
- **v1.2 freshness upgrade** — auto-ingested items expire after 5 days, hand-written analyses after 7 days, and low-frequency channels (coast guard, Taiwan Strait, diplomacy, defence) after 30 days; expired drafts are archived out of the news feed and can be revealed with the "include old drafts" toggle. Auto items are now shown by default, the header reports recent/today counts and pack version, and a "today's live wires" button shows the day's live count. The server refreshes every 30 minutes on its own; the page checks `/api/news/status` on open and silently pulls a newer pack when needed. Each refresh admits up to 40 items with per-section floors, and follow-up developments are appended as separate items.
- **Hotspot Map 3.0** — 14 hotspots, auto-coloured with item counts, major shipping routes and 5 key chokepoints; wheel zoom, drag pan and focus.
- **Daily briefing + live wires** — a daily briefing per track (Markdown export), plus live headlines from 13 official sources refreshed every 3 minutes on the live tab.
- **Research views** — risk/source grading, transmission chains, issue threads, tracking lines, and related items with a stated reason.
- **Local-first** — server binds only to `127.0.0.1`; bookmarks, marks and settings live in local JSON files. No account, no cloud storage, no analytics SDK.
- **Zero third-party dependencies** — the server uses only the Node.js standard library (Node.js 20+), no `npm install` needed. The frontend is a single HTML file.
- **Cross-source corroboration** — near-duplicate headlines from different organisations within 48 hours are merged into one item with a "corroborated N" badge; same-source or already-ingested duplicates are skipped. Setting `GITHUB_TOKEN` (or `GH_TOKEN`) raises the GitHub API limit from 60 to 5000 req/h; the token is used in memory only and never written to disk.
- **Regression-tested** — 265 static assertions and 105 browser end-to-end checks in the repository.

## Quick start

From source (Node.js 20+):

```bash
git clone https://github.com/chlg1937/news-workbench.git
cd news-workbench
node websearch_server.js
# open http://127.0.0.1:8756/
```

On Windows you can also double-click `工作台.vbs` (starts the local service hidden and opens an Edge app window) or `启动联网检索服务.bat` (console window).

Optional npm scripts:

```bash
npm start          # same as: node websearch_server.js
npm run verify     # static regression (265 assertions)
npm run e2e        # browser E2E (needs the service on 8756 + Edge, 105 checks)
npm run health     # read-only data check → health_report.json
npm run build:news # rebuild news.js
```

## Data sources

**13 official sources**: CCTV News, China News Service, gov.cn, China Earthquake Networks Center, Ministry of Foreign Affairs, Ministry of National Defense, China Military Online, China Military Online (theatre commands), China Coast Guard, the Taiwan Affairs Office of the State Council, People's Daily Online World, National Bureau of Statistics, and the National Development and Reform Commission. Links for live wires are restricted to these official domains.

**2 GitHub community feeds** (graded C): GitHub Search for active repos in `ai / semiconductor / energy` (API-based, not the Trending page), and releases from 11 key AI / chip / energy repositories. These are labelled as community signals, not official facts, and fall back to the local `github_watch.json` snapshot when the unauthenticated API limit is reached.

## How it works

- `index.html` — single-file frontend: embedded baseline data, all styles and interactions.
- `websearch_server.js` — HTTP service using only Node.js built-ins: `/api/live`, `/api/news/refresh`, `/api/news/status`, `/api/article`, `/api/collect`, etc. A background loop refreshes the news pack every 30 minutes (`NEWS_AUTO_REFRESH_MIN=0` disables it).
- `news.js` — merged update pack generated by `make_news_pack.js`; `news_inbox.json` / `news_auto.json` / `views_inbox.json` are the inputs.
- `verify_workbench.js`, `e2e_workbench.js`, `health_check.js` — regression and health tooling.

## Notes & disclaimers

- The news samples bundled in this repository are for **demonstration and regression testing only**; copyright belongs to their original publishers. They are not live news and do not represent any judgement or investment advice.
- Live wires come directly from official sources and are **not human-edited**; always check the original source.
- Windows launchers and the Edge `--app` mode target Windows; the page and server themselves only need Node.js and run on any OS with `node websearch_server.js`.

## Community

- Questions, ideas and showcases: [GitHub Discussions](https://github.com/chlg1937/news-workbench/discussions) — see the [v1.0.0 release announcement](https://github.com/chlg1937/news-workbench/discussions/1).
- Bug reports and concrete requests: [Issues](https://github.com/chlg1937/news-workbench/issues).

## License

[MIT](LICENSE) © 2026 chlg1937. The portable ZIP also bundles a Node.js runtime under its own license (see `runtime/LICENSE-node.txt` inside the archive).
