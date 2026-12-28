#!/usr/bin/env node
// 全球新闻情报工作台1.0 · 自检脚本
// 用法: node verify_workbench.js
// 数据级回归：判定层 / 传导链 / 议题脉络 / 禁用词 / 误挂 / 改名 / 追踪主题 / 关键代码
const fs = require('fs');
const path = require('path');

const HTML = path.join(__dirname, 'index.html');
const s = fs.readFileSync(HTML, 'utf8');

// 平衡括号扫描：取 window.DATA = {...} 主段
function balanced(src, openIdx) {
  let i = openIdx, depth = 0, inStr = false, esc = false, began = false;
  for (; i < src.length; i++) {
    const ch = src[i];
    if (inStr) { if (esc) { esc = false; continue; } if (ch === '\\') { esc = true; continue; } if (ch === '"') inStr = false; continue; }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{' || ch === '[') { depth++; began = true; }
    else if (ch === '}' || ch === ']') { depth--; if (began && depth === 0) return i + 1; }
  }
  throw new Error('unbalanced braces');
}
function rawSeg(src, startIdx) {
  let i = startIdx, depth = 0, inStr = false, esc = false, began = false;
  for (; i < src.length; i++) {
    const ch = src[i];
    if (inStr) { if (esc) { esc = false; continue; } if (ch === '\\') { esc = true; continue; } if (ch === '"') inStr = false; continue; }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{' || ch === '[') { depth++; began = true; }
    else if (ch === '}' || ch === ']') { depth--; if (began && depth === 0) return src.slice(startIdx, i + 1); }
  }
  throw new Error('unbalanced');
}

const dKey = 'window.DATA = ';
const dStart = s.indexOf(dKey);
if (dStart < 0) throw new Error('main DATA not found');
const dOpen = dStart + dKey.length;
const dEnd = balanced(s, dOpen);
const D = JSON.parse(s.slice(dOpen, dEnd));

const fIdx = s.indexOf('window.DATA.FRAMES = ');
const FRAMES = eval('(' + rawSeg(s, fIdx + 'window.DATA.FRAMES = '.length) + ')');

const A = D.ARTICLES, ok = [], bad = [];
const chk = (n, c, extra) => (c ? ok : bad).push(n + (extra !== undefined ? ' (' + extra + ')' : ''));

// 1 改名
chk('页面 title = 全球新闻情报工作台1.2', /<title>全球新闻情报工作台1\.2<\/title>/.test(s));
chk('顶栏 brand = 全球新闻情报工作台1.2', /<b class="metal">全球新闻情报工作台1\.2<\/b>/.test(s));
chk('英文副标 = V1.2', /GLOBAL NEWS INTELLIGENCE WORKBENCH · V1\.2/.test(s));

// 2 传导链
const withChain = Object.keys(A).filter(k => A[k].chain);
chk('传导链总数 = 15（原 9 + 新 6）', withChain.length === 15, withChain.length);
['i20', 'n4', 'n1', 'n2'].forEach(k => chk('科技财经新增链条 ' + k, !!A[k].chain));
['n3', 'n9', 'd11', 'i14', 'i19', 'n6'].forEach(k => chk('深层补链 ' + k, !!A[k].chain));
const chainBad = [];
withChain.forEach(k => {
  const c = A[k].chain;
  if (!c.from || !Array.isArray(c.nodes) || c.nodes.length < 4 || !Array.isArray(c.gauges) || c.gauges.length < 4 || !c.fail) chainBad.push(k);
  (c.nodes || []).forEach(n => { if (!n.t || !n.d || !['up', 'down', 'warn'].includes(n.d) || !n.w) chainBad.push(k + ':node'); });
  (c.gauges || []).forEach(g => { if (!g.n || !g.b || !g.t || !g.f) chainBad.push(k + ':gauge'); });
});
chk('全部链条结构完整（节点/指标/失效条件）', chainBad.length === 0, chainBad.join(','));

// 3 议题脉络
chk('脉络数 = 6（f1–f6）', FRAMES.list.length === 6, FRAMES.list.map(x => x.id).join(','));
const frameBad = [];
FRAMES.list.forEach(f => {
  if (!f.topic || !f.thesis || !f.hook || !f.limits || !Array.isArray(f.keys) || !f.keys.length || !Array.isArray(f.must) || !f.must.length || !Array.isArray(f.thread) || f.thread.length < 5 || !Array.isArray(f.brk) || f.brk.length < 3) frameBad.push(f.id);
  (f.thread || []).forEach(n => { if (!n.k || !n.date || !n.t) frameBad.push(f.id + ':node'); if (n.k === 'event' && (!n.key || !A[n.key])) frameBad.push(f.id + ':eventKey'); });
});
chk('全部脉络结构完整（5+ 节点 / 3 断裂条件 / 事件 key 可解析）', frameBad.length === 0, frameBad.join(','));
const f3 = FRAMES.list.find(x => x.id === 'f3');
chk('f3 存在且字段齐全', !!f3 && f3.topic && f3.thesis && f3.thread.length === 7 && f3.brk.length === 3 && f3.hook && f3.limits);
chk('f3 史实节点带官方链接', !!f3 && f3.thread.filter(n => n.k === 'fact').every(n => n.url && /^https?:\/\//.test(n.url)));
chk('f3 事件节点带 key', !!f3 && f3.thread.filter(n => n.k === 'event').every(n => n.key));

// 5b 脉络误挂防护：must 不得使用通用词，f5 带语境闸门 need；用虚拟条目复核「会宁地震供电」「稀土数据中心材料」两类误挂
const f4 = FRAMES.list.find(x => x.id === 'f4'), f5 = FRAMES.list.find(x => x.id === 'f5'), f6 = FRAMES.list.find(x => x.id === 'f6');
chk('f4 must 不再使用通用词「出口管制/许可」', !!f4 && !/出口管制|许可/.test(JSON.stringify(f4.must)), f4 && f4.must.join(','));
chk('f5 must 不再使用通用词「电力/并网/电价/数据中心」', !!f5 && ['电力', '并网', '电价', '数据中心'].every(w => (f5.must || []).indexOf(w) < 0), f5 && f5.must.join(','));
chk('f5 带语境闸门 need（AI/算力/数据中心等）', !!f5 && Array.isArray(f5.need) && f5.need.length >= 4, f5 && (f5.need || []).join(','));
chk('f6 must 不再使用裸「关税/产能过剩」', !!f6 && !(f6.must || []).includes('关税') && !(f6.must || []).includes('产能过剩'), f6 && f6.must.join(','));
chk('页面 frameMatch 实现 need 闸门', /var need = f\.need \|\| \[\];/.test(s) && /if \(need\.length && !need\.some/.test(s));
const fHit = (a) => {
  const blob = ((a.title || '') + ' ' + (a.sub || '') + ' ' + (a.tags || []).join(' ') + ' ' + (a.lede || '')).toLowerCase();
  return FRAMES.list.filter(f => {
    const must = f.must || [];
    const hit = must.length ? must.some(t => t && blob.indexOf(String(t).toLowerCase()) >= 0) : (f.tags || []).some(t => t && blob.indexOf(String(t).toLowerCase()) >= 0);
    if (!hit) return false;
    const need = f.need || [];
    return !need.length || need.some(t => t && blob.indexOf(String(t).toLowerCase()) >= 0);
  }).map(f => f.id);
};
const vmQuake = { title: '会宁震区全面恢复供电、210所学校完成排查', sub: '突发灾害', tags: ['地震', '电网'], lede: '安置点等重点区域电力供应保障到位，电力负荷恢复。' };
chk('虚拟条目「会宁震区恢复供电」不命中任何脉络', fHit(vmQuake).length === 0, fHit(vmQuake).join(','));
const vmRare = { title: '稀土出口管制拟扩围至铒等5种，延伸至数据中心连接材料', sub: '关键矿产', tags: ['稀土', '关键矿产'], lede: '稀土出口管制扩围，涉及数据中心连接材料与汽车电机磁体。' };
chk('虚拟条目「稀土+数据中心连接材料」只命中 f4 不命中 f5', fHit(vmRare).join(',') === 'f4', fHit(vmRare).join(','));
const f5Real = Object.keys(A).filter(k => (f5.keys || []).indexOf(k) >= 0);
chk('f5 正文事件均为人工钉住 key（n9/i3/i6）', ['n9', 'i3', 'i6'].every(k => f5Real.indexOf(k) >= 0), f5Real.join(','));

// 4 财经表述纪律：不得出现操作建议 / 目标价
const banned = /目标价|建仓|加仓|减持|抄底|满仓|空仓|止损位|买入评级|卖出评级/;
const banHit = [];
withChain.forEach(k => { if (banned.test(JSON.stringify(A[k].chain))) banHit.push(k); });
if (f3 && banned.test(JSON.stringify(f3))) banHit.push('f3');
chk('新增链条与脉络无操作建议/目标价类禁用词', banHit.length === 0, banHit.join(','));

// 5 专属位校验：3 类导语误挂 + 主体段裁决
//    判定代码一律从页面源码抽取真实实现求值，不手抄副本，避免测试与页面漂移
const scripts = [...s.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const mainScript = scripts[2];
const a0 = mainScript.indexOf('var TECH_CORE');
const b0 = mainScript.indexOf('function tfKeys', a0);
if (a0 < 0 || b0 < 0) throw new Error('判定层源码未定位');
const M = new Function(mainScript.slice(a0, b0) +
  '\nreturn {tfClass: tfClass, leadClause: leadClause, TECH_CORE: TECH_CORE, TECH_EDGE: TECH_EDGE, FIN_CORE: FIN_CORE};')();
const tfClass = M.tfClass;
const mis = [];
['d1', 'i27', 'ny3'].forEach(k => {
  const a = A[k]; if (!a) return;
  const edgeOnly = ['数字人', '可控核聚变', '存储', '算力网', '液冷', '超节点'].some(w => (a.tags || []).join(' ').includes(w));
  if (edgeOnly && !M.TECH_EDGE.test(a.title || '') && tfClass(a) !== '') mis.push(k + '->' + tfClass(a));
});
chk('专属位校验：3 类误挂 = 0', mis.length === 0, mis.join(','));

// 5b 主体段裁决：标题前半段是市场/宏观主体的条目不得留在科技线
const MACRO = /沪指|深证|创业板|A ?股|两市|成交额|两融|北向|美联储|FOMC|加息|降息|点阵图|贸易逆差|外贸|进出口|CPI|PPI|PMI|社融|M2|LPR|MLF|逆回购|人民币汇率|原油|布伦特|WTI|黄金|国债收益率|通胀|失业率|费半|美股/;
const leak = Object.keys(A).filter(k => tfClass(A[k]) === 'tech' && MACRO.test(A[k].title || ''));
chk('主体段裁决：科技线无宏观主体条目', leak.length === 0, leak.join(','));
['d4', 'i13', 'i17', 'i19', 'i29'].forEach(k => chk('主体段改判归财经 ' + k, tfClass(A[k]) === 'fin', tfClass(A[k])));
['i20', 'n3', 'n9', 'g6', 'd11', 'i8', 'i26', 'cx2'].forEach(k => chk('真科技条目未被误伤 ' + k, tfClass(A[k]) === 'tech', tfClass(A[k])));

// 6 科技 / 财经 判定层
let tech = 0, fin = 0;
Object.keys(A).forEach(k => { const c = tfClass(A[k]); if (c === 'tech') tech++; if (c === 'fin') fin++; });
chk('科技线有条目', tech > 0, tech);
chk('财经线有条目', fin > 0, fin);

// 7 追踪主题 t1-t9
const tr = s.match(/id: 't(\d+)'/g) || [];
chk('追踪主题 t1-t9 齐全', ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9'].every(x => tr.some(y => y.indexOf("'" + x + "'") >= 0)), tr.length);

// 8 关键代码在位
['chipTF', 'renderTF', 'renderByMode', 'tfClass', 'ECON_EXT', 'framesHTML', 'chainHTML', 'refreshAll', 'dlgViews', 'tfTagHTML', 'hitQ', 'SEARCH_SYN',
  'fuzzyHit', 'lev1', 'searchScore', 'searchKeys', 'nwWeb', 'webPanel', 'webSearch', 'WEB_API'].forEach(k => chk('代码存在 ' + k, s.indexOf(k) >= 0));
chk('联网检索服务文件在位', fs.existsSync(path.join(__dirname, 'websearch_server.js')) &&
  /\/api\/search/.test(fs.readFileSync(path.join(__dirname, 'websearch_server.js'), 'utf8')));
// 输入即联网联想：防抖 + 非模态浮层 + 定位 + 外部点击收起
['liveWebTick', 'WEB_LIVE_DELAY', 'positionWebPanel', 'webLiveMode'].forEach(k => chk('输入即搜代码存在 ' + k, s.indexOf(k) >= 0));
chk('浮层样式 .web-panel.live 在位', /\.web-panel\.live\{/.test(s));
chk('输入即搜：input 事件绑定 liveWebTick', /addEventListener\('input',\s*liveWebTick\)/.test(s));
chk('输入即搜：live 模式不启用遮罩', /if \(live\)[\s\S]{0,220}m\.classList\.remove\('on'\)/.test(s));
chk('输入即搜：停留防抖（非每次按键即请求）', /WEB_LIVE_DELAY\s*=\s*5\d\d/.test(s));
chk('搜索提示已改为自动联想文案', s.indexOf('已自动联网联想') >= 0 && s.indexOf('Enter 联网检索') < 0);

// 9 搜索匹配：不允许残留裸 indexOf(q) 整串匹配（只允许 hitQ 自身内部那 1 处）
const rawIdx = (s.match(/indexOf\(q\)/g) || []).length;
chk('裸 indexOf(q) 仅剩 hitQ 内部 1 处', rawIdx === 1, rawIdx);
//    用页面真实 hitQ 实测：以色列大选应能命中以色列政局条目
const hitStart = mainScript.indexOf('var SEARCH_SYN');
const hitEnd = mainScript.indexOf('function renderNews', hitStart);
if (hitStart < 0 || hitEnd < 0) throw new Error('搜索判定源码未定位');
const SEARCH_FN = new Function(mainScript.slice(hitStart, hitEnd) + '\nreturn {hitQ: hitQ, searchScore: searchScore, searchParts: searchParts};')();
const HQ = SEARCH_FN.hitQ;
const sBlob = a => [a.title, a.lede, (a.tags || []).join(' '), a.region, a.sub].join(' ');
const sHit = Object.keys(A).filter(k => HQ(sBlob(A[k]), '以色列大选'));
chk('搜「以色列大选」可命中以色列条目', sHit.length > 0, sHit.length);
chk('搜「以色列大选」与搜「以色列」结果一致',
  JSON.stringify(sHit.slice().sort()) === JSON.stringify(Object.keys(A).filter(k => HQ(sBlob(A[k]), '以色列')).sort()));
chk('搜「大选」同义词可命中', Object.keys(A).filter(k => HQ(sBlob(A[k]), '大选')).length > 0);

// 9b 关键词 + 模糊搜索
chk('多关键词切分：空格/逗号/顿号/斜杠/竖线均可分隔',
  SEARCH_FN.searchParts('美联储 降息，关税、芯片/半导体|地震').length === 6);
chk('多关键词 AND：美联储 降息 命中', Object.keys(A).filter(k => HQ(sBlob(A[k]), '美联储 降息')).length > 0);
chk('模糊容错：错别字「以色到大选」可命中', Object.keys(A).filter(k => HQ(sBlob(A[k]), '以色到大选')).length > 0);
chk('模糊容错：3 字词错 1 字「以色到」可命中', Object.keys(A).filter(k => HQ(sBlob(A[k]), '以色到')).length > 0);
chk('短词不放行：无关词 zzz不存在 不命中', Object.keys(A).filter(k => HQ(sBlob(A[k]), 'zzz不存在')).length === 0);
//    hitQ 与排序打分必须一致：命中的必有分、未命中的不得给分（否则搜索会漏排/乱排）
const scoreMismatch = [];
['以色到大选', '美联储 降息', '芯片', '地震', '关税 美国', 'zzz不存在'].forEach(q => {
  Object.keys(A).forEach(k => {
    const h = HQ(sBlob(A[k]), q) ? 1 : 0, sc = SEARCH_FN.searchScore(A[k], q) > 0 ? 1 : 0;
    if (h !== sc) scoreMismatch.push(q + ':' + k);
  });
});
chk('命中判定与相关性打分逐条一致', scoreMismatch.length === 0, scoreMismatch.slice(0, 5).join(','));
//    相关性排序：最高分条目必须是标题/标签命中（而不是只靠导语兜底）
const rankQ = '芯片';
const ranked = Object.keys(A).filter(k => SEARCH_FN.searchScore(A[k], rankQ) > 0)
  .sort((x, y) => SEARCH_FN.searchScore(A[y], rankQ) - SEARCH_FN.searchScore(A[x], rankQ));
const topBlob = ranked.length ? (A[ranked[0]].title || '') + ' ' + (A[ranked[0]].tags || []).join(' ') : '';
chk('相关性排序：最高分条目在标题/标签命中', ranked.length > 0 && (topBlob.indexOf(rankQ) >= 0 || topBlob.indexOf('半导体') >= 0), ranked[0]);
chk('相关性排序：分数单调不增', ranked.every((k, i) => i === 0 || SEARCH_FN.searchScore(A[ranked[i - 1]], rankQ) >= SEARCH_FN.searchScore(A[k], rankQ)));

// 10 聚焦追踪新增监测线 t10-t12
const tracksRaw = rawSeg(s, s.indexOf('window.DATA.TRACKS = [') + 'window.DATA.TRACKS = '.length);
const TRACKS = (new Function('return (' + tracksRaw + ')'))();
chk('聚焦追踪监测线 = 12 条（t1-t12）', TRACKS.length === 12 && ['t10', 't11', 't12'].every(x => TRACKS.some(t => t.id === x)), TRACKS.length);
['t10', 't11', 't12'].forEach(id => {
  const t = TRACKS.find(x => x.id === id);
  chk('新增监测线 ' + id + ' 字段齐全（名称/规则≥3/阶段/hook）', !!(t && t.name && t.rules && t.rules.length >= 3 && t.st && t.hook));
});
function trackHitCount(t) {
  const keys = new Set(t.keys || []);
  Object.keys(A).forEach(k => {
    const a = A[k];
    const txt = [a.title, a.lede, (a.tags || []).join(' '), a.region, a.sub].join(' ').toLowerCase();
    if (t.rules.some(r => txt.indexOf(String(r).toLowerCase()) >= 0)) keys.add(k);
  });
  return keys.size;
}
['t10', 't11', 't12'].forEach(id => {
  const t = TRACKS.find(x => x.id === id);
  const n = t ? trackHitCount(t) : 0;
  chk('新增监测线 ' + id + ' 命中条目 ≥ 3', n >= 3, n);
});
// 10b 关联误挂防护（聚焦追踪自动规则 + 装备专题）
chk('ruleHit 支持词边界 termHit 与排除项 not', /function termHit\(txt, t\)/.test(s) && /var not = t\.not \|\| \[\];/.test(s) && /some\(function \(r\) \{ return r && termHit\(txt, r\); \}\)/.test(s));
const tfind = id => TRACKS.find(x => x.id === id) || {};
const ruleOf = id => tfind(id).rules || [];
chk('t1 不再用裸「关税/管制/供应链/集成电路」，并排除 CBAM/碳关税', ['关税', '管制', '供应链', '集成电路', '产能过剩'].every(w => ruleOf('t1').indexOf(w) < 0) && (tfind('t1').not || []).indexOf('CBAM') >= 0 && (tfind('t1').not || []).indexOf('碳关税') >= 0, ruleOf('t1').join(','));
chk('t2 不再用通用词「冬季」/裸「俄罗斯」', ruleOf('t2').indexOf('冬季') < 0 && ruleOf('t2').indexOf('俄罗斯') < 0, ruleOf('t2').join(','));
chk('t5 不再用裸「黄金/白银/利率」', ['黄金', '白银', '利率'].every(w => ruleOf('t5').indexOf(w) < 0), ruleOf('t5').join(','));
chk('t6 不再用裸「机组/核能」', ['机组', '核能'].every(w => ruleOf('t6').indexOf(w) < 0), ruleOf('t6').join(','));
chk('t7 不再用裸「碳排放/履约/扩围」', ['碳排放', '履约', '扩围'].every(w => ruleOf('t7').indexOf(w) < 0), ruleOf('t7').join(','));
chk('t9 不再用「搜救/烈度」', ['搜救', '烈度'].every(w => ruleOf('t9').indexOf(w) < 0), ruleOf('t9').join(','));
chk('t10 不再用裸「沙特」', ruleOf('t10').indexOf('沙特') < 0, ruleOf('t10').join(','));
chk('装备专题排除突发灾害 / 周度盘点通稿', /if \(sub === '突发灾害' \|\| sub === '周度盘点'\) return;/.test(s));
chk('v1.1 聚焦追踪卡片化：与五板块同构（头 + 追踪线芯片 + 三列卡内滚），点栏头进追踪台',
  /var FOCUS_STATE = \{ tr: '' \}/.test(s) && /function focusCardHTML\(t, x, q\)/.test(s) &&
  /function focusHomeHTML\(gq\)/.test(s) && /function renderTracks\(q\) \{\s*return focusHomeHTML\(q\);/.test(s) &&
  /class="ind-home" data-wcat="focus"/.test(s) && /class="ih-chips" role="tablist" aria-label="按追踪线筛选"/.test(s) &&
  /data-tk="/.test(s) && /class="ih-grid"/.test(s) && /sheet|focus: W_SVG/.test(s) &&
  /var tkChip = e\.target\.closest\('\.ind-chip\[data-tk\]'\)/.test(s) &&
  /if \(tkOpen\) \{ openTrack\(FOCUS_STATE\.tr \|\| getLock\(\) \|\| ''\); return; \}/.test(s) &&
  /\.isub\.sb-track\{/.test(s));

// 11 我的收录（联网结果一键收进库）
['chipCollect', 'renderCollect', 'doCollectWeb', 'doUncollect', 'doCollectClear', 'exportCollect', 'collPullServer',
  'bootCollect', 'collRegister', 'guessCat', 'collArticle', 'paintWebSaveStates', 'collFindByUrl'].forEach(k =>
  chk('收录代码存在 ' + k, s.indexOf(k) >= 0));
chk('我的收录入口 chip 与计数在位', /id="chipCollect"/.test(s) && /id="collN"/.test(s));
chk('联网结果带「＋ 收进库 / ✓ 已收录」按钮渲染', /class="web-save/.test(s) && /收进库/.test(s) && /已收录/.test(s));
chk('收录视图样式在位（.tfcol.coll / .cflow / .citem）', /\.tfcol\.coll h4\{/.test(s) && /\.cflow\{/.test(s) && /\.cflow \.citem\{/.test(s));
chk('收录不新增 CATS 栏目（五板块：重大新闻已并入国内 / 国际）', (() => { const m = s.match(/var CATS = \[([\s\S]*?)\];/); return !!m && (m[1].match(/\{ k:/g) || []).length === 5 && !/\{ k: 'news'/.test(m[1]); })());
const srv = fs.existsSync(path.join(__dirname, 'websearch_server.js')) ? fs.readFileSync(path.join(__dirname, 'websearch_server.js'), 'utf8') : '';
chk('服务端收录接口 /api/collected /api/collect /api/uncollect', ['/api/collected', '/api/collect', '/api/uncollect'].every(x => srv.indexOf(x) >= 0));
chk('服务端收录写盘 collected.json（含去重与清空）', /COLL_FILE\s*=\s*path\.join\(ROOT,\s*'collected\.json'\)/.test(srv) && /body\.all === true/.test(srv) && /exists: true/.test(srv));
let collJ = null; try { collJ = JSON.parse(fs.readFileSync(path.join(__dirname, 'collected.json'), 'utf8')); } catch (e) {}
chk('collected.json 存在且结构合法', !!(collJ && Array.isArray(collJ.items)));

// 12 搜索历史 / 热门关键词
['hsPanel', 'hsHist', 'hsHot', 'histPush', 'histLoad', 'HIST_KEY', 'HOT_WORDS', 'renderHistory', 'anchorBelow'].forEach(k =>
  chk('搜索历史代码存在 ' + k, s.indexOf(k) >= 0));
chk('历史浮层样式在位（.hs-panel / .hs-chip）', /\.hs-panel\{/.test(s) && /\.hs-chip\{/.test(s));
chk('联网检索各入口写入历史', /histPush\(q\)/.test(s) && /histPush\(webInp\.value\)/.test(s));
chk('历史记录本机持久化 + 可清空', /localStorage\.setItem\(HIST_KEY/.test(s) && /hsClear/.test(s) && /histSave\(\[\]\)/.test(s));

// 13 新闻全文阅读层（搜索到新闻后点条目看全文）
['artBox', 'artMask', 'artTitle', 'artBody', 'artOrig', 'artSave', 'artX', 'artInfo'].forEach(id =>
  chk('全文阅读层节点 #' + id, new RegExp('id="' + id + '"').test(s)));
['openArticle', 'renderArticle', 'renderArticleFail', 'closeArticle', 'artIsOpen', 'paintArtSave'].forEach(k =>
  chk('全文阅读代码存在 ' + k, s.indexOf('function ' + k) >= 0));
chk('联网结果条目可点开全文（data-i + openArticle(WEB_ITEMS[wi])）', /class="web-item" data-i="/.test(s) && /openArticle\(WEB_ITEMS\[wi\], wi\)/.test(s));
chk('结果条目保留「原文↗」直达外链且不拦截', /class="web-orig"/.test(s) && /if \(e\.target\.closest\('\.web-orig'\)\) return;/.test(s));
chk('全文层内可一键收进库（artSave → doCollectWeb）', /id="artSave"/.test(s) && /e\.target\.closest\('#artSave'\)/.test(s) && /doCollectWeb\(ai\);\s*paintArtSave\(\);/.test(s));
chk('全文层样式在位（.art-mask / .art-box / .art-p / .art-fail）', /\.art-mask\{/.test(s) && /\.art-box\{/.test(s) && /\.art-p\{/.test(s) && /\.art-fail\{/.test(s));
chk('Esc 优先关全文层，不连带关检索面板；详情 / 视图大弹窗按层级依次关闭', /if \(artIsOpen\(\)\) \{ closeArticle\(\); return; \}/.test(s) && /if \(artIsOpen\(\)\) return;[^\n]*\n\s*var dlgEl = document\.getElementById\('dlg'\);/.test(s) && /if \(dlgEl && dlgEl\.classList\.contains\('on'\)\) \{ DLG_ORIGIN = null; closeDetail\(\); return; \}/.test(s) && /if \(viewDlgOpen\(\)\) closeViewDlg\(\);/.test(s));
chk('输入即搜浮层点外部时不因阅读层误关面板', /if \(!webLiveMode\) return;\s*if \(artIsOpen\(\)\) return;/.test(s));
chk('全文抓取失败有降级（原因 + 摘要 + 打开原文）', /没能取到这篇的正文/.test(s) && /art-quote/.test(s) && /class="art-go"/.test(s));
chk('我的收录条目也能读全文（coll-read）', /data-act="coll-read"/.test(s) && /act === 'coll-read'/.test(s) && /openArticle\(\{ url: cr\.url/.test(s));
chk('服务端全文接口 /api/article（抓取 + 解码 + 正文抽取）', /'\/api\/article'/.test(srv) && /async function fetchArticle/.test(srv) && /function extractParagraphs/.test(srv) && /function decodePage/.test(srv) && /gb18030/.test(srv));
chk('服务端全文提取去噪（正文段落最小长度 / 噪声块剔除 / 评论推荐块）', /goodArtLine/.test(srv) && /stripNoiseBlocks/.test(srv) && /s\.length < 10/.test(srv) && /cjkCount\(s\) < 6/.test(srv));
chk('服务端全文接口有缓存与 SSRF 防护（本机/内网拒绝）', /ART_TTL/.test(srv) && /artCache/.test(srv) && /不支持抓取本机或内网地址/.test(srv));

// 14 严谨性守卫（2026-12-17 新增）：字段显式、来源如实、一稿一投、无占位/错字
const INBOX = JSON.parse(fs.readFileSync(path.join(__dirname, 'news_inbox.json'), 'utf8'));
const IA = INBOX.articles || {};
const iKeys = Object.keys(IA);
const REG12 = ['中国', '美国', '欧洲', '俄乌', '中东', '东亚', '东南亚', '南亚', '非洲', '拉美', '全球', '其他'];
const badRisk = iKeys.filter(k => ['high', 'mid', 'low'].indexOf(IA[k].risk) < 0);
chk('收件箱每条显式 risk ∈ high/mid/low（不靠默认值兜底）', badRisk.length === 0, badRisk.join(','));
const badLvl = iKeys.filter(k => ['A', 'B', 'C'].indexOf(IA[k].lvl) < 0);
chk('收件箱每条 lvl ∈ A/B/C', badLvl.length === 0, badLvl.join(','));
const badReg = iKeys.filter(k => REG12.indexOf(IA[k].region) < 0);
chk('收件箱 region 全为 12 标准值', badReg.length === 0, badReg.join(','));
const badSrc = iKeys.filter(k => {
  const a = IA[k]; if (a.sub === '周度盘点') return false;
  const us = Array.isArray(a.src) ? a.src.map(x => x.u || '') : [a.url || ''];
  return !us.some(u => /^https?:\/\//i.test(u));
});
chk('收件箱每条带 http(s) 原文链接（周度盘点为库内复盘、豁免）', badSrc.length === 0, badSrc.join(','));
const newsRaw = fs.readFileSync(path.join(__dirname, 'news.js'), 'utf8');
const autoRaw = fs.readFileSync(path.join(__dirname, 'news_auto.json'), 'utf8');
const viewsRaw = fs.readFileSync(path.join(__dirname, 'views_inbox.json'), 'utf8');
// 合规扫描范围（2026-12-24 扩）：内嵌页 + 收件箱 + 外置更新包 news.js + 自动入包原始库 + 观点收件箱
const bothTxt = s + JSON.stringify(INBOX) + '\n' + newsRaw + '\n' + autoRaw + '\n' + viewsRaw;
chk('无未知信源域名（shhjyg 等）残留', bothTxt.indexOf('shhjyg.com') < 0);
chk('无繁简混用「組」/错字「苏主导联军」', bothTxt.indexOf('組') < 0 && bothTxt.indexOf('苏主导联军') < 0);
chk('译名统一为新华社口径「艾森科特」', bothTxt.indexOf('埃森科特') < 0 && (bothTxt.match(/艾森科特/g) || []).length >= 5, (bothTxt.match(/艾森科特/g) || []).length);
chk('重复条目 ny2 已移除（与 i6 同一「太行110」事件）', !A.ny2 && s.indexOf('"ny2"') < 0 && s.indexOf("'ny2'") < 0);
const seenT = {}, dupT = [];
Object.keys(A).forEach(k => {
  const t = String(A[k].title || '').replace(/[\s\p{P}\p{S}]/gu, '');
  if (!t) return; if (seenT[t]) dupT.push(k + '=' + seenT[t]); else seenT[t] = k;
});
chk('全库条目无重复标题（同一事不一稿两投）', dupT.length === 0, dupT.join(','));
chk('全库条目 risk/lvl/region 枚举全部合法',
  Object.keys(A).every(k => ['high', 'mid', 'low'].indexOf(A[k].risk) >= 0 && ['A', 'B', 'C'].indexOf(A[k].lvl) >= 0 && REG12.indexOf(A[k].region) >= 0));
const dangling = [];
Object.keys(D.KEYS || {}).forEach(c => (D.KEYS[c] || []).forEach(k => { if (!A[k]) dangling.push(c + ':' + k); }));
chk('KEYS 列表无悬挂 key', dangling.length === 0, dangling.join(','));
let NAudit = null;
try { const sb = {}; new Function('window', fs.readFileSync(path.join(__dirname, 'news.js'), 'utf8'))(sb); NAudit = sb.NEWS_UPDATE && sb.NEWS_UPDATE.audit; } catch (e) {}
chk('news.js 审计：缺字段 / 非法 risk·lvl / 重复标题 均为 0', !!(NAudit && NAudit.fieldMissing.length === 0 && NAudit.riskBad.length === 0 && NAudit.lvlBad.length === 0 && NAudit.dupTitle.length === 0), NAudit && JSON.stringify({ f: NAudit.fieldMissing.length, r: NAudit.riskBad.length, l: NAudit.lvlBad.length, t: NAudit.dupTitle.length }));
chk('news.js 审计：共用链接仅剩已如实标注的汇总页（≤2 组）', !!(NAudit && NAudit.dupSource.length <= 2), NAudit && NAudit.dupSource.length);

// 15 地名与称呼的官方表述守卫（2026-12-17 新增）：禁简称、禁过时官员、要全称
const OFFICIAL_BAN = [
  [/俄总统/, '俄总统'], [/乌总统/, '乌总统'], [/美总统/, '美总统'], [/以总理/, '以总理'], [/俄外长/, '俄外长'],
  [/美财长/, '美财长'], [/美防长/, '美防长'], [/德外长/, '德外长'], [/美防部/, '美防部'], [/美财政部/, '美财政部'],
  [/俄国防部/, '俄国防部'], [/乌总理/, '乌总理'], [/俄驻白/, '俄驻白'], [/巴勒斯坦副总统/, '巴勒斯坦副总统'],
  [/国务委员长(?!会)/, '国务委员长（缺「委员会」）'], [/博雷利/, '博雷利（过时欧盟高代）'],
  [/(?<!台湾「)中央社/, '中央社（缺台湾「」）'], [/伊朗革命卫队/, '伊朗革命卫队（缺伊斯兰）'],
  [/(?<!伊斯兰)革命卫队/, '革命卫队（缺伊斯兰）'], [/(?<!共建「)一带一路/, '一带一路（缺共建「」）'],
  [/沙特主导联军/, '沙特主导联军（缺「的多国」）'], [/美副总统/, '美副总统'], [/美国务卿|美务卿/, '美国务卿/美务卿'],
  [/俄防长/, '俄防长'], [/乌外长/, '乌外长'], [/乌防长/, '乌防长'],
  [/台湾总统|台湾政府|台湾国|台湾外交/, '台独式称谓']
];
const offHit = OFFICIAL_BAN.filter(([re]) => re.test(bothTxt)).map(([, nm]) => nm);
chk('地名/称呼无禁用简写与过时称谓（俄总统/美总统/防长/博雷利/伊朗革命卫队/一带一路 等）', offHit.length === 0, offHit.join('、'));
const MUST_OFFICIAL = ['中国台湾地区', '台湾地区领导人', '乌克兰总统泽连斯基', '俄罗斯总统普京', '美国总统特朗普', '以色列总理艾森科特', '朝鲜国务委员会委员长', '伊朗伊斯兰革命卫队', '也门胡塞武装', '巴勒斯坦解放组织', '共建「一带一路」', '钓鱼岛', '中印边界'];
const offMiss = MUST_OFFICIAL.filter(w => bothTxt.indexOf(w) < 0);
chk('官方规范表述在位（中国台湾地区 / 台湾地区领导人 / 各国元首职务+姓名 / 机构全称 / 共建「一带一路」）', offMiss.length === 0, offMiss.join('、'));
// 机构全称首现（2026-12-24 新增）：同一条目内短称不得早于全称出现（覆盖内嵌页 / 收件箱 / 外置更新包）
const orgFirstBad = [];
(() => {
  let UA = {};
  try { const sb2 = {}; new Function('window', newsRaw)(sb2); UA = (sb2.NEWS_UPDATE && sb2.NEWS_UPDATE.articles) || {}; } catch (e) {}
  const pairs = [['也门胡塞武装', '胡塞武装'], ['伊朗伊斯兰革命卫队', '革命卫队'], ['沙特主导的多国联军', '多国联军'], ['台湾「中央社」', '中央社']];
  [A, IA, UA].forEach(pool => Object.keys(pool).forEach(k => {
    const a = pool[k]; if (!a) return;
    const t = [a.title || '', a.lede || '', ...((a.secs || []).map(x => (x && x[1]) || ''))].join('\n');
    pairs.forEach(([full, short]) => {
      const si = t.indexOf(short); if (si < 0) return;
      const fi = t.indexOf(full);
      if (fi < 0 || fi > si) orgFirstBad.push(k + ':' + short);
    });
  }));
})();
chk('机构全称首现：也门胡塞武装 / 伊朗伊斯兰革命卫队 / 沙特主导的多国联军 / 台湾「中央社」同条目内不先用短称', orgFirstBad.length === 0, [...new Set(orgFirstBad)].slice(0, 8).join(','));

// 16 实时快讯（2026-12-17 新增）：打开页面即抓官方源；只读快讯层，不污染库内统计
const liveSrvStart = srv.indexOf('const LIVE_TTL');
const liveSrvEnd = srv.indexOf('let lastRefresh', liveSrvStart);
const liveSrvCode = liveSrvStart >= 0 ? srv.slice(liveSrvStart, liveSrvEnd) : '';
chk('实时接口 /api/live 与聚合器在位（/api/live 路由 + fetchLive + LIVE_SOURCES）',
  /'\/api\/live'/.test(srv) && /async function fetchLive/.test(srv) && /const LIVE_SOURCES/.test(srv));
chk('实时源覆盖官方信源（央视新闻栏目接口 / 中新网 RSS / 中国政府网 / 中国地震局 / 外交部 / 国防部网 / 中国军网）',
  /news\.cctv\.com\/2019\/07\/gaiban\/cmsdatainterface/.test(liveSrvCode) &&
  /www\.chinanews\.com\.cn\/rss\//.test(liveSrvCode) &&
  /'https:\/\/www\.gov\.cn\/'/.test(liveSrvCode) &&
  /www\.cea\.gov\.cn\/cea\/xwzx\/fzjzyw/.test(liveSrvCode) &&
  /www\.fmprc\.gov\.cn\/fyrbt_673021\//.test(liveSrvCode) &&
  /www\.mod\.gov\.cn\/gfbw\/qwfb\/index\.html/.test(liveSrvCode) && /www\.mod\.gov\.cn\/gfbw\/jsxd\/index\.html/.test(liveSrvCode) &&
  /www\.81\.cn\/yw_208727\/index\.html/.test(liveSrvCode));
chk('地缘/军事源入列并分配频道（外交 / 国防 / 军事）与分源保底配额（v1.2 增三源 + 源×频道保底）',
  /liveMfa\(\)/.test(liveSrvCode) && /liveMod\(\)/.test(liveSrvCode) && /live81\(\)/.test(liveSrvCode) &&
  /livePeople\(\)/.test(liveSrvCode) && /liveStats\(\)/.test(liveSrvCode) && /liveNdrc\(\)/.test(liveSrvCode) &&
  /\{ id: 'mfa', name: '外交部'/.test(liveSrvCode) && /\{ id: 'mod', name: '国防部网'/.test(liveSrvCode) && /\{ id: 'mil', name: '中国军网'/.test(liveSrvCode) &&
  /\{ id: 'people', name: '人民网国际'/.test(liveSrvCode) && /\{ id: 'stats', name: '国家统计局'/.test(liveSrvCode) && /\{ id: 'ndrc', name: '国家发展改革委'/.test(liveSrvCode) &&
  /ch: '外交'/.test(liveSrvCode) && /'国防', 15/.test(liveSrvCode) && /'军事', 12/.test(liveSrvCode) &&
  /LIVE_MIN_PER_SRC = 12/.test(liveSrvCode) && /LIVE_MIN_PER_CH = 8/.test(liveSrvCode) && /LIVE_MAX_PER_SRC = 96/.test(liveSrvCode) &&
  /const floors = \{\}/.test(liveSrvCode) && /const chFloors = \{\}/.test(liveSrvCode) && /'外交', '国防', '军事'/.test(liveSrvCode));
chk('实时源链接白名单校验 + 跨源去重 + 服务端缓存',
  /function liveCleanUrl/.test(liveSrvCode) && /\[.*'cctv\.com'.*\]/.test(liveSrvCode) &&
  /\['fmprc\.gov\.cn', 'mfa\.gov\.cn'\]/.test(liveSrvCode) && /\['mod\.gov\.cn'\]/.test(liveSrvCode) && /\['81\.cn'\]/.test(liveSrvCode) &&
  /seenT\.has\(tk\)/.test(liveSrvCode) && /const LIVE_TTL = /.test(liveSrvCode) && /liveCache/.test(srv));
chk('实时抓取只读：不写库内数据 / 不碰 collected.json',
  liveSrvCode.length > 500 && !/writeFileSync\([^)]*news/.test(liveSrvCode) && !/writeFileSync\([^)]*collected/.test(liveSrvCode) && !/news_inbox|news\.js|collected\.json/.test(liveSrvCode));
chk('顶栏重组：重大新闻 / 实时快讯 / 装备专题芯片取消，简报快讯在位且「我的收录」保持最末',
  (() => {
    const tb = (s.match(/<nav class="tb-chips">[\s\S]*?<\/nav>/) || [''])[0];
    const iTf = tb.indexOf('id="chipTF"'), iBn = tb.indexOf('id="chipBrief"'), iCo = tb.indexOf('id="chipCollect"');
    const labels = tb.replace(/<em[\s\S]*?<\/em>/g, '').replace(/<[^>]+>/g, '|');
    return iTf > 0 && iBn > iTf && iCo > iBn && !/id="chipLive"|id="chipTopic"/.test(tb) &&
      labels.indexOf('重大新闻') < 0 && labels.indexOf('实时快讯') < 0 && labels.indexOf('装备专题') < 0 &&
      labels.indexOf('简报快讯') > 0;
  })() && /id="chipBrief"[\s\S]{0,160}?id="briefN"/.test(s));
chk('实时快讯渲染已在合并视图内（livePanelsHTML / liveLoad / initLive / 页面加载即调用）',
  /function livePanelsHTML\(/.test(s) && /function liveLoad\(/.test(s) && /function initLive\(/.test(s) &&
  /initLive\(\);\s*\n\s*renderNews\(''\)/.test(s) && /WEB_API \+ '\/api\/live'/.test(s));
chk('实时自动刷新：每 3 分钟 + 切回页面/聚焦时重抓（仅在页面可见时）',
  /LIVE_INTERVAL = 180000/.test(s) && /setInterval\(function \(\) \{ if \(!document\.hidden\) liveLoad\(false\); \}, LIVE_INTERVAL\)/.test(s) &&
  /addEventListener\('visibilitychange',\s*function \(\) \{ if \(!document\.hidden\) liveLoad\(false\); \}\)/.test(s) &&
  /window\.addEventListener\('focus',\s*function \(\) \{ liveLoad\(false\); \}\)/.test(s));
const liveRenderBlock = (() => { const a = s.indexOf('function liveItemHTML('), b = s.indexOf('function paintLiveChip('); return a >= 0 && b > a ? s.slice(a, b) : ''; })();
chk('实时快讯只读隔离：不写入 A / K / ALL（不改库内条数与栏目统计）',
  liveRenderBlock.length > 500 && !/\bA\[/.test(liveRenderBlock) && !/\bK\[/.test(liveRenderBlock) && !/ALL(FULL)?\.push/.test(liveRenderBlock));
chk('实时快讯条目不伪造评级（无 lvl/risk 标签，按官方源原标题/时间/来源展示）',
  /class="lvch"/.test(liveRenderBlock) && /class="lvsrc'/.test(liveRenderBlock) && /class="lvtime"/.test(liveRenderBlock) &&
  !/lvCls\(|risk|RISK|tfTag/.test(liveRenderBlock));
chk('实时快讯条目可读全文并一键收进「我的收录」（collectLive → /api/collect）',
  /artCur\.live/.test(s) && /function collectLive\(/.test(s) && /function collectLive[\s\S]{0,1400}\/api\/collect/.test(s) &&
  /artCur\.live\)\s*\{ collectLive\(artCur\); paintArtSave\(\); return; \}/.test(s));
chk('视图大弹窗内输入只过滤本窗内容（不自动弹联网浮层），回车才联网检索',
  /if \(VDLG\.kind\) \{ if \(webLiveMode\) closeWebPanel\(\); return; \}/.test(s) &&
  /if \(VDLG\.kind\) \{[\s\S]{0,520}renderViewDlg\(inp\.value\);[\s\S]{0,40}return;/.test(s));
chk('实时快讯口径提示在位（未人工核编 / 不计入库内统计）',
  /未人工核编/.test(s) && /不计入库内条数与板块统计/.test(s) && /官方源直连/.test(s));

// 视图大弹窗（2026-12-21 新增）：科技财经 / 实时快讯 / 装备专题 点顶栏芯片弹出接近全屏的大窗，主区域保持原样
chk('视图大弹窗结构在位：#viewDlg / #vdGrid 两列网格 / 标题 / 搜索 / 关闭（z-index 115，低于详情弹窗 120）',
  /id="viewDlg"/.test(s) && /id="vdGrid"/.test(s) && /id="vdTitle"/.test(s) && /id="vdSearch"/.test(s) && /id="vdX"/.test(s) &&
  /\.vdlg\{[^}]*position:fixed[^}]*z-index:115/.test(s) && /\.vdlg-body \.vdgrid\{[^}]*flex:1/.test(s));
chk('视图大弹窗开关：科技财经 / 简报快讯 / 工业领域点芯片弹出（工业领域走 #vdInd）；再点同芯片 / × / 遮罩 / Esc 关闭',
  /function openViewDlg\(kind\)/.test(s) && /function closeViewDlg\(\)/.test(s) &&
  /if \(chip\.id === 'chipTF' \|\| chip\.id === 'chipBrief' \|\| chip\.id === 'chipIndustry'\) \{[\s\S]{0,520}?openViewDlg\(vk\)/.test(s) &&
  /if \(kind === 'ind'\) \{ wSt\(wcat\)\.q = \(q \|\| ''\)\.trim\(\); indDlgShell\(\); \}/.test(s) &&
  /e\.target\.closest\('#vdX'\) \|\| e\.target\.closest\('\.vdlg-mask'\)\) \{ closeViewDlg\(\); return; \}/.test(s) &&
  /if \(viewDlgOpen\(\)\) closeViewDlg\(\);/.test(s));
chk('视图大弹窗渲染目标：renderTF / renderBrief / renderTopic 写入 #vdGrid 与 #vdCnt，实时快讯并入简报快讯页签',
  /function viewDlgGrid\(kind\) \{ return document\.getElementById\(VDLG\.kind === kind \? 'vdGrid' : 'nwGrid'\); \}/.test(s) &&
  /var grid = viewDlgGrid\('tf'\);/.test(s) && /var grid = viewDlgGrid\('brief'\);/.test(s) && /var grid = viewDlgGrid\('topic'\);/.test(s) &&
  /function livePanelsHTML\(q\)/.test(s) && /BRIEF_TAB === 'live'/.test(s));
chk('视图大弹窗内过滤与实时刷新：vdSearch 同步顶栏搜索词只重绘弹窗；实时页签内 liveLoad 重绘走 renderBrief',
  /vdInp\.addEventListener\('input'/.test(s) && /function liveViewOn\(\) \{ return VDLG\.kind === 'brief' && BRIEF_TAB === 'live'; \}/.test(s) &&
  /if \(liveViewOn\(\)\) renderBrief\(/.test(s));

// 五板块统一紧凑工作台（2026-12-24）：国内 / 国际 / 地缘 / 军事 / 工业领域全部是「头 + 芯片 + 三列卡片」，共用 #vdInd 板块大弹窗
chk('五板块统一：W_CATS 五板块 + 各自筛选维度（国内风险档位 / 国际·地缘·军事地区方向 / 工业子类）+ 归一池 / 分组 / 描述 / 封面 / 卡片 / 芯片 / 统计函数齐备',
  /var W_CATS = \['domestic', 'policy', 'geo', 'military', 'industry'\];/.test(s) &&
  /var W_MODE = \{ domestic: 'risk', policy: 'region', geo: 'region', military: 'region', industry: 'sub' \};/.test(s) &&
  /var W_BADGE = \{ domestic: 'DOMESTIC', policy: 'WORLD', geo: 'GEO', military: 'MILITARY', industry: 'INDUSTRY' \};/.test(s) &&
  /function wAll\(cat, withArch\)/.test(s) && /function wPool\(cat, all, forceAll\)/.test(s) &&
  /function wGVal\(cat, x\)/.test(s) && /function wGroups\(cat, p\)/.test(s) &&
  /function wDesc\(cat, p\)/.test(s) && /function wCover\(cat, p\)/.test(s) &&
  /function wCardHTML\(cat, x, q, compact\)/.test(s) && /function wChipsHTML\(cat, p\)/.test(s) &&
  /function wStatsHTML\(cat, p\)/.test(s) &&
  /var IND_SUBS = \[[\s\S]{0,460}'技术装备'[\s\S]{0,460}'自动入包'/.test(s) &&
  /function indGuessSub\(a\)/.test(s) && /function indAll\(withArch\)/.test(s) && /a\.cat !== 'industry'\) continue/.test(s) &&
  /function indSort\(arr\)/.test(s) && /function indJudge\(x\)/.test(s));
chk('五板块统一：首页五栏都输出紧凑工作台栏（头 + 芯片 + 状态行 + 三列卡内滚），不再退回标题列表',
  /function wHomeBuild\(cat, gq\)/.test(s) && /function wPaintHome\(gq\)/.test(s) &&
  /class="ih-top"><button type="button" class="ih-ttbtn" data-w-open="' \+ cat \+ '"/.test(s) &&
  /class="ih-chips"/.test(s) && /class="ih-status"/.test(s) && /class="ih-grid"/.test(s) &&
  /class="auto-tg ih-auto"[^>]*><input type="checkbox" ' \+ \(cat === 'industry' \? 'data-ind-auto="home" ' : ''\) \+ 'data-w-auto="' \+ cat \+ '"/.test(s) &&
  /class="ih-all" data-w-open="' \+ cat \+ '"/.test(s) &&
  /\.ih-grid\{[^}]*overflow-y:auto/.test(s) && /\.ih-grid\{[^}]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/.test(s) &&
  /function renderNews\(q\)/.test(s) &&
  /document\.body\.classList\.add\('wpanels'\)/.test(s) &&
  /CATS\.forEach\(function \(c\) \{\s*if \(!W_MODE\[c\.k\]\) return;\s*var wb = wHomeBuild\(c\.k, q\);/.test(s) &&
  /html \+= '<div class="nwcol wide" data-cat="' \+ c\.k \+ '"/.test(s) &&
  !/function colHTML\(/.test(s));
chk('板块大弹窗 #vdInd 共用：头 / 吸顶芯片条（维度随板块切换）/ 展开全部 / 含自动入包 / 本板块搜索 / 三列卡 / 口径页脚',
  /<div class="vdind" id="vdInd" style="display:none"><\/div>/.test(s) &&
  /function indDlgShell\(\)/.test(s) && /id="indHdName"/.test(s) && /id="indHdEn"/.test(s) && /id="indHdDesc"/.test(s) &&
  /id="indStats"/.test(s) && /id="indBadge"/.test(s) && /id="indChips"[^>]*role="tablist"/.test(s) &&
  /id="indExpand"/.test(s) && /id="indAuto" data-ind-auto="dlg"/.test(s) && /id="indQ"[^>]*type="search"/.test(s) &&
  /id="indStatus"/.test(s) && /class="ind-grid" id="indGrid"/.test(s) && /id="indFoot"/.test(s) &&
  /function wDlgMeta\(cat\)/.test(s) && /wDimName\(cat\) \+ '芯片筛选/.test(s) &&
  /function indPaintDlg\(gq\)/.test(s) && /var cat = WDLG\.cat \|\| 'industry', st = wSt\(cat\);/.test(s) &&
  /indHdName'\); if \(hn\) hn\.textContent = CNAME\[cat\] \|\| cat;/.test(s) &&
  /indHdEn'\); if \(he\) he\.textContent = W_EN\[cat\] \|\| '';/.test(s) &&
  /原稿未标子类，按标签实验性归位/.test(s) &&
  /\.vdind\{[^}]*overflow-y:auto/.test(s) && /\.ind-bar\{[^}]*position:sticky;top:0/.test(s) &&
  /\.ind-grid\{display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/.test(s));
chk('五板块接线：顶栏「工业领域」芯片与首页栏入口（标题按钮 / 全部 N 条 / 展开全部）打开同一个 #vdInd；芯片筛选 / 展开收起 / 自动入包开关 / 本板块搜索 / 卡片进详情',
  /if \(chip\.id === 'chipTF' \|\| chip\.id === 'chipBrief' \|\| chip\.id === 'chipIndustry'\) \{[\s\S]{0,520}?openViewDlg\(vk\)/.test(s) &&
  /var vk = chip\.id === 'chipTF' \? 'tf' : \(chip\.id === 'chipBrief' \? 'brief' : 'ind'\);/.test(s) &&
  /var sameInd = VDLG\.kind === 'ind' && \(\(WDLG\.cat \|\| 'industry'\) === 'industry'\);/.test(s) &&
  /if \(vk === 'ind'\) WDLG\.cat = 'industry';/.test(s) &&
  /if \(VDLG\.kind === vk && \(vk !== 'ind' \|\| sameInd\)\) closeViewDlg\(\);/.test(s) &&
  /var wcat = kind === 'ind' \? \(WDLG\.cat \|\| 'industry'\) : '';/.test(s) &&
  /var meta2 = kind === 'ind' \? wDlgMeta\(wcat\) : meta;/.test(s) &&
  /var ck = kind === 'ind' \? wChipEl\(wcat\) : document\.getElementById\(meta\.chip\);/.test(s) &&
  /if \(kind === 'ind'\) \{ wSt\(wcat\)\.q = \(q \|\| ''\)\.trim\(\); indDlgShell\(\); \}/.test(s) &&
  /vgInit\.style\.display = kind === 'ind' \? 'none' : ''/.test(s) &&
  /vs\.style\.display = kind === 'ind' \? 'none' : ''/.test(s) &&
  /else if \(VDLG\.kind === 'ind'\) indPaintDlg\(q\);/.test(s) &&
  /IND_STATE\.showAll = false; IND_STATE\.q = '';/.test(s) &&
  /W_CATS\.forEach\(function \(k\) \{ if \(k !== 'industry'\) \{ W_STATE\[k\]\.showAll = false; W_STATE\[k\]\.q = ''; \} \}\);/.test(s) &&
  /var wOpen = e\.target\.closest\('\[data-w-open\]'\);/.test(s) &&
  /var wcat = wOpen\.getAttribute\('data-w-open'\), wos = wSt\(wcat\);/.test(s) &&
  /WDLG\.cat = wcat;[\s\S]{0,120}openViewDlg\('ind'\)/.test(s) &&
  /if \(e\.target\.closest\('#indExpand'\)\) \{[\s\S]{0,160}indRepaint\(\);/.test(s) &&
  /var indChip = e\.target\.closest\('\.ind-chip'\);/.test(s) &&
  /var wcChip = indChip\.getAttribute\('data-w-cat'\)/.test(s) &&
  /isb = indChip\.getAttribute\('data-g'\);/.test(s) &&
  /if \(isb === null\) isb = indChip\.getAttribute\('data-sub'\) \|\| '';/.test(s) &&
  /var indCard = e\.target\.closest\('\.ind-card'\);\s*if \(indCard && indCard\.getAttribute\('data-k'\)\) \{ openDetail\(indCard\.getAttribute\('data-k'\), indCard\.getAttribute\('data-cat'\)/.test(s) &&
  /waCat = e\.target\.getAttribute\('data-w-auto'\), iaMode = e\.target\.getAttribute\('data-ind-auto'\);/.test(s) &&
  /var autoCat = waCat \|\| \(iaMode === 'home' \? 'industry' : \(WDLG\.cat \|\| 'industry'\)\);/.test(s) &&
  /if \(e\.target && e\.target\.id === 'indQ'\) \{[\s\S]{0,420}indPaintDlg\(\);/.test(s));
chk('首页五板块网格：body.wpanels 下 #nwGrid 两列 × 自动行高可内滚；我的收录切换时退出 wpanels 恢复原列表视图；五栏入口统一走 data-w-open',
  /body\.wpanels #nwGrid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\);grid-template-rows:none;grid-auto-rows:224px;flex:1;min-height:0;overflow-y:auto/.test(s) &&
  /body\.wpanels #nwGrid \.nwcol\.wide\{grid-column:auto\}/.test(s) &&
  /document\.body\.classList\.remove\('wpanels'\)/.test(s) &&
  /class="ih-ttbtn" data-w-open="' \+ cat \+ '"/.test(s) &&
  /\.ih-ttbtn\{/.test(s) && /\.ih-ttbtn:hover \.ih-tt\{/.test(s) &&
  /\.ih-all\{[^}]*border-left:1px solid/.test(s) && /\.ih-all:hover\{/.test(s) &&
  !/data-ind-open/.test(s) && !/data-topic-open/.test(s) && !/eqhd/.test(s));

// 17 地图放大改造（2026-12-18 新增）：中栏地图占满、热点清单右移、点击放大弹层
const mapCss = (() => { const a = s.indexOf('<style'), b = s.indexOf('</style>', a); return a >= 0 && b > a ? s.slice(a, b) : ''; })();
chk('中栏地图放大：.upper 加高 + 三栏宽度重排（336 / 1fr / 460）',
  /\.upper\{[^}]*height:clamp\(300px,38vh,440px\)/.test(mapCss) && /\.upper\{[^}]*grid-template-columns:336px minmax\(0,1fr\) 460px/.test(mapCss));
chk('地图放大弹层：⤢ 放大按钮 + #mapBig 对话框 + open/close/init 与 Esc 关闭',
  s.indexOf('id="mapZoom"') > 0 && s.indexOf('id="mapBig"') > 0 && s.indexOf('id="mapBigBody"') > 0 && s.indexOf('id="mapBigX"') > 0 && s.indexOf('id="mapBigMask"') > 0 &&
  /function openMapBig\(\)/.test(s) && /function closeMapBig\(\)/.test(s) && /function initMapBig\(\)/.test(s) &&
  /z\.addEventListener\('click', function \(e\) \{ e\.stopPropagation\(\); openMapBig\(\); \}\)/.test(s) &&
  /if \(e\.key === 'Escape' && MAPBIG\.open\)/.test(s) && /initMapBig\(\);/.test(s));
chk('放大层为 DOM 搬运（同一份 SVG 移入/移回，不复制第二份地图）',
  /body\.appendChild\(svg\)/.test(s) && /MAPBIG\.back\.insertBefore\(MAPBIG\.svg, MAPBIG\.back\.firstChild\)/.test(s) &&
  (s.match(/<svg class="world"/g) || []).length === 1);
chk('热点清单从地图下方移至右侧（.mapside 188px，旧 .p.watch 区块已移除）',
  /\.mapside\{[^}]*width:188px/.test(mapCss) && s.indexOf('<div class="p watch"') < 0 && s.indexOf('<aside class="mapside"') > 0 &&
  /id="wlist"/.test(s) && /id="watchCnt"/.test(s) && /id="mapInfo"/.test(s));
chk('SVG 世界地图铺满中栏并放大（viewBox 990×590，热点字号 26/19）',
  /<svg class="world" viewBox="8 10 990 590"/.test(s) && /svg\.world \.tip\{[^}]*font-size:26px/.test(mapCss) && /svg\.world \.sub\{[^}]*font-size:19px/.test(mapCss) &&
  /\.mapmain\{[^}]*position:absolute/.test(mapCss) && /\.svgwrap\{[^}]*flex:1/.test(mapCss));
chk('小图只留地名、放大图展开国内热点状态说明',
  /svg\.world \.hot \.sub\{display:none\}/.test(mapCss) && /\.mapbig-body svg\.world \.hot\.cn \.sub\{display:block\}/.test(mapCss));
chk('窄屏（≤1500px）降级：清单变底部横条、地图占满中栏、隐藏 mono 编号',
  /@media \(max-width:1500px\)\{[\s\S]{0,900}\.mapside\{position:absolute;left:5px;right:5px;bottom:1px/.test(mapCss) &&
  /@media \(max-width:1500px\)\{[\s\S]{0,900}\.upper\{grid-template-columns:324px minmax\(0,1fr\) 392px/.test(mapCss));
chk('放大弹层口径说明在位（示意底图非测绘地图 / 脉冲含义）',
  /示意底图（非测绘地图）/.test(s) && /红＝高风险热点/.test(s));

// 18 地图数据联动与交互增强（2026-12-18 新增）
const hotBlock = (() => { const a = s.indexOf('var HOT_RULES = ['), b = s.indexOf('var HOTST = {}', a); return a >= 0 && b > a ? s.slice(a, b) : ''; })();
const hotIds = [...hotBlock.matchAll(/\{ id: '(\w+)',/g)].map(m => m[1]);
const svgHotIds = [...s.matchAll(/<g class="hot[^"]*" data-hot="(\w+)"/g)].map(m => m[1]);
chk('热点数据联动：14 条区域匹配规则与 SVG 14 个热点脉冲一一对应', hotIds.length === 14 && svgHotIds.length === 14 && hotIds.every(id => svgHotIds.indexOf(id) >= 0) && new Set(hotIds).size === 14, hotIds.length + '/' + svgHotIds.length);
chk('热点状态由库内条目计算（ALLFULL 匹配标题/标签，高→中→低取最高风险，0 匹配置灰停脉冲）',
  /function hotStat\(h\)/.test(s) && /ALLFULL\.forEach/.test(s) && /h\.not && h\.not\.test\(hay\)/.test(s) &&
  /g\.classList\.add\(st\.risk === 'none' \? 'zero' : st\.risk\)/.test(s) && /svg\.world \.hot\.zero \.pulse\{display:none\}/.test(mapCss));
chk('热点显示关联条数：侧栏清单 .wn + 境外热点放大层行尾 .hn + 顶部「活跃 N/14 · 联动 M 条」',
  /<em class="wn/.test(s) && /setAttribute\('class', 'hn'\)/.test(s) && /getComputedTextLength/.test(s) &&
  /活跃 ' \+ activeN \+ '\/' \+ HOT_RULES\.length \+ ' · 联动 '/.test(s) && /function openHot\(id\)/.test(s));
chk('热点可点击跳转：地图脉冲/侧栏清单 → 打开该方向最新条目；无匹配给提示不误开',
  /svg0\.addEventListener\('click', onSvgHotClick\)/.test(s) && /function onSvgHotClick\(e\)/.test(s) &&
  /var wh = e\.target\.closest\('\.w\[data-hot\]'\)/.test(s) && /openDetail\(st\.top, null\)/.test(s) && /暂无入库条目/.test(s));
chk('聚焦热点带：按钮 #mapFocus + 热点带 viewBox 392 74 616 304 + 切换回全图 + 隐藏带外热点',
  s.indexOf('id="mapFocus"') > 0 && /MAP_FULL_VB = '8 10 990 590', MAP_FOCUS_VB = '392 74 616 304'/.test(s) &&
  /function toggleMapFocus\(\)/.test(s) && /svg\.classList\.toggle\('map-focus', MAP_FOCUS\)/.test(s) &&
  /svg\.world\.map-focus \.hot\[data-hot="namwest"\],svg\.world\.map-focus \.hot\[data-hot="nameast"\],svg\.world\.map-focus \.hot\[data-hot="samerica"\]\{display:none\}/.test(mapCss));
chk('放大层滚轮缩放 + 拖拽平移：指针为中心缩放（1–5 倍）、拖拽平移边界钳制、双击/复位恢复 100%',
  /body\.addEventListener\('wheel', function \(e\) \{/.test(s) && /e\.deltaY < 0 \? 1\.2 : 1 \/ 1\.2/.test(s) &&
  /function mbZoomAt\(px, py, k\)/.test(s) && /Math\.min\(5, s0 \* k\)/.test(s) && /function mbClamp\(\)/.test(s) &&
  /pointerdown/.test(s) && /pointermove/.test(s) && /body\.addEventListener\('dblclick'/.test(s) && /function mbReset\(\)/.test(s));
chk('放大层缩放控件与状态：− / 百分比 / ＋ / 复位 按钮，拖拽中光标切换',
  /id="mapBigOut"/.test(s) && /id="mapBigZoom"/.test(s) && /id="mapBigIn"/.test(s) && /id="mapBigReset"/.test(s) &&
  /\.mapbig-body\.dragging\{cursor:grabbing\}/.test(mapCss) && /\.mapbig-tools\{/.test(mapCss));
chk('放大层图例与交互提示：高风险/关注/平稳/暂无入库 四色 + 滚轮/拖拽/双击/点击提示',
  /class="lgh"/.test(s) && /class="lgm"/.test(s) && /class="lgl"/.test(s) && /class="lgz"/.test(s) &&
  /滚轮缩放 · 拖拽平移 · 双击复位 · 点击热点打开关联条目/.test(s) && /灰＝该方向暂无入库条目/.test(s));

// 19 地图内容层（2026-12-18 追加）：地理注记 / 海运航线 / 关键通道 / 放大层经纬度读数
chk('地理注记层：3 大洋 + 6 大洲 + 经纬刻度（小图隐藏刻度，放大层显示）',
  /<g class="ann"/.test(s) &&
  ['太平洋', '大西洋', '印度洋'].every(n => new RegExp('<text class="ocean[^"]*"[^>]*>' + n + '</text>').test(s)) &&
  ['北美洲', '南美洲', '欧洲', '非洲', '亚洲', '大洋洲'].every(n => new RegExp('<text class="cont[^"]*"[^>]*>' + n + '</text>').test(s)) &&
  /<g class="deg">/.test(s) && /120°W/.test(s) && /120°E/.test(s) && /30°N/.test(s) && /30°S/.test(s) &&
  /svg\.world \.ann \.deg\{display:none\}/.test(mapCss) && /\.mapbig-body svg\.world \.ann \.deg\{display:block\}/.test(mapCss));
const lanePaths = (s.match(/<path class="lane[^"]*" d="([^"]+)"/g) || []).map(x => x.match(/d="([^"]+)"/)[1]);
chk('海运航线层：亚欧航线（经马六甲—苏伊士—直布罗陀）+ 跨太平洋两段（跨日界线拆分）+ 流动虚线动画',
  /<g class="lanes"/.test(s) && lanePaths.length === 3 &&
  /778\.3 338/.test(lanePaths[0]) && /590\.6 215\.1/.test(lanePaths[0]) && /482\.8 184\.8/.test(lanePaths[0]) &&
  /^M842\.2 210\.2/.test(lanePaths[1]) && /1000\.0 145\.8$/.test(lanePaths[1]) && /^M0\.0 145\.8/.test(lanePaths[2]) &&
  /<text class="lane-t"[^>]*>亚欧航线<\/text>/.test(s) && /<text class="lane-t"[^>]*>跨太平洋航线<\/text>/.test(s) &&
  /@keyframes laneDash\{to\{stroke-dashoffset:-26\}\}/.test(mapCss) && /stroke-dasharray:5 8/.test(mapCss) &&
  /\.mapbig-body svg\.world \.lanes \.lane-t,svg\.world\.map-focus \.lanes \.lane-t\{display:block\}/.test(mapCss));
chk('关键通道层：5 个菱形标记（马六甲/苏伊士/直布罗陀/巴拿马/好望角），名称仅放大层与聚焦视图显示',
  (s.match(/<g class="choke"/g) || []).length === 5 &&
  ['马六甲海峡', '苏伊士运河', '直布罗陀海峡', '巴拿马运河', '好望角'].every(n => s.indexOf('<title>' + n + '</title>') > 0 && s.indexOf('>' + n + '</text>') > 0) &&
  /svg\.world \.chokes \.choke text\{display:none/.test(mapCss) &&
  /\.mapbig-body svg\.world \.chokes \.choke text,svg\.world\.map-focus \.chokes \.choke text\{display:block\}/.test(mapCss) &&
  /svg\.world \.ann,svg\.world \.lanes,svg\.world \.chokes\{pointer-events:none\}/.test(mapCss));
chk('放大层示意经纬度读数：#mapBigCoord + mbCoordAt 反算 + pointermove 驱动 + 关闭复位',
  /id="mapBigCoord"/.test(s) && /function mbCoordAt\(cx, cy\)/.test(s) && /mbCoordAt\(e\.clientX, e\.clientY\)/.test(s) &&
  /getScreenCTM\(\)/.test(s) && /Math\.atan\(Math\.exp\(\(349\.5 - p\.y\) \/ 244\.6\)\)/.test(s) &&
  /lon >= 0 \? '东经 ' : '西经 '/.test(s) && /lat >= 0 \? '北纬 ' : '南纬 '/.test(s) &&
  /\.mapbig-hd \.mbcoord\{/.test(mapCss) && /if \(mc\) mc\.textContent = '经纬 — · —'/.test(s) && /经纬 — · —/.test(s));
chk('聚焦视图缘边注记不裁半截：左缘大西洋/欧洲/直布罗陀名称隐藏（放大层仍完整）',
  /svg\.world\.map-focus \.ann \.ocean\.atl,svg\.world\.map-focus \.ann \.cont\.eu,svg\.world\.map-focus \.chokes \.choke\[data-ch="gibraltar"\] text\{display:none\}/.test(mapCss));
chk('放大层说明同步海运航线/关键通道/经纬度口径',
  /主要海运航线（亚欧航线经马六甲—印度洋—红海—苏伊士—直布罗陀；跨太平洋航线经北太平洋）/.test(s) &&
  /关键通道与好望角/.test(s) && /示意经纬度/.test(s) && /热点与航线位置均为近似标注/.test(s));

/* ---------- 第 20 组：联网更新（更新按钮 → 本地服务 /api/news/refresh → 自动入包 → news.js） ---------- */
const autoMod = require(path.join(__dirname, 'auto_news.js'));
const srvSrc = fs.readFileSync(path.join(__dirname, 'websearch_server.js'), 'utf8');
const packSrc = fs.readFileSync(path.join(__dirname, 'make_news_pack.js'), 'utf8');
const updFn = (() => { const a = s.indexOf('function doUpdate()'); const b = s.indexOf('/* ---------- 交互绑定', a); return a >= 0 && b > a ? s.slice(a, b) : ''; })();
chk('更新按钮先联网：doUpdate 请求 /api/news/refresh?fresh=1，再载入 news.js（失败降级本地包）',
  /fetch\(WEB_API \+ '\/api\/news\/refresh\?fresh=1'/.test(updFn) && /function loadPack\(\)/.test(updFn) &&
  /s\.src = 'news\.js\?t=' \+ Date\.now\(\)/.test(updFn) && /已联网更新 · 自动入包/.test(updFn) &&
  /未连上联网服务，仅载入本地数据包/.test(updFn) && /LIVE\.ts = 0; liveLoad\(false\)/.test(updFn) &&
  /\.catch\(function \(\) \{[\s\S]{0,180}loadPack\(\);/.test(updFn) && /else \{ doUpdate\(\); \}/.test(s) &&
  /function loadPack\(\)[\s\S]*var r = refreshAll\(\);/.test(updFn));
chk('本地服务新增 /api/news/refresh：抓官方源 → 自动入包 → 重写 news.js，带并发保护与耗时日志',
  /u\.pathname === '\/api\/news\/refresh'/.test(srvSrc) && /let newsRefreshBusy = false/.test(srvSrc) &&
  /const autoNews = require\('\.\/auto_news\.js'\)/.test(srvSrc) && /const \{ execFileSync \} = require\('child_process'\)/.test(srvSrc) &&
  /const data = await fetchLive\(\)/.test(srvSrc) && /newsCache|liveCache = \{ ts: Date\.now\(\), data \};/.test(srvSrc) &&
  /autoNews\.appendFromLive\(data\.items, ROOT\)/.test(srvSrc) &&
  /execFileSync\(process\.execPath, \[path\.join\(ROOT, 'make_news_pack\.js'\)\]/.test(srvSrc) &&
  /联网更新新闻 → 实时快讯/.test(srvSrc) && /addedAuto: r\.added/.test(srvSrc));
chk('自动入包模块 auto_news.js：受控标签 / 枚举校验 / 软稿与军事文化稿过滤 / 日期兜底',
  typeof autoMod.toAutoRaw === 'function' && typeof autoMod.pickCandidates === 'function' && typeof autoMod.appendFromLive === 'function' &&
  (() => {
    const okItem = { ch: '要闻', src: '中国政府网', date: '2026-12-18', time: '2026-12-18 09:00', ts: Date.parse('2026-12-18T09:00:00+08:00'), summary: '国务院常务会议部署扩大内需与重大工程建设。', title: '国务院常务会议部署扩大内需与重大工程建设', url: 'https://www.gov.cn/test/a.htm' };
    const raw = autoMod.toAutoRaw(okItem, '');
    if (!raw) return false;
    if (autoMod.REGION_OK.indexOf(raw.region) < 0 || ['high', 'mid', 'low'].indexOf(raw.risk) < 0 || ['A', 'B', 'C'].indexOf(raw.lvl) < 0) return false;
    if (!/^\d{2}-\d{2}$/.test(raw.date) || raw.secs.length !== 3 || raw.meta.length !== 5) return false;
    if (raw.tags.length < 2 || raw.tags.length > 6 || raw.tags.some(t => !autoMod.VOCAB.has(t))) return false;
    if (!raw.src || !/^https?:\/\//.test(raw.src[0].u)) return false;
    if (/未作研判/.test('') || !/未作研判/.test(raw.secs[1][1])) return false;   // 自动条目必须声明未研判，不冒充深度研判
    const soft = autoMod.toAutoRaw({ ch: '国内', src: '央视新闻', date: '2026-12-18', time: '2026-12-18 10:00', ts: Date.now(), title: '某地游客爆棚 秦淮灯会亮灯迎新春', url: 'https://news.cctv.com/x' }, '');
    if (soft) return false;
    const cult = { ch: '军事', src: '中国军网', date: '2026-12-18', time: '2026-12-18 08:00', ts: Date.now(), title: '强军文化专刊·军史发现丨忆童桥战斗', url: 'https://www.81.cn/x' };
    const dev = { ch: '军事', src: '中国军网', date: '2026-12-18', time: '2026-12-18 08:00', ts: Date.now(), title: '第81集团军某旅一体推进新装备训练和骨干人才培育', url: 'https://www.81.cn/y' };
    const picked = autoMod.pickCandidates([cult, dev], { urls: new Set(), titles: new Set() }).map(c => c.it.title);
    if (picked.indexOf(cult.title) >= 0 || picked.indexOf(dev.title) < 0) return false;
    // 日期字段截断时按时间戳（东八区）兜底，避免生成 u12lv01 这类畸形 key
    const odd = autoMod.toAutoRaw({ ch: '要闻', src: '中国政府网', date: '2026-12', time: '2026-12', ts: Date.parse('2026-12-18T10:00:00+08:00'), title: '国家发展改革委下达中央预算内投资支持重大项目建设', url: 'https://www.gov.cn/test/b.htm' }, '');
    if (!odd || odd.date !== '12-18') return false;
    return true;
  })());
chk('make_news_pack.js 合并 news_auto.json（只增不改、审计计入 autoItems）',
  /news_auto\.json/.test(packSrc) && /autoRaw\[k\] = raw/.test(packSrc) && /autoItems: autoKeys\.length/.test(packSrc) &&
  /自动入包 ' \+ autoKeys\.length/.test(packSrc) && /if \(!nt \|\| seenTitle\[nt\] \|\| articles\[k\]\) return;/.test(packSrc));
chk('当前 news.js 自动入包状态干净：auto 键合规、无字段缺失/标签/地区/标题重复告警',
  (() => {
    if (!fs.existsSync(path.join(__dirname, 'news_auto.json'))) return false;
    const autoStore = JSON.parse(fs.readFileSync(path.join(__dirname, 'news_auto.json'), 'utf8'));
    const ak = Object.keys(autoStore.items || {});
    if (!ak.length || ak.some(k => !/^u\d{4}lv\d+$/.test(k))) return false;
    if (ak.some(k => autoStore.items[k].tags.some(t => !autoMod.VOCAB.has(t)))) return false;
    const sbx = { window: {} };
    require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, 'news.js'), 'utf8'), sbx);
    const U = sbx.window.NEWS_UPDATE;
    const autoInPack = Object.keys(U.articles).filter(k => /^u\d{4}lv\d+$/.test(k));
    return autoInPack.length === ak.length && U.audit.autoItems === ak.length && U.audit.fieldMissing.length === 0 &&
      U.audit.tagBad.length === 0 && U.audit.regionBad.length === 0 && U.audit.dupTitle.length === 0 &&
      U.audit.riskBad.length === 0 && U.audit.lvlBad.length === 0 &&
      U.articles[autoInPack[0]].auto === 1 && /自动入列/.test(U.articles[autoInPack[0]].snote) &&
      /未作研判/.test(JSON.stringify(U.articles[autoInPack[0]].secs));
  })());
chk('开机自启联网服务脚本在位（start_websearch_hidden.vbs / 启动联网检索服务.bat）',
  fs.existsSync(path.join(__dirname, 'start_websearch_hidden.vbs')) && fs.existsSync(path.join(__dirname, '启动联网检索服务.bat')));

/* ---------- 第 21 组：补齐零热点源 / 实时条目进研判层 / 每日简报（2026-12-18 三件事） ---------- */
const autoSrc = fs.readFileSync(path.join(__dirname, 'auto_news.js'), 'utf8');
chk('实时源扩至 10 个官方源：新增 军网战区 / 中国海警局 / 国务院台办（含 GBK 解码抓取）',
  /async function liveZq\(/.test(srvSrc) && /async function liveCcg\(/.test(srvSrc) && /async function liveGwytb\(/.test(srvSrc) &&
  /www\.81\.cn\/zq_208553\/index\.html/.test(srvSrc) && /www\.ccg\.gov\.cn\/wqzf\//.test(srvSrc) && /www\.ccg\.gov\.cn\/hjyw\//.test(srvSrc) &&
  /www\.gwytb\.gov\.cn\/xwdt\/newsb\//.test(srvSrc) && /www\.gwytb\.gov\.cn\/xwdt\/zwyw\//.test(srvSrc) &&
  /function liveFetchTextGbk\(/.test(srvSrc) && /new TextDecoder\('gbk'\)/.test(srvSrc) &&
  /\{ id: 'zq', name: '中国军网·战区', fn: liveZq \}/.test(srvSrc) && /\{ id: 'ccg', name: '中国海警局', fn: liveCcg \}/.test(srvSrc) && /\{ id: 'gwytb', name: '国务院台办', fn: liveGwytb \}/.test(srvSrc));
const liveSrcCount = (srvSrc.match(/fn: live\w+ \}/g) || []).length;
chk('LIVE_SOURCES 共 15 源（13 官方 + 2 GitHub 社区）；含 人民网国际 / 国家统计局 / 国家发展改革委；频道「台海 / 海警」并入 chOrder；白名单含 ccg / gwytb / people / stats / ndrc 域名',
  liveSrcCount === 15 && /\['ccg\.gov\.cn'\]/.test(srvSrc) && /\['gwytb\.gov\.cn'\]/.test(srvSrc) &&
  /\['people\.com\.cn'\]/.test(srvSrc) && /\['stats\.gov\.cn'\]/.test(srvSrc) && /\['ndrc\.gov\.cn'\]/.test(srvSrc) &&
  /const chOrder = \[[^\]]*'台海', '海警'/.test(srvSrc) && /ch: '海警'/.test(srvSrc) && /ch: '台海'/.test(srvSrc) &&
  /ch: '国际', src: '人民网国际'/.test(srvSrc) && /ch: '财经', src: '国家统计局'/.test(srvSrc) && /ch: '政策', src: '国家发展改革委'/.test(srvSrc), liveSrcCount + ' 源');
chk('自动入包接纳台海 / 海警频道并定级 A 源（CH_ELIGIBLE / CH_SCORE / SRC_LVL / FRESH_HOURS_CH）',
  /const CH_ELIGIBLE = \[[^\]]*'台海', '海警'/.test(autoSrc) && /CH_SCORE = \{[^}]*海警: 58, 台海: 56/.test(autoSrc) &&
  /'中国军网·战区': 'A'/.test(autoSrc) && /'中国海警局': 'A'/.test(autoSrc) && /'国务院台办': 'A'/.test(autoSrc) &&
  /const FRESH_HOURS_CH = \{ 海警: 24 \* 45, 台海: 24 \* 21, 军事: 120\s*\}/.test(autoSrc) && /FRESH_HOURS_CH\[it\.ch\] \|\| FRESH_HOURS/.test(autoSrc));
chk('零热点条目归类：涉台/海警按中国口径不归外国；方向 sub 落到 钓鱼岛 / 台海方向 / 中印边界 / 南海岛礁',
  (() => {
    const mk = (ch, src, title, h) => ({ ch: ch, src: src, date: '', time: '', ts: Date.now() - h * 3600 * 1000, summary: '中国海警依法开展维权执法行动维护国家领土主权和海洋权益。', title: title, url: 'https://www.ccg.gov.cn/test/' + Math.random() });
    const a = autoMod.toAutoRaw(mk('海警', '中国海警局', '中国海警舰艇编队在我钓鱼岛领海开展维权巡航', 30), '');
    const b = autoMod.toAutoRaw(mk('台海', '国务院台办', '国台办发言人就两岸关系发展发表谈话', 48), '');
    const c = autoMod.toAutoRaw(mk('军事', '中国军网·战区', '西部战区某边防团在雪域高原组织实战化训练', 200), '');
    const d = autoMod.toAutoRaw(mk('海警', '中国海警局', '福建海警位金门附近海域开展常态执法巡查', 30), '');
    if (!a || !b || !c || !d) return false;
    return a.region === '中国' && a.cat === 'geo' && a.sub === '钓鱼岛' && a.tags.indexOf('钓鱼岛') >= 0 && a.tags.indexOf('海警') >= 0 && a.lvl === 'A' && a.risk === 'mid'
      && b.region === '中国' && b.sub === '台海方向' && b.tags.indexOf('台海') >= 0
      && c.sub === '中印边界' && c.region === '中国'
      && d.sub === '台海方向' && d.region === '中国';
  })());
chk('低频官方栏目放宽时效窗：台海 21 天 / 海警 45 天 / 军事 120 天内可入包，超窗与普通频道仍被剔除',
  (() => {
    const mk = (ch, src, title, h) => ({ ch: ch, src: src, date: '', time: '', ts: Date.now() - h * 3600 * 1000, summary: '国务院台办新闻发布会介绍两岸交流合作情况。', title: title, url: 'https://www.gwytb.gov.cn/x/' + Math.random() });
    const a = mk('台海', '国务院台办', '国台办发言人就台湾问题答记者问', 24 * 10);
    const b = mk('要闻', '中国政府网', '国务院常务会议部署扩大内需', 24 * 10);
    const c = mk('台海', '国务院台办', '国台办发言人就两岸交流答记者问', 24 * 30);
    const picked = autoMod.pickCandidates([a, b, c], { urls: new Set(), titles: new Set() }).map(x => x.it.title);
    return picked.indexOf(a.title) >= 0 && picked.indexOf(b.title) < 0 && picked.indexOf(c.title) < 0 &&
      typeof autoMod.pickSub === 'function' && autoMod.FRESH_HOURS_CH && autoMod.FRESH_HOURS_CH['海警'] === 1080;
  })());
chk('实时条目进观察矩阵：官方发言/谈话类快讯自动入列（仅限指定官方源），审计计入 autoViewItems',
  /const AUTO_OBS_RE = \/发言\|谈话\|表态\|回应\|答记者问\|记者会\|声明\|驳斥\|敦促\|警告\|抗议\//.test(packSrc) &&
  /const AUTO_OBS_SRC = \/\^\(外交部\|国防部网\|中国海警局\|国务院台办\|中国军网·战区\|中国军网\)\$\/;/.test(packSrc) &&
  /autoViewItems: autoObsN/.test(packSrc) && /stance: '补充'/.test(packSrc) && /auto: 1/.test(packSrc) && /仅官方标题原话/.test(packSrc));
chk('标签词表补入 台海 / 钓鱼岛 / 中印边界（受控词表）',
  (() => { const v = JSON.parse(fs.readFileSync(path.join(__dirname, 'tag_vocab.json'), 'utf8')); const ts = v.tags || v; return ['台海', '钓鱼岛', '中印边界'].every(w => ts.indexOf(w) >= 0); })());
chk('热点规则补词：taiwan 含 台海/台独/国台办，sinoindia 含 中印/加勒万/西部战区/西藏军区',
  /id: 'taiwan'[\s\S]{0,300}?re: \/台海\|台湾\|台独\|两岸\|国台办\|金门\|台湾岛\//.test(hotBlock) &&
  /id: 'sinoindia'[\s\S]{0,300}?re: \/中印\|印度\|加勒万\|边境\|边防\|西部战区\|西藏军区\//.test(hotBlock));
chk('简报快讯入口与视图：chipBrief（科技财经后、我的收录前且位于最末之前）+ 四条主线 BRIEF_LINES + 弹窗页签',
  (() => { const iTf = s.indexOf('id="chipTF"'), iB = s.indexOf('id="chipBrief"'), iC = s.indexOf('id="chipCollect"'); return iTf > 0 && iB > iTf && iC > iB; })() &&
  /id="chipBrief"[\s\S]{0,180}?id="briefN"/.test(s) && /class="briefchip" id="chipBrief"[^>]*>简报快讯</.test(s) &&
  /var BRIEF_LINES = \[/.test(s) && ['tech', 'energy', 'trade', 'geo'].every(id => new RegExp("\\{ id: '" + id + "',").test(s)) &&
  ['科技竞争', '能源碳议程', '贸易供应链', '地缘安全'].every(n => s.indexOf("name: '" + n + "'") > 0) &&
  /VDLG\.kind === 'brief'\) renderBrief\(q\)/.test(s) && /function renderBrief\(q\)/.test(s) && /function briefLineOf\(a\)/.test(s) &&
  /data-bntab="daily"/.test(s) && /data-bntab="live"/.test(s));
chk('每日简报口径：每条主线取 3–5 条高/中风险条目（按日期倒序、高风险优先），geo/military 优先归入地缘安全',
  /function briefLineKeys\(L\)[\s\S]{0,260}?a\.risk === 'high' \|\| a\.risk === 'mid'/.test(s) && /list\.slice\(0, 5\)/.test(s) &&
  /if \(a\.cat === 'geo' \|\| a\.cat === 'military'\) return 'geo';/.test(s) &&
  /A\[y\]\.date \|\| ''\)\.localeCompare\(A\[x\]\.date \|\| ''\)/.test(s) && /BRIEF_RK\[A\[y\]\.risk\]/.test(s) &&
  /各取高\/中风险 3–5 条/.test(s));
chk('热点态势对比：每日快照写 localStorage（monitor.hot.snap.v1，保留 14 天），取早于今天的最近快照作基线',
  /var HOT_SNAP_KEY = 'monitor\.hot\.snap\.v1'/.test(s) && /function saveHotSnap\(hc\)/.test(s) && /while \(days\.length > 14\)/.test(s) &&
  /function prevHotSnap\(\)/.test(s) && /d < today/.test(s) && /function briefHotRows\(\)/.test(s) &&
  /首次生成 · 暂无昨日基线/.test(s) && /'新增 \+' \+ st\.n/.test(s) && /'归零 ' \+ pn/.test(s) &&
  /function renderWatch\(\)[\s\S]*?saveHotSnap\(hc\);/.test(s));
chk('简报快讯接线：chip 弹窗 / 页签切换 / 输入框过滤 / 点条目开详情 / 导出与复制按钮 / 右上导出按钮在简报页签走 downloadBrief',
  /if \(chip\.id === 'chipTF' \|\| chip\.id === 'chipBrief' \|\| chip\.id === 'chipIndustry'\) \{[\s\S]{0,520}?openViewDlg\(vk\)/.test(s) &&
  /var bnTab = e\.target\.closest\('\.bntab'\);[\s\S]{0,220}?BRIEF_TAB = bnTab\.getAttribute\('data-bntab'\) === 'live' \? 'live' : 'daily';/.test(s) &&
  /if \(VDLG\.kind\) \{[\s\S]{0,520}renderViewDlg\(inp\.value\);[\s\S]{0,40}return;/.test(s) &&
  /e\.target\.closest\('\.ni,\.w,\.ti,\.brief-i'\)/.test(s) &&
  /data-act="brief-export"/.test(s) && /data-act="brief-copy"/.test(s) && /act === 'brief-export'\) \{ downloadBrief\(\); return; \}/.test(s) && /act === 'brief-copy'\) \{ copyBrief\(\); return; \}/.test(s) &&
  /if \(e\.target\.closest\('#nwExport'\)\) \{ if \(VDLG\.kind === 'brief' && BRIEF_TAB === 'daily'\) downloadBrief\(\); else downloadReport\(''\); return; \}/.test(s) &&
  /function buildBriefMD\(\)/.test(s) && /function downloadBrief\(\)/.test(s) && /function copyBrief\(\)/.test(s));
chk('Markdown 简报结构：标题 / 数据版本 / 四条主线小节 / 热点对比表（14 热点）/ 口径提示 / 文件名 每日简报_日期.md',
  (() => {
    const a = s.indexOf('function buildBriefMD()'), b = s.indexOf('function downloadBrief()', a); const fn = s.slice(a, b);
    return a > 0 && b > a && fn.length > 1800 &&
      /'# 每日简报 · ' \+ d\.day/.test(fn) && /'## 一、四条主线要点'/.test(fn) && /'## 二、热点态势对比'/.test(fn) && /'## 三、口径与提示'/.test(fn) &&
      /\| 热点 \| 风险 \| 关联条数 \| 较上次 \|/.test(fn) && /自动入列/.test(fn) && /不新增事实、不改写标题/.test(fn) &&
      /'每日简报_' \+ briefDay\(\) \+ '\.md'/.test(s);
  })());
chk('页面内嵌脚本语法校验通过（vm.Script 全部内联 <script>）',
  (() => {
    const vm = require('vm'); const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g; let m, n = 0, bad = 0;
    while ((m = re.exec(s))) { n++; try { new vm.Script(m[1]); } catch (e) { bad++; } }
    return n >= 4 && n === (s.match(/<script(?![^>]*\bsrc=)[^>]*>/g) || []).length && bad === 0;
  })());
chk('news.js 当前状态：自动条目含 中国海警局 等低频源与至少 2 个重点方向（钓鱼岛/台海方向/中印边界），审计零告警，autoViewItems 与视图内自动条目一致',
  (() => {
    const sbx = { window: {} };
    require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, 'news.js'), 'utf8'), sbx);
    const U = sbx.window.NEWS_UPDATE;
    const arts = Object.keys(U.articles).filter(k => /^u\d{4}lv\d+$/.test(k));
    const orgs = arts.map(k => (U.articles[k].src && U.articles[k].src[0] && U.articles[k].src[0].org) || '');
    const hasNew = orgs.indexOf('中国海警局') >= 0 && ['国务院台办', '中国军网·战区', '国家统计局', '国家发展改革委', '人民网国际'].some(o => orgs.indexOf(o) >= 0);
    const subs = arts.map(k => U.articles[k].sub || '');
    const subHit = ['钓鱼岛', '台海方向', '中印边界'].filter(x => subs.indexOf(x) >= 0).length >= 2;
    let autoItems = 0;
    Object.keys(U.views || {}).forEach(k => (U.views[k].items || []).forEach(it => { if (it.auto) autoItems++; }));
    const au = U.audit || {};
    return hasNew && subHit && autoItems >= 1 && au.autoViewItems === autoItems &&
      (au.fieldMissing || []).length === 0 && (au.tagBad || []).length === 0 && (au.regionBad || []).length === 0 &&
      (au.riskBad || []).length === 0 && (au.lvlBad || []).length === 0 && (au.dupTitle || []).length === 0;
  })());

/* ---------- 第 22 组：详情弹层「关联条目」算法重写（2026-12-18 晚，科长：AI 突破稿下面挂出马杜罗受审） ---------- */
const relBlock = (() => { const a = s.indexOf('  var REL_GENERIC_TAGS'), b = s.indexOf('  // 板块大弹窗', a); return a > 0 && b > a ? s.slice(a, b) : ''; })();
chk('关联条目不再「同板块即相关」：泛标签不计分 + 标题最大公共实词片段 + 标签/词块稀缺度加权',
  relBlock.length > 2000 && !/同板块优先/.test(s) && !/score = \(catOf\(x\) === ck \? 4 : 0\)/.test(s) &&
  /var REL_GENERIC_TAGS = \{ '时政': 1, '政策法规': 1, '中国': 1/.test(relBlock) &&
  /function relRuns\(x, y\)/.test(relBlock) && /function relBoiler\(w\)/.test(relBlock) && /function related\(k\)/.test(relBlock) &&
  /hasLong \|\| hasTwo/.test(relBlock) && /同标签：/.test(relBlock) && /同题：/.test(relBlock) &&
  /rel-none\b/.test(s) && /暂无强关联条目/.test(s) && /o\.why/.test(s));
chk('关联条目实测（合成样本，不依赖易过期的新闻包）：AI 突破稿首条关联为同一事件稿，不出现马杜罗/芯片等无关条目；马杜罗稿只关联马杜罗稿',
  (() => {
    if (!relBlock || !relBlock.length) return false;
    const A2 = {
      k1: { title: '科学家在人工智能领域取得重大突破，新方法发表于《科学》', tags: ['人工智能', '科技'], cat: 'industry', sub: '技术装备', date: '2026-12-28', region: '全球' },
      k2: { title: '《科学》：人工智能新突破登顶年度十大科学突破榜首', tags: ['人工智能'], cat: 'industry', sub: '技术装备', date: '2026-12-28', region: '全球' },
      k3: { title: '马杜罗在纽约出庭受审，检方提出新指控', tags: ['时政', '拉美'], cat: 'policy', sub: '拉美', date: '2026-12-28', region: '拉美' },
      k4: { title: '马杜罗回应纽约庭审指控，称不会屈服', tags: ['时政', '拉美'], cat: 'policy', sub: '拉美', date: '2026-12-28', region: '拉美' },
      k5: { title: '特朗普宣布对进口芯片加征新一轮关税', tags: ['时政'], cat: 'policy', sub: '美国', date: '2026-12-28', region: '美国' },
      k6: { title: '美国众议院通过农业普查预算修正案', tags: ['时政'], cat: 'policy', sub: '美国', date: '2026-12-28', region: '美国' }
    };
    const ALL2 = Object.keys(A2);
    const ctx = { A: A2, ALL: ALL2, catOf: k => A2[k].cat };
    require('vm').runInNewContext(relBlock + '\nthis.__rel = related;', ctx);
    const rel = ctx.__rel;
    const r1 = rel('k1');
    if (!r1.length || r1[0].k !== 'k2') return false;
    if (r1.some(o => /马杜罗|特朗普|芯片|众议院|农业普查/.test(A2[o.k].title))) return false;
    if (!/人工智能|科学|突破/.test(r1.map(o => A2[o.k].title).join(' '))) return false;
    if (!/^(同题：|同标签：)/.test(r1[0].why || '')) return false;
    const r2 = rel('k3');
    if (!r2.some(o => o.k === 'k4')) return false;
    if (r2.some(o => !/马杜罗/.test(A2[o.k].title))) return false;
    return r1.length >= 1 && r1.length <= 5 && r2.length >= 1 && r2.length <= 5;
  })());

/* ---------- 第 23 组：GitHub 官方 API 作情报源（热榜 / 仓库动态 → 科技竞争主线） ---------- */
chk('GitHub 社区源：走 api.github.com（网页端本机不可达），Search API 热榜 + releases 动态，缓存与限额降级齐备',
  srvSrc.indexOf("GH_API = 'https://api.github.com'") >= 0 && /async function liveGhTrend\(\)/.test(srvSrc) && /async function liveGhReleases\(\)/.test(srvSrc) &&
  /topic: 'ai', min: 5000/.test(srvSrc) && /topic: 'semiconductor', min: 1000/.test(srvSrc) && /topic: 'energy', min: 1000/.test(srvSrc) &&
  /\+ ' pushed:>' \+ since/.test(srvSrc) &&
  /\/releases\?per_page=3/.test(srvSrc) && /GH_TREND_TTL = 30 \* 60 \* 1000/.test(srvSrc) && /GH_REL_TTL = 4 \* 60 \* 60 \* 1000/.test(srvSrc) &&
  /github_watch\.json/.test(srvSrc) && /function ghSaveSnap\(/.test(srvSrc) && /GH_NOISE_RE/.test(srvSrc) &&
  /\{ id: 'ghtrend', name: 'GitHub 社区热榜', fn: liveGhTrend \}/.test(srvSrc) && /\{ id: 'ghrel', name: 'GitHub 仓库动态', fn: liveGhReleases \}/.test(srvSrc));
chk('GitHub 条目如实标注：src 为社区源、ch=科技、retitle 带领域、链接仅 github.com、摘要声明非官方新闻事实',
  /src: 'GitHub 社区热榜'/.test(srvSrc) && /src: 'GitHub 仓库动态'/.test(srvSrc) &&
  /ch: '科技', src: 'GitHub 社区热榜'/.test(srvSrc) && /ch: '科技', src: 'GitHub 仓库动态'/.test(srvSrc) &&
  /GitHub 社区热榜｜' \+ cfg\.cat/.test(srvSrc) && /GitHub 仓库动态｜' \+ g\.repo\.cat/.test(srvSrc) &&
  /ghUrl\(x\.html_url, 'github\.com'\)/.test(srvSrc) && /ghUrl\(x\.html_url, 'github\.com'\)/.test(srvSrc) &&
  /非官方发布、非新闻事实/.test(srvSrc) && /开发者自发布，非官方新闻事实/.test(srvSrc));
chk('自动入包接纳 GitHub 社区源：定级 C、标签含 GitHub / 开源、时效窗单独放宽、snote 明示社区自发布',
  /'GitHub 社区热榜': 'C'/.test(autoSrc) && /'GitHub 仓库动态': 'C'/.test(autoSrc) &&
  /if \(isGh\) \{ push\('GitHub'\); push\('开源'\); \}/.test(autoSrc) &&
  /24 \* 30\) : \(FRESH_HOURS_CH\[it\.ch\] \|\| FRESH_HOURS\)/.test(autoSrc) &&
  /社区自发布内容，非官方新闻事实/.test(autoSrc) &&
  (() => { const t = JSON.parse(fs.readFileSync(path.join(__dirname, 'tag_vocab.json'), 'utf8')).tags; return ['GitHub', '芯片', 'GPU', 'LLM', '能源'].every(w => t.indexOf(w) >= 0); })());
chk('科技竞争主线：isGhSrc 让 GitHub 条目整线归入科技（tfClass）并优先进入简报科技线（briefLineOf）',
  /function isGhSrc\(a\)/.test(s) && /if \(isGhSrc\(a\)\) return 'tech';/.test(s) &&
  /GitHub\|开源仓库\|LLM\|GPU\|推理引擎\|社区热榜\|仓库动态/.test(s) &&
  /GitHub 官方 API 呈现的社区热榜 \/ 开发者 release（C 级信源/.test(s));
chk('GitHub 条目阅读层如实呈现 API 摘要而非伪造全文；自动入包对社区源加分优先入列',
  s.indexOf('function renderGhArticle(it)') >= 0 && s.indexOf("if (/^GitHub/.test(it.src || '')) { renderGhArticle(it); return; }") >= 0 &&
  s.indexOf('未抓网页正文') >= 0 && s.indexOf('社区自发布信号（C 级信源）') >= 0 &&
  autoSrc.indexOf("if (/^GitHub/.test(String(it.src || ''))) score += 18;") >= 0);
chk('实时快讯视图区分社区源：紫色来源名 + 「社区」标记；口径说明写明 C 级信源与非官方新闻事实',
  /\.lvitem \.m \.lvsrc\.gh\{color:#C9A6FF\}/.test(s) && /\.lvitem \.m \.ghTag\{/.test(s) &&
  /\.lvitem \.m \.lvsrc\.gh\{color:#C9A6FF\}/.test(s) && /\.lvitem \.m \.ghTag\{/.test(s) &&
  s.indexOf("/^GitHub/.test(it.src || '') ? ' gh' : ''") >= 0 && /<em class="ghTag">社区<\/em>/.test(s) &&
  /官方源 \+ 社区源 · 未人工核编/.test(s) && /C 级信源/.test(s) && /非官方新闻事实/.test(s));

/* ---------- 第 23 组：v1.1 跨源互证 / 相似标题去重 + GitHub Token 可选提额 ---------- */
chk('v1.1 跨源互证：标题 2-gram 相似度 + 数字签名 + 48h 时间窗，宁可不合并也不错合',
  typeof autoMod.titleSim === 'function' && typeof autoMod.sameEvent === 'function' && typeof autoMod.orgRoot === 'function' &&
  autoMod.titleSim('国务院印发新能源汽车发展规划', '国务院印发新能源汽车发展规划') === 1 &&
  autoMod.titleSim('2025年GDP增长5%', '2026年GDP增长5%') === 0 &&
  autoMod.sameEvent('国务院印发新能源汽车发展规划', '国务院印发新能源汽车发展规划', 1000, 1000) === true &&
  autoMod.sameEvent('国务院印发新能源汽车发展规划', '国务院印发智能制造发展规划', 1000, 1000) === false &&
  autoMod.sameEvent('国务院印发新能源汽车发展规划', '国务院印发新能源汽车发展规划', 1000, 1000 + 72 * 3600 * 1000) === false &&
  autoMod.orgRoot('央视网 · 时政新闻眼') === '央视网');
chk('v1.1 自动入包：跨源不同机构并入主条目 src 并标「多源印证」，同源 / 人工包同题直接去重',
  /const evIndex = \[\]/ .test(autoSrc) && /const hitEv = evIndex\.find\(e => sameEvent\(e\.title, c\.it\.title, e\.ts, c\.ts\)\)/.test(autoSrc) &&
  /target\.src\.push\(\{ l: SRC_LVL\[c\.it\.src\]/.test(autoSrc) && /target\.corrob = \(target\.corrob \|\| 1\) \+ 1/.test(autoSrc) &&
  /target\.corrobSrc =/.test(autoSrc) && /另经 ' \+ target\.corrob \+ ' 家来源互证/.test(autoSrc) &&
  /corroborated: corroborated, skipped: skipped/.test(autoSrc) &&
  /corroborated: \(r\.corroborated \|\| \[\]\)\.length, deduped: r\.skipped \|\| 0/.test(srvSrc) &&
  /多源互证 ' \+ \(r\.corroborated \|\| \[\]\)\.length/.test(srvSrc));
chk('v1.1 卡片呈现互证徽标：标题条目与详情信源一致（org 与链接配对）',
  /var orb = \(x\.corrob >= 2\)/.test(s) && /class="icorb"/.test(s) && /互证 ' \+ x\.corrob/.test(s) &&
  /\.icorb\{font-size:9\.2px/.test(s) && /document\.getElementById\('dlgSrc'\)\.innerHTML = \(a\.src \|\| \[\]\)\.map/.test(s));
chk('v1.1 互证 / 去重写实单测：跨源同题并入主条目 src+corrob，同源与超窗不新增',
  (() => {
    const os = require('os'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v11corrob_'));
    try {
      const now = Date.now(), date = new Date(now + 8 * 3600e3).toISOString().slice(0, 10), time = date + ' 09:00';
      const t = '国务院常务会议部署扩大内需与重大工程建设';
      const items = [
        { ch: '要闻', src: '中国政府网', date, time, ts: now - 3600e3, title: t, summary: '会议部署扩大内需与重大工程建设。', url: 'https://www.gov.cn/zhengce/test_a.htm' },
        { ch: '要闻', src: '央视新闻', date, time, ts: now - 1800e3, title: t + '，强调抓好落实', summary: '央视报道同一会议。', url: 'https://news.cctv.com/test_b.shtml' },
        { ch: '要闻', src: '中国政府网', date, time, ts: now - 900e3, title: t, summary: '同源重复。', url: 'https://www.gov.cn/zhengce/test_c.htm' }
      ];
      const r = autoMod.appendFromLive(items, dir, { now });
      if (r.added !== 1 || r.corroborated.length !== 1 || r.skipped < 1) return false;
      const x = autoMod.loadStore(dir).items[r.keys[0]];
      return x && x.corrob === 2 && x.src.length === 2 && x.corrobSrc.indexOf('央视新闻') >= 0 && /另经 2 家来源互证/.test(x.snote) && /未作研判/.test(x.secs[1][1]);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  })());
chk('v1.1 GitHub Token 可选提额：GITHUB_TOKEN/GH_TOKEN 仅内存 Bearer，不写文件，无令牌沿用匿名降级',
  /const GH_TOKEN = String\(process\.env\.GITHUB_TOKEN \|\| process\.env\.GH_TOKEN \|\| ''\)\.trim\(\);/.test(srvSrc) &&
  /if \(GH_TOKEN\) GH_HEADERS\.Authorization = 'Bearer ' \+ GH_TOKEN;/.test(srvSrc) &&
  /headers: GH_HEADERS/.test(srvSrc));

chk('详情弹窗逐级回退：来源层级 DLG_ORIGIN + 「← 返回上一级」按钮 + 面包屑 + 叠层样式',
  /var DLG_ORIGIN = null;/.test(s) &&
  /id="dlgCrumb"/.test(s) && /id="dlgBack"/.test(s) && /id="dlgBackName"/.test(s) && /id="dlgCrumbTxt"/.test(s) &&
  /var fromView = viewDlgOpen\(\) \? \(\(document\.getElementById\('vdTitle'\) \|\| \{\}\)\.textContent \|\| '板块'\) : '';/.test(s) &&
  /DLG_ORIGIN = fromView \? \{ mode: 'view', label: fromView \} : \(fromTrack \? \{ mode: 'track', id: fromTrack \} : null\);/.test(s) &&
  /box\.classList\.toggle\('dlg-stacked', !!fromView\);/.test(s) &&
  /function backFromDetail\(\)/.test(s) && /if \(e\.target\.closest\('#dlgBack'\)\) \{ e\.preventDefault\(\); backFromDetail\(\); return; \}/.test(s) &&
  /\.dlg\.dlg-stacked \.dlg-box\{/.test(s) && /\.dlg-back\{/.test(s));

/* ---------- 第 24 组：v1.2 新鲜度升级（旧稿归档 / 自动入包默认开启 / 打开即新 / 扩源与保底） ---------- */
chk('v1.2 前端时效门禁：自动 5 天 / 研判 7 天 / 低频 30 天 + 无时间戳按旧稿 + 超期归档不绕过',
  /var FRESH_AUTO_DAYS = 5, FRESH_MANU_DAYS = 7, KEEP_DAYS_SLOW_CH = \['海警', '台海', '外交', '国防'\]/.test(s) &&
  /function isArchivedItem\(a\)/.test(s) && /function itemAgeDays\(a\)/.test(s) && /if \(!isFinite\(d\)\) return true;/.test(s) &&
  /return d > keepDaysOfItem\(a\)/.test(s) && /function relDayTxt\(a\)/.test(s) &&
  /if \(!withArch && \(a\.arch \|\| isArchivedItem\(a\)\)\) continue;/.test(s) &&
  /archived: isArchivedItem\(a\)/.test(s));
chk('v1.2 默认口径：五板块「含自动入包」默认开启、「含旧稿」默认关闭；首页与弹窗都有含旧稿开关',
  /W_STATE\[k\] = \{ g: '', q: '', auto: true, old: false, showAll: false \}/.test(s) &&
  /var IND_STATE = \{ sub: '', q: '', auto: true, old: false, showAll: false \}/.test(s) &&
  /data-w-old="/.test(s) && /data-ind-old="home"/.test(s) && /id="indOld" data-ind-old="dlg"/.test(s) &&
  /class="auto-tg ih-old"/.test(s) && /含旧稿 <em>' \+ wArchN\(cat\)/.test(s));
chk('v1.2 卡片显示相对日与旧稿标注；顶栏显示近 5 日 / 今日新增 / 更新时间；今日快讯入口在位',
  /x\.rel \? ' · ' \+ x\.rel : ''/.test(s) && /class="iold"/.test(s) && /function packFreshStats\(\)/.test(s) &&
  /近5日 ' \+ fst\.recent \+ ' · 今日 \+' \+ fst\.today \+ '）/.test(s) &&
  /id="nwLiveGo"/.test(s) && /id="todayLiveN"/.test(s) && /function liveTodayN\(\)/.test(s) && /function paintTodayLive\(\)/.test(s));
chk('v1.2 打开即新：启动后查 /api/news/status，超过 30 分钟静默 /api/news/refresh 并载入新包，5 分钟巡检 + 聚焦重查',
  /FRESH_STALE_MIN = 30/.test(s) && /function freshCheck\(force\)/.test(s) && /WEB_API \+ '\/api\/news\/status'/.test(s) &&
  /WEB_API \+ '\/api\/news\/refresh\?fresh=1'/.test(s) && /setTimeout\(function \(\) \{ freshCheck\(true\); \}, 1800\)/.test(s) &&
  /setInterval\(function \(\) \{ if \(!document\.hidden\) freshCheck\(false\); \}, 5 \* 60000\)/.test(s) &&
  /addEventListener\('visibilitychange', function \(\) \{ if \(!document\.hidden\) freshCheck\(true\); \}\)/.test(s));
chk('v1.2 服务端自动库：5 天过期（低频 30 天）+ 板块保底 + 单源限流 + 进展追加 + 软稿黑名单',
  /const AUTO_KEEP_DAYS = 5/.test(autoSrc) && /const AUTO_KEEP_DAYS_SLOW = 30/.test(autoSrc) &&
  /const KEEP_DAYS_SLOW_CH = \['海警', '台海', '外交', '国防'\]/.test(autoSrc) && /const CAT_FLOOR = \{/.test(autoSrc) &&
  /const SRC_CAP_REFRESH = \{/.test(autoSrc) && /const PROGRESS_RE = /.test(autoSrc) &&
  /raw0\.updOf = hitEv\.key/.test(autoSrc) && /SOFT_EXTRA_RE/.test(autoSrc) && /expired\.push\(k\)/.test(autoSrc));
chk('v1.2 服务端更新统一入口：runNewsRefresh（手动/启动/定时共用）+ 30 分钟定时 + /api/news/status 来源健康表',
  /async function runNewsRefresh\(trigger\)/.test(srvSrc) && /AUTO_REFRESH_MIN/.test(srvSrc) && /function startAutoRefresh\(\)/.test(srvSrc) &&
  /u\.pathname === '\/api\/news\/status'/.test(srvSrc) && /lastRefresh/.test(srvSrc) && /newsStoreStats\(\)/.test(srvSrc) &&
  /const out = await runNewsRefresh\('manual'\)/.test(srvSrc));
chk('v1.2 实时抓取新增 人民网国际 / 国家统计局 / 国家发展改革委 三源 + 每源每频道保底',
  /async function livePeople\(/.test(srvSrc) && /async function liveStats\(/.test(srvSrc) && /async function liveNdrc\(/.test(srvSrc) &&
  /\{ id: 'people', name: '人民网国际', fn: livePeople \}/.test(srvSrc) && /\{ id: 'stats', name: '国家统计局', fn: liveStats \}/.test(srvSrc) &&
  /\{ id: 'ndrc', name: '国家发展改革委', fn: liveNdrc \}/.test(srvSrc) && /const chFloors = \{\}/.test(srvSrc));

console.log('全库条目 ' + Object.keys(A).length + ' | 科技 ' + tech + ' | 财经 ' + fin + ' | 传导链 ' + withChain.length + ' | 脉络 ' + FRAMES.list.length);
console.log('\n=== 通过 ' + ok.length + ' ===');
ok.forEach(x => console.log('  ✓ ' + x));
if (bad.length) {
  console.log('\n=== 失败 ' + bad.length + ' ===');
  bad.forEach(x => console.log('  ✗ ' + x));
  process.exit(1);
}
console.log('\n全部通过');
