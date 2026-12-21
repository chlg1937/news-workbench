/* 受控标签归一：所有采集 / 生成入口共用，保证 tags 只落在 tag_vocab.json 的受控词表内。
   规则：1) 原文即词表词 → 保留；
        2) 命中 alias 别名表 → 映射为规范词；
        3) 都不命中 → 丢弃并返回在 dropped（审计告警用，不静默改写成自造词）。
   用法：const TAG = require('./tag_norm');
        TAG.normList(['会宁地震', '5.8级', '应急响应二级']) → { tags: ['地震', '应急响应'], dropped: ['5.8级'], mapped: [...] } */
const fs = require('fs');
const path = require('path');

const VOCAB_FILE = path.join(__dirname, 'tag_vocab.json');
let cache = null;

function load() {
  if (cache) return cache;
  const j = JSON.parse(fs.readFileSync(VOCAB_FILE, 'utf8'));
  cache = {
    vocab: new Set(j.tags || []),
    alias: j.alias || {}
  };
  return cache;
}

function normOne(raw) {
  const { vocab, alias } = load();
  const t = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
  if (!t) return { tag: null, why: 'empty' };
  if (vocab.has(t)) return { tag: t, why: 'direct' };
  if (alias[t]) return { tag: alias[t], why: 'alias' };
  return { tag: null, why: 'drop' };
}

/* 把一条目的 tags 归一到词表：去重、保序、截断到 max（默认 5 个，少于 1 个返回空数组由审计告警） */
function normList(list, opt) {
  const max = (opt && opt.max) || 5;
  const tags = [], dropped = [], mapped = [];
  (list || []).forEach(raw => {
    const r = normOne(raw);
    if (r.why === 'drop') { dropped.push(String(raw == null ? '' : raw).trim()); return; }
    if (!r.tag) return;
    if (r.why === 'alias') mapped.push(String(raw).trim() + '→' + r.tag);
    if (tags.indexOf(r.tag) < 0) tags.push(r.tag);
  });
  return { tags: tags.slice(0, max), dropped: dropped, mapped: mapped };
}

module.exports = { load, normOne, normList, VOCAB_FILE };
