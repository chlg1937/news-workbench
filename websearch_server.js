#!/usr/bin/env node
/**
 * 全球新闻情报工作台1.0 · 联网检索本地服务
 *
 * 用法：
 *   node websearch_server.js            # 启动服务，默认 127.0.0.1:8756
 *   node websearch_server.js 9000       # 指定端口
 *   PORT=9000 node websearch_server.js  # 同效
 *
 * 启动后：
 *   1) 工作台页面里点「联网检索」或搜索框回车 → 页面会请求 http://127.0.0.1:8756/api/search?q=关键词
 *   2) 也可以直接在浏览器打开 http://127.0.0.1:8756/ 使用工作台（同源，联网检索无需任何跨域处理）
 *
 * 接口：
 *   GET /api/search?q=关键词[&pages=2]  → { ok, q, engine, fetchedAt, cached, items:[{title,url,src,time,snip}] }
 *   GET /api/article?url=原文链接       → { ok, title, site, time, paragraphs:[...], chars, truncated }（抓原文正文供弹窗阅读）
 *   GET /api/collected                  → { ok, count, updatedAt, items }（我的收录）
 *   GET /api/news/refresh               → 抓 13 个官方源 + 2 个 GitHub 社区源 → 时政/国际/军事/台海/海警/产业/科技自动入包 → 重写 news.js（页面「更新」按钮调用；服务每 30 分钟也会自动跑一轮）
 *   GET /api/news/status                → 最近一次更新状态 / 来源健康表 / 自动库新旧日期
 *   POST /api/collect · /api/uncollect  → 收录 / 移除（落盘 collected.json）
 *   GET /api/health                     → { ok:true, ts }
 *   GET / 或 /<文件名>                   → 托管本目录静态文件（工作台 HTML / news.js 等）
 *
 * 说明：只做公开资讯检索抓取，不写入、不改动工作台数据；抓不到时返回 ok:false，页面自动降级为外链检索。
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const autoNews = require('./auto_news.js');

const PORT = Number(process.argv[2] || process.env.PORT || 8756);
const HOST = '127.0.0.1';
const ROOT = __dirname;
const HOME_FILE = 'index.html';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
const CACHE_TTL = 4 * 60 * 1000;   // 同一关键词 4 分钟内复用，避免反复打源站
const FETCH_TIMEOUT = 12000;
const cache = new Map();

/* ---------- 我的收录：页面一键收录后的持久层（collected.json） ---------- */
const COLL_FILE = path.join(ROOT, 'collected.json');
const COLL_MAX = 500;
let collected = [];
let collectedAt = '';
function loadCollected() {
  try {
    const j = JSON.parse(fs.readFileSync(COLL_FILE, 'utf8'));
    if (j && Array.isArray(j.items)) { collected = j.items.filter(x => x && x.id && x.url); collectedAt = j.updatedAt || ''; }
  } catch (e) { /* 文件不存在或损坏：从空开始 */ }
}
function saveCollected() {
  collectedAt = nowStr();
  fs.writeFileSync(COLL_FILE, JSON.stringify({ updatedAt: collectedAt, count: collected.length, items: collected }, null, 1), 'utf8');
}
function cleanStr(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
function normRecord(r) {
  if (!r || typeof r !== 'object') return null;
  const url = cleanStr(r.url, 600);
  if (!/^https?:\/\//i.test(url)) return null;
  const title = cleanStr(r.title, 200);
  if (!title) return null;
  return {
    id: /^c[a-z0-9_]{3,31}$/i.test(String(r.id || '')) ? String(r.id) : ('c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)),
    url, title,
    src: cleanStr(r.src, 60), time: cleanStr(r.time, 60), snip: cleanStr(r.snip, 500),
    q: cleanStr(r.q, 80), cat: cleanStr(r.cat, 20) || 'news',
    addedAt: cleanStr(r.addedAt, 32) || nowStr()
  };
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on('data', c => {
      n += c.length;
      if (n > 65536) { reject(new Error('请求体过大')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function nowStr() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  const p = n => String(n).padStart(2, '0');
  return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes());
}

function decodeEnt(x) {
  return String(x || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/* 解析 360 资讯搜索结果页：每个结果是一个 <li class="... res-list ..." data-from="news"> 块 */
function parse360(html) {
  const out = [];
  const starts = [];
  const re = /<li[^>]*class="[^"]*\bres-list\b[^"]*"[^>]*>/g;
  let m;
  while ((m = re.exec(html))) starts.push(m.index);
  for (let i = 0; i < starts.length; i++) {
    const end = i + 1 < starts.length ? starts[i + 1] : Math.min(html.length, starts[i] + 9000);
    const blk = html.slice(starts[i], end);
    const openTag = blk.slice(0, blk.indexOf('>') + 1);
    if (!/data-from="news"/.test(openTag)) continue;   // 视频 / 图片 / 广告不要
    const url = decodeEnt((blk.match(/data-url="([^"]+)"/) || [])[1] || '');
    if (!/^https?:\/\//.test(url)) continue;
    const tm = blk.match(/<a[^>]*\btitle="([^"]*)"/);
    const title = decodeEnt(tm ? tm[1] : ((blk.match(/<h3[^>]*>([\s\S]*?)<\/h3>/) || [])[1] || ''));
    if (!title) continue;
    const snip = decodeEnt((blk.match(/<p[^>]*class="[^"]*\bsummary\b[^"]*"[^>]*>([\s\S]*?)<\/p>/) || [])[1] || '');
    const src = decodeEnt((blk.match(/<cite[^>]*class="[^"]*\bsitename\b[^"]*"[^>]*>([\s\S]*?)<\/cite>/) || [])[1] || '');
    const time = decodeEnt((blk.match(/<span[^>]*class="[^"]*\btime\b[^"]*"[^>]*>([\s\S]*?)<\/span>/) || [])[1] || '');
    out.push({ title, url, src, time, snip });
  }
  return out;
}

async function fetchText(url) {
  const r = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml', 'Accept-Language': 'zh-CN,zh;q=0.9' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT)
  });
  if (!r.ok) throw new Error('上游返回 HTTP ' + r.status);
  return await r.text();
}

async function search360(q, pages) {
  const enc = encodeURIComponent(q);
  const urls = [];
  for (let p = 1; p <= pages; p++) {
    urls.push('https://news.so.com/ns?q=' + enc + '&src=news' + (p > 1 ? '&pn=' + p : ''));
  }
  const results = await Promise.allSettled(urls.map(fetchText));
  const items = [];
  const seenU = new Set(), seenT = new Set();
  let err = '';
  results.forEach((r, idx) => {
    if (r.status === 'rejected') {
      if (!err) err = r.reason && r.reason.message || '抓取失败';
      return;
    }
    parse360(r.value).forEach(it => {
      const u = it.url.replace(/#.*$/, '');
      const tk = it.title.replace(/\s+/g, '');
      if (seenU.has(u) || seenT.has(tk)) return;
      seenU.add(u); seenT.add(tk);
      items.push(it);
    });
  });
  if (!items.length && err) throw new Error(err);
  return items;
}

async function search(q, pages) {
  const key = q + '|' + pages;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.ts < CACHE_TTL) return { items: hit.items, cached: true };
  const items = await search360(q, pages);
  cache.set(key, { ts: Date.now(), items });
  if (cache.size > 80) { const first = cache.keys().next().value; cache.delete(first); }
  return { items, cached: false };
}

/* ---------- 全文抓取：/api/article?url=原文链接 → 清洗后的正文段落 ---------- */
const ART_TTL = 30 * 60 * 1000;
const ART_MAX_PARAS = 160;
const ART_MAX_CHARS = 18000;
const artCache = new Map();
const ART_NOISE = /^(责任编辑|责编|编辑[:：]|来源[:：]|原标题[:：]|版权声明|免责声明|相关阅读|相关新闻|延伸阅读|相关链接|分享到|分享[:：]|扫码|扫描二维码|关注我们|更多精彩|点击进入|上一篇|下一篇|【打印】|【关闭】|字体[:：]|字号[:：]|打印本页|关闭窗口|手机看|举报|版权所有|Copyright|©|返回首页|返回顶部|登录|注册|评论|标签[:：]|关键词[:：])/i;

function normEnc(c) {
  c = String(c || '').toLowerCase().replace(/^["']|["']$/g, '');
  if (/^(gb2312|gbk|gb_2312|gb_2312-80|x-gbk)$/.test(c)) return 'gb18030';
  if (c === 'utf8') return 'utf-8';
  return c;
}
function tryDecode(buf, enc) {
  try {
    const s = new TextDecoder(enc, { fatal: false }).decode(buf);
    return { s, bad: (s.match(/\uFFFD/g) || []).length };
  } catch (e) { return null; }
}
function decodePage(buf, contentType) {
  const head = Buffer.from(buf.slice(0, 8192)).toString('latin1');
  const hm = /charset\s*=\s*["']?\s*([\w-]+)/i.exec(contentType || '');
  const mm = /<meta[^>]+charset\s*=\s*["']?\s*([\w-]+)/i.exec(head);
  const headerEnc = normEnc(hm ? hm[1] : '');
  const metaEnc = normEnc(mm ? mm[1] : '');
  const list = [];
  if (headerEnc && !/^(iso-8859-1|latin1|windows-1252)$/.test(headerEnc)) list.push(headerEnc);
  if (metaEnc && list.indexOf(metaEnc) < 0) list.push(metaEnc);
  if (list.indexOf('utf-8') < 0) list.push('utf-8');
  let best = null;
  for (const enc of list) {
    const r = tryDecode(buf, enc);
    if (!r) continue;
    if (!best || r.bad < best.bad) best = r;
    if (r.bad < 3) break;
  }
  return best ? best.s : buf.toString('utf8');
}

function artEnt(s) {
  return String(s || '')
    .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&mdash;/g, '—').replace(/&hellip;/g, '…')
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch (e) { return ''; } })
    .replace(/&#(\d+);/g, (m, n) => { try { return String.fromCodePoint(Number(n)); } catch (e) { return ''; } })
    .replace(/&amp;/g, '&');
}
function htmlToLines(frag) {
  const s = frag
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:p|div|section|article|li|ul|ol|h[1-6]|tr|td|table|blockquote|pre)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return artEnt(s).split(/\n+/).map(x => x.replace(/[ \t\u00a0\u3000]+/g, ' ').trim()).filter(Boolean);
}
function cjkCount(s) { const m = s.match(/[\u4e00-\u9fa5]/g); return m ? m.length : 0; }
function isArtNoise(s) {
  if (ART_NOISE.test(s)) return true;
  if (/^【专题】/.test(s)) return true;
  if (/ICP备|ICP证|公网安备|增值电信业务|互联网新闻信息服务许可证|信息网络传播视听节目许可证/.test(s)) return true;
  if (/关于我们|联系我们|广告服务|商务合作|违法和不良信息|举报电话|举报邮箱|监督热线|新闻职业道德|网站地图|友情链接|人才招聘|人力资源|版权所有|未经授权|禁止转载|免责声明|免责条款/.test(s)) return true;
  if ((s.match(/[|｜]/g) || []).length >= 2) return true;
  if (/^用户[0-9A-Za-z_]{3,}/.test(s)) return true;
  if (/^(?:来源|作者|编辑|责编|责任编辑|发布时间|更新时间|浏览|阅读|点击|分享|标签|关键词|原标题|字号|打印|关闭|扫一扫)[:：\s]/.test(s)) return true;
  if (/^\s*[（(]?(?:完|全文完|编辑|责编)[)）]?\s*$/.test(s)) return true;
  if (/(?:电话|热线|传真|邮箱|邮编|地址)\s*[:：]/.test(s) && /\d{3,}/.test(s)) return true;
  if (/法律顾问|律师事务所|作品声明|特别声明|自媒体平台|仅提供信息存储服务|未经著作权人|禁止一切形式|建立镜像|下载.{0,14}(?:APP|App|客户端)|来源：?网络/.test(s)) return true;
  if (/^(?:编审|统筹|监制|策划|值班编辑|校对|美术编辑|视觉编辑)[:：]/.test(s)) return true;
  if (/^当前浏览器不支持播放|请安装或更新.*(?:Flash|浏览器)/.test(s)) return true;
  if (/^【[^】]{2,16}】$/.test(s)) return true;                 // 独立成行的栏目标签 / 专题标签
  if (/^【甘快看】/.test(s)) return true;                       // 地方站栏目品牌行
  if (/^\S{2,16}\s+[：:]/.test(s)) return true;                 // 评论区「昵称 ： 内容」格式
  if (/(?:\.\.\.|…)\s*$/.test(s)) return true;                 // 被截断的推荐位标题
  if (/^[^，。]{0,60}_[^，。]{2,12}_[^，。]{2,12}$/.test(s)) return true; // 标题_栏目_站名 面包屑
  return false;
}
function goodArtLine(s) {
  if (!s || s.length < 10 || s.length > 3000) return false;
  if (isArtNoise(s)) return false;
  if (/https?:\/\//.test(s)) return false;
  if (cjkCount(s) < 6) return false;
  if (!/[，。；：！？、,.;:!?]/.test(s) && s.length < 32) return false;
  if (/^[|｜\-—=_*·•\s]+$/.test(s)) return false;
  return true;
}
function dedupeLines(lines) {
  const out = [];
  for (const x of lines) {
    if (!goodArtLine(x)) continue;
    if (out.length && (out[out.length - 1] === x || out[out.length - 1].indexOf(x) >= 0)) continue;
    out.push(x);
  }
  return out;
}
function grabBlock(html, startIdx, tag) {
  const re = new RegExp('<' + tag + '\\b|</' + tag + '>', 'gi');
  re.lastIndex = startIdx;
  let depth = 0, m;
  while ((m = re.exec(html))) {
    if (m[0].charAt(1) === '/') {
      depth--;
      if (depth === 0) return html.slice(startIdx, m.index + m[0].length);
    } else if (!/\/>$/.test(m[0])) depth++;
    if (m.index - startIdx > 220000) break;
  }
  return html.slice(startIdx, startIdx + 90000);
}
function pickArtTitle(html) {
  const og = html.match(/<meta[^>]+(?:property|name)=["'](?:og:title|twitter:title)["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:title|twitter:title)["']/i);
  let t = og ? artEnt(og[1]) : '';
  if (!t) {
    const h1 = html.match(/<h1[^>]*>([\s\S]{2,300}?)<\/h1>/i);
    if (h1) t = artEnt(h1[1].replace(/<[^>]+>/g, ' '));
  }
  if (!t) {
    const tt = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (tt) t = artEnt(tt[1]);
  }
  return t.replace(/\s+/g, ' ').replace(/\s*[_|｜]\s*[^_|｜]{2,14}$/, '').replace(/\s*[_|｜]\s*[^_|｜]{2,14}$/, '').trim().slice(0, 160);
}
function pickArtTime(html) {
  const pats = [
    /<meta[^>]+(?:property|name)=["'](?:article:published_time|og:release_date|pubdate|publishdate|publish_date|PubDate|weibo:article:create_at|date)["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:article:published_time|og:release_date|pubdate|publishdate|publish_date|PubDate)["']/i,
    /<time[^>]+datetime=["']([^"']+)["']/i
  ];
  let v = '';
  for (const p of pats) { const m = html.match(p); if (m) { v = m[1]; break; } }
  if (!v) {
    const m = html.match(/(?:class|id)=["'][^"']*(?:time|date|pubtime|publish|source)[^"']*["'][^>]*>[\s\S]{0,120}?(20\d{2}[-年\/.]\d{1,2}[-月\/.]\d{1,2}日?(?:\s*\d{1,2}:\d{2})?)/i);
    if (m) v = m[1];
  }
  if (!v) {
    const m = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').match(/(20\d{2})[-年\/.](\d{1,2})[-月\/.](\d{1,2})日?\s+\d{1,2}:\d{2}/);
    if (m) v = m[0];
  }
  v = cleanStr(v, 40);
  const m2 = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})[T\s](\d{1,2}):(\d{2})/.exec(v);
  if (m2) v = m2[1] + '-' + String(m2[2]).padStart(2, '0') + '-' + String(m2[3]).padStart(2, '0') + ' ' + m2[4] + ':' + m2[5];
  const m3 = /^(\d{4})年(\d{1,2})月(\d{1,2})日\s*(\d{1,2}:\d{2})?/.exec(v);
  if (m3) v = m3[1] + '-' + String(m3[2]).padStart(2, '0') + '-' + String(m3[3]).padStart(2, '0') + (m3[4] ? ' ' + m3[4] : '');
  return v.slice(0, 24);
}
function pickArtSite(html, finalUrl) {
  const og = html.match(/<meta[^>]+(?:property|name)=["'](?:og:site_name|source|mediaid|publisher)["'][^>]+content=["']([^"']+)["']/i);
  let s = og ? artEnt(og[1]) : '';
  if (!s) {
    const t = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (t) {
      const parts = artEnt(t[1]).split(/[_|｜\-—]/).map(x => x.trim()).filter(Boolean);
      if (parts.length > 1 && parts[parts.length - 1].length <= 12) s = parts[parts.length - 1];
    }
  }
  if (!s) { try { s = new URL(finalUrl).hostname.replace(/^www\./, ''); } catch (e) { s = ''; } }
  return cleanStr(s, 40);
}
function stripNoiseBlocks(h) {
  // 评论 / 推荐位 / 相关阅读 / 版权声明等整块剔除（按标签配平截取，避免切坏正文）
  const re = /<(div|section|ul|ol|aside)\b[^>]*(?:id|class)=["'][^"']*(?:comment(?!ary)|reply-?list|recommend|related|hot-?news|tjnews|side-?bar|copyright|disclaimer)[^"']*["'][^>]*>/gi;
  const ranges = [];
  let m, guard = 0;
  while ((m = re.exec(h)) && guard++ < 24) {
    const blk = grabBlock(h, m.index, m[1].toLowerCase());
    if (blk.length < 40 || h.length - blk.length < 200) continue;
    ranges.push([m.index, m.index + blk.length]);
  }
  if (!ranges.length) return h;
  let out = h;
  for (let i = ranges.length - 1; i >= 0; i--) {
    const s = ranges[i][0], e = ranges[i][1];
    if (i > 0 && ranges[i - 1][1] > s) continue; // 与前一块重叠：留给外层块统一删
    out = out.slice(0, s) + ' ' + out.slice(e);
  }
  return out;
}
function extractParagraphs(html) {
  // 1) JSON-LD 的 articleBody 往往最干净，有就优先用
  const ld = html.match(/"articleBody"\s*:\s*"((?:[^"\\]|\\.){200,})"/);
  if (ld) {
    try {
      const body = JSON.parse('"' + ld[1] + '"');
      const lines = dedupeLines(String(body).split(/\n+|\r+/).map(x => x.trim()));
      if (lines.length >= 2 || (lines.length === 1 && lines[0].length > 120)) return { lines, how: 'ld' };
    } catch (e) { /* 继续常规抽取 */ }
  }
  // 2) 去掉脚本 / 导航 / 评论推荐等整块噪声
  let h = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|iframe|svg|select|form|button|textarea|nav|header|footer|aside)\b[\s\S]*?<\/\1>/gi, ' ');
  h = stripNoiseBlocks(h);
  const candidates = [];
  // 2a) 全页 <p> 段落（整段几乎全是链接的视为推荐位/导航，跳过）
  const pRe = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
  const pLines = [];
  let m;
  const linkHeavy = (inner) => {
    const total = htmlToLines(inner).join('').length;
    if (!total) return true;
    const aTxt = (inner.match(/<a\b[^>]*>[\s\S]*?<\/a>/gi) || []).map(a => htmlToLines(a).join('')).join('').length;
    return aTxt / total > 0.7;
  };
  while ((m = pRe.exec(h))) {
    if (linkHeavy(m[1])) continue;
    htmlToLines('<p>' + m[1] + '</p>').forEach(x => pLines.push(x));
  }
  const pGood = dedupeLines(pLines);
  if (pGood.length) candidates.push({ lines: pGood, how: 'p' });
  // 2b) 常见正文容器（按内容正文量挑最大的一个）
  const cRe = /<(article|div|section)\b[^>]*?(?:id|class)=["'][^"']*(?:article|content|detail|main-?text|news-?text|post-?body|postbody|entry|artibody|trs_editor|pages_content|articlebody|rich_media_content|textbox|word-?text|zw_img|fontsize)[^"']*["'][^>]*>/gi;
  const seen = new Set();
  let best = null, bc = 0;
  while ((m = cRe.exec(h)) && bc < 40) {
    if (seen.has(m.index)) continue;
    seen.add(m.index); bc++;
    const blk = grabBlock(h, m.index, m[1].toLowerCase());
    const ls = dedupeLines(htmlToLines(blk));
    const chars = ls.reduce((a, x) => a + x.length, 0);
    if (chars > 120 && (!best || chars > best.chars)) best = { lines: ls, chars, how: 'c' };
  }
  if (best) candidates.push({ lines: best.lines, how: 'c' });
  // 2c) 整页按块级换行切行兜底
  const allLines = dedupeLines(htmlToLines(h));
  if (allLines.length) candidates.push({ lines: allLines, how: 'all' });
  if (!candidates.length) return { lines: [], how: '' };
  // 选正文总字数最多的方案；但整页兜底只有在比正文方案明显更全时才采用
  const pCand = candidates.find(c => c.how === 'p');
  const cCand = candidates.find(c => c.how === 'c');
  const sum = c => c.lines.reduce((a, x) => a + x.length, 0);
  let pick = pCand && sum(pCand) >= 120 ? pCand : (cCand || pCand || candidates[candidates.length - 1]);
  if (cCand && sum(cCand) > sum(pick) * 1.25) pick = cCand;
  if (pick && sum(pick) < 120) {
    const allCand = candidates[candidates.length - 1];
    if (allCand && sum(allCand) > sum(pick)) pick = allCand;
  }
  return { lines: pick ? pick.lines : [], how: pick ? pick.how : '' };
}
async function fetchArticle(url) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) throw new Error('只支持 http/https 链接');
  if (/^(localhost|127\.|0\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(u.hostname)) throw new Error('不支持抓取本机或内网地址');
  const hit = artCache.get(url);
  if (hit && Date.now() - hit.ts < ART_TTL) return Object.assign({}, hit.data, { cached: true });
  let resp;
  try {
    resp = await fetch(url, {
      redirect: 'follow',
      headers: {
        'User-Agent': UA,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        'Cache-Control': 'no-cache'
      },
      signal: AbortSignal.timeout(16000)
    });
  } catch (e) {
    const msg = e && e.name === 'TimeoutError' ? '原文站点响应超时' : ('无法连接原文站点：' + (e.cause && e.cause.code || e.message || '网络错误'));
    throw new Error(msg);
  }
  if (!resp.ok) throw new Error('原文站点返回 HTTP ' + resp.status + (resp.status === 403 || resp.status === 406 ? '（有反爬限制）' : ''));
  const ct = resp.headers.get('content-type') || '';
  if (/^(image|video|audio|application\/pdf|application\/octet-stream)/i.test(ct)) throw new Error('该链接不是网页正文（' + ct.split(';')[0] + '）');
  const ab = await resp.arrayBuffer();
  if (ab.byteLength > 4 * 1024 * 1024) throw new Error('页面过大，放弃解析');
  const html = decodePage(Buffer.from(ab), ct);
  const finalUrl = resp.url || url;
  const ex = extractParagraphs(html);
  const title = pickArtTitle(html);
  const normT = title.replace(/[\s\W_]+/g, '');
  let lines = ex.lines.filter(p => !(normT.length >= 8 && p.replace(/[\s\W_]+/g, '') === normT)); // 正文里重复标题行去掉
  let truncated = false;
  if (lines.length > ART_MAX_PARAS) { lines = lines.slice(0, ART_MAX_PARAS); truncated = true; }
  let total = 0; const out = [];
  for (const p of lines) {
    if (total + p.length > ART_MAX_CHARS) { truncated = true; break; }
    out.push(p); total += p.length;
  }
  if (!out.length || total < 60) throw new Error('没能从该页面识别出正文（可能是视频、动态渲染或摘要页）');
  const data = {
    ok: true, url, finalUrl,
    title,
    site: pickArtSite(html, finalUrl),
    time: pickArtTime(html),
    paragraphs: out, chars: total, truncated, fetchedAt: nowStr()
  };
  artCache.set(url, { ts: Date.now(), data });
  if (artCache.size > 60) { const first = artCache.keys().next().value; artCache.delete(first); }
  return data;
}

/* ---------- 实时快讯：官方信源直连聚合（/api/live） ----------
   数据源（均为官方站点公开的栏目接口 / RSS / 列表页）：
     · 央视新闻 JSON 栏目接口（要闻 / 国内 / 国际 / 科技 / 社会 / 法治）
     · 中国新闻网 RSS（滚动 / 国内 / 国际 / 财经 / 社会）
     · 中国政府网首页要闻与最新政策
     · 中国地震局「防震减灾要闻」（应急管理部直属，含震情应急通报）
     · 外交部「发言人表态 / 例行记者会」列表（地缘外交主线）
     · 国防部网 要闻 / 军情 / 军事外交 栏目（国防军事主线）
     · 中国军网「要闻推荐」+「战区」频道列表（国防军事、台海与中印边境方向）\n     · 中国海警局「维权执法 / 海警要闻」列表（海上维权执法，钓鱼岛、黄岩岛、台湾岛以东等）\n     · 国务院台办「台办动态 / 政务要闻」列表（涉台官方表态与两岸交流）
   只做标题 / 摘要 / 时间 / 链接的忠实转录与跨源去重，不改写、不打标签、不写入库内数据。 */
const LIVE_TTL = 90 * 1000;        // 聚合结果缓存 90 秒（页面每 3 分钟自动刷新）
const LIVE_SRC_TIMEOUT = 9000;
const LIVE_ITEM_CAP = 300;        // v1.2：200 → 300（扩源后容纳更多频道）
const LIVE_MIN_PER_SRC = 12;      // 每个源保底保留的最新条数（避免高频 RSS 源把外交/国防等低频官方源挤出榜单）
const LIVE_MIN_PER_CH = 8;        // v1.2：每个「源 × 频道」保底条数，避免央视/中新国内频道把国际/科技等频道挤出
const LIVE_MAX_PER_SRC = 96;      // 单个源最多入列条数（防止单一源刷屏）
let liveCache = null;
let newsRefreshBusy = false;   // /api/news/refresh 并发保护（一次只跑一轮抓取+重写包）

function liveFetchText(url, timeout) {
  return fetch(url, {
    headers: { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml,application/json,application/xml;q=0.9,*/*;q=0.8', 'Accept-Language': 'zh-CN,zh;q=0.9' },
    signal: AbortSignal.timeout(timeout || LIVE_SRC_TIMEOUT)
  }).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); });
}
/* 部分官方站点（如国务院台办）仍为 GBK/GB2312 编码，需按字节抓取后用 gbk 解码 */
function liveFetchTextGbk(url, timeout) {
  return fetch(url, {
    headers: { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml,*/*;q=0.8', 'Accept-Language': 'zh-CN,zh;q=0.9' },
    signal: AbortSignal.timeout(timeout || LIVE_SRC_TIMEOUT)
  }).then(r => {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.arrayBuffer();
  }).then(buf => {
    const utf = new TextDecoder('utf-8').decode(buf);
    // 声明 gb2312/gbk 且 utf-8 解码出现大量替换符时按 gbk 解码
    if (/charset\s*=\s*["']?\s*(gb2312|gbk|gb18030)/i.test(utf) || (utf.match(/\uFFFD/g) || []).length > 20) return new TextDecoder('gbk').decode(buf);
    return utf;
  });
}
function stripCdata(s) {
  return String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}
function fmtCST(ms) {
  if (!ms || !isFinite(ms)) return '';
  const d = new Date(ms + 8 * 3600 * 1000);
  const p = n => String(n).padStart(2, '0');
  return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes());
}
function liveClip(s, n) {
  s = cleanStr(s, 240);
  return s.length > n ? s.slice(0, n) + '…' : s;
}
function liveNormTitle(t) {
  return String(t || '').replace(/[\s\p{P}\p{S}]/gu, '').toLowerCase();
}
function liveTs(timeStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(String(timeStr || ''));
  if (!m) return 0;
  return Date.parse(m[1] + '-' + m[2] + '-' + m[3] + 'T' + (m[4] || '00') + ':' + (m[5] || '00') + ':00+08:00') || 0;
}
/* 链接清洗：只接受该信源官方域名；RSS 偶发「域名重复拼接」时取最后一个完整 http 起点的链接 */
function liveCleanUrl(raw, suffixes) {
  const s = String(raw || '');
  const idxs = [];
  const re = /https?:\/\//g;
  let m;
  while ((m = re.exec(s))) idxs.push(m.index);
  for (let i = idxs.length - 1; i >= 0; i--) {
    const cand = s.slice(idxs[i]).match(/^https?:\/\/[^\s"'<>]+/);
    if (!cand) continue;
    try {
      const u = new URL(cand[0]);
      const h = u.hostname.toLowerCase();
      if (suffixes.some(x => h === x || h.endsWith('.' + x))) return u.href;
    } catch (e) { /* 试下一个起点 */ }
  }
  return '';
}

async function liveCctv() {
  const chans = [['news', '要闻'], ['china', '国内'], ['world', '国际'], ['tech', '科技'], ['society', '社会'], ['law', '法治']];
  const out = [];
  await Promise.all(chans.map(async ([ch, label]) => {
    try {
      const txt = await liveFetchText('https://news.cctv.com/2019/07/gaiban/cmsdatainterface/page/' + ch + '_1.jsonp');
      const a = txt.indexOf('('), b = txt.lastIndexOf(')');
      if (a < 0 || b <= a) throw new Error('返回格式异常');
      const j = JSON.parse(txt.slice(a + 1, b));
      const list = (j && j.data && j.data.list) || [];
      list.slice(0, 60).forEach(x => {
        const t = cleanStr(x.title, 140);
        const u = liveCleanUrl(x.url, ['cctv.com', 'cctv.cn']);
        if (!t || !u) return;
        const d = cleanStr(x.focus_date, 19).slice(0, 16).replace(/\//g, '-');
        out.push({
          ch: label, src: '央视新闻', title: t, url: u,
          time: d, date: d.slice(0, 10), ts: liveTs(d),
          summary: liveClip(decodeEnt(x.brief || ''), 110), _p: 1
        });
      });
    } catch (e) { /* 单频道失败不影响其他频道 */ }
  }));
  if (!out.length) throw new Error('栏目接口无返回');
  return out;
}

async function liveChinanews() {
  const feeds = [['scroll-news', '滚动'], ['china', '国内'], ['world', '国际'], ['finance', '财经'], ['society', '社会']];
  const out = [];
  await Promise.all(feeds.map(async ([f, label]) => {
    try {
      const xml = await liveFetchText('https://www.chinanews.com.cn/rss/' + f + '.xml');
      const blocks = xml.split(/<item[\s>]/).slice(1);
      blocks.slice(0, 30).forEach(b => {
        const pick = tag => {
          const m = b.match(new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)<\\/' + tag + '>'));
          return m ? m[1] : '';
        };
        const title = decodeEnt(stripCdata(pick('title'))).trim();
        const url = liveCleanUrl(decodeEnt(stripCdata(pick('link'))).trim(), ['chinanews.com.cn', 'chinanews.com']);
        if (!title || !url) return;
        const pd = stripCdata(pick('pubDate')).trim();
        const ms = Date.parse(pd);
        const time = fmtCST(ms);
        out.push({
          ch: label, src: '中国新闻网', title: cleanStr(title, 140), url: url,
          time: time, date: time.slice(0, 10), ts: ms || 0,
          summary: liveClip(decodeEnt(stripCdata(pick('description'))), 110), _p: 2
        });
      });
    } catch (e) { /* 单频道失败忽略 */ }
  }));
  if (!out.length) throw new Error('RSS 无返回');
  return out;
}

async function liveGov() {
  const out = [], seen = new Set();
  const grabs = [
    ['https://www.gov.cn/', '要闻', /^https:\/\/www\.gov\.cn\/yaowen\/liebiao\/\d{6}\/content_\d+\.htm$/],
    ['https://www.gov.cn/zhengce/', '政策', /^https:\/\/www\.gov\.cn\/(?:zhengce\/content|yaowen\/liebiao|zhengce\/zhengceku)\/\d{6}\/content_\d+\.htm$/]
  ];
  await Promise.all(grabs.map(async ([page, label, okRe]) => {
    try {
      const html = await liveFetchText(page);
      const re = /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      let m, n = 0;
      while ((m = re.exec(html)) && n < 12) {
        let u; try { u = new URL(m[1], page).href; } catch (e) { continue; }
        if (!okRe.test(u)) continue;
        const t = decodeEnt(String(m[2]).replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
        if (t.length < 6 || seen.has(u)) continue;
        if (!liveCleanUrl(u, ['gov.cn'])) continue;
        seen.add(u);
        const mm = /\/(20\d{2})(\d{2})\//.exec(u);
        const ym = mm ? mm[1] + '-' + mm[2] : '';
        const tLabel = /zhengce\/content|zhengce\/zhengceku/.test(u) ? '政策' : (label === '政策' ? '要闻' : label);
        out.push({ ch: tLabel, src: '中国政府网', title: cleanStr(t, 140), url: u, time: ym, date: ym, ts: 0, summary: '', _p: 3, _gov: true });
        n++;
      }
    } catch (e) { /* 单页失败忽略 */ }
  }));
  // 政府网列表不带时分：并发抓前 12 篇原文页取发布时间（失败则保留年月）
  const needTime = out.slice(0, 12).filter(x => x._gov);
  await Promise.all(needTime.map(async it => {
    try {
      const h = await liveFetchText(it.url, 7000);
      const tm = pickArtTime(h);
      if (/^\d{4}-\d{2}-\d{2}/.test(tm)) { it.time = tm.slice(0, 16); it.date = tm.slice(0, 10); it.ts = liveTs(it.time); }
    } catch (e) { /* 保留年月 */ }
  }));
  out.forEach(x => { delete x._gov; if (!x.time) x.time = x.date; });
  if (!out.length) throw new Error('首页无有效链接');
  return out;
}

async function liveCea() {
  const page = 'https://www.cea.gov.cn/cea/xwzx/fzjzyw/index.html';
  const html = await liveFetchText(page);
  const re = /<li>\s*<span>\s*(\d{4}-\d{2}-\d{2})\s*<\/span>\s*<a[^>]*\shref="([^"]+)"[^>]*\stitle="([^"]*)"/gi;
  const out = [];
  let m;
  while ((m = re.exec(html)) && out.length < 15) {
    const u = liveCleanUrl(new URL(m[2], page).href, ['cea.gov.cn']);
    const t = decodeEnt(m[3] || '').replace(/\s+/g, ' ').trim();
    if (!t || !u) continue;
    out.push({ ch: '应急', src: '中国地震局', title: cleanStr(t, 140), url: u, time: m[1], date: m[1], ts: liveTs(m[1]), summary: '', _p: 4 });
  }
  if (!out.length) throw new Error('列表无返回');
  return out;
}

async function liveMfa() {
  // 外交部「发言人表态 / 例行记者会」：标题自带日期，条目末尾标 (YYYY-MM-DD)
  const page = 'https://www.fmprc.gov.cn/fyrbt_673021/';
  const html = await liveFetchText(page);
  const out = [];
  const re = /<li[^>]*>\s*<a\s+href="([^"]+)"[^>]*>([^<]+)<\/a>\s*\((\d{4}-\d{2}-\d{2})\)\s*<\/li>/g;
  let m;
  while ((m = re.exec(html)) && out.length < 24) {
    let u = '';
    try { u = liveCleanUrl(new URL(decodeEnt(m[1]), page).href, ['fmprc.gov.cn', 'mfa.gov.cn']); } catch (e) { continue; }
    const t = decodeEnt(m[2]).replace(/\s+/g, ' ').trim();
    if (!t || !u) continue;
    out.push({ ch: '外交', src: '外交部', title: cleanStr(t, 140), url: u, time: m[3], date: m[3], ts: liveTs(m[3]), summary: '', _p: 5 });
  }
  if (!out.length) throw new Error('列表无返回');
  return out;
}

async function liveMod() {
  // 国防部网：要闻（高频）+ 军情 + 军事外交（国防军事主线）
  const cols = [
    ['http://www.mod.gov.cn/gfbw/qwfb/index.html', '国防', 15],
    ['http://www.mod.gov.cn/gfbw/jsxd/index.html', '军事', 12],
    ['http://www.mod.gov.cn/gfbw/jswj/index.html', '军事', 10]
  ];
  const out = [];
  await Promise.all(cols.map(async ([page, ch, cap]) => {
    try {
      const html = await liveFetchText(page);
      const re = /<li[\s>][\s\S]*?<\/li>/gi;
      let m, n = 0;
      while ((m = re.exec(html)) && n < cap) {
        const b = m[0];
        const a = /<a\b[^>]*\shref=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>/i.exec(b);
        if (!a) continue;
        let u = '';
        try { u = liveCleanUrl(new URL(a[1], page).href, ['mod.gov.cn']); } catch (e) { continue; }
        if (!u || !/\/gfbw\//.test(u)) continue;
        const t = decodeEnt(a[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
        const tm = /class="time"[^>]*>\s*(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/.exec(b);
        if (!t || t.length < 4 || !tm) continue;
        const sum = /<p[^>]*>([\s\S]*?)<\/p>/i.exec(b);
        const time = tm[1] + ' ' + tm[2];
        out.push({
          ch: ch, src: '国防部网', title: cleanStr(t, 140), url: u, time: time, date: tm[1], ts: liveTs(time),
          summary: sum ? liveClip(decodeEnt(sum[1].replace(/<[^>]+>/g, '')), 110) : '', _p: 6
        });
        n++;
      }
    } catch (e) { /* 单栏目失败忽略 */ }
  }));
  if (!out.length) throw new Error('列表无返回');
  return out;
}

async function live81() {
  // 中国军网「要闻推荐」列表
  const page = 'http://www.81.cn/yw_208727/index.html';
  const html = await liveFetchText(page);
  const out = [];
  const re = /<li[^>]*class="article"[^>]*>([\s\S]*?)<\/li>/gi;
  let m;
  while ((m = re.exec(html)) && out.length < 20) {
    const b = m[1];
    const a = /<a\b[^>]*\shref="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(b);
    if (!a) continue;
    let u = '';
    try { u = liveCleanUrl(new URL(a[1], page).href, ['81.cn']); } catch (e) { continue; }
    const tm = /(\d{4}-\d{2}-\d{2} \d{2}:\d{2})/.exec(b);
    const tt = /<div[^>]*class="[^"]*title[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(b);
    const t = decodeEnt(String(tt ? tt[1] : a[2]).replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    if (!t || !u || !tm) continue;
    out.push({ ch: '军事', src: '中国军网', title: cleanStr(t, 140), url: u, time: tm[1], date: tm[1].slice(0, 10), ts: liveTs(tm[1]), summary: '', _p: 7 });
  }
  if (!out.length) throw new Error('列表无返回');
  return out;
}

async function liveZq() {
  // 中国军网「战区」频道：五大战区动态（东部战区涉台海方向、西部战区涉中印边境方向等权威部队报道）
  const page = 'http://www.81.cn/zq_208553/index.html';
  const html = await liveFetchText(page);
  const out = [];
  const re = /<li[^>]*class="article"[^>]*>([\s\S]*?)<\/li>/gi;
  let m;
  while ((m = re.exec(html)) && out.length < 24) {
    const b = m[1];
    const a = /<a\b[^>]*\shref="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(b);
    if (!a) continue;
    let u = '';
    try { u = liveCleanUrl(new URL(a[1], page).href, ['81.cn']); } catch (e) { continue; }
    const tm = /(\d{4}-\d{2}-\d{2} \d{2}:\d{2})/.exec(b);
    const tt = /<div[^>]*class="[^"]*title[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(b);
    const t = decodeEnt(String(tt ? tt[1] : a[2]).replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    if (!t || !u || !tm) continue;
    out.push({ ch: '军事', src: '中国军网·战区', title: cleanStr(t, 140), url: u, time: tm[1], date: tm[1].slice(0, 10), ts: liveTs(tm[1]), summary: '', _p: 7 });
  }
  if (!out.length) throw new Error('列表无返回');
  return out;
}

async function liveCcg() {
  // 中国海警局：维权执法（钓鱼岛、黄岩岛、台湾岛以东等领海巡航与驱离通报）+ 海警要闻
  const cols = [
    ['https://www.ccg.gov.cn/wqzf/', 18],
    ['https://www.ccg.gov.cn/hjyw/', 12]
  ];
  const out = [], seen = new Set();
  await Promise.all(cols.map(async ([page, cap]) => {
    try {
      const html = await liveFetchText(page);
      const re = /<li[^>]*class="[^"]*\bovh\b[^"]*"[^>]*>([\s\S]*?)<\/li>/gi;
      let m, n = 0;
      while ((m = re.exec(html)) && n < cap) {
        const b = m[1];
        const ti = /<p[^>]*class="title"[^>]*>[\s\S]*?<a[^>]*\shref=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>/i.exec(b);
        const tm = /<p[^>]*class="time"[^>]*>\s*(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/i.exec(b);
        if (!ti || !tm) continue;
        let u = '';
        try { u = liveCleanUrl(new URL(ti[1], page).href, ['ccg.gov.cn']); } catch (e) { continue; }
        const t = decodeEnt(ti[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
        if (!t || !u || seen.has(u)) continue;
        seen.add(u);
        const time = tm[1] + ' ' + tm[2];
        out.push({ ch: '海警', src: '中国海警局', title: cleanStr(t, 140), url: u, time: time, date: tm[1], ts: liveTs(time), summary: '', _p: 8 });
        n++;
      }
    } catch (e) { /* 单栏目失败忽略 */ }
  }));
  if (!out.length) throw new Error('列表无返回');
  return out;
}

async function liveGwytb() {
  // 国务院台办：台办动态 + 政务要闻（涉台官方表态与两岸交流）
  const cols = ['https://www.gwytb.gov.cn/xwdt/newsb/', 'https://www.gwytb.gov.cn/xwdt/zwyw/'];
  const out = [], seen = new Set();
  await Promise.all(cols.map(async page => {
    try {
      const html = await liveFetchTextGbk(page);
      const re = /<li[^>]*>\s*<span>\s*\[?\s*(\d{4}-\d{2}-\d{2})\s*\]?\s*<\/span>\s*<a[^>]*\shref="([^"]+)"[^>]*>([\s\S]*?)<\/a>\s*<\/li>/gi;
      let m, n = 0;
      while ((m = re.exec(html)) && n < 30) {
        let u = '';
        try { u = liveCleanUrl(new URL(decodeEnt(m[2]), page).href, ['gwytb.gov.cn']); } catch (e) { continue; }
        const t = decodeEnt(m[3].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
        if (!t || !u || seen.has(u)) continue;
        seen.add(u);
        out.push({ ch: '台海', src: '国务院台办', title: cleanStr(t, 140), url: u, time: m[1], date: m[1], ts: liveTs(m[1]), summary: '', _p: 8 });
        n++;
      }
    } catch (e) { /* 单栏目失败忽略 */ }
  }));
  if (!out.length) throw new Error('列表无返回');
  return out;
}


/* v1.2 新增：人民网国际（国际/地缘补量，列表链接带日期） */
async function livePeople() {
  const page = 'http://world.people.com.cn/';
  const html = await liveFetchText(page);
  const out = [], seen = new Set();
  const re = /<a\b[^>]*href="(https?:\/\/world\.people\.com\.cn\/n1\/(\d{4})\/(\d{2})(\d{2})\/c\d+-\d+\.html)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) && out.length < 40) {
    const u = liveCleanUrl(m[1], ['people.com.cn']);
    if (!u || seen.has(u)) continue;
    const t = decodeEnt(String(m[5]).replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    if (t.length < 6) continue;
    seen.add(u);
    const d = m[2] + '-' + m[3] + '-' + m[4];
    out.push({ ch: '国际', src: '人民网国际', title: cleanStr(t, 140), url: u, time: d, date: d, ts: liveTs(d), summary: '', _p: 5 });
  }
  if (!out.length) throw new Error('列表无返回');
  return out;
}

/* v1.2 新增：国家统计局「最新发布」（宏观数据/经济指标，补工业与国内深度） */
async function liveStats() {
  const page = 'https://www.stats.gov.cn/sj/zxfb/';
  const html = await liveFetchText(page);
  const out = [], seen = new Set();
  const re = /<a\b[^>]*href="\.\/(\d{4})(\d{2})\/t(\d{8})_\d+\.html"[^>]*title=['"]([^'"]+)['"][^>]*>/gi;
  let m;
  while ((m = re.exec(html)) && out.length < 24) {
    let u = '';
    try { u = liveCleanUrl(new URL('./' + m[1] + m[2] + '/t' + m[3] + '_' + m[0].match(/_(\d+)\.html/)[1] + '.html', page).href, ['stats.gov.cn']); } catch (e) { continue; }
    const t = decodeEnt(m[4]).replace(/\s+/g, ' ').trim();
    if (!u || !t || seen.has(u)) continue;
    seen.add(u);
    const d = m[3].slice(0, 4) + '-' + m[3].slice(4, 6) + '-' + m[3].slice(6, 8);
    out.push({ ch: '财经', src: '国家统计局', title: cleanStr(t, 140), url: u, time: d, date: d, ts: liveTs(d), summary: '', _p: 6 });
  }
  if (!out.length) throw new Error('列表无返回');
  return out;
}

/* v1.2 新增：国家发展改革委「新闻发布」（政策/重大工程/能源价格，补国内与产业政策） */
async function liveNdrc() {
  const page = 'https://www.ndrc.gov.cn/xwdt/xwfb/';
  const html = await liveFetchText(page);
  const out = [], seen = new Set();
  const re = /<a\b[^>]*href="\.\/(\d{6})\/t(\d{8})_\d+\.html"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) && out.length < 24) {
    let u = '';
    try {
      const href = /href="([^"]+)"/.exec(m[0]);
      u = liveCleanUrl(new URL(href[1], page).href, ['ndrc.gov.cn']);
    } catch (e) { continue; }
    const t = decodeEnt(m[3].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    if (!u || t.length < 6 || seen.has(u)) continue;
    seen.add(u);
    const d = m[2].slice(0, 4) + '-' + m[2].slice(4, 6) + '-' + m[2].slice(6, 8);
    out.push({ ch: '政策', src: '国家发展改革委', title: cleanStr(t, 140), url: u, time: d, date: d, ts: liveTs(d), summary: '', _p: 6 });
  }
  if (!out.length) throw new Error('列表无返回');
  return out;
}


/* ---------- GitHub 社区源（官方 REST API，可选 token 提额）----------
   本机网络只能稳定访问 api.github.com（github.com 网页端超时），故：
     · 社区热榜 = Search API「主题内近 7 日有提交、高星仓库」的 API 口径，不冒充官方 Trending 页面；
     · 仓库动态 = releases API，重点跟踪 AI / 芯片 / 能源领域 10 个可核验仓库。
   两类均标为社区源（非官方发布、非新闻事实），单条一事、保留原描述与原文链接。
   缓存：热榜 30 分钟、release 4 小时，避免撞未认证 60 次/小时限额；403 时沿用上次有效缓存。
   v1.1：可选环境变量 GITHUB_TOKEN（或 GH_TOKEN）——设置后请求带 Bearer 头，限额升至 5000 次/小时；
   令牌只在进程内存中使用，不写入任何文件、快照或日志；未设置时保持匿名 60 次/小时 + 快照降级。 */
const GH_API = 'https://api.github.com';
const GH_HEADERS = {
  'User-Agent': 'news-workbench/1.0',
  'Accept': 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28'
};
const GH_TOKEN = String(process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim();
if (GH_TOKEN) GH_HEADERS.Authorization = 'Bearer ' + GH_TOKEN;
const GH_TREND_TTL = 30 * 60 * 1000;
const GH_REL_TTL = 4 * 60 * 60 * 1000;
const GH_REL_MAX_AGE = 30 * 24 * 3600 * 1000;
const GH_TREND_TOPICS = [
  { cat: '人工智能', topic: 'ai', min: 5000, max: 4 },
  { cat: '芯片半导体', topic: 'semiconductor', min: 1000, max: 3 },
  { cat: '能源电力', topic: 'energy', min: 1000, max: 3 }
];
const GH_REPOS = [
  { full: 'vllm-project/vllm', cat: '人工智能' },
  { full: 'huggingface/transformers', cat: '人工智能' },
  { full: 'pytorch/pytorch', cat: '人工智能' },
  { full: 'anthropics/claude-code', cat: '人工智能' },
  { full: 'langchain-ai/langchain', cat: '人工智能' },
  { full: 'triton-lang/triton', cat: '芯片半导体' },
  { full: 'NVIDIA/cutlass', cat: '芯片半导体' },
  { full: 'llvm/llvm-project', cat: '芯片半导体' },
  { full: 'ROCm/rocBLAS', cat: '芯片半导体' },
  { full: 'pvlib/pvlib-python', cat: '能源电力' },
  { full: 'NatLabRockies/EnergyPlus', cat: '能源电力' }
];
// 明显与情报主题无关的噪声仓库（游戏破解 / 钱包助记词 / 许可证套利等）不入列
const GH_NOISE_RE = /jailbreak|cheat|crack|keygen|vanitygen|btcrecover|giveaway|airdrop|porn|nsfw|enhanced fork|license hack|free tokens|auto.?clicker|wallpaper/i;
let ghTrendCache = { ts: 0, data: null };
let ghRelCache = {};
const GH_SNAP_FILE = path.join(ROOT, 'github_watch.json');
function ghLoadSnap() {
  try { const j = JSON.parse(fs.readFileSync(GH_SNAP_FILE, 'utf8')); return j && typeof j === 'object' ? j : null; }
  catch (e) { return null; }
}
function ghSaveSnap(field, data) {
  try {
    const old = ghLoadSnap() || {};
    old[field] = { ts: Date.now(), data: data };
    const tmp = GH_SNAP_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(old, null, 1), 'utf8');
    fs.renameSync(tmp, GH_SNAP_FILE);
  } catch (e) { /* 快照写失败不影响实时层 */ }
}
// 并发限量：避免 11 个 release 请求与 10 个官方源同时打满连接导致整批超时
async function ghMapLimit(list, fn, limit) {
  const out = new Array(list.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, async () => {
    while (cursor < list.length) {
      const k = cursor++;
      try { out[k] = await fn(list[k]); }
      catch (e) {
        try { await new Promise(r => setTimeout(r, 350)); out[k] = await fn(list[k]); }
        catch (e2) { out[k] = null; }
      }
    }
  }));
  return out;
}

function ghFetchJson(url, timeout) {
  return fetch(url, {
    headers: GH_HEADERS,
    signal: AbortSignal.timeout(timeout || 10000)
  }).then(r => {
    if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
    return r.json();
  });
}
function ghDate(iso) {
  if (!iso) return { date: '', time: '', ts: 0 };
  const ms = Date.parse(iso);
  if (!ms) return { date: '', time: '', ts: 0 };
  return { date: fmtCST(ms).slice(0, 10), time: fmtCST(ms), ts: ms };
}
function ghDesc(s, n) {
  return cleanStr(String(s || '').replace(/[\r\n]+/g, ' '), n || 220);
}
function ghUrl(u, host) {
  try {
    const x = new URL(String(u || ''));
    if (x.hostname.toLowerCase() !== host) return '';
    return x.href;
  } catch (e) { return ''; }
}
function ghRepoQuality(x) {
  if (!x || !x.full_name || x.fork) return false;
  if (!x.description || x.description.length < 20 || x.description.length > 300) return false;
  if (GH_NOISE_RE.test(x.description)) return false;
  if (x.owner && x.owner.type !== 'Organization' && (x.stargazers_count || 0) < 5000) return false;
  return true;
}

async function liveGhTrend() {
  if (ghTrendCache.data && Date.now() - ghTrendCache.ts < GH_TREND_TTL) return ghTrendCache.data;
  const since = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
  const out = [], seen = new Set();
  let okQ = 0;
  for (const cfg of GH_TREND_TOPICS) {
    const q = 'topic:' + cfg.topic + ' pushed:>' + since + ' stars:>' + cfg.min;
    const u = GH_API + '/search/repositories?q=' + encodeURIComponent(q) + '&sort=stars&order=desc&per_page=10';
    try {
      const j = await ghFetchJson(u, 11000);
      const list = (j && j.items) || [];
      if (!list.length) continue;
      okQ++;
      let n = 0;
      list.forEach(x => {
        if (n >= cfg.max || !ghRepoQuality(x) || seen.has(x.full_name)) return;
        const link = ghUrl(x.html_url, 'github.com');
        if (!link) return;
        seen.add(x.full_name);
        const d = ghDate(x.pushed_at);
        const desc = ghDesc(x.description, 190);
        out.push({
          ch: '科技', src: 'GitHub 社区热榜',
          title: cleanStr('GitHub 社区热榜｜' + cfg.cat + '：' + x.full_name + ' — ' + desc, 150),
          url: link, time: d.time, date: d.date, ts: d.ts,
          summary: cleanStr('GitHub 官方 API 口径：主题 ' + cfg.topic + ' 内近 7 日有提交、按星标数排序。当前 ' + (x.stargazers_count || 0) + ' stars' + (x.language ? ' · ' + x.language : '') + '。社区热度信号，非官方发布、非新闻事实。', 210),
          _p: 8, gh: { kind: 'trend', cat: cfg.cat, repo: x.full_name, stars: x.stargazers_count || 0 }
        });
        n++;
      });
    } catch (e) { /* 单主题失败不影响其余主题 */ }
  }
  if (!okQ) {
    if (ghTrendCache.data) return ghTrendCache.data;   // 限额耗尽：沿用上次有效结果
    const snap = ghLoadSnap();
    if (snap && snap.trend && snap.trend.data && snap.trend.data.length) { ghTrendCache = { ts: Date.now(), data: snap.trend.data }; return snap.trend.data; }
    throw new Error('GitHub Search API 不可用（未取到任何主题结果）');
  }
  if (!out.length && ghTrendCache.data) return ghTrendCache.data;
  const data = out.slice(0, 10);
  ghTrendCache = { ts: Date.now(), data: data };
  ghSaveSnap('trend', data);
  return data;
}

async function liveGhReleases() {
  const now = Date.now();
  if (!ghRelCache._ts || now - ghRelCache._ts > GH_REL_TTL) {
    const results = await ghMapLimit(GH_REPOS, async r => {
      const j = await ghFetchJson(GH_API + '/repos/' + r.full + '/releases?per_page=3', 14000);
      return Array.isArray(j) ? { repo: r, list: j } : null;
    }, 3);
    const got = results.filter(Boolean);
    // 全部请求失败（限额 / 网络）：保留上次结果，且立即允许下次刷新重试，不把空结果缓存 4 小时
    if (!got.length) {
      ghRelCache._ts = 0;
      if (ghRelCache._data) return ghRelCache._data;
      const snap = ghLoadSnap();
      if (snap && snap.rel && snap.rel.data && snap.rel.data.length) { ghRelCache._ts = Date.now(); ghRelCache._data = snap.rel.data; return snap.rel.data; }
      throw new Error('GitHub releases API 暂不可用');
    }
    const out = [];
    got.forEach(g => {
      let n = 0;
      g.list.forEach(x => {
        if (n >= 2 || !x || x.draft) return;
        const d = ghDate(x.published_at || x.created_at);
        if (!d.ts || now - d.ts > GH_REL_MAX_AGE) return;
        const link = ghUrl(x.html_url, 'github.com');
        if (!link) return;
        const tag = cleanStr(x.tag_name || '', 40);
        if (!tag) return;
        const name = cleanStr(x.name || '', 90);
        const body = ghDesc((x.body || '').replace(/[#*`>_\-]/g, ' '), 130);
        out.push({
          ch: '科技', src: 'GitHub 仓库动态',
          title: cleanStr('GitHub 仓库动态｜' + g.repo.cat + '：' + g.repo.full + ' 发布 ' + tag + (name && name !== tag ? '（' + name + '）' : ''), 150),
          url: link, time: d.time, date: d.date, ts: d.ts,
          summary: cleanStr('开发者在 GitHub 发布 release（' + tag + (x.prerelease ? ' · 预发布' : '') + '）' + (body ? '：' + body : '。') + ' 仓库动态为开发者自发布，非官方新闻事实。', 220),
          _p: 7, gh: { kind: 'release', cat: g.repo.cat, repo: g.repo.full, tag: tag }
        });
        n++;
      });
    });
    out.sort((a, b) => (b.ts || 0) - (a.ts || 0));
    // 请求成功但近 30 日无更新（或只命中旧仓库）：不要缓存空结果 4 小时，下次刷新重试并优先用快照
    if (!out.length) {
      ghRelCache._ts = 0;
      const snap0 = ghLoadSnap();
      if (snap0 && snap0.rel && snap0.rel.data && snap0.rel.data.length) { ghRelCache._ts = Date.now(); ghRelCache._data = snap0.rel.data; return snap0.rel.data; }
      throw new Error('GitHub releases 暂无近 30 日更新');
    }
    ghRelCache = { _ts: now, _data: out.slice(0, 14) };
    ghSaveSnap('rel', ghRelCache._data);
  }
  if (!ghRelCache._data || !ghRelCache._data.length) throw new Error('GitHub releases 暂无近 30 日更新');
  return ghRelCache._data;
}

const LIVE_SOURCES = [
  { id: 'cctv', name: '央视新闻', fn: liveCctv },
  { id: 'chinanews', name: '中国新闻网', fn: liveChinanews },
  { id: 'gov', name: '中国政府网', fn: liveGov },
  { id: 'cea', name: '中国地震局', fn: liveCea },
  { id: 'mfa', name: '外交部', fn: liveMfa },
  { id: 'mod', name: '国防部网', fn: liveMod },
  { id: 'mil', name: '中国军网', fn: live81 },
  { id: 'zq', name: '中国军网·战区', fn: liveZq },
  { id: 'ccg', name: '中国海警局', fn: liveCcg },
  { id: 'gwytb', name: '国务院台办', fn: liveGwytb },
  { id: 'people', name: '人民网国际', fn: livePeople },
  { id: 'stats', name: '国家统计局', fn: liveStats },
  { id: 'ndrc', name: '国家发展改革委', fn: liveNdrc },
  { id: 'ghtrend', name: 'GitHub 社区热榜', fn: liveGhTrend },
  { id: 'ghrel', name: 'GitHub 仓库动态', fn: liveGhReleases }
];

async function fetchLive() {
  const results = await Promise.allSettled(LIVE_SOURCES.map(s => s.fn()));
  const sources = [], merged = [], seenU = new Set(), seenT = new Set();
  let raw = 0;
  results.forEach((r, i) => {
    const s = LIVE_SOURCES[i];
    if (r.status === 'rejected') {
      sources.push({ id: s.id, name: s.name, ok: false, n: 0, err: cleanStr((r.reason && r.reason.message) || '抓取失败', 60) });
      return;
    }
    const arr = r.value || [];
    raw += arr.length;
    let kept = 0;
    arr.forEach(it => {
      const u = String(it.url || '').replace(/#.*$/, '').replace(/\/$/, '');
      const tk = liveNormTitle(it.title);
      if (!u || seenU.has(u) || (tk && seenT.has(tk))) return;
      seenU.add(u); if (tk) seenT.add(tk);
      merged.push(it); kept++;
    });
    sources.push({ id: s.id, name: s.name, ok: true, n: kept, err: '' });
  });
  if (!merged.length) {
    const errs = sources.map(s => s.name + '：' + (s.err || '无数据')).join('；');
    return { ok: false, fetchedAt: nowStr(), ts: Date.now(), err: '官方源均未取到快讯（' + errs + '）', sources, channels: [], items: [], count: 0 };
  }
  merged.sort((a, b) => (b.ts || 0) - (a.ts || 0) || (a._p || 9) - (b._p || 9));
  // 分源配额：先每源保底最新 N 条，再按时间全局补足，单源不超过上限
  const picked = new Set(), perSrc = {};
  merged.forEach(it => { perSrc[it.src] = (perSrc[it.src] || 0); });
  const take = it => { if (picked.has(it) || picked.size >= LIVE_ITEM_CAP) return; if ((perSrc[it.src] || 0) >= LIVE_MAX_PER_SRC) return; picked.add(it); perSrc[it.src] = (perSrc[it.src] || 0) + 1; };
  const floors = {};
  // 每个源至少 LIVE_MIN_PER_SRC 条（按时间排序后取），再按「源×频道」保底 LIVE_MIN_PER_CH 条（国内频道不再挤掉国际/科技）
  merged.forEach(it => { const k = it.src; floors[k] = (floors[k] || 0) + 1; if (floors[k] <= LIVE_MIN_PER_SRC) take(it); });
  const chFloors = {};
  merged.forEach(it => { const k = it.src + '|' + it.ch; chFloors[k] = (chFloors[k] || 0) + 1; if (chFloors[k] <= LIVE_MIN_PER_CH) take(it); });
  merged.forEach(it => take(it));
  const items = merged.filter(it => picked.has(it)).map((it, i) => ({
    id: 'lv' + (i + 1), ch: it.ch, src: it.src, title: it.title, url: it.url,
    time: it.time || it.date || '', date: it.date || '', ts: it.ts || 0,
    summary: it.summary || ''
  }));
  const chOrder = ['要闻', '滚动', '国内', '国际', '外交', '国防', '军事', '台海', '海警', '财经', '科技', '社会', '法治', '政策', '应急'];
  const chCnt = {};
  items.forEach(it => { chCnt[it.ch] = (chCnt[it.ch] || 0) + 1; });
  const channels = [{ id: 'all', name: '全部', n: items.length }].concat(
    Object.keys(chCnt).sort((a, b) => {
      const ia = chOrder.indexOf(a), ib = chOrder.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    }).map(c => ({ id: c, name: c, n: chCnt[c] }))
  );
  // 每源「实际入列」条数（截断到上限后重新统计，避免列表页数字与左侧筛选对不上）
  sources.forEach(s => { s.n = s.ok ? items.filter(it => it.src === s.name).length : 0; });
  return {
    ok: true, fetchedAt: nowStr(), ts: Date.now(), count: items.length,
    rawTotal: raw, dupSkipped: Math.max(0, raw - merged.length), channels, sources, items
  };
}

/* v1.2：联网更新统一入口（手动 / 启动 / 定时共用），带状态记录与来源健康表 */
let lastRefresh = { at: '', ok: false, trigger: '', added: 0, expired: 0, liveCount: 0, ms: 0, err: '', version: '', sourceOk: 0, sourceTotal: 0, sources: [] };
const AUTO_REFRESH_MIN = (() => { const v = process.env.NEWS_AUTO_REFRESH_MIN; const n = Number(v == null ? 30 : v); return Number.isFinite(n) && n > 0 ? Math.min(720, Math.floor(n)) : 0; })();
let autoRefreshTimer = null;

async function runNewsRefresh(trigger) {
  if (newsRefreshBusy) return { ok: false, busy: true, err: '正在联网更新中，请稍候再试' };
  newsRefreshBusy = true;
  const t0 = Date.now();
  try {
    // 1) 强制抓一轮最新实时快讯（同时刷新 /api/live 缓存，页面实时快讯随之更新）
    const data = await fetchLive();
    liveCache = { ts: Date.now(), data };
    if (!data.ok || !data.items || !data.items.length) throw new Error(data.err || '官方源未取到快讯');
    // 2) 筛选适合入包的时政/国际/军事/产业/应急快讯，按板块保底入包并按日期清理过期条目
    const r = autoNews.appendFromLive(data.items, ROOT);
    // 3) 重写 news.js（人工包 news_inbox.json + 自动入包 news_auto.json + 观察矩阵）
    execFileSync(process.execPath, [path.join(ROOT, 'make_news_pack.js')], { cwd: ROOT, encoding: 'utf8', timeout: 20000 });
    let version = '';
    try { const mm = /"version":\s*"([^"]+)"/.exec(fs.readFileSync(path.join(ROOT, 'news.js'), 'utf8')); if (mm) version = mm[1]; } catch (e) {}
    const ms = Date.now() - t0;
    const srcSummary = (data.sources || []).map(s => ({ id: s.id, name: s.name, ok: !!s.ok, n: s.n || 0, err: s.err || '' }));
    const sourceOk = srcSummary.filter(s => s.ok).length;
    lastRefresh = {
      at: nowStr(), ok: true, trigger: trigger || 'manual', added: r.added, expired: r.expired || 0, liveCount: data.count || 0,
      version: version, ms: ms, sourceOk: sourceOk, sourceTotal: srcSummary.length, sources: srcSummary, byCat: r.byCat || {}, autoTotal: r.total, err: ''
    };
    console.log('[' + nowStr() + '] 联网更新新闻 → 实时快讯 ' + data.count + ' 条（触发 ' + (trigger || 'manual') + '）· 自动入包 +' + r.added + ' 条（累计 ' + r.total + '，过期清理 ' + (r.expired || 0) + '）· 多源互证 ' + (r.corroborated || []).length + ' 条 · 同题去重 ' + (r.skipped || 0) + ' 条 · 数据包 ' + version + ' · 源 ' + sourceOk + '/' + srcSummary.length + ' · ' + ms + 'ms');
    return { ok: true, version: version, addedAuto: r.added, autoTotal: r.total, addedKeys: r.keys || [], corroborated: (r.corroborated || []).length, deduped: r.skipped || 0, expired: r.expired || 0, byCat: r.byCat || {}, liveCount: data.count, fetchedAt: data.fetchedAt, sourceOk: sourceOk, sourceTotal: srcSummary.length, sources: srcSummary, ms: ms };
  } catch (e) {
    const ms = Date.now() - t0;
    lastRefresh = Object.assign({}, lastRefresh, { at: nowStr(), ok: false, trigger: trigger || 'manual', ms: ms, err: e.message || String(e) });
    console.log('[' + nowStr() + '] 联网更新新闻失败（触发 ' + (trigger || 'manual') + '）：' + (e.message || e));
    return { ok: false, err: e.message || '联网更新失败', ms: ms };
  } finally {
    newsRefreshBusy = false;
  }
}

function newsStoreStats() {
  try {
    const st = autoNews.loadStore(ROOT);
    const items = st.order.map(k => st.items[k]).filter(x => x && x.date);
    const dates = items.map(x => x.date).sort();
    const byCat = {};
    items.forEach(x => { byCat[x.cat] = (byCat[x.cat] || 0) + 1; });
    return { total: st.order.length, updatedAt: st.updatedAt || '', newest: dates[dates.length - 1] || '', oldest: dates[0] || '', byCat: byCat };
  } catch (e) { return { total: 0, updatedAt: '', newest: '', oldest: '', byCat: {} }; }
}

function startAutoRefresh() {
  if (!AUTO_REFRESH_MIN) { console.log('  定时更新：已关闭（NEWS_AUTO_REFRESH_MIN=0）'); return; }
  const ms = AUTO_REFRESH_MIN * 60000;
  setTimeout(() => { if (!newsRefreshBusy) runNewsRefresh('startup'); }, 3500);
  autoRefreshTimer = setInterval(() => { if (!newsRefreshBusy) runNewsRefresh('timer'); }, ms);
  console.log('  定时更新：每 ' + AUTO_REFRESH_MIN + ' 分钟自动抓取并重写 news.js（启动后先跑一轮；NEWS_AUTO_REFRESH_MIN=0 可关闭）');
}


const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8'
};

function sendJSON(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function serveStatic(res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch (e) { rel = '/'; }
  if (rel === '/' || rel === '') rel = '/' + HOME_FILE;
  const clean = rel.replace(/^\/+/, '');
  // 只允许读取工作目录内的普通文件；隐藏目录、临时脚本与越界路径一律拒绝
  if (!clean || /\.\./.test(clean) || clean.startsWith('.') || /(^|\/)[_.]/.test(clean) || clean.indexOf('\\') >= 0) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('403 禁止访问');
  }
  const file = path.join(ROOT, clean);
  if (file.indexOf(ROOT) !== 0) { res.writeHead(403); return res.end('403'); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('404 未找到：' + clean); }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://' + HOST + ':' + PORT);
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Max-Age': '600',
      'Access-Control-Allow-Private-Network': 'true'
    });
    return res.end();
  }

  /* ---------- 我的收录接口（读取 / 收录 / 移除 / 清空） ---------- */
  if (u.pathname === '/api/collected' && req.method === 'GET') {
    return sendJSON(res, 200, { ok: true, count: collected.length, updatedAt: collectedAt, items: collected });
  }
  if (u.pathname === '/api/collect' || u.pathname === '/api/uncollect') {
    if (req.method !== 'POST') return sendJSON(res, 405, { ok: false, err: '请用 POST' });
    let body;
    try {
      const raw = await readBody(req);
      body = JSON.parse(raw || '{}');
    } catch (e) { return sendJSON(res, 400, { ok: false, err: '请求体无效：' + (e.message || '') }); }
    if (u.pathname === '/api/collect') {
      const rec = normRecord(body.record || body);
      if (!rec) return sendJSON(res, 400, { ok: false, err: '缺少有效的原文链接或标题' });
      const ex = collected.find(x => x.url === rec.url);
      if (ex) return sendJSON(res, 200, { ok: true, exists: true, id: ex.id, count: collected.length });
      if (collected.length >= COLL_MAX) return sendJSON(res, 200, { ok: false, err: '收录已达上限 ' + COLL_MAX + ' 条，请先清理' });
      collected.unshift(rec);
      try { saveCollected(); } catch (e) { collected.shift(); return sendJSON(res, 500, { ok: false, err: '写盘失败：' + e.message }); }
      console.log('[' + nowStr() + '] 收录 → ' + rec.title.slice(0, 30) + '（共 ' + collected.length + ' 条）');
      return sendJSON(res, 200, { ok: true, id: rec.id, count: collected.length, item: rec });
    }
    // 移除：按 id 或 url；body.all === true 时清空全部
    if (body && body.all === true) {
      collected = [];
      try { saveCollected(); } catch (e) { return sendJSON(res, 500, { ok: false, err: '写盘失败：' + e.message }); }
      console.log('[' + nowStr() + '] 清空收录');
      return sendJSON(res, 200, { ok: true, count: 0 });
    }
    const id = cleanStr(body && body.id, 40), url = cleanStr(body && body.url, 600);
    if (!id && !url) return sendJSON(res, 400, { ok: false, err: '缺少 id 或 url' });
    const before = collected.length;
    collected = collected.filter(x => !((id && x.id === id) || (url && x.url === url)));
    if (collected.length !== before) {
      try { saveCollected(); } catch (e) { return sendJSON(res, 500, { ok: false, err: '写盘失败：' + e.message }); }
    }
    return sendJSON(res, 200, { ok: true, removed: before - collected.length, count: collected.length });
  }

  /* ---------- 联网更新新闻：抓 13 个官方源 + 2 个 GitHub 社区源 → 自动入包 → 重写 news.js（页面「更新」按钮 / 定时任务共用） ---------- */
  if (u.pathname === '/api/news/refresh') {
    const out = await runNewsRefresh('manual');
    return sendJSON(res, 200, out);
  }

  if (u.pathname === '/api/news/status') {
    return sendJSON(res, 200, {
      ok: true, autoRefreshMin: AUTO_REFRESH_MIN, lastRefresh: lastRefresh, store: newsStoreStats(),
      version: (() => { try { const mm = /"version":\s*"([^"]+)"/.exec(fs.readFileSync(path.join(ROOT, 'news.js'), 'utf8')); return mm ? mm[1] : ''; } catch (e) { return ''; } })(),
      liveCachedAt: liveCache ? liveCache.ts : 0
    });
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendJSON(res, 405, { ok: false, err: '该路径只支持 GET' });
  }

  if (u.pathname === '/api/health') {
    return sendJSON(res, 200, { ok: true, service: 'websearch', ts: Date.now() });
  }

  if (u.pathname === '/api/live') {
    const fresh = u.searchParams.get('fresh') === '1';
    try {
      if (!fresh && liveCache && Date.now() - liveCache.ts < LIVE_TTL) {
        return sendJSON(res, 200, Object.assign({}, liveCache.data, { cached: true, cacheAge: Date.now() - liveCache.ts }));
      }
      const data = await fetchLive();
      liveCache = { ts: Date.now(), data };
      console.log('[' + nowStr() + '] 实时快讯 → ' + (data.ok ? (data.count + ' 条（原始 ' + data.rawTotal + '，跨源去重 ' + data.dupSkipped + '）') : ('失败：' + data.err)));
      return sendJSON(res, 200, Object.assign({}, data, { cached: false }));
    } catch (e) {
      console.log('[' + nowStr() + '] 实时快讯失败：' + (e.message || e));
      return sendJSON(res, 200, { ok: false, fetchedAt: nowStr(), ts: Date.now(), err: e.message || '实时抓取失败', items: [], channels: [], sources: [] });
    }
  }

  if (u.pathname === '/api/search') {
    const q = (u.searchParams.get('q') || '').trim();
    const pages = Math.min(4, Math.max(1, Number(u.searchParams.get('pages') || 2)));
    if (!q) return sendJSON(res, 200, { ok: false, q, err: '缺少关键词 q' });
    if (q.length > 60) return sendJSON(res, 200, { ok: false, q, err: '关键词过长' });
    try {
      const r = await search(q, pages);
      console.log('[' + nowStr() + '] 联网检索 「' + q + '」 → ' + r.items.length + ' 条' + (r.cached ? '（缓存）' : ''));
      return sendJSON(res, 200, {
        ok: true, q, engine: '360资讯', fetchedAt: nowStr(), cached: r.cached, count: r.items.length, items: r.items
      });
    } catch (e) {
      console.log('[' + nowStr() + '] 联网检索 「' + q + '」 失败：' + e.message);
      return sendJSON(res, 200, { ok: false, q, err: e.message || '联网检索失败' });
    }
  }

  if (u.pathname === '/api/article') {
    const url = (u.searchParams.get('url') || '').trim();
    if (!/^https?:\/\//i.test(url)) return sendJSON(res, 200, { ok: false, url, err: '缺少有效的原文链接 url' });
    try {
      const a = await fetchArticle(url);
      console.log('[' + nowStr() + '] 读全文 「' + String(a.title || '').slice(0, 24) + '」 → ' + a.paragraphs.length + ' 段 / ' + a.chars + ' 字' + (a.cached ? '（缓存）' : ''));
      return sendJSON(res, 200, a);
    } catch (e) {
      console.log('[' + nowStr() + '] 读全文失败 ' + url.slice(0, 80) + '：' + e.message);
      return sendJSON(res, 200, { ok: false, url, err: e.message || '抓取失败' });
    }
  }

  if (u.pathname.indexOf('/api/') === 0) return sendJSON(res, 404, { ok: false, err: '未知接口' });
  return serveStatic(res, u.pathname);
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.log('端口 ' + PORT + ' 已被占用：可能已有一个联网检索服务在运行。');
    console.log('可直接访问 http://' + HOST + ':' + PORT + '/ ，或用 node websearch_server.js <端口> 另起一个。');
    process.exit(1);
  }
  console.error(e);
  process.exit(1);
});

loadCollected();
server.listen(PORT, HOST, () => {
  console.log('全球新闻情报工作台1.0 · 联网检索服务已启动');
  console.log('  接口： http://' + HOST + ':' + PORT + '/api/search?q=关键词 · /api/article?url=原文链接（读全文）');
  console.log('  收录： /api/collected（读取） · POST /api/collect（收录） · POST /api/uncollect（移除）→ ' + COLL_FILE + '（现有 ' + collected.length + ' 条）');
  console.log('  页面： http://' + HOST + ':' + PORT + '/');
  console.log('  目录： ' + ROOT);
  console.log('  更新： /api/news/refresh（手动）· /api/news/status（状态与来源健康表）');
  console.log('按 Ctrl+C 停止');
  startAutoRefresh();
});
