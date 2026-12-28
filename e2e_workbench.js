// 临时端到端测试：真实浏览器（Edge headless + CDP）驱动工作台关键流程
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

// 浏览器路径：可用环境变量 EDGE_PATH 指定；否则在 Edge 常见安装位置里找
function resolveEdge() {
  if (process.env.EDGE_PATH && fs.existsSync(process.env.EDGE_PATH)) return process.env.EDGE_PATH;
  const cands = [
    process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe'),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Microsoft/Edge/Application/msedge.exe'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft/Edge/Application/msedge.exe'),
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe'
  ].filter(Boolean);
  for (const c of cands) if (fs.existsSync(c)) return c;
  return 'msedge.exe';
}
const EDGE = resolveEdge();
const PORT = 9331;
const PROF = path.join(os.tmpdir(), 'edgeprof_e2e_run_' + Date.now());
const URL = process.env.TEST_URL || 'http://127.0.0.1:8756/';
const sleep = ms => new Promise(r => setTimeout(r, ms));

function getJSON(url) {
  return new Promise((res, rej) => {
    http.get(url, r => {
      let s = '';
      r.on('data', d => s += d);
      r.on('end', () => { try { res(JSON.parse(s)); } catch (e) { rej(e); } });
    }).on('error', rej);
  });
}

(async () => {
  const edge = spawn(EDGE, [
    '--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROF,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1680,980', 'about:blank'
  ], { stdio: 'ignore' });

  let target = null;
  for (let i = 0; i < 40 && !target; i++) {
    await sleep(300);
    try {
      const list = await getJSON('http://127.0.0.1:' + PORT + '/json/list');
      target = list.find(t => t.type === 'page');
    } catch (e) {}
  }
  if (!target) { console.log('FAIL: 没能连上浏览器调试端口'); edge.kill(); process.exit(1); }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });

  let seq = 0; const pend = new Map(); const errors = [];
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      errors.push('exception: ' + (d.exception && d.exception.description ? d.exception.description : d.text));
    }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      errors.push('console.error: ' + m.params.args.map(a => a.value || a.description || '').join(' '));
    }
  });
  const send = (method, params) => new Promise(res => { const i = ++seq; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
  async function evalJS(expr) {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) throw new Error('eval: ' + JSON.stringify(r.result.exceptionDetails));
    return r.result && r.result.result ? r.result.result.value : undefined;
  }
  async function waitFor(fn, timeout, label) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      let v = false;
      try { v = await evalJS('(' + fn.toString() + ')()'); } catch (e) {}
      if (v) return v;
      await sleep(250);
    }
    throw new Error('超时：' + label);
  }
  const results = [];
  function chk(name, ok, extra) { results.push({ name, ok: !!ok, extra }); console.log((ok ? '  ✓ ' : '  ✗ ') + name + (extra !== undefined ? '  → ' + extra : '')); }

  try {
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Page.navigate', { url: URL });
    await waitFor(() => document.readyState === 'complete' && !!document.getElementById('nwSearch'), 15000, '页面加载');
    await sleep(800);

    // 1. 首页基础
    const base = await evalJS('(function(){var g=document.querySelector(".nwgrid");var cs=document.querySelectorAll(".tb-chips a");var ind=document.querySelector(\'.nwcol[data-cat="industry"]\');return {title:document.title,cards:document.querySelectorAll(".nwgrid .ind-card").length,chips:cs.length,labels:Array.prototype.map.call(cs,function(a){return a.textContent.replace(/\\d+$/,"").trim()}).join("|"),tf:!!document.getElementById("chipTF"),coll:!!document.getElementById("chipCollect"),brief:!!document.getElementById("chipBrief"),briefTxt:(document.getElementById("chipBrief")||{}).textContent||"",briefN:((document.getElementById("briefN")||{}).textContent||""),chipsH:cs.length>1?Math.round(cs[cs.length-1].getBoundingClientRect().top-cs[0].getBoundingClientRect().top):99,catCols:document.querySelectorAll(".nwcol[data-cat]:not([data-cat=focus])").length,newsCol:!!document.querySelector(\'.nwcol[data-cat="news"]\'),eq:!!document.querySelector(".nwcol[data-cat=industry] .eqhd"),indW:ind?Math.round(ind.getBoundingClientRect().width):0}})()');
    chk('页面标题正确', base.title === '全球新闻情报工作台1.2', base.title);
    chk('首页五板块渲染正常（≥15 条）', base.cards >= 15, base.cards + ' 条');
    chk('顶栏芯片 10 枚（较原 13 枚减 3）', base.chips === 10, base.chips + ' 枚：' + base.labels);
    chk('入口重组：科技财经 / 简报快讯 / 我的收录在位，重大新闻 / 实时快讯 / 装备专题独立芯片取消', base.tf && base.brief && /^简报快讯/.test(base.briefTxt) && base.coll && !/重大新闻|实时快讯/.test(base.labels.replace('简报快讯', '')) && !/装备专题/.test(base.labels), base.labels);
    chk('重大新闻栏目取消：五板块为国内 / 国际 / 地缘 / 军事 / 工业', base.catCols === 5 && !base.newsCol, base.catCols + ' 个 data-cat 栏');
    const briefN0 = await waitFor(function () { var b = document.getElementById('briefN'); return b && /^\d+$/.test(b.textContent.trim()) && +b.textContent >= 20 ? +b.textContent : false; }, 5000, '简报快讯徽标').catch(function () { return 0; });
    chk('简报快讯入口在位且徽标显示四线高/中风险合计', base.brief && briefN0 >= 20, briefN0 + ' 条');
    chk('顶栏 ' + base.chips + ' 枚芯片单行不换行', base.chipsH < 20, 'top差 ' + base.chipsH + 'px');

    // 1b. 打开即实时：自动抓官方源（无需手工更新），并验证「实时快讯」视图
    const liveAuto = await waitFor(() => {
      var c = document.getElementById('chipBrief');
      if (!c) return false;
      var m = /上次抓取\s+\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}\s*·\s*(\d+)\s*条/.exec(c.title || '');
      return m && +m[1] >= 50 ? { n: +m[1], title: c.title } : false;
    }, 25000, '打开页面自动抓取实时快讯');
    chk('打开即抓：实时快讯后台抓取完成且 ≥50 条（入口标题显示条数）', liveAuto.n >= 50, liveAuto.n + ' 条');
    chk('打开即抓：chip 标题含抓取时间与 3 分钟自动刷新说明', /上次抓取\s+\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(liveAuto.title) && /每 3 分钟自动刷新/.test(liveAuto.title), liveAuto.title);
    const liveApi = await evalJS('(async function(){var r=await fetch("/api/live");var j=await r.json();var bad=[],hosts={};(j.items||[]).forEach(function(x){try{var h=new URL(x.url).hostname;hosts[h]=(hosts[h]||0)+1;if(!/(^|\\.)(cctv\\.com|cctv\\.cn|chinanews\\.com\\.cn|gov\\.cn|cea\\.gov\\.cn|fmprc\\.gov\\.cn|mfa\\.gov\\.cn|mod\\.gov\\.cn|81\\.cn|ccg\\.gov\\.cn|gwytb\\.gov\\.cn|people\\.com\\.cn|stats\\.gov\\.cn|ndrc\\.gov\\.cn|github\\.com)$/.test(h))bad.push(h)}catch(e){bad.push("badurl")}});return {ok:!!j.ok,n:(j.items||[]).length,bad:bad.length,hosts:Object.keys(hosts),ch:(j.channels||[]).length,src:(j.sources||[]).length,dup:j.dupSkipped||0,chNames:(j.channels||[]).map(function(c){return c.name}),srcOk:(j.sources||[]).filter(function(s){return s.ok&&s.n>0}).length,allTitled:(j.items||[]).every(function(x){return x.title&&x.time&&/^https?:\\/\\//.test(x.url)})}})()');
    chk('实时接口 /api/live 返回快讯且字段完整（标题/时间/链接）', liveApi.ok && liveApi.n >= 50 && liveApi.allTitled, liveApi.n + ' 条 / ' + liveApi.src + ' 源');
    chk('实时接口：所有链接均属官方域名或 GitHub 仓库页（央视/中新网/政府网/地震局/外交部/国防部网/中国军网/军网战区/海警局/台办/人民网国际/统计局/发改委/GitHub）', liveApi.bad === 0 && liveApi.hosts.length >= 3, liveApi.hosts.join(','));
    chk('实时接口：十五源在位（13 官方 + 2 GitHub 社区）且外交/国防/军事/台海/海警频道在位', liveApi.src === 15 && liveApi.srcOk >= 14 && ['外交', '国防', '军事', '台海', '海警'].every(function(c){return liveApi.chNames.indexOf(c) >= 0}), liveApi.src + ' 源 / 有效 ' + liveApi.srcOk + ' / ' + liveApi.chNames.filter(function(n){return ['外交','国防','军事','台海','海警'].indexOf(n)>=0}).join('+'));
    const ghApi = await evalJS('(async function(){var r=await fetch("/api/live");var j=await r.json();var g=(j.items||[]).filter(function(x){return /^GitHub/.test(x.src||"")});return {n:g.length,trend:g.filter(function(x){return /热榜/.test(x.src)}).length,rel:g.filter(function(x){return /仓库动态/.test(x.src)}).length,cat:g.filter(function(x){return /人工智能|芯片半导体|能源电力/.test(x.title)}).length,https:g.every(function(x){return x.url.indexOf("https://github.com/")===0}),src:(j.sources||[]).filter(function(x){return /^GitHub/.test(x.name)}).map(function(x){return x.name+":"+(x.ok?x.n:"ERR")})}})()');
    chk('GitHub 社区源：热榜 / 仓库动态入列且标题标注领域、链接均为 github.com', ghApi.n >= 1 && ghApi.cat === ghApi.n && ghApi.https && ghApi.src.length === 2, ghApi.src.join(' / ') + ' · 入列 ' + ghApi.n + ' 条');
    chk('实时接口：返回频道（≥12）与跨源去重统计', liveApi.ch >= 12 && liveApi.dup > 0, liveApi.ch + ' 频道 / 去重 ' + liveApi.dup);

    await evalJS('(function(){document.getElementById("chipBrief").click();return 1})()');
    await sleep(350);
    await evalJS('(function(){var t=document.querySelector(".bntab[data-bntab=live]");if(t)t.click();return 1})()');
    await sleep(450);
    const lv = await evalJS('(function(){var d=document.getElementById("viewDlg");var g=document.getElementById("vdGrid");var mg=document.getElementById("nwGrid");var cols=g.querySelectorAll(".tfcol.lvcol");var items=g.querySelectorAll(".lvcol .lvitem");var stat=cols[1];var tabs=g.querySelectorAll(".lvt");var first=items[0];return {vdOn:d.classList.contains("on"),vdTitle:(document.getElementById("vdTitle")||{}).textContent||"",mainTf:mg.classList.contains("tfmode"),mainCols:mg.querySelectorAll(".nwcol[data-cat]:not([data-cat=focus])").length,cols:cols.length,n:items.length,stat:stat?stat.querySelectorAll(".crow").length:0,tabs:tabs.length,activeChip:!!document.querySelector(".tb-chips a.on#chipBrief"),tabOn:!!g.querySelector(".bntab.on[data-bntab=live]"),w1:cols[0]?Math.round(cols[0].getBoundingClientRect().width):0,w2:cols[1]?Math.round(cols[1].getBoundingClientRect().width):0,firstCh:first?((first.querySelector(".lvch")||{}).textContent||""):"",firstSrc:first?((first.querySelector(".lvsrc")||{}).textContent||""):"",firstTitle:first?((first.querySelector("h5")||{}).textContent||"").slice(0,30):"",statTxt:(cols[1]?cols[1].textContent:"").replace(/\\s+/g," ")}})()');
    chk('简报快讯：合并大弹窗打开，实时快讯在第二个页签内（主区域保持五板块）', lv.vdOn && lv.vdTitle === '简报快讯' && lv.tabOn && !lv.mainTf && lv.mainCols === 5, 'vd=' + lv.vdOn + ' / 主区 ' + lv.mainCols + ' 板块');
    chk('简报快讯 · 实时快讯页签：两列通栏且左列有条目', lv.cols === 2 && lv.n >= 20 && Math.abs(lv.w1 - lv.w2) <= 2, lv.n + ' 条 / ' + lv.w1 + ':' + lv.w2);
    chk('简报快讯 · 实时快讯页签：十五源状态面板与频道筛选在位', lv.stat === 15 && lv.tabs >= 12, lv.stat + ' 源 / ' + lv.tabs + ' 频道');
    const lvGh = await evalJS('(function(){var g=document.getElementById("vdGrid");var tags=g.querySelectorAll(".lvitem .ghTag");var gh=g.querySelectorAll(".lvitem .lvsrc.gh");return {tag:tags.length,src:gh.length,txt:tags[0]?tags[0].textContent:""}})()');
    chk('实时快讯视图：GitHub 条目有紫色「社区」标记，区别于官方源', lvGh.src === 0 || (lvGh.tag === lvGh.src && lvGh.txt === '社区'), '社区标记 ' + lvGh.tag + ' 枚');
    chk('实时快讯视图：顶栏 chip 点亮且首条带来源/标题', lv.activeChip && lv.firstSrc && lv.firstTitle.length >= 6, lv.firstCh + ' · ' + lv.firstSrc + ' · ' + lv.firstTitle);
    chk('实时快讯视图：口径写明官方源 + 社区源、未人工核编、不计入库内条数', /官方源 \+ 社区源/.test(lv.statTxt) && /C 级信源/.test(lv.statTxt) && /不计入库内条数与板块统计/.test(lv.statTxt), '口径说明在位');

    // 频道筛选
    const chTest = await evalJS('(function(){var t=document.querySelector(".lvt[data-lvch=\\"要闻\\"]")||document.querySelectorAll(".lvt")[1];if(!t)return null;var ch=t.getAttribute("data-lvch");t.click();var items=document.querySelectorAll("#vdGrid .lvcol .lvitem");var chs={};items.forEach(function(x){var c=(x.querySelector(".lvch")||{}).textContent||"";chs[c]=(chs[c]||0)+1});return {ch:ch,n:items.length,chs:Object.keys(chs)}})()');
    chk('实时快讯：频道筛选只留该频道', !!chTest && chTest.n > 0 && chTest.chs.length === 1 && chTest.chs[0] === chTest.ch, chTest ? chTest.ch + ' → ' + chTest.n + ' 条' : 'no tab');
    await evalJS('(function(){var t=document.querySelector(".lvt[data-lvch=\\"all\\"]");if(t)t.click();return 1})()');
    await sleep(200);
    const allN = await evalJS('(function(){return document.querySelectorAll("#vdGrid .lvcol .lvitem").length})()');

    // 视图内关键词过滤（只过滤快讯，不弹联网浮层）
    await evalJS('(function(){var i=document.getElementById("nwSearch");i.focus();i.value="中国";i.dispatchEvent(new Event("input",{bubbles:true}));return 1})()');
    await sleep(800);
    const lvQ = await evalJS('(function(){var items=document.querySelectorAll("#vdGrid .lvcol .lvitem");var hit=0;items.forEach(function(x){if(/中国/.test(x.textContent))hit++});var p=document.getElementById("webPanel");return {n:items.length,hit:hit,webOpen:!!(p&&p.classList.contains("on")&&(function(){var w=document.getElementById("webPanel");return w&&w.classList.contains("live")})()),chipOn:!!document.querySelector(".tb-chips a.on#chipBrief")}})()');
    chk('实时快讯：页签内关键词过滤（只过滤快讯，不弹联网浮层）', lvQ.n > 0 && lvQ.n < allN && lvQ.hit === lvQ.n && !lvQ.webOpen && lvQ.chipOn, lvQ.n + ' / ' + allN + ' 条');
    await evalJS('(function(){var i=document.getElementById("nwSearch");i.value="";i.dispatchEvent(new Event("input",{bubbles:true}));i.blur();return 1})()');
    await sleep(300);

    // 点条目读全文（可收进库按钮可见），Esc 关闭
    await evalJS('(function(){var it=document.querySelector("#vdGrid .lvcol .lvitem");if(it)it.click();return 1})()');
    const artLv = await waitFor(() => {
      var b = document.getElementById('artBox');
      if (!b || !b.classList.contains('on')) return false;
      var body = document.getElementById('artBody');
      var done = body.querySelectorAll('.art-p').length > 0 || body.querySelector('.art-fail');
      if (!done) return false;
      var sv = document.getElementById('artSave');
      return { ps: body.querySelectorAll('.art-p').length, saveShown: getComputedStyle(sv).display !== 'none', title: document.getElementById('artTitle').textContent.slice(0, 24) };
    }, 20000, '实时快讯条目读全文');
    chk('实时快讯：点条目弹出全文阅读层且「＋ 收进库」可见', artLv.ps > 0 && artLv.saveShown, artLv.ps + ' 段 / ' + artLv.title);
    await evalJS('(function(){document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));return 1})()');
    await sleep(250);

    // 立即刷新
    const rf0 = await evalJS('(function(){var b=document.querySelector("[data-act=\\"live-refresh\\"]");if(!b)return null;b.click();return {txt:b.textContent}})()');
    const rf1 = await waitFor(() => {
      var b = document.querySelector('[data-act="live-refresh"]');
      var st = document.querySelector('.lvstat .fcnt');
      return b && b.textContent.trim() === '立即刷新' && st && st.textContent.trim() === 'LIVE' ? { txt: b.textContent.trim() } : false;
    }, 25000, '立即刷新完成');
    chk('实时快讯：立即刷新可重新抓取并恢复 LIVE', !!rf0 && rf1.txt === '立即刷新' && await evalJS('(function(){return document.querySelectorAll("#vdGrid .lvcol .lvitem").length})()') >= 20, '刷新完成');

    // 视图大弹窗：× 关闭 → 主区域仍是七栏，chip 高亮恢复（总览）
    await evalJS('(function(){document.getElementById("vdX").click();return 1})()');
    await sleep(400);
    const vdClosed = await evalJS('(function(){var d=document.getElementById("viewDlg");var g=document.getElementById("nwGrid");return {vdOn:d.classList.contains("on"),vdEmpty:document.getElementById("vdGrid").children.length,mainTf:g.classList.contains("tfmode"),cards:g.querySelectorAll(".ind-card").length,active:(document.querySelector(".tb-chips a.on")||{}).textContent||""}})()');
    chk('简报快讯关闭：× 关闭后主区域保持五板块、chip 高亮恢复总览', !vdClosed.vdOn && !vdClosed.mainTf && vdClosed.cards >= 15 && /总览/.test(vdClosed.active), vdClosed.cards + ' 卡 / ' + vdClosed.active + ' / 弹窗残留子节点 ' + vdClosed.vdEmpty);

    // 1c. 简报快讯 · 每日简报页签：四条主线要点 + 热点态势对比 + 快照 + 导出
    await evalJS('(function(){document.getElementById("chipBrief").click();return 1})()');
    await sleep(450);
    const bf = await evalJS('(function(){var g=document.getElementById("vdGrid");var cols=g.querySelectorAll(".nwcol.tfcol");var secs=g.querySelectorAll(".bfcol .brief-sec");var items=g.querySelectorAll(".bfcol .brief-i");var ht=g.querySelectorAll(".bfstat .bh-table tbody tr");var bn=document.getElementById("briefN");var snap={};try{snap=JSON.parse(localStorage.getItem("monitor.hot.snap.v1")||"{}")}catch(e){}var days=Object.keys(snap).sort();var mk=function(n){return String(n).padStart(2,"0")};var dd=new Date(Date.now()+8*3600*1000);var today=dd.getUTCFullYear()+"-"+mk(dd.getUTCMonth()+1)+"-"+mk(dd.getUTCDate());var per=[];secs.forEach(function(s){per.push(s.querySelectorAll(".brief-i").length)});return {tf:g.classList.contains("tfmode"),vdOn:document.getElementById("viewDlg").classList.contains("on"),vdTitle:(document.getElementById("vdTitle")||{}).textContent||"",bnTabOn:!!g.querySelector(".bntab.on[data-bntab=daily]"),cols:cols.length,secs:secs.length,items:items.length,per:per,ht:ht.length,ops:g.querySelectorAll(".brief-ops button").length,chipOn:!!document.querySelector(".tb-chips a.on#chipBrief"),bn:bn?bn.textContent.trim():"",head:(cols[0]?cols[0].querySelector("h4"):{textContent:""}).textContent.replace(/\\s+/g," ").trim().slice(0,40),prevTxt:(g.querySelector(".bfstat .tfgrp b")||{textContent:""}).textContent,hasTable:!!g.querySelector(".bfstat .bh-table"),w1:cols[0]?Math.round(cols[0].getBoundingClientRect().width):0,w2:cols[1]?Math.round(cols[1].getBoundingClientRect().width):0,snapDay:days.indexOf(today)>=0,snapN:days.length?Object.keys(snap[days[days.length-1]].hot||{}).length:0,snapActive:days.length?(snap[days[days.length-1]].active||0):0,hotChg:Array.prototype.map.call(ht,function(r){return r.cells[3].textContent}).join(",")}})()');
    chk('简报快讯 · 每日简报页签：同一大弹窗内两列（四条主线 + 热点态势）', bf.tf && bf.vdOn && bf.vdTitle === '简报快讯' && bf.bnTabOn && bf.cols === 2 && Math.abs(bf.w1 - bf.w2) <= 2, bf.w1 + ':' + bf.w2 + ' / ' + bf.head);
    chk('每日简报：四条主线各取 3–5 条高/中风险条目', bf.secs === 4 && bf.items >= 12 && bf.items <= 20 && bf.per.every(function (n) { return n >= 3 && n <= 5; }), bf.per.join(' / '));
    const bfGh = await evalJS('(function(){var ss=document.querySelectorAll(".bfcol .brief-sec");var first=ss[0];var all=document.querySelectorAll(".bfcol .brief-i");return {first:first?(first.textContent||"").slice(0,260):"",inFirst:first?Array.prototype.filter.call(first.querySelectorAll(".brief-i"),function(x){return /GitHub/.test(x.textContent||"")}).length:0,inAll:Array.prototype.filter.call(all,function(x){return /GitHub/.test(x.textContent||"")}).length}})()');
    chk('每日简报：GitHub 社区信号进入「科技竞争」主线', bfGh.inFirst >= 1 && bfGh.inAll === bfGh.inFirst, '首线 ' + bfGh.inFirst + ' 条 / 全简报 ' + bfGh.inAll + ' 条');
    chk('每日简报：热点态势表 14 行 + 导出/复制按钮在位', bf.hasTable && bf.ht === 14 && bf.ops === 2, bf.ht + ' 行 / ' + bf.ops + ' 按钮');
    chk('每日简报：chip 点亮且徽标显示四线高/中风险合计', bf.chipOn && /^\d+$/.test(bf.bn) && +bf.bn >= 20, bf.bn + ' 条');
    chk('每日简报：首次生成显示「暂无昨日基线」且较上次列为 —', /首次生成/.test(bf.prevTxt) && bf.hotChg === Array(14).fill('—').join(','), bf.prevTxt + ' ｜ ' + bf.hotChg.slice(0, 20));
    chk('每日简报：当日热点快照已写入 localStorage（14 热点 + 活跃数）', bf.snapDay && bf.snapN === 14 && bf.snapActive >= 8, '快照 ' + bf.snapDay + ' / 热点 ' + bf.snapN + ' / 活跃 ' + bf.snapActive);
    await evalJS('(function(){var b=document.querySelector(".brief-ops [data-act=\\"brief-export\\"]");if(b)b.click();return 1})()');
    await sleep(300);
    const bfEx = await evalJS('(function(){var t=document.getElementById("upToast");return {on:!!(t&&t.classList.contains("on")),txt:t?t.textContent:""}})()');
    chk('每日简报：导出 Markdown 触发下载并提示文件名', bfEx.on && /已导出每日简报：每日简报_\d{4}-\d{2}-\d{2}\.md/.test(bfEx.txt), bfEx.txt);
    await evalJS('(function(){var i=document.getElementById("nwSearch");i.focus();i.value="中国";i.dispatchEvent(new Event("input",{bubbles:true}));return 1})()');
    await sleep(450);
    const bfQ = await evalJS('(function(){var g=document.getElementById("vdGrid");var items=g.querySelectorAll(".bfcol .brief-i");var all=0;items.forEach(function(x){all+= /中国/.test(x.textContent)?1:0});return {n:items.length,hit:all,secs:g.querySelectorAll(".bfcol .brief-sec").length,tf:g.classList.contains("tfmode"),chipOn:!!document.querySelector(".tb-chips a.on#chipBrief")}})()');
    chk('简报快讯 · 每日简报页签：关键词过滤生效且页签保持', bfQ.tf && bfQ.chipOn && bfQ.secs === 4 && bfQ.n >= 1 && bfQ.n < bf.items, bfQ.n + ' / ' + bf.items + ' 条（含关键词 ' + bfQ.hit + '）');
    await evalJS('(function(){var i=document.getElementById("nwSearch");i.value="";i.dispatchEvent(new Event("input",{bubbles:true}));i.blur();return 1})()');
    await sleep(400);
    await evalJS('(function(){var it=document.querySelector(".bfcol .brief-i");if(it)it.click();return 1})()');
    const bfDlg = await waitFor(function () { var d = document.getElementById('dlg'); if (!d || getComputedStyle(d).display === 'none') return false; var t = (document.getElementById('dlgTitle') || {}).textContent || ''; return t.length >= 4 ? { title: t.slice(0, 26) } : false; }, 6000, '简报条目详情').catch(function () { return null; });
    chk('每日简报：点条目可打开详情弹层', !!(bfDlg && bfDlg.title), bfDlg && bfDlg.title);
    await evalJS('(function(){document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));return 1})()');
    await sleep(300);

    // 退出恢复七栏
    await evalJS('(function(){var a=document.querySelectorAll(".tb-chips a");for(var i=0;i<a.length;i++){if(a[i].textContent.trim()==="总览"){a[i].click();break;}}return 1})()');
    await sleep(300);
    const backHome = await evalJS('(function(){var g=document.getElementById("nwGrid");return {tf:g.classList.contains("tfmode"),cards:g.querySelectorAll(".ind-card").length,cols:g.querySelectorAll(".nwcol[data-cat]:not([data-cat=focus])").length,open:document.getElementById("viewDlg").classList.contains("on")}})()');
    chk('关闭简报快讯弹窗后回到总览五板块', !backHome.open && !backHome.tf && backHome.cols === 5 && backHome.cards >= 15, backHome.cards + ' 条 / ' + backHome.cols + ' 板块');

    // 2. 输入即搜（防抖后自动联网）
    await evalJS('(function(){var i=document.getElementById("nwSearch");i.focus();i.value="会宁地震";i.dispatchEvent(new Event("input",{bubbles:true}));return 1})()');
    const live = await waitFor(() => {
      var p = document.getElementById('webPanel');
      if (!p || p.style.display === 'none' || !p.classList.contains('live')) return false;
      var n = p.querySelectorAll('.web-item').length;
      return n > 0 ? { n: n, mask: getComputedStyle(document.getElementById('webMask')).display } : false;
    }, 20000, '输入即搜浮层出结果');
    chk('输入即搜：防抖后浮层自动出现且有结果', live.n > 0, live.n + ' 条');
    chk('输入即搜：不弹遮罩（非模态）', live.mask === 'none', 'mask=' + live.mask);

    // 3. 历史浮层（清空输入 + 聚焦）
    await evalJS('(function(){var i=document.getElementById("nwSearch");i.value="";i.dispatchEvent(new Event("input",{bubbles:true}));return 1})()');
    await sleep(300);
    const hp = await evalJS('(function(){var p=document.getElementById("hsPanel");var h=p.querySelectorAll("#hsHist .hs-chip").length;var t=p.querySelectorAll("#hsHot .hs-chip").length;return {show:p.classList.contains("on")||getComputedStyle(p).display!=="none",h:h,t:t}})()');
    chk('历史浮层：最近搜索已记录 ≥1 条', hp.h >= 1, hp.h);
    chk('历史浮层：热门关键词 ≥5 个', hp.t >= 5, hp.t);
    await evalJS('(function(){document.getElementById("nwSearch").blur();return 1})()');

    // 4. 回车 → 模态检索 → 点条目读全文
    await evalJS('(function(){var i=document.getElementById("nwSearch");i.value="美联储";i.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}));return 1})()');
    const modal = await waitFor(() => {
      var p = document.getElementById('webPanel');
      var n = p.querySelectorAll('.web-item').length;
      return (p.style.display !== 'none' && !p.classList.contains('live') && n > 0) ? { n: n } : false;
    }, 20000, '模态检索面板');
    chk('回车触发模态联网检索', modal.n > 0, modal.n + ' 条');

    // 点第一条标题 → 读全文
    await evalJS('(function(){var p=document.getElementById("webPanel");var a=p.querySelector(".web-item .web-link");a.click();return 1})()');
    const art = await waitFor(() => {
      var b = document.getElementById('artBox');
      if (!b || getComputedStyle(b).display === 'none') return false;
      var ps = b.querySelectorAll('.art-p').length;
      return ps > 0 ? { ps: ps, info: (document.getElementById('artInfo')||{}).textContent || '', title: (document.getElementById('artTitle')||{}).textContent || '' } : false;
    }, 20000, '全文阅读层');
    chk('点条目 → 全文阅读层弹出并渲染正文', art.ps >= 1, art.ps + ' 段 / ' + art.info.slice(0, 40));

    await sleep(400);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    if (shot.result && shot.result.data) fs.writeFileSync(path.join(os.tmpdir(), 'e2e_workbench.png'), Buffer.from(shot.result.data, 'base64'));

    // 5. 全文层内一键收录
    await evalJS('(function(){var b=document.getElementById("artSave");b.click();return 1})()');
    const colled = await waitFor(() => {
      var n = (document.getElementById('collN') || {}).textContent;
      var b = document.getElementById('artSave');
      return (n === '1' && b && /已收录/.test(b.textContent)) ? { n: n, txt: b.textContent } : false;
    }, 8000, '一键收录');
    chk('全文层内一键收录成功（徽标 1）', colled.n === '1', colled.txt);

    // Esc 一层：只关全文，检索面板仍在
    await evalJS('(function(){document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));return 1})()');
    await sleep(300);
    const afterEsc = await evalJS('(function(){return {art:getComputedStyle(document.getElementById("artBox")).display, web:document.getElementById("webPanel").style.display, live:document.getElementById("webPanel").classList.contains("live")}})()');
    chk('Esc 先关全文层', afterEsc.art === 'none', afterEsc.art);
    chk('Esc 后检索面板仍在', afterEsc.web !== 'none' && !afterEsc.live, 'display=' + afterEsc.web);

    // 6. 切「我的收录」视图 → 条目在、板块统计在
    await evalJS('(function(){document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));var c=document.getElementById("chipCollect");c.click();return 1})()');
    const cview = await waitFor(() => {
      var items = document.querySelectorAll('.cflow .citem').length;
      return items >= 1 ? { items: items, ops: document.querySelectorAll('.cops .cbtn').length } : false;
    }, 5000, '我的收录视图');
    chk('「我的收录」视图显示已收录条目', cview.items === 1, cview.items + ' 条');
    chk('收录视图操作按钮（刷新/导出/清空）在位', cview.ops >= 3, cview.ops);

    // 收录条目可读全文
    await evalJS('(function(){var all=document.querySelectorAll(".cflow .citem .cbtn");for(var i=0;i<all.length;i++){if(/读全文/.test(all[i].textContent)){all[i].click();break;}}return 1})()');
    const cart = await waitFor(() => {
      var b = document.getElementById('artBox');
      if (!b || getComputedStyle(b).display === 'none') return false;
      var ps = b.querySelectorAll('.art-p').length;
      return ps > 0 ? { ps: ps } : false;
    }, 15000, '收录条目读全文');
    chk('「我的收录」条目可再次打开全文', cart.ps >= 1, cart.ps + ' 段');
    await evalJS('(function(){document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));return 1})()');
    await sleep(300);

    // 行内移除
    await evalJS('(function(){var b=document.querySelector(".cflow .citem [data-act=coll-del]");b.click();return 1})()');
    const removed = await waitFor(() => {
      var n = (document.getElementById('collN') || {}).textContent;
      return n === '0' ? { n: n } : false;
    }, 6000, '移除收录');
    chk('行内移除收录成功（徽标归 0）', removed.n === '0', removed.n);

    // 6b. 装备专题视图（国内重大创新 + 能源装备）
    // 先退出「我的收录」视图回总览，再点一次「更新」拉取 news.js（含周度盘点等新条目）
    await evalJS('(function(){var a=document.querySelectorAll(".tb-chips a");for(var i=0;i<a.length;i++){if(a[i].textContent.trim()==="总览"){a[i].click();break;}}return 1})()');
    await sleep(400);
    await evalJS('(function(){document.getElementById("railUpdate").click();return 1})()');
    const upd = await waitFor(() => {
      var b = document.getElementById('railUpdate');
      return b && b.title.indexOf('最后更新') >= 0 ? { t: b.title } : false;
    }, 30000, '更新包拉取完成');
    chk('更新包已拉取（railUpdate 标题含最后更新）', upd && /最后更新\s+\d{4}-\d{2}-\d{2}/.test(upd.t), upd && upd.t);
    await evalJS('(function(){var i=document.getElementById("nwSearch");i.value="周度盘点";i.dispatchEvent(new Event("input",{bubbles:true}));return 1})()');
    const weekly = await waitFor(() => !!document.querySelector('.nwgrid .ind-card[data-k="u1213w"]'), 6000, '周度盘点卡片').catch(() => false);
    chk('周度盘点条目已并入页面（卡片 data-k=u1213w）', weekly);
    // 6b-2. 误挂回归：会宁震区「恢复供电」条目不得挂到「算力—电力」脉络
    await evalJS('(function(){var i=document.getElementById("nwSearch");i.value="会宁震区全面恢复供电";i.dispatchEvent(new Event("input",{bubbles:true}));return 1})()');
    const qCard = await waitFor(() => !!document.querySelector('.nwgrid .ind-card[data-k="u1216z"]'), 6000, '会宁供电条目卡片').catch(() => false);
    chk('会宁震区恢复供电条目可见（data-k=u1216z）', qCard);
    if (qCard) {
      await evalJS('(function(){document.querySelector(\'.nwgrid .ind-card[data-k="u1216z"]\').click();return 1})()');
      const quake = await waitFor(() => {
        var d = document.getElementById('dlg');
        if (!d || getComputedStyle(d).display === 'none') return false;
        var v = (document.getElementById('dlgViews') || {}).textContent || '';
        return { on: true, title: (document.getElementById('dlgTitle') || {}).textContent || '', cat: (document.getElementById('dlgCat') || {}).textContent || '', f5: /算力—电力/.test(v), lattice: /CONTEXT LATTICE/.test(v) };
      }, 6000, '会宁条目详情弹层').catch(() => null);
      chk('会宁震区条目详情可打开（分类为国内要闻）', !!(quake && quake.on && /会宁/.test(quake.title) && /国内要闻/.test(quake.cat)), quake && (quake.title.slice(0, 26) + ' / ' + quake.cat));
      chk('会宁震区条目不再误挂「算力—电力」脉络', !!(quake && !quake.f5 && !quake.lattice), quake && ('f5=' + quake.f5 + ' lattice=' + quake.lattice));
      await evalJS('(function(){document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));return 1})()');
      await sleep(300);
    }
    await evalJS('(function(){var i=document.getElementById("nwSearch");i.value="";i.dispatchEvent(new Event("input",{bubbles:true}));return 1})()');
    await sleep(500);
    // 6b. 工业领域（v1.2）：首页紧凑栏 + 弹窗完整视图；默认「含自动入包」开启，旧稿归档由「含旧稿」展开
    const indHome = await evalJS('(function(){var col=document.querySelector(".nwcol[data-cat=industry]");if(!col)return null;var g=col.querySelector(".ih-grid");var cards=[].slice.call(col.querySelectorAll(".ind-card"));var autoChk=col.querySelector("[data-w-auto=industry]");var oldChk=col.querySelector("[data-w-old=industry]");var groups=0;[].slice.call(col.querySelectorAll(".ind-chip")).forEach(function(c){if(c.getAttribute("data-sub")&&+c.querySelector("em").textContent>0)groups++});return {home:!!col.querySelector(".ind-home"),chips:col.querySelectorAll(".ind-chip").length,cards:cards.length,groups:groups,stats:(col.querySelector(".ih-stats")||{}).textContent||"",eq:!!col.querySelector(".eqhd"),autoChecked:!!(autoChk&&autoChk.checked),oldChecked:!!(oldChk&&oldChk.checked),hasOld:!!oldChk,overflow:g?getComputedStyle(g).overflowY:"",autos:cards.filter(function(c){return c.classList.contains("is-auto")}).length}})()');
    const indTotal0 = +((/全部条目\s*(\d+)/.exec((indHome && indHome.stats) || '') || [0, 0])[1]);
    const indRiskSum0 = ['高风险', '关注', '稳定'].reduce(function (sum, k) { var m = new RegExp(k + '\\s*(\\d+)').exec((indHome && indHome.stats) || ''); return sum + (m ? +m[1] : 0); }, 0);
    chk('工业领域首页栏：紧凑界面（头 + 子类芯片 + 状态行 + 三列卡），旧装备专题入口已移除', !!indHome && indHome.home && indHome.chips === 10 && indHome.cards === indHome.groups && indHome.cards >= 1 && !indHome.eq, indHome && ('芯片 ' + indHome.chips + ' / 卡 ' + indHome.cards + ' 张 / 非空分组 ' + indHome.groups));
    chk('工业领域首页栏 · v1.2 默认口径：含自动入包默认开启、含旧稿默认关闭；「全部条目」= 风险档位合计；卡区可内滚', !!indHome && indHome.autoChecked && !indHome.oldChecked && indHome.hasOld && indTotal0 >= 1 && indRiskSum0 === indTotal0 && indHome.autos >= 1 && indHome.overflow === 'auto', indHome && (indHome.stats.replace(/\s+/g, ' ').trim() + ' / overflow ' + indHome.overflow));

    // 工业领域统一入口：栏头「全部 N 条 ›」与标题按钮都打开同一个工业领域完整版弹窗 #vdInd（不再走通用板块目录弹窗 #dlg）
    const indAllBtn = await evalJS('(function(){var b=document.querySelector(".nwcol[data-cat=industry] .ih-all");if(!b)return null;var m=/(\\d+)/.exec(b.textContent||"");b.click();return {txt:(b.textContent||"").trim(),n:m?+m[1]:0}})()');
    await sleep(600);
    const indAllDlg = await evalJS('(function(){var d=document.getElementById("viewDlg");var cat=document.getElementById("dlg");return {on:d.classList.contains("on"),title:(document.getElementById("vdTitle")||{}).textContent||"",indShown:getComputedStyle(document.getElementById("vdInd")).display,cards:document.querySelectorAll("#indGrid .ind-card").length,catOn:cat.classList.contains("on"),chipOn:!!document.querySelector(".tb-chips a.on#chipIndustry")}})()');
    chk('工业领域统一入口：「全部 N 条 ›」→ 打开工业领域完整版弹窗（#vdInd 全部卡片、非目录弹窗），按钮数字与卡片数一致', !!indAllBtn && !!indAllBtn.n && indAllDlg.on && indAllDlg.title === '工业领域' && indAllDlg.indShown !== 'none' && indAllDlg.cards === indAllBtn.n && !indAllDlg.catOn && indAllDlg.chipOn, indAllBtn && (indAllBtn.txt + ' / 卡片 ' + indAllDlg.cards));
    await evalJS('(function(){document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));return 1})()');
    await sleep(450);
    const indAllClosed = await evalJS('(function(){var d=document.getElementById("viewDlg");return {on:d.classList.contains("on")}})()');
    chk('工业领域统一入口 · Esc 关闭后回到首页五板块', !indAllClosed.on);

    // 首页工业栏的标题按钮（工业领域 INDUSTRY WATCH）也打开同一个工业领域弹窗
    const indTitleBtn = await evalJS('(function(){var b=document.querySelector(".nwcol[data-cat=industry] .ih-ttbtn");if(!b)return null;b.click();return {found:true}})()');
    await sleep(600);
    const indTitleDlg = await evalJS('(function(){var d=document.getElementById("viewDlg");var cat=document.getElementById("dlg");return {on:d.classList.contains("on"),title:(document.getElementById("vdTitle")||{}).textContent||"",indShown:getComputedStyle(document.getElementById("vdInd")).display,cards:document.querySelectorAll("#indGrid .ind-card").length,catOn:cat.classList.contains("on")}})()');
    chk('工业领域首页栏 · 标题按钮「工业领域 INDUSTRY WATCH」→ 同一个工业领域完整版弹窗（N 卡），不再是暖白目录弹窗', !!indTitleBtn && indTitleBtn.found && indTitleDlg.on && indTitleDlg.title === '工业领域' && indTitleDlg.indShown !== 'none' && indTitleDlg.cards === indAllBtn.n && !indTitleDlg.catOn, indTitleBtn && ('卡片 ' + indTitleDlg.cards));
    await evalJS('(function(){document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));return 1})()');
    await sleep(450);
    const indTitleClosed = await evalJS('(function(){var d=document.getElementById("viewDlg");return {on:d.classList.contains("on")}})()');
    chk('工业领域标题入口 · Esc 关闭工业领域弹窗', !indTitleClosed.on);

    // 首页芯片筛选：自动入包（默认新闻流里唯一的工业分组）
    const indSubPick = await evalJS('(function(){var col=document.querySelector(".nwcol[data-cat=industry]");var b=[].slice.call(col.querySelectorAll(".ind-chip")).filter(function(x){return x.getAttribute("data-sub")==="自动入包"})[0];if(!b)return null;var n=+b.querySelector("em").textContent;b.click();return {n:n}})()');
    await sleep(350);
    const indSub = await evalJS('(function(){var col=document.querySelector(".nwcol[data-cat=industry]");var cards=[].slice.call(col.querySelectorAll(".ind-card"));var on=col.querySelector(".ind-chip.on");return {n:cards.length,allAuto:cards.length>0&&cards.every(function(c){return /自动入包/.test((c.querySelector(".isub")||{}).textContent||"")}),on:on?on.getAttribute("data-sub"):""}})()');
    chk('工业领域首页栏 · 子类芯片筛选：自动入包只留本子类且有选中态', !!indSubPick && indSub.n === indSubPick.n && indSub.allAuto && indSub.on === '自动入包', indSub.n + ' 条 / on=' + indSub.on);
    await evalJS('(function(){var b=[].slice.call(document.querySelectorAll(".nwcol[data-cat=industry] .ind-chip")).filter(function(x){return x.getAttribute("data-sub")===""})[0];b.click();return 1})()');
    await sleep(300);

    // 首页含自动入包 / 含旧稿开关（v1.2：自动默认开、旧稿默认关）
    await evalJS('(function(){var c=document.querySelector(".nwcol[data-cat=industry] [data-w-auto=industry]");c.click();return 1})()');
    await sleep(400);
    const indAutoOff = await evalJS('(function(){var col=document.querySelector(".nwcol[data-cat=industry]");var cards=[].slice.call(col.querySelectorAll(".ind-card"));return {cards:cards.length,checked:col.querySelector("[data-w-auto=industry]").checked,stats:(col.querySelector(".ih-stats")||{}).textContent||"",empty:!!col.querySelector(".ind-empty")}})()');
    chk('工业领域首页栏 · 关闭自动入包：统计切回「研判稿」且只留未归档研判稿（当前新鲜流无研判稿时为空态）', !indAutoOff.checked && /研判稿\s*\d+/.test(indAutoOff.stats) && (indAutoOff.cards === 0 ? indAutoOff.empty : indAutoOff.cards > 0), indAutoOff.stats.replace(/\s+/g, ' ').trim() + ' / 卡 ' + indAutoOff.cards);
    await evalJS('(function(){var c=document.querySelector(".nwcol[data-cat=industry] [data-w-old=industry]");c.click();return 1})()');
    await sleep(400);
    const indOldOn = await evalJS('(function(){var col=document.querySelector(".nwcol[data-cat=industry]");var cards=[].slice.call(col.querySelectorAll(".ind-card"));return {cards:cards.length,olds:cards.filter(function(c){return c.querySelector(".iold")}).length,checked:col.querySelector("[data-w-old=industry]").checked}})()');
    chk('工业领域首页栏 · 含旧稿开关：归档旧稿回到列表并带「旧稿」标记（历史研判稿可回看）', indOldOn.checked && indOldOn.olds >= 1 && indOldOn.cards >= indOldOn.olds, indOldOn.cards + ' 卡 / 旧稿 ' + indOldOn.olds);
    await evalJS('(function(){var c=document.querySelector(".nwcol[data-cat=industry] [data-w-auto=industry]");c.click();return 1})()');
    await sleep(400);
    const indOldAuto = await evalJS('(function(){var col=document.querySelector(".nwcol[data-cat=industry]");var cards=[].slice.call(col.querySelectorAll(".ind-card"));return {cards:cards.length,auto:cards.filter(function(c){return c.classList.contains("is-auto")}).length,old:cards.filter(function(c){return c.querySelector(".iold")}).length}})()');
    chk('工业领域首页栏 · 含旧稿 + 含自动入包同时开启：新闻稿与历史研判稿同列', indOldAuto.cards > indOldOn.cards && indOldAuto.auto >= 1 && indOldAuto.old >= 1, indOldAuto.cards + ' 卡 / 自动 ' + indOldAuto.auto + ' / 旧稿 ' + indOldAuto.old);
    await evalJS('(function(){var c=document.querySelector(".nwcol[data-cat=industry] [data-w-old=industry]");c.click();return 1})()');
    await sleep(400);

    // 展开全部 → 弹窗完整视图
    const indHomeNow = await evalJS('(function(){var col=document.querySelector(".nwcol[data-cat=industry]");var m=/全部条目\\s*(\\d+)/.exec((col.querySelector(".ih-stats")||{}).textContent||"");return {total:m?+m[1]:0,cards:col.querySelectorAll(".ind-card").length,chips:col.querySelectorAll(".ind-chip").length}})()');
    await evalJS('(function(){var b=document.querySelector(".nwcol[data-cat=industry] .ih-expand");b.click();return 1})()');
    await sleep(600);
    const indDlg = await evalJS('(function(){var d=document.getElementById("viewDlg");var ind=document.getElementById("vdInd");var vg=document.getElementById("vdGrid");var g=document.getElementById("indGrid");var cards=g?[].slice.call(g.querySelectorAll(".ind-card")):[];return {on:d.classList.contains("on"),title:(document.getElementById("vdTitle")||{}).textContent||"",badge:(document.getElementById("vdBadge")||{}).textContent||"",cnt:(document.getElementById("vdCnt")||{}).textContent||"",indShown:getComputedStyle(ind).display,gridShown:vg?getComputedStyle(vg).display:"",searchShown:getComputedStyle(document.getElementById("vdSearch")).display,cards:cards.length,chips:document.querySelectorAll("#indChips .ind-chip").length,chipOn:!!document.querySelector(".tb-chips a.on#chipIndustry"),mainTf:document.getElementById("nwGrid").classList.contains("tfmode"),mainCols:document.querySelectorAll("#nwGrid .nwcol[data-cat]:not([data-cat=focus])").length,gridW:Math.round(g.getBoundingClientRect().width),cols:g?getComputedStyle(g).gridTemplateColumns.split(" ").length:0,indOverflow:getComputedStyle(ind).overflowY,autoOn:!!(document.getElementById("indAuto")||{}).checked,oldOn:!!(document.getElementById("indOld")||{}).checked}})()');
    chk('工业领域弹窗：#vdInd 打开、#vdGrid/#vdSearch 隐藏、标题/徽标/计数在位，主区域保持五板块', indDlg.on && indDlg.title === '工业领域' && indDlg.badge === 'INDUSTRY' && indDlg.indShown !== 'none' && indDlg.gridShown === 'none' && indDlg.searchShown === 'none' && indDlg.chipOn && !indDlg.mainTf && indDlg.mainCols === 5, 'title=' + indDlg.title + ' / 主区 ' + indDlg.mainCols + ' 栏');
    chk('工业领域弹窗：展开全部 ' + indHomeNow.total + ' 条（3 列卡片网格 + 内容可滚动 + 子类芯片 10 枚），开关默认自动开/旧稿关', indDlg.cards === indHomeNow.total && indDlg.chips === 10 && indDlg.cols === 3 && indDlg.gridW >= 900 && indDlg.indOverflow === 'auto' && indDlg.autoOn && !indDlg.oldOn, indDlg.cards + ' 卡 / ' + indDlg.cols + ' 列 / 宽 ' + indDlg.gridW + ' / overflow ' + indDlg.indOverflow);

    // 弹窗内芯片筛选（取一枚非空子类芯片）
    const indDlgPick = await evalJS('(function(){var cs=[].slice.call(document.querySelectorAll("#indChips .ind-chip"));var b=cs.filter(function(c){return c.getAttribute("data-sub")&&+c.querySelector("em").textContent>0})[0];if(!b)return null;var sub=b.getAttribute("data-sub"),n=+b.querySelector("em").textContent;b.click();return {sub:sub,n:n}})()');
    await sleep(400);
    const indDlgSub = await evalJS('(function(){var cards=[].slice.call(document.querySelectorAll("#indGrid .ind-card"));var sub=' + JSON.stringify((indDlgPick && indDlgPick.sub) || '') + ';return {n:cards.length,allSub:cards.length>0&&cards.every(function(c){return ((c.querySelector(".isub")||{}).textContent||"").replace(/†/g,"").trim()===sub}),status:(document.getElementById("indStatus")||{}).textContent||"",expandShown:getComputedStyle(document.getElementById("indExpand")).display!=="none"}})()');
    chk('工业领域弹窗 · 子类芯片筛选：只留该子类且状态行写明子类，「展开全部」隐藏', !!indDlgPick && indDlgSub.n === indDlgPick.n && indDlgSub.allSub && new RegExp('子类「' + indDlgPick.sub + '」').test(indDlgSub.status) && !indDlgSub.expandShown, indDlgPick && (indDlgPick.sub + ' → ' + indDlgSub.n + ' 条'));
    await evalJS('(function(){var b=[].slice.call(document.querySelectorAll("#indChips .ind-chip")).filter(function(x){return x.getAttribute("data-sub")===""})[0];b.click();return 1})()');
    await sleep(400);
    const indCover = await evalJS('(function(){var cards=[].slice.call(document.querySelectorAll("#indGrid .ind-card"));var ex=document.getElementById("indExpand");var chips=[].slice.call(document.querySelectorAll("#indChips .ind-chip"));var groups=chips.filter(function(c){return c.getAttribute("data-sub")&&+c.querySelector("em").textContent>0}).length;return {n:cards.length,groups:groups,exTxt:(ex.textContent||"").trim(),subs:cards.map(function(c){return ((c.querySelector(".isub")||{}).textContent||"").replace(/†/g,"").trim()})}})()');
    chk('工业领域弹窗：点「全部」回封面态（每类最新 1 条 = 非空子类数），按钮显示「展开全部 ' + indHomeNow.total + ' 条」', indCover.n === indCover.groups && indCover.n >= 1 && new RegExp('展开全部\\s*' + indHomeNow.total + '\\s*条').test(indCover.exTxt) && new Set(indCover.subs).size === indCover.n, indCover.n + ' 类 / ' + indCover.exTxt);

    // 展开/收起
    await evalJS('(function(){document.getElementById("indExpand").click();return 1})()');
    await sleep(400);
    const indExpand = await evalJS('(function(){var cards=document.querySelectorAll("#indGrid .ind-card").length;var ex=(document.getElementById("indExpand")||{}).textContent||"";return {n:cards,ex:ex.trim()}})()');
    chk('工业领域弹窗 · 展开/收起：展开后 ' + indHomeNow.total + ' 条，按钮变「收起，仅看各类最新」', indExpand.n === indHomeNow.total && /收起/.test(indExpand.ex), indExpand.n + ' 条 / ' + indExpand.ex);

    // 弹窗内含旧稿开关
    await evalJS('(function(){document.getElementById("indOld").click();return 1})()');
    await sleep(450);
    const indOldD = await evalJS('(function(){var cards=[].slice.call(document.querySelectorAll("#indGrid .ind-card"));return {n:cards.length,olds:cards.filter(function(c){return c.querySelector(".iold")}).length,checked:document.getElementById("indOld").checked,oldN:(document.getElementById("oldN")||{}).textContent||"",cnt:(document.getElementById("vdCnt")||{}).textContent||""}})()');
    chk('工业领域弹窗 · 含旧稿开关：展开归档旧稿并标「旧稿」，计数同步', indOldD.checked && indOldD.olds >= 1 && indOldD.n > indHomeNow.total && /旧稿\s*\d+\s*条/.test(indOldD.cnt), indOldD.n + ' 卡 / 旧稿 ' + indOldD.olds + ' / oldN=' + indOldD.oldN);

    // 弹窗内含自动入包开关（关闭后自动卡撤出，历史研判稿仍在）
    await evalJS('(function(){document.getElementById("indAuto").click();return 1})()');
    await sleep(450);
    const indAutoD = await evalJS('(function(){var cards=[].slice.call(document.querySelectorAll("#indGrid .ind-card"));var auto=cards.filter(function(c){return c.classList.contains("is-auto")});return {n:cards.length,auto:auto.length,checked:document.getElementById("indAuto").checked,stats:(document.getElementById("indStats")||{}).textContent||"",cnt:(document.getElementById("vdCnt")||{}).textContent||""}})()');
    chk('工业领域弹窗 · 关闭含自动入包：自动卡撤出、统计切回「研判稿」，旧稿卡片保留', !indAutoD.checked && indAutoD.auto === 0 && indAutoD.n >= 1 && new RegExp('研判稿\\s*' + indAutoD.n).test(indAutoD.stats) && /旧稿\s*\d+\s*条/.test(indAutoD.cnt), indAutoD.n + ' 条（研判稿）');

    // 恢复默认：自动开、旧稿关
    await evalJS('(function(){document.getElementById("indAuto").click();return 1})()');
    await sleep(400);
    await evalJS('(function(){document.getElementById("indOld").click();return 1})()');
    await sleep(450);
    const indBackDefault = await evalJS('(function(){return {n:document.querySelectorAll("#indGrid .ind-card").length,auto:document.getElementById("indAuto").checked,old:document.getElementById("indOld").checked,chips:document.querySelectorAll("#indChips .ind-chip").length}})()');
    chk('工业领域弹窗 · 开关恢复默认（自动开 / 旧稿关）后回到当前新闻流 ' + indHomeNow.total + ' 条', indBackDefault.auto && !indBackDefault.old && indBackDefault.n === indHomeNow.total && indBackDefault.chips === 10, indBackDefault.n + ' 条');

    // 本板块搜索（取首条标题里的一个双字词，避免硬编码内容）
    const indTerm = await evalJS('(function(){var c=document.querySelector("#indGrid .ind-card");var t=(c&&c.querySelector("h4")?c.querySelector("h4").textContent:"")||"";var m=/[\\u4e00-\\u9fa5]{2}/.exec(t);return m?m[0]:"中国"})()');
    await evalJS('(function(){var i=document.getElementById("indQ");i.focus();i.value=' + JSON.stringify(indTerm) + ';i.dispatchEvent(new Event("input",{bubbles:true}));return 1})()');
    await sleep(450);
    const indQ = await evalJS('(function(){var cards=[].slice.call(document.querySelectorAll("#indGrid .ind-card"));var marks=document.querySelectorAll("#indGrid mark").length;var i=document.getElementById("indQ");return {n:cards.length,marks:marks,val:i.value,focus:document.activeElement===i,status:(document.getElementById("indStatus")||{}).textContent||"",clr:getComputedStyle(document.getElementById("qClr")).display!=="none"}})()');
    chk('工业领域弹窗 · 本板块搜索：输入即过滤并高亮命中词、输入焦点不丢、清空键出现', indQ.n >= 1 && indQ.n < indHomeNow.total && indQ.marks >= 1 && indQ.val === indTerm && indQ.focus && new RegExp('关键词「' + indTerm + '」').test(indQ.status) && indQ.clr, indTerm + ' → ' + indQ.n + ' 条 / 高亮 ' + indQ.marks + ' 处');
    await evalJS('(function(){document.getElementById("qClr").click();return 1})()');
    await sleep(450);
    const indClr = await evalJS('(function(){return {n:document.querySelectorAll("#indGrid .ind-card").length,val:(document.getElementById("indQ")||{}).value||""}})()');
    chk('工业领域弹窗 · 清空搜索后恢复全部 ' + indHomeNow.total + ' 条', indClr.n === indHomeNow.total && indClr.val === '', indClr.n + ' 条');

    // 卡片 → 工作台统一详情弹窗
    const indCard = await evalJS('(function(){var c=document.querySelector("#indGrid .ind-card");var t=(c.querySelector("h4")||{}).textContent||"";c.click();return {k:c.getAttribute("data-k"),t:t}})()');
    await sleep(600);
    const indDetail = await evalJS('(function(){var d=document.getElementById("dlg");return {on:d.classList.contains("on"),title:(document.getElementById("dlgTitle")||{}).textContent||"",cat:(document.getElementById("dlgCat")||{}).textContent||"",secs:document.querySelectorAll("#dlgSecs .dlg-sec").length}})()');
    chk('工业领域卡片 → 工作台统一详情弹窗（标题一致 / 分类为工业领域 / 研判段落在位）', !!indCard && indDetail.on && indDetail.title === indCard.t && /工业领域/.test(indDetail.cat) && indDetail.secs >= 1, indDetail.title.slice(0, 20) + ' / ' + indDetail.cat);
    await evalJS('(function(){document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));return 1})()');
    await sleep(450);
    const afterDlg = await evalJS('(function(){return {dlg:document.getElementById("dlg").classList.contains("on"),vd:document.getElementById("viewDlg").classList.contains("on")}})()');
    chk('Esc 只关详情弹窗，工业领域弹窗仍打开', !afterDlg.dlg && afterDlg.vd, 'dlg=' + afterDlg.dlg + ' vd=' + afterDlg.vd);
    await evalJS('(function(){document.getElementById("vdX").click();return 1})()');
    await sleep(450);
    const indBack = await evalJS('(function(){var col=document.querySelector(".nwcol[data-cat=industry]");return {vd:document.getElementById("viewDlg").classList.contains("on"),cards:col?col.querySelectorAll(".ind-card").length:0,chips:col?col.querySelectorAll(".ind-chip").length:0,cols:document.querySelectorAll("#nwGrid .nwcol[data-cat]:not([data-cat=focus])").length}})()');
    chk('关闭工业领域弹窗后回五板块，首页工业栏仍为紧凑封面态（' + indHomeNow.cards + ' 卡 / ' + indHomeNow.chips + ' 芯片）', !indBack.vd && indBack.cards === indHomeNow.cards && indBack.chips === indHomeNow.chips && indBack.cols === 5, indBack.cards + ' 卡 / 芯片 ' + indBack.chips + ' / 主区 ' + indBack.cols);

    // 顶栏「工业领域」芯片直接开/关弹窗
    await evalJS('(function(){document.getElementById("chipIndustry").click();return 1})()');
    await sleep(500);
    const indChipOpen = await evalJS('(function(){var d=document.getElementById("viewDlg");return {on:d.classList.contains("on"),title:(document.getElementById("vdTitle")||{}).textContent||"",ind:getComputedStyle(document.getElementById("vdInd")).display!=="none",chipOn:!!document.querySelector(".tb-chips a.on#chipIndustry"),cards:document.querySelectorAll("#indGrid .ind-card").length}})()');
    chk('顶栏「工业领域」芯片直接打开弹窗（封面态 ' + indHomeNow.cards + ' 卡，#vdInd 可见）', indChipOpen.on && indChipOpen.title === '工业领域' && indChipOpen.ind && indChipOpen.chipOn && indChipOpen.cards === indHomeNow.cards, indChipOpen.cards + ' 卡');
    await evalJS('(function(){document.getElementById("chipIndustry").click();return 1})()');
    await sleep(400);
    chk('再点「工业领域」芯片关闭弹窗且恢复芯片态', await evalJS('(function(){return !document.getElementById("viewDlg").classList.contains("on") && getComputedStyle(document.getElementById("vdInd")).display === "none" && !document.querySelector(".tb-chips a.on#chipIndustry")})()'));

    // 6c. 五板块统一紧凑工作台（2026-12-24）：国内 / 国际 / 地缘 / 军事四栏与工业领域同构（头 + 芯片 + 三列卡），共用 #vdInd 板块大弹窗
    const wPanels = await evalJS('(function(){var cats=["domestic","policy","geo","military","industry"];var info={};cats.forEach(function(k){var c=document.querySelector(\'#nwGrid .nwcol[data-cat="\'+k+\'"]\');if(!c){info[k]={miss:1};return}var ch=c.querySelector(".ind-chip");info[k]={home:!!c.querySelector(".ind-home"),top:!!c.querySelector(".ih-top .ih-ttbtn"),all:!!c.querySelector(".ih-all"),chips:c.querySelectorAll(".ind-chip").length,cards:c.querySelectorAll(".ind-card").length,dim:ch&&ch.hasAttribute("data-g")?"g":(ch&&ch.hasAttribute("data-sub")?"sub":"")}});return info})()');
    const wCatsOk = ['domestic','policy','geo','military','industry'].every(function (k) { return wPanels[k] && wPanels[k].home && wPanels[k].top && wPanels[k].all && wPanels[k].chips >= 2 && wPanels[k].cards >= 1 && wPanels[k].dim === (k === 'industry' ? 'sub' : 'g'); });
    chk('四栏同构：国内 / 国际 / 地缘 / 军事首页栏也是「头 + 芯片 + 三列卡」紧凑工作台（芯片维度为风险档位 / 地区方向），不再回退标题列表', wCatsOk, Object.keys(wPanels).map(function (k) { return k + ':' + wPanels[k].cards + '卡/' + wPanels[k].chips + '芯/' + wPanels[k].dim; }).join(' '));

    // 国内要闻栏 · 风险档位芯片筛选（取首个非空风险档，避免写死档位）
    const domPick = await evalJS('(function(){var col=document.querySelector(\'#nwGrid .nwcol[data-cat="domestic"]\');var b=[].slice.call(col.querySelectorAll(".ind-chip")).filter(function(x){var g=x.getAttribute("data-g");return g&&g!==""&&+x.querySelector("em").textContent>0})[0];if(!b)return null;var g=b.getAttribute("data-g");var label=b.textContent.replace(/\\d+$/,"").trim();b.click();return {g:g,label:label}})()');
    await sleep(400);
    const domF = await evalJS('(function(){var col=document.querySelector(\'#nwGrid .nwcol[data-cat="domestic"]\');var cards=[].slice.call(col.querySelectorAll(".ind-card"));var on=col.querySelector(".ind-chip.on");return {n:cards.length,risks:cards.map(function(c){return ((c.querySelector(".irisk")||{}).textContent||"").trim()}),on:on?on.getAttribute("data-g"):"",status:(col.querySelector(".ih-status")||{}).textContent||"",pol:document.querySelectorAll(\'#nwGrid .nwcol[data-cat="policy"] .ind-card\').length}})()');
    chk('国内要闻栏 · 风险档位芯片：只留该风险档卡片（状态行写明风险档位），其它栏不受影响', !!domPick && domF.n >= 1 && domF.risks.every(function (r) { return r === domPick.label; }) && domF.on === domPick.g && new RegExp('风险档位「' + domPick.label + '」').test(domF.status) && domF.pol >= 1, domPick && (domPick.label + ' → ' + domF.n + ' 卡 / ' + domF.status.replace(/\s+/g, ' ').trim().slice(0, 34)));
    await evalJS('(function(){var col=document.querySelector(\'#nwGrid .nwcol[data-cat="domestic"]\');var b=[].slice.call(col.querySelectorAll(".ind-chip")).filter(function(x){return x.getAttribute("data-g")===""})[0];b.click();return 1})()');
    await sleep(350);

    // 国际新闻栏 ·「全部 N 条 ›」→ 共用板块大弹窗 #vdInd
    const polBtn = await evalJS('(function(){var b=document.querySelector(\'#nwGrid .nwcol[data-cat="policy"] .ih-all\');if(!b)return null;var m=/(\\d+)/.exec(b.textContent||"");var t=(b.textContent||"").trim();b.click();return {txt:t,n:m?+m[1]:0}})()');
    await sleep(650);
    const polDlg = await evalJS('(function(){var d=document.getElementById("viewDlg");var ind=document.getElementById("vdInd");var g=document.getElementById("indGrid");var cards=g?[].slice.call(g.querySelectorAll(".ind-card")):[];return {on:d.classList.contains("on"),title:(document.getElementById("vdTitle")||{}).textContent||"",badge:(document.getElementById("vdBadge")||{}).textContent||"",hd:(document.getElementById("indHdName")||{}).textContent||"",hdEn:(document.getElementById("indHdEn")||{}).textContent||"",indShown:getComputedStyle(ind).display,gridShown:getComputedStyle(document.getElementById("vdGrid")).display,searchShown:getComputedStyle(document.getElementById("vdSearch")).display,cards:cards.length,allPolicy:cards.length>0&&cards.every(function(c){return c.getAttribute("data-cat")==="policy"}),chips:document.querySelectorAll("#indChips .ind-chip").length,chipG:!!document.querySelector("#indChips .ind-chip")&&document.querySelector("#indChips .ind-chip").hasAttribute("data-g"),foot:(document.getElementById("indFoot")||{}).textContent||"",chipOn:/国际/.test((document.querySelector(".tb-chips a.on")||{}).textContent||""),mainCols:document.querySelectorAll("#nwGrid .nwcol[data-cat]:not([data-cat=focus])").length,mainCards:document.querySelectorAll("#nwGrid .ind-card").length}})()');
    chk('国际新闻栏「全部 N 条 ›」→ 共用板块大弹窗 #vdInd（标题/徽标/头图切换为国际新闻，地区方向芯片 + 全部卡片，主区保持五板块）', !!polBtn && polBtn.n >= 1 && polDlg.on && polDlg.title === '国际新闻' && polDlg.badge === 'WORLD' && polDlg.hd === '国际新闻' && polDlg.hdEn === 'WORLD WATCH' && polDlg.indShown !== 'none' && polDlg.gridShown === 'none' && polDlg.searchShown === 'none' && polDlg.cards === polBtn.n && polDlg.allPolicy && polDlg.chipG && polDlg.chipOn && polDlg.mainCols === 5, (polBtn && polBtn.txt) + ' / ' + polDlg.cards + ' 卡 / 主区 ' + polDlg.mainCols + ' 栏');
    chk('国际新闻弹窗：口径页脚写明「地区方向」筛选与自动入包口径', /芯片按.*地区方向.*筛选/.test(polDlg.foot) && /自动入包/.test(polDlg.foot), polDlg.foot.replace(/\s+/g, ' ').slice(0, 56));

    // 弹窗内地区方向芯片筛选（取第一枚方向芯片）
    const polChip = await evalJS('(function(){var cs=[].slice.call(document.querySelectorAll("#indChips .ind-chip"));var b=cs[1];if(!b)return null;var g=b.getAttribute("data-g");b.click();return {g:g,label:(b.textContent||"").replace(/\\d+$/,"").trim()}})()');
    await sleep(400);
    const polF = await evalJS('(function(){var cards=[].slice.call(document.querySelectorAll("#indGrid .ind-card"));var st=(document.getElementById("indStatus")||{}).textContent||"";var ex=document.getElementById("indExpand");return {n:cards.length,allPolicy:cards.length>0&&cards.every(function(c){return c.getAttribute("data-cat")==="policy"}),status:st,exHidden:getComputedStyle(ex).display==="none",title:(document.getElementById("indHdName")||{}).textContent||""}})()');
    chk('国际新闻弹窗 · 地区方向芯片筛选：只留该方向卡片、状态行写明地区方向、「展开全部」隐藏', !!polChip && polF.n >= 1 && polF.n < polBtn.n && polF.allPolicy && /地区方向「/.test(polF.status) && polF.exHidden && polF.title === '国际新闻', (polChip && polChip.label) + ' → ' + polF.n + ' 卡');
    await evalJS('(function(){document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));return 1})()');
    await sleep(450);
    const afterPol = await evalJS('(function(){var col=document.querySelector(\'#nwGrid .nwcol[data-cat="policy"]\');var g=col.querySelector(".ih-grid");return {vd:document.getElementById("viewDlg").classList.contains("on"),ind:getComputedStyle(document.getElementById("vdInd")).display,active:(document.querySelector(".tb-chips a.on")||{}).textContent||"",cards:col.querySelectorAll(".ind-card").length,cols:document.querySelectorAll("#nwGrid .nwcol[data-cat]:not([data-cat=focus])").length,scrollH:g?g.scrollHeight:0,clientH:g?g.clientHeight:0}})()');
    chk('Esc 关闭国际新闻弹窗：回到首页五栏、芯片高亮恢复、国际栏仍为紧凑封面态且卡区可内滚', !afterPol.vd && afterPol.ind === 'none' && /总览/.test(afterPol.active) && afterPol.cols === 5 && afterPol.cards >= 1 && afterPol.scrollH >= afterPol.clientH - 1, afterPol.cards + ' 卡 / 滚 ' + afterPol.scrollH + '>' + afterPol.clientH);

    // 军事动向栏 · 含自动入包 / 含旧稿开关（v1.2 默认：自动开、旧稿关）
    const milBefore = await evalJS('(function(){var col=document.querySelector(\'#nwGrid .nwcol[data-cat="military"]\');var st=(col.querySelector(".ih-stats")||{}).textContent||"";var m=/全部条目\\s*(\\d+)/.exec(st);var chk=col.querySelector(\'[data-w-auto="military"]\');return {cards:col.querySelectorAll(".ind-card").length,chips:col.querySelectorAll(".ind-chip").length,stats:st,auto:!!chk,autoOn:!!(chk&&chk.checked),hasOld:!!col.querySelector(\'[data-w-old="military"]\'),n:m?+m[1]:0}})()');
    chk('军事动向栏 · v1.2 默认含自动入包开启：卡片与统计按「全部条目」口径，含旧稿开关在位', milBefore.auto && milBefore.autoOn && milBefore.hasOld && milBefore.n >= 1 && milBefore.cards >= 1 && new RegExp('全部条目\\s*' + milBefore.n).test(milBefore.stats), milBefore.stats.replace(/\s+/g, ' ').trim() + ' / 卡 ' + milBefore.cards);
    await evalJS('(function(){var col=document.querySelector(\'#nwGrid .nwcol[data-cat="military"]\');var c=col.querySelector(\'[data-w-auto="military"]\');if(c)c.click();return 1})()');
    await sleep(450);
    const milOff = await evalJS('(function(){var col=document.querySelector(\'#nwGrid .nwcol[data-cat="military"]\');return {cards:col.querySelectorAll(".ind-card").length,stats:(col.querySelector(".ih-stats")||{}).textContent||"",autoOn:!!(col.querySelector(\'[data-w-auto="military"]\')||{}).checked,empty:!!col.querySelector(".ind-empty")}})()');
    chk('军事动向栏 · 关闭自动入包：统计切回「研判稿」口径（当前新鲜流无研判稿时为空态）', !milOff.autoOn && /研判稿\s*\d+/.test(milOff.stats) && (milOff.cards === 0 ? milOff.empty : milOff.cards > 0), milOff.stats.replace(/\s+/g, ' ').trim() + ' / 卡 ' + milOff.cards);
    await evalJS('(function(){var col=document.querySelector(\'#nwGrid .nwcol[data-cat="military"]\');var c=col.querySelector(\'[data-w-auto="military"]\');if(c)c.click();return 1})()');
    await sleep(450);
    const milBack = await evalJS('(function(){var col=document.querySelector(\'#nwGrid .nwcol[data-cat="military"]\');return {cards:col.querySelectorAll(".ind-card").length,chips:col.querySelectorAll(".ind-chip").length,stats:(col.querySelector(".ih-stats")||{}).textContent||"",autoOn:!!(col.querySelector(\'[data-w-auto="military"]\')||{}).checked}})()');
    chk('军事动向栏 · 重新打开自动入包恢复「全部条目」口径', milBack.autoOn && milBack.cards === milBefore.cards && milBack.chips === milBefore.chips && new RegExp('全部条目\\s*' + milBefore.n).test(milBack.stats), milBack.cards + ' 卡 / ' + milBack.chips + ' 芯片');

    // 地缘热点栏 ·「全部 N 条 ›」→ 共用弹窗（标题地缘热点 / GEO），再点顶栏芯片（工业领域）能切到工业弹窗
    const geoBtn = await evalJS('(function(){var b=document.querySelector(\'#nwGrid .nwcol[data-cat="geo"] .ih-all\');if(!b)return null;var m=/(\\d+)/.exec(b.textContent||"");b.click();return {n:m?+m[1]:0}})()');
    await sleep(650);
    const geoDlg = await evalJS('(function(){var d=document.getElementById("viewDlg");var cards=document.querySelectorAll("#indGrid .ind-card");var chipOn=(document.querySelector(".tb-chips a.on")||{}).textContent||"";return {on:d.classList.contains("on"),title:(document.getElementById("vdTitle")||{}).textContent||"",badge:(document.getElementById("vdBadge")||{}).textContent||"",hd:(document.getElementById("indHdName")||{}).textContent||"",cards:cards.length,allGeo:[].slice.call(cards).every(function(c){return c.getAttribute("data-cat")==="geo"}),chipG:!!document.querySelector("#indChips .ind-chip")&&document.querySelector("#indChips .ind-chip").hasAttribute("data-g"),chipOn:chipOn.trim()}})()');
    chk('地缘热点栏「全部 N 条 ›」→ 共用板块大弹窗（标题/徽标/头图切换为地缘热点，地区方向芯片，卡片全属 data-cat=geo）', !!geoBtn && geoDlg.on && geoDlg.title === '地缘热点' && geoDlg.badge === 'GEO' && geoDlg.hd === '地缘热点' && geoDlg.cards === geoBtn.n && geoDlg.allGeo && geoDlg.chipG, geoDlg.title + ' / ' + geoDlg.cards + ' 卡 / 顶栏高亮 ' + geoDlg.chipOn);
    // 顶栏「工业领域」芯片：切到工业领域弹窗（换板块而非关闭）
    await evalJS('(function(){document.getElementById("chipIndustry").click();return 1})()');
    await sleep(500);
    const switchDlg = await evalJS('(function(){var d=document.getElementById("viewDlg");var cards=document.querySelectorAll("#indGrid .ind-card");return {on:d.classList.contains("on"),title:(document.getElementById("vdTitle")||{}).textContent||"",hd:(document.getElementById("indHdName")||{}).textContent||"",badge:(document.getElementById("vdBadge")||{}).textContent||"",cards:cards.length,allInd:[].slice.call(cards).every(function(c){return c.getAttribute("data-cat")==="industry"}),chipOn:!!document.querySelector(".tb-chips a.on#chipIndustry"),chips:document.querySelectorAll("#indChips .ind-chip").length}})()');
    chk('弹窗内切换板块：地缘弹窗打开时点顶栏「工业领域」芯片 → 切到工业领域弹窗（封面 ' + indHomeNow.cards + ' 卡 / ' + indHomeNow.chips + ' 芯片，不误关）', switchDlg.on && switchDlg.title === '工业领域' && switchDlg.hd === '工业领域' && switchDlg.badge === 'INDUSTRY' && switchDlg.cards === indHomeNow.cards && switchDlg.allInd && switchDlg.chipOn && switchDlg.chips === indHomeNow.chips, switchDlg.cards + ' 卡 / 芯片 ' + switchDlg.chips);
    await evalJS('(function(){document.getElementById("chipIndustry").click();return 1})()');
    await sleep(450);
    const afterSwitch = await evalJS('(function(){return {vd:document.getElementById("viewDlg").classList.contains("on"),active:(document.querySelector(".tb-chips a.on")||{}).textContent||""}})()');
    chk('再点「工业领域」芯片关闭弹窗并恢复总览高亮', !afterSwitch.vd && /总览/.test(afterSwitch.active), afterSwitch.active.trim());

    // 7. 清空搜索回到总览 → 聚焦追踪栏 12 张卡 + 点栏头打开追踪台
    await evalJS('(function(){var i=document.getElementById("nwSearch");i.value="";i.dispatchEvent(new Event("input",{bubbles:true}));return 1})()');
    await sleep(400);
    await evalJS('(function(){var a=document.querySelectorAll(".tb-chips a");for(var i=0;i<a.length;i++){if(a[i].textContent.trim()==="总览"){a[i].click();break;}}return 1})()');
    await sleep(500);
    const trk = await evalJS('(function(){var col=document.querySelector(\'.nwcol[data-cat="focus"]\');var home=col?col.querySelector(".ind-home"):null;var g=home?home.querySelector(".ih-grid"):null;var c=g?g.querySelectorAll(".ind-card"):[];var ch=home?home.querySelectorAll(".ih-chips .ind-chip"):[];return {home:!!home,n:c.length,chips:ch.length,track:c.length?c[0].querySelector(".isub.sb-track")!==null:false,cat:c.length?(c[0].getAttribute("data-cat")||""):"",gh:g?Math.round(g.getBoundingClientRect().height):0,sh:g?g.scrollHeight:0,status:(home?home.querySelector(".ih-status").textContent:"").replace(/\\s+/g," ")}})()');
    chk('聚焦追踪栏卡片化：与五板块同构（头 + 追踪线芯片 + 三列卡片）', trk && trk.home && trk.n === 12 && trk.chips === 13 && trk.track && !!trk.cat, trk && (trk.n + ' 卡 / ' + trk.chips + ' 芯片 / 分类 ' + trk.cat));
    chk('聚焦追踪状态行写明每线最新与总数、卡片容器内滚', trk && /每线最新 1 条/.test(trk.status) && trk.sh > trk.gh, trk && (trk.sh + ' > ' + trk.gh));
    await evalJS('(function(){var ch=document.querySelectorAll(\'.nwcol[data-cat="focus"] .ih-chips .ind-chip[data-tk]\');for(var i=0;i<ch.length;i++){if(ch[i].getAttribute("data-tk")==="t1"){ch[i].click();break;}}return 1})()');
    await sleep(300);
    const trkF = await evalJS('(function(){var h=document.querySelector(\'.nwcol[data-cat="focus"] .ind-home\');return {n:h.querySelectorAll(".ih-grid .ind-card").length,on:!!h.querySelector(\'.ind-chip[data-tk="t1"].on\'),status:h.querySelector(".ih-status").textContent.replace(/\\s+/g," ")}})()');
    chk('聚焦追踪线芯片筛选：显示该线全部关联条目、状态行与芯片高亮同步', trkF && trkF.on && trkF.n >= 1 && /追踪线「/.test(trkF.status), trkF && (trkF.n + ' 条 / ' + trkF.status.slice(0, 40)));
    await evalJS('(function(){var b=document.querySelector(\'.nwcol[data-cat="focus"] .ind-chip[data-tk=""]\');if(b)b.click();return 1})()');
    await sleep(250);

    await evalJS('(function(){var t=document.querySelector(".nwcol[data-cat=\\"focus\\"] .tk-open");t.click();return 1})()');
    await sleep(600);
    const dlg = await evalJS('(function(){var d=document.getElementById("dlg");var on=getComputedStyle(d).display!=="none";var cat=(document.getElementById("dlgCat")||{}).textContent||"";var ts=document.querySelectorAll("#dlg [data-t]").length;return {on:on,cat:cat,ts:ts}})()');
    chk('点栏头打开「追踪台」', dlg.on && /聚焦追踪/.test(dlg.cat), dlg.cat + ' / 主题按钮 ' + dlg.ts);
    await evalJS('(function(){document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));return 1})()');
    await sleep(300);

    // 7b. 详情弹窗逐级回退：← 返回上一级 / Esc 层级
    await evalJS('(function(){var d=document.getElementById("dlg");if(d.classList.contains("on")){d.classList.remove("on");d.classList.remove("track-mode");d.classList.remove("dlg-stacked");}var v=document.getElementById("viewDlg");if(v.classList.contains("on"))v.classList.remove("on");return 1})()');
    await sleep(400);
    await evalJS('(function(){var c=document.querySelector(\'.nwcol[data-cat="industry"] .ind-card[data-k]\');if(c)c.click();return 1})()');
    await sleep(350);
    const homeD = await evalJS('(function(){var d=document.getElementById("dlg");return {on:d.classList.contains("on"),stacked:d.classList.contains("dlg-stacked"),crumb:getComputedStyle(document.getElementById("dlgCrumb")).display}})()');
    chk('首页直开详情：无上一级，不显示返回面包屑、不叠层', homeD.on && !homeD.stacked && homeD.crumb === 'none', JSON.stringify(homeD));
    await evalJS('(function(){document.getElementById("dlgX").click();return 1})()');
    await sleep(400);
    await evalJS('(function(){var b=document.querySelector(\'[data-w-open="industry"]\');if(b)b.click();return 1})()');
    await sleep(450);
    await evalJS('(function(){var c=document.querySelector("#vdInd .ind-card[data-k]");if(c)c.click();return 1})()');
    await sleep(350);
    const secD = await evalJS('(function(){var d=document.getElementById("dlg"),v=document.getElementById("viewDlg");return {vd:v.classList.contains("on"),dlg:d.classList.contains("on"),stacked:d.classList.contains("dlg-stacked"),crumb:getComputedStyle(document.getElementById("dlgCrumb")).display,back:(document.getElementById("dlgBackName")||{}).textContent||"",txt:(document.getElementById("dlgCrumbTxt")||{}).textContent||""}})()');
    chk('板块大弹窗 → 条目详情：叠层显示且出现「← 返回「工业领域」」面包屑', secD.vd && secD.dlg && secD.stacked && secD.crumb !== 'none' && /工业领域/.test(secD.back) && /工业领域 › 条目详情/.test(secD.txt), JSON.stringify(secD));
    await evalJS('(function(){document.getElementById("dlgBack").click();return 1})()');
    await sleep(450);
    const backV = await evalJS('(function(){var d=document.getElementById("dlg"),v=document.getElementById("viewDlg");return {vd:v.classList.contains("on"),dlg:d.classList.contains("on"),stacked:d.classList.contains("dlg-stacked"),title:(document.getElementById("vdTitle")||{}).textContent||""}})()');
    chk('点「← 返回上一级」：关详情、保留板块大弹窗（不是直接回主页面）', backV.vd && !backV.dlg && !backV.stacked && backV.title === '工业领域', JSON.stringify(backV));
    await evalJS('(function(){document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));return 1})()');
    await sleep(400);
    const backHome2 = await evalJS('(function(){return {vd:document.getElementById("viewDlg").classList.contains("on"),dlg:document.getElementById("dlg").classList.contains("on")}})()');
    chk('再按 Esc 关闭板块弹窗回主页面', !backHome2.vd && !backHome2.dlg, JSON.stringify(backHome2));
    // 追踪台 → 详情 → 返回按钮 → 回到追踪台
    await evalJS('(function(){var t=document.querySelector(".nwcol[data-cat=focus] .tk-open");if(t)t.click();return 1})()');
    await sleep(600);
    await evalJS('(function(){var c=document.querySelector("#dlg .dlg-nw[data-k]");if(c)c.click();return 1})()');
    await sleep(350);
    const trkD = await evalJS('(function(){var d=document.getElementById("dlg");return {on:d.classList.contains("on"),track:d.classList.contains("track-mode"),crumb:getComputedStyle(document.getElementById("dlgCrumb")).display,back:(document.getElementById("dlgBackName")||{}).textContent||""}})()');
    chk('追踪台 → 条目详情：面包屑标「返回追踪台」', trkD.on && !trkD.track && trkD.crumb !== 'none' && /追踪台/.test(trkD.back), JSON.stringify(trkD));
    await evalJS('(function(){document.getElementById("dlgBack").click();return 1})()');
    await sleep(700);
    const backTrk = await evalJS('(function(){var d=document.getElementById("dlg");return {on:d.classList.contains("on"),track:d.classList.contains("track-mode"),tools:document.querySelectorAll("#dlgCatalog [data-t]").length,exportBtn:!!document.getElementById("tkExport")}})()');
    chk('点「← 返回追踪台」：重开追踪台工具条与主题清单', backTrk.on && backTrk.track && backTrk.tools >= 10 && backTrk.exportBtn, JSON.stringify(backTrk));
    await evalJS('(function(){document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));return 1})()');
    await sleep(400);
    // 板块弹窗 → 详情 → Esc 逐层关闭
    await evalJS('(function(){var b=document.querySelector(\'[data-w-open="military"]\');if(b)b.click();return 1})()');
    await sleep(450);
    await evalJS('(function(){var c=document.querySelector("#vdInd .ind-card[data-k]");if(c)c.click();return 1})()');
    await sleep(350);
    await evalJS('(function(){document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));return 1})()');
    await sleep(400);
    const esc1 = await evalJS('(function(){return {vd:document.getElementById("viewDlg").classList.contains("on"),dlg:document.getElementById("dlg").classList.contains("on"),title:(document.getElementById("vdTitle")||{}).textContent||""}})()');
    chk('板块弹窗 + 详情叠层时按 Esc：只关详情，回到板块弹窗', esc1.vd && !esc1.dlg && esc1.title === '军事动向', JSON.stringify(esc1));
    await evalJS('(function(){document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));return 1})()');
    await sleep(400);
    const esc2 = await evalJS('(function(){return {vd:document.getElementById("viewDlg").classList.contains("on"),dlg:document.getElementById("dlg").classList.contains("on")}})()');
    chk('第二次 Esc：关闭板块弹窗回主页面', !esc2.vd && !esc2.dlg, JSON.stringify(esc2));
    // 8. 服务端收录落盘归零
    await sleep(600);
    const disk = await getJSON('http://127.0.0.1:8756/api/collected');
    chk('collected.json 已同步归零', disk.ok && disk.count === 0, JSON.stringify({ ok: disk.ok, count: disk.count }));

    // 9. 页面零报错
    chk('真实浏览器全程零脚本报错', errors.length === 0, errors.length ? JSON.stringify(errors.slice(0, 3)) : 'errors: []');
  } catch (e) {
    console.log('  ✗ 异常中断: ' + e.message);
    results.push({ name: '异常中断', ok: false });
  }

  const pass = results.filter(r => r.ok).length, fail = results.length - pass;
  console.log('\n端到端：' + pass + ' 通过 / ' + fail + ' 失败');
  try { ws.close(); } catch (e) {}
  try { edge.kill(); } catch (e) {}
  setTimeout(() => { try { fs.rmSync(PROF, { recursive: true, force: true }); } catch (e) {} process.exit(fail ? 1 : 0); }, 800);
})();
