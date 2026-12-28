/* 数据体检 · 只读脚本（定时任务 / 手动随时可跑）
   用法：node health_check.js
   做四件事：
     1) 深度层：读 news.js 更新包与 news_inbox.json / collected.json，汇总条数、分类、审计异常
     2) 实时层：问本机服务 /api/health 与 /api/live，核对 7 个官方源是否都有货、外交/国防/军事频道条数
     3) 静态校验：跑 verify_workbench.js（不跑浏览器 e2e），只要有一项失败即报异常
     4) 输出人话结论（正常 / 注意 / 异常）并写 health_report.json（仅保留最新一次）
   不修改任何数据文件。 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const vm = require('vm');
const { spawnSync } = require('child_process');

const ROOT = __dirname;
const HTML_FILE = path.join(ROOT, 'index.html');
const OUT_FILE = path.join(ROOT, 'health_report.json');
const API = 'http://127.0.0.1:8756';
const CAT_NAME = { domestic: '国内', policy: '政策', military: '军事', industry: '产业', news: '要闻', geo: '地缘', tech: '科技', finance: '财经' };
const CRITICAL_AUDIT = ['keyReuse', 'keyBadFormat', 'fieldMissing', 'riskBad', 'lvlBad', 'regionBad', 'tagBad', 'tagDropped', 'dupTitle', 'viewDropped'];

function nowCN() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  const p = n => String(n).padStart(2, '0');
  return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes());
}
function getJSON(url, timeout) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: timeout || 8000 }, res => {
      let s = '';
      res.setEncoding('utf8');
      res.on('data', d => { s += d; });
      res.on('end', () => { try { resolve(JSON.parse(s)); } catch (e) { reject(new Error('返回非 JSON')); } });
    });
    req.on('timeout', () => { req.destroy(new Error('请求超时')); });
    req.on('error', reject);
  });
}
function readNews() {
  try {
    const src = fs.readFileSync(path.join(ROOT, 'news.js'), 'utf8');
    const ctx = { window: {} };
    vm.runInNewContext(src, ctx, { timeout: 5000 });
    const u = ctx.window.NEWS_UPDATE || {};
    const a = u.audit || {};
    const total = Number(a.total || (u.articles ? Object.keys(u.articles).length : 0)) || 0;
    const catDist = a.catDist || {};
    const anomalies = {};
    CRITICAL_AUDIT.forEach(k => {
      const v = a[k];
      if (Array.isArray(v) ? v.length > 0 : (typeof v === 'number' && v > 0)) anomalies[k] = Array.isArray(v) ? v.length : v;
    });
    const geoMil = (catDist.geo || 0) + (catDist.military || 0);
    return {
      ok: true, version: u.version || '', source: String(u.source || '').slice(0, 90),
      total, catDist, geoMil, anomalies, anomalyCount: Object.keys(anomalies).length,
      dupSource: Array.isArray(a.dupSource) ? a.dupSource.length : 0,
      missingSourceUrl: Array.isArray(a.missingSourceUrl) ? a.missingSourceUrl.length : 0
    };
  } catch (e) {
    return { ok: false, err: e.message || String(e) };
  }
}
function readCounts() {
  const out = { inbox: null, collected: null, vocab: null, htmlKB: null, htmlMtime: '' };
  try { out.inbox = Object.keys(JSON.parse(fs.readFileSync(path.join(ROOT, 'news_inbox.json'), 'utf8')).articles || {}).length; } catch (e) {}
  try { const c = JSON.parse(fs.readFileSync(path.join(ROOT, 'collected.json'), 'utf8')); out.collected = Array.isArray(c.items) ? c.items.length : (c.count || 0); } catch (e) {}
  try { const v = JSON.parse(fs.readFileSync(path.join(ROOT, 'tag_vocab.json'), 'utf8')); out.vocab = Array.isArray(v.terms) ? v.terms.length : null; } catch (e) {}
  try {
    const st = fs.statSync(HTML_FILE);
    out.htmlKB = Math.round(st.size / 1024);
    const d = new Date(st.mtime.getTime() + 8 * 3600 * 1000);
    const p = n => String(n).padStart(2, '0');
    out.htmlMtime = p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes());
  } catch (e) {}
  return out;
}
function runVerify() {
  try {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'verify_workbench.js')], { encoding: 'utf8', timeout: 20000 });
    const stdout = String(r.stdout || '');
    const pass = (stdout.match(/=== 通过 (\d+) ===/) || [])[1];
    const fail = (stdout.match(/=== 失败 (\d+) ===/) || [])[1];
    const fails = [];
    const re = /✗ ([^\r\n]+)/g; let m;
    while ((m = re.exec(stdout))) fails.push(m[1].trim());
    return { ok: r.status === 0, pass: pass ? Number(pass) : 0, fail: fail ? Number(fail) : (r.status === 0 ? 0 : -1), fails: fails.slice(0, 6), err: r.error ? String(r.error.message || r.error) : '' };
  } catch (e) {
    return { ok: false, pass: 0, fail: -1, fails: [], err: e.message || String(e) };
  }
}
function hostOk(h) {
  return /(^|\.)(cctv\.com|cctv\.cn|chinanews\.com\.cn|gov\.cn|cea\.gov\.cn|fmprc\.gov\.cn|mfa\.gov\.cn|mod\.gov\.cn|81\.cn|people\.com\.cn|github\.com)$/.test(h);
}

(async () => {
  const at = nowCN();
  const issues = [], alerts = [];
  const news = readNews();
  const counts = readCounts();

  // 1) 深度层
  if (!news.ok) alerts.push('news.js 读取失败：' + news.err);
  else if (news.anomalyCount > 0) alerts.push('news.js 审计异常：' + Object.keys(news.anomalies).map(k => k + '=' + news.anomalies[k]).join(' / '));
  if (news.dupSource > 2) issues.push('news.js 共用链接汇总页 ' + news.dupSource + ' 组（上限 2，需人工核）');

  // 2) 静态校验
  const ver = runVerify();
  if (!ver.ok) alerts.push('静态校验未通过：失败 ' + ver.fail + ' 项' + (ver.fails.length ? '（' + ver.fails.slice(0, 2).join('；') + '）' : (ver.err ? '（' + ver.err + '）' : '')));

  // 3) 实时层
  let live = { ok: false, err: '' }, health = null;
  try { health = await getJSON(API + '/api/health', 2500); } catch (e) { live.err = '本地服务未连上（127.0.0.1:8756）：' + (e.message || e); }
  if (health && health.ok) {
    try { live = await getJSON(API + '/api/live', 30000); } catch (e) { live = { ok: false, err: '实时接口请求失败：' + (e.code || e.message || e) }; }
  }
  let liveView = null;
  if (live && live.ok) {
    const items = live.items || [];
    const channels = live.channels || [];
    const srcs = live.sources || [];
    const chMap = {};
    channels.forEach(c => { chMap[c.name] = c.n; });
    const geoMilLive = (chMap['外交'] || 0) + (chMap['国防'] || 0) + (chMap['军事'] || 0);
    const badHosts = new Set();
    items.forEach(it => { try { const h = new URL(it.url).hostname.toLowerCase(); if (!hostOk(h)) badHosts.add(h); } catch (e) { badHosts.add('badurl'); } });
    const failedSrc = srcs.filter(s => !s.ok);
    const emptySrc = srcs.filter(s => s.ok && !s.n);
    if (!items.length) alerts.push('实时快讯 0 条');
    if (failedSrc.length) issues.push('实时源失败：' + failedSrc.map(s => s.name + '（' + (s.err || '抓取失败') + '）').join('、'));
    if (emptySrc.length) issues.push('实时源无条目：' + emptySrc.map(s => s.name).join('、'));
    if (geoMilLive < 6) issues.push('实时地缘/军事（外交+国防+军事）仅 ' + geoMilLive + ' 条，偏少');
    if (badHosts.size) alerts.push('实时条目出现非白名单域名：' + Array.from(badHosts).slice(0, 4).join(','));
    liveView = {
      count: items.length, raw: live.rawTotal || 0, dup: live.dupSkipped || 0, fetchedAt: live.fetchedAt || '', cached: !!live.cached,
      sources: srcs.map(s => ({ name: s.name, ok: !!s.ok, n: s.n || 0, err: s.err || '' })),
      channels: chMap, geoMil: geoMilLive, badHosts: Array.from(badHosts)
    };
  } else if (health && health.ok) {
    alerts.push('实时快讯不可用：' + (live.err || '接口返回异常'));
  } else if (live.err) {
    alerts.push(live.err);
  }
  if (news.ok && news.geoMil < 8) issues.push('深度层地缘/军事仅 ' + news.geoMil + ' 条（补稿方向：外交部记者会 / 国防部发布 / 中国军网）');

  // 4) 输出
  const level = alerts.length ? '异常' : (issues.length ? '注意' : '正常');
  const lines = [];
  lines.push('【数据体检】' + at + ' · 结论：' + level);
  if (news.ok) {
    const catTxt = Object.keys(news.catDist).map(k => (CAT_NAME[k] || k) + ' ' + news.catDist[k]).join(' / ');
    lines.push('· 深度层：更新包 ' + news.version + ' · ' + news.total + ' 条（' + catTxt + '）· 审计异常 ' + news.anomalyCount + ' 项');
  } else {
    lines.push('· 深度层：读取失败（' + news.err + '）');
  }
  if (liveView) {
    lines.push('· 实时层：' + liveView.sources.filter(s => s.ok && s.n > 0).length + '/' + liveView.sources.length + ' 源有货 · ' + liveView.count + ' 条 · 外交 ' + (liveView.channels['外交'] || 0) + ' / 国防 ' + (liveView.channels['国防'] || 0) + ' / 军事 ' + (liveView.channels['军事'] || 0) + ' · 抓取于 ' + (liveView.fetchedAt || '—'));
  } else {
    lines.push('· 实时层：不可用（' + (live.err || '未知') + '）');
  }
  lines.push('· 静态校验：通过 ' + ver.pass + ' 项 / 失败 ' + (ver.fail < 0 ? '?' : ver.fail) + ' 项');
  lines.push('· 其他：收件箱 ' + (counts.inbox == null ? '?' : counts.inbox) + ' 条 · 我的收录 ' + (counts.collected == null ? '?' : counts.collected) + ' 条 · 页面 ' + (counts.htmlKB == null ? '?' : counts.htmlKB) + ' KB（改于 ' + (counts.htmlMtime || '?') + '）');
  if (alerts.length) lines.push('· 异常：' + alerts.join('；'));
  if (issues.length) lines.push('· 注意：' + issues.join('；'));
  if (!alerts.length && !issues.length) lines.push('· 提醒：无，全部正常');

  const report = {
    at, level, alerts, issues,
    depth: news,
    live: liveView || { ok: false, err: live.err || '' },
    verify: ver,
    files: counts,
    summary: lines
  };
  try { fs.writeFileSync(OUT_FILE, JSON.stringify(report, null, 1), 'utf8'); } catch (e) { /* 报告写盘失败不影响输出 */ }
  console.log(lines.join('\n'));
})();
