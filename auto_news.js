/* 实时快讯 → 自动入包条目（news_auto.json）
 * 用途：页面「更新」按钮 → 本地联网服务 /api/news/refresh → 抓 7 个官方源实时快讯 →
 *      本模块把其中适合入包的时政/国际/军事/财经科技/应急快讯转成标准条目 →
 *      写 news_auto.json → make_news_pack.js 合并 news_inbox.json 后重写 news.js。
 *
 * 口径（与人工深度条目区分，不冒充研判）：
 *   · 只忠实同步官方标题、摘要、来源、发布时间与原文链接，不改写事实；
 *   · 「影响研判」明确标注未作研判，「观察要点」只提示核对原文与后续通报；
 *   · 标签只取 tag_vocab.json 受控词，region / risk / lvl / cat 全部走枚举与规则；
 *   · 按 URL 与归一化标题双重去重，不覆盖人工包与页面内置条目。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const AUTO_FILE = 'news_auto.json';
const AUTO_MAX = 160;          // 自动入包最多保留条数（超出按入列先后淘汰最早的）
const PER_REFRESH = 14;        // 单次刷新最多新入包条数
const FRESH_HOURS = 48;        // 只收近 48 小时的快讯

const VOCAB = (() => {
  try {
    const v = JSON.parse(fs.readFileSync(path.join(__dirname, 'tag_vocab.json'), 'utf8'));
    return new Set(Array.isArray(v.tags) ? v.tags : []);
  } catch (e) { return new Set(); }
})();
const VOCAB_SORTED = Array.from(VOCAB).sort((a, b) => b.length - a.length);

const REGION_OK = ['中国', '美国', '欧洲', '俄乌', '中东', '东亚', '东南亚', '南亚', '非洲', '拉美', '全球', '其他'];
const CAT_CN = { domestic: '国内要闻', policy: '国际新闻', geo: '地缘热点', military: '军事动向', news: '重大新闻', industry: '工业领域' };
const CH_ELIGIBLE = ['要闻', '国内', '国际', '外交', '国防', '军事', '台海', '海警', '财经', '科技', '政策', '应急', '法治'];
const CH_SCORE = { 外交: 60, 海警: 58, 台海: 56, 国防: 56, 军事: 52, 政策: 46, 国际: 42, 应急: 40, 要闻: 38, 财经: 30, 科技: 30, 国内: 28, 法治: 24 };
const SRC_LVL = { '央视新闻': 'A', '中国政府网': 'A', '中国地震局': 'A', '外交部': 'A', '国防部网': 'A', '中国军网': 'A', '中国军网·战区': 'A', '中国海警局': 'A', '国务院台办': 'A', '中国新闻网': 'B', 'GitHub 社区热榜': 'C', 'GitHub 仓库动态': 'C' };
/* 低频官方栏目（海警局 / 台办 / 战区）更新节奏以周计，按 48 小时窗口会永远收不到；
   单独放宽时效窗口：海警 45 天（维权巡航通报按周发布）、台海 21 天、军事 5 天，其余频道仍按 FRESH_HOURS */
const FRESH_HOURS_CH = { 海警: 24 * 45, 台海: 24 * 21, 军事: 120 };

/* 与情报议题无关的软新闻（体育 / 娱乐 / 文旅 / 生活服务等）一律不入包 */
const SOFT_RE = /女篮|男篮|足球|女排|男排|乒乓|羽毛|网球|奥运|亚运|联赛|赛季|球队|球员|球迷|夺冠|演唱会|明星|综艺|电影|票房|电视剧|网红|打卡|美食|旅游列车|风景|美图|摄影|侨法|妈祖|乡村行|走进中国乡村|发丝|大奖|赛事|午评|收评|涨停|跌停|个股|盘面|异动|彩票|开奖|体彩|福彩|手游|电竞|动漫|宠物|穿搭|时尚|家居|装修|菜谱|养生|减肥|整形|婚恋|星座|运势|文艺|合影|思念|晚会|书画|观展|演出|纪录片|论坛|座谈会|研讨会|培训班|读书|访谈|学习贯彻|凝心铸魂|出版发行|重要讲话|引发|高度评价|主持例行记者会|专访|署名文章|贺信|回信|双拥|老兵|军营|军嫂|军属|退役军人|国防教育|征文|演讲|知识竞赛|纪念|缅怀|祭扫|奋楫|扬帆竞渡|精神解读|监测兵|强军文化|军史|红色足迹|红军|长征|峥嵘|奋斗强军|锐评|基层行|记者行|子弟兵|军民鱼水|仪仗|军校|文职|往事|回望|走近|故事|评论员|强军论坛|思想理论|党建|党史|主题教育|党风廉政|助农|扶贫|高考|作弊|征文比赛|法治在线|骗局|如何防护|有哪些危害|公众如何|支招|小贴士|一图|海报|微视频|涨知识|提醒|手把手|带你|记者手记|皮肤|保湿|护肤|脱发|失眠|祛|古籍|特藏|文献资源|申办|申遗|夜读|早读|美文|组图|图集|Vlog|vlog|短视频|微视频|直播|纪录片|特别节目|贺岁|新春|节气|民俗|非遗|味道|老字号|探店|游记|攻略|文物|博物馆|展览|造谣|传谣|辟谣|展在|主题展|成就展|新图景|新篇章|新画卷|蹲点|走笔|见闻|游客|灯会|晨光|景致|芦笙|大熊猫|频道|开播|冰雪行|媒体人|志愿服务|大冬会|盛会|欢庆|喜庆|节庆|缤纷|绝美|美景|风光|爆棚|年味|春节|元宵|端午|中秋|重阳|腊八|小年|雪景|花海|樱花|红叶|银杏|荷花|灯展|庙会|游园|联欢|音乐会|戏曲|春晚|村晚|冬运会|运动会|锦标赛|冠军赛|启幕|大会将在|创新发展大会|产业大会|丰收|致富|白菜|卖树|仿真植物|石膏板|一群人|三十年|影视|WPS|不设防|走进|健康|背后：|重新定义|手记|特写|探访|走访|从严管党治党|管党治党|筑牢胜战根基|告别仪式|重温入党|主题党日|党课|政治工作|先进典型|标兵|事迹报告|文艺演出|文艺晚会|强军思想|宣讲团|读书班/;

/* 军事/国防频道只有涉战备、演训、装备、防卫政策等硬内容才入包（过滤军史、文艺、政治工作类稿件） */
const MIL_RE = /军演|演习|演训|训练|导弹|舰艇|舰|航母|战机|军机|维和|护航|边防|海警|国防部|发言人|预算|防卫|装备|武器|火箭|航天|卫星|兵力|战区|集团军|合成旅|联勤|后勤|动员|部队|陆军|海军|空军|火箭军|武警|雷达|电子战|无人/;
/* 国内/要闻/法治频道只收硬新闻（政策、部委、经济数据、科技工程、灾害应急等），避免生活文旅类软稿入包 */
const HARD_RE = /国务院|中央|部|局|委|办|署|院|会议|部署|政策|规划|意见|方案|办法|条例|规定|通知|标准|审查|监管|发布|印发|出台|实施|启动|建设|开工|建成|投产|通车|下线|贯通|发射|卫星|火箭|技术|研发|突破|首|世界|全国|国家|经济|投资|出口|贸易|产业|制造|装备|能源|电力|电网|新能源|芯片|半导体|算力|人工智能|机器人|汽车|铁路|高铁|港口|航运|航空|航天|灾害|地震|雨雪|冰冻|洪涝|台风|防汛|抗旱|应急|救援|预警|响应|安全|事故|抗议|访问|会晤|会谈|峰会|外交|军事|军演|演习|海警|南海|台海|制裁|关税|股市|A股|央行|利率|汇率|财政|货币|消费|物价|CPI|PPI|就业|医保|粮食|三农|改革|开放|自贸|创新|数据|增长|下降|同比|环比|亿元|万亿|万千瓦|GDP/;
/* 财经/科技频道只收产业、能源、装备、金融数据等硬内容，过滤企业软文与丰收走访类特写 */
const IND_RE = /能源|电力|电网|新能源|光伏|风电|核电|水电|储能|氢能|煤电|煤炭|油气|原油|油价|成品油|芯片|半导体|算力|人工智能|AI|大模型|机器人|汽车|电池|装备|制造|工业|产业|出口|贸易|关税|反倾销|反补贴|金融|银行|证券|保险|基金|债券|股市|A股|期货|汇率|人民币|央行|利率|LPR|贷款|社融|M2|CPI|PPI|财政|税收|专项债|央企|国企|民营经济|科技|研发|创新|航天|卫星|火箭|低空|无人机|高铁|铁路|港口|航运|物流|供应链|稀土|矿产|钢铁|化工|医药|医保|零售|房地产|楼市|房价|数据|投资|项目|工程|基地|装机|电站|机组|下线|投产|首台|首套|国产|自主|突破|专利|标准|监管|审查|发布|印发|规划|方案|试点|科考|深海|极地|气象|海洋/;
const GEO_RE = /南海|台海|台湾|台独|钓鱼岛|仁爱礁|黄岩岛|海警|军演|演习|联合演训|联合训练|导弹|航母|舰队|驱逐舰|护卫舰|战机|军机|国防部|国防|军事|军队|外交部|制裁|关税|出口管制|实体清单|军售|核武|核试验|停火|冲突|袭击|空袭|驻军|防务|北约|安保三文件|防卫费|反击能力|远程武器|军事基地|对峙|封锁|拦截|试射/;
const RISK_HIGH_RE = /战争|开战|空袭|袭击|导弹|核武|核试验|军演|演习|交火|冲突|爆炸|恐袭|恐怖|遇难|身亡|地震|海啸|溃坝|塌方|特大事故|制裁|加征|关税|禁运|出口管制|实体清单|撤侨|断交|驱逐|暴乱|政变|弹劾|停火|军售|军援|对峙|挑衅|封锁|拦截|试射|坠机|沉船|踩踏|红色预警|一级响应|一级防御/;
const RISK_MID_RE = /国务院|中央|会议|部署|印发|发布|出台|新规|条例|办法|指南|通知|意见|规划|政策|方案|计划|标准|审查|监管|处罚|约谈|上调|下调|加息|降息|利率|存款准备金|汇率|预算|拨款|法案|通过|签署|协定|协议|会晤|会谈|访问|出访|磋商|谈判|建立|启动|实施|施行|试点|扩大|开放|禁令|限制|反制|回应|表态|发言人|外交部|国防部|军方|军队|舰|战机|航天|卫星|火箭|发射|能源|原油|油价|电力|电网|芯片|半导体|算力|人工智能|机器人|新能源|汽车|出口|贸易|投资|金融|股市|A股|基金|债券|期货|黄金|气候|碳/;

function normTitle(s) {
  return String(s || '').replace(/[\s\u3000_—\-·,，。.;；:：!！?？'"“”‘’（）()【】\[\]《》<>、|/\\]/g, '').toLowerCase();
}
/* v1.1 跨源互证：标题 2-gram 相似度 + 数字签名 + 48h 时间窗，避免把不同事件误合并 */
function titleSim(a, b) {
  const x = normTitle(a), y = normTitle(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const sig = t => (String(t).match(/\d+(?:\.\d+)?/g) || []).join(',');
  if (sig(x) && sig(y) && sig(x) !== sig(y)) return 0; // 数字 / 年份不同 → 不同事件
  const grams = t => { const g = new Set(); for (let i = 0; i + 2 <= t.length; i++) g.add(t.slice(i, i + 2)); return g; };
  const gx = grams(x), gy = grams(y);
  if (!gx.size || !gy.size) return 0;
  let hit = 0; gx.forEach(g => { if (gy.has(g)) hit++; });
  const jac = hit / (gx.size + gy.size - hit);
  const lo = Math.min(x.length, y.length), hi = Math.max(x.length, y.length);
  const contain = (x.indexOf(y) >= 0 || y.indexOf(x) >= 0) && lo / hi >= 0.62;
  return Math.max(jac, contain ? 0.85 : 0);
}
function sameEvent(a, b, tsA, tsB) {
  if (titleSim(a, b) < 0.56) return false;
  if (tsA && tsB && Math.abs(tsA - tsB) > 48 * 3600 * 1000) return false;
  return true;
}
function orgRoot(s) { return String(s || '').replace(/[·\s].*$/, '').trim(); }
function stampTs(s) {
  if (!s) return 0;
  let t = String(s).trim();
  if (/^\d{2}-\d{2}$/.test(t)) t = new Date(Date.now() + 8 * 3600000).getUTCFullYear() + '-' + t;
  const n = Date.parse(t.replace(' ', 'T') + '+08:00');
  return Number.isFinite(n) ? n : 0;
}
function normUrl(u) {
  return String(u || '').trim().replace(/#.*$/, '').replace(/\/$/, '');
}
function stripTag(s) {
  return String(s || '').replace(/^[【\[（(][^】\]）)]{0,12}[】\]）)]\s*/, '').replace(/\s+/g, ' ').trim();
}
function pickRegion(title, ch) {
  const t = String(title || '');
  // 海警维权执法、国台办涉台发布：按官方口径均属中国（台湾是中国一部分、钓鱼岛是中国固有领土），不按外国地名归类
  if (ch === '海警' || ch === '台海') return '中国';
  if (/台海|台湾|台独|日本|韩国|朝鲜|朝方|韩方|日方|东京|首尔|平壤/.test(t)) return '东亚';
  if (/菲律宾|越南|柬埔寨|泰国|马来西亚|新加坡|印尼|东盟|南海|仁爱礁|黄岩岛|马六甲/.test(t)) return '东南亚';
  if (/印度|巴基斯坦|莫迪|伊斯兰堡|新德里/.test(t)) return '南亚';
  if (/俄乌|俄罗斯|乌克兰|普京|泽连斯基|莫斯科|基辅|黑海/.test(t)) return '俄乌';
  if (/中东|伊朗|以色列|加沙|沙特|叙利亚|胡塞|红海|黎巴嫩|也门|德黑兰|耶路撒冷/.test(t)) return '中东';
  if (/美国|美方|特朗普|白宫|美联储|五角大楼|国会|华盛顿/.test(t)) return '美国';
  if (/欧盟|欧洲|英国|法国|德国|意大利|塞尔维亚|芬兰|波兰|北约|白俄罗斯|卢卡申科|布鲁塞尔/.test(t)) return '欧洲';
  if (/非洲|苏丹|索马里|吉布提|埃塞俄比亚|尼日利亚|肯尼亚/.test(t)) return '非洲';
  if (/拉美|委内瑞拉|巴西|阿根廷|墨西哥|马杜罗|古巴|智利|秘鲁/.test(t)) return '拉美';
  if (/中国|我国|全国|中央|国务院|国家|习近平|李强|王沪宁|赵乐际|蔡奇|丁薛祥|中方|我军|战区|集团军|部队|空军|海军|陆军|火箭军|武警|市场监管总局|工信部|发改委|财政部|商务部|央行|人民银行|证监会|国家能源局|国家医保局|交通运输部|教育部|科技部|水利部|农业农村部|北京|上海|广东|各地/.test(t)) return '中国';
  if (ch === '国内' || ch === '要闻' || ch === '政策' || ch === '法治') return '中国';
  return '全球';
}
function pickCat(title, ch, region) {
  const t = String(title || '');
  if (ch === '海警') return 'geo';
  if (ch === '台海') return GEO_RE.test(t) ? 'geo' : 'policy';
  if (ch === '国防' || ch === '军事') return 'military';
  if (ch === '外交') return GEO_RE.test(t) ? 'geo' : 'policy';
  if (ch === '国际') return GEO_RE.test(t) ? 'geo' : 'policy';
  if (ch === '要闻' || ch === '国内') return region === '中国' ? 'domestic' : 'policy';
  if (ch === '政策') return 'domestic';
  if (ch === '财经' || ch === '科技') return 'industry';
  if (ch === '应急') return 'domestic'; // 应急类并入国内要闻，不再单设「重大新闻」
  if (ch === '法治') return 'domestic';
  return 'domestic';
}
function pickRisk(title, cat) {
  const t = String(title || '');
  if (RISK_HIGH_RE.test(t)) return 'high';
  if (cat === 'news') return 'mid';
  if (RISK_MID_RE.test(t)) return 'mid';
  return 'low';
}
function pickTags(title, region, ch, src) {
  const t = String(title || '');
  const isGh = /^GitHub/.test(String(src || ''));
  const out = [];
  const push = w => { if (w && VOCAB.has(w) && out.indexOf(w) < 0 && out.length < 6) out.push(w); };
  VOCAB_SORTED.forEach(w => { if (out.length < 5 && t.indexOf(w) >= 0) push(w); });
  const regTag = { 中国: '中国', 美国: '美国', 欧洲: '欧洲', 俄乌: '俄乌', 中东: '中东', 东亚: '东亚', 东南亚: '东南亚', 南亚: '巴基斯坦', 非洲: '非洲', 拉美: '拉美' }[region];
  push(regTag);
  if (ch === '政策') push('政策法规');
  if (ch === '应急' || ch === '地震') { push('应急管理'); push('地震'); }
  if (ch === '外交') push('多边外交');
  if (ch === '海警') push('海警');
  if (ch === '台海') push('台海');
  if (/钓鱼岛/.test(t)) push('钓鱼岛');
  if (/中印|印度|加勒万/.test(t)) push('中印边界');
  if (/台湾|台海|台独|金门/.test(t)) push('台海');
  if (ch === '财经' || ch === '科技') push('新质生产力');
  if (isGh) { push('GitHub'); push('开源'); }
  if (out.length < 2) { push('时政'); push('政策法规'); }
  return out.slice(0, 6);
}

/* 方向标注（sub）：把自动条目挂到地图热点/关注方向，供热点计数、追踪线索与每日简报归并 */
function pickSub(title, ch, cat) {
  const t = String(title || '');
  if (/钓鱼岛|尖阁/.test(t)) return '钓鱼岛';
  if (/中印|印度|加勒万|西部战区|西藏军区|边防/.test(t)) return '中印边界';
  if (/台海|台湾|台独|金门|两岸|国台办/.test(t)) return '台海方向';
  if (/黄岩岛|仁爱礁|南沙|三沙|岛礁/.test(t)) return '南海岛礁';
  if (/南海|东盟|菲律宾|越南|马尼拉/.test(t)) return '南海航道';
  if (/霍尔木兹|伊朗|原油|油价|OPEC|EIA|WTI|布油|油轮/.test(t)) return '霍尔木兹';
  if (/红海|胡塞|也门|曼德海峡|加沙|以色列/.test(t)) return '中东';
  if (/俄乌|乌克兰|俄罗斯|黑海/.test(t)) return '俄乌';
  if (/朝鲜|韩国|日本|西太平洋|印太/.test(t)) return '东亚';
  if (/欧盟|CBAM|碳边境|欧洲/.test(t)) return '欧盟';
  if (/美国|美方|特朗普|白宫/.test(t)) return '美国';
  if (/非洲|苏丹|索马里/.test(t)) return '非洲';
  if (/拉美|委内瑞拉|巴西|阿根廷/.test(t)) return '拉美';
  if (cat === 'military') return '军事动向';
  if (cat === 'industry') return '产业财经';
  if (cat === 'domestic') return '国内要闻';
  if (ch === '外交') return '外交';
  return '';
}

/* 官方表述归一（2026-12-24）：部分源稿用简称（如「美总统」），自动入包前按官方规范补全，避免简称进库 */
function officialFix(s) {
  let t = String(s || '');
  if (!t) return t;
  const reps = [
    [/美总统/g, '美国总统'], [/俄总统/g, '俄罗斯总统'], [/乌总统/g, '乌克兰总统'], [/以总理/g, '以色列总理'],
    [/美副总统/g, '美国副总统'], [/美防长/g, '美国国防部长'], [/美财长/g, '美国财政部长'], [/美防部(?!长)/g, '美国国防部'], [/美财政部/g, '美国财政部'],
    [/俄外长/g, '俄罗斯外长'], [/俄防长/g, '俄罗斯国防部长'], [/俄国防部/g, '俄罗斯国防部'],
    [/德外长/g, '德国外长'], [/乌总理/g, '乌克兰总理'], [/乌外长/g, '乌克兰外长'], [/乌防长/g, '乌克兰国防部长'],
    [/美国务卿/g, '美国国务卿'], [/美务卿/g, '美国国务卿'], [/沙特主导联军/g, '沙特主导的多国联军'],
    [/伊朗革命卫队/g, '伊朗伊斯兰革命卫队'], [/(?<!伊斯兰)革命卫队/g, '伊斯兰革命卫队'],
    [/国务委员长(?!会)/g, '国务委员会委员长'],
    [/埃森科特/g, '艾森科特'], [/泽伦斯基/g, '泽连斯基']
  ];
  reps.forEach(([re, to]) => { t = t.replace(re, to); });
  t = t.replace(/(也门)?胡塞武装/, function (m, y) { return y ? m : '也门胡塞武装'; });
  t = t.replace(/(?:共建「?)?一带一路」?/g, '共建「一带一路」');
  t = t.replace(/(?:台湾「?)?中央社」?/g, '台湾「中央社」');
  return t;
}

/* 单条实时快讯 → 标准条目 raw（与 news_inbox.json 的条目结构一致，供 make_news_pack 合并） */
function toAutoRaw(it, key) {
  if (!it || !it.title || !/^https?:\/\//i.test(it.url || '')) return null;
  const ch = it.ch || '要闻';
  const title = officialFix(stripTag(it.title).slice(0, 120));
  if (!title || SOFT_RE.test(title)) return null;
  const region = pickRegion(title, ch);
  if (REGION_OK.indexOf(region) < 0) return null;
  const cat = pickCat(title, ch, region);
  const risk = pickRisk(title, cat);
  const lvl = SRC_LVL[it.src] || 'B';
  let dateFull = (it.date && /^\d{4}-\d{2}-\d{2}$/.test(it.date)) ? it.date : ((it.time || '').slice(0, 10) || '');
  // 日期兜底：源站日期字段偶有截断（如只给到月份），统一按时间戳（东八区）补全，避免 key 畸形成 u12lv01
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateFull) && it.ts) {
    const d = new Date(Number(it.ts) + 8 * 3600000);
    dateFull = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
  }
  const mmdd = dateFull ? dateFull.slice(5, 10) : '';
  if (!/^\d{2}-\d{2}$/.test(mmdd)) return null;
  const srcName = it.src || '官方发布';
  const sum = officialFix(String(it.summary || '').replace(/\s+/g, ' ').trim().slice(0, 180)).slice(0, 180);
  const progress = sum ? (/[。！？.!?]$/.test(sum) ? sum : sum + '。') : (srcName + ' ' + (it.time || dateFull) + ' 发布快讯：' + title + '。');
  const raw = {
    cat: cat,
    region: region,
    date: mmdd,
    risk: risk,
    lvl: lvl,
    title: title,
    lede: sum || (srcName + ' ' + dateFull + ' 消息，' + title + '。'),
    secs: [
      ['事件进展', progress],
      ['影响研判', '实时快讯自动入列，仅同步官方标题与摘要，未作研判。'],
      ['观察要点', '关注后续官方通报与权威媒体报道，可点开原文核对。']
    ],
    meta: [
      ['时间', it.time || dateFull],
      ['主体', srcName],
      ['影响维度', CAT_CN[cat] + ' / ' + ch],
      ['风险等级', risk === 'high' ? '高' : risk === 'mid' ? '中' : '低'],
      ['信源等级', lvl + ' · ' + srcName]
    ],
    tags: pickTags(title, region, ch, it.src),
    src: [{ l: lvl, org: srcName, ch: '实时快讯 · ' + ch, u: normUrl(it.url) }],
    snote: /^GitHub/.test(srcName)
      ? '本条由「更新」联网抓取自动入列，来自 GitHub 官方 API 呈现的社区仓库热榜 / 开发者 release（' + dateFull + '）。社区自发布内容，非官方新闻事实；仅同步原标题与摘要，未作研判，可点开链接核对。'
      : '本条由「更新」联网抓取自动入列，依据 ' + srcName + ' 于 ' + dateFull + ' 发布的公开报道，链接可核对原文；仅同步标题与摘要，未作研判。',
    auto: 1,
    checkedAt: it.time || dateFull
  };
  const subDir = pickSub(title, ch, cat);
  if (subDir) raw.sub = subDir; else if (ch === '政策') raw.sub = '政策法规';
  return raw;
}

function loadStore(root) {
  root = root || __dirname;
  try {
    const j = JSON.parse(fs.readFileSync(path.join(root, AUTO_FILE), 'utf8'));
    if (j && j.items && typeof j.items === 'object') {
      Object.keys(j.items).forEach(k => {
        const r = j.items[k];
        if (r && r.cat === 'news') r.cat = (r.region === '中国' ? 'domestic' : 'policy');
      });
      return { updatedAt: j.updatedAt || '', order: Array.isArray(j.order) ? j.order.filter(k => j.items[k]) : Object.keys(j.items), items: j.items };
    }
  } catch (e) { /* 首次运行无文件 */ }
  return { updatedAt: '', order: [], items: {} };
}
function saveStore(root, st) {
  const file = path.join(root, AUTO_FILE);
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(st, null, 1), 'utf8');
  fs.renameSync(tmp, file);
}

/* 从实时快讯中挑选值得入包的条目（未在人工包 / 自动包出现过的、近 48 小时的） */
function pickCandidates(items, existing, now) {
  const exUrl = existing.urls || new Set(), exTitle = existing.titles || new Set();
  now = now || Date.now();
  const out = [];
  (items || []).forEach(it => {
    if (!it || !it.title || !/^https?:\/\//i.test(it.url || '')) return;
    if (CH_ELIGIBLE.indexOf(it.ch) < 0) return;
    const title = stripTag(it.title);
    if (title.length < 8 || SOFT_RE.test(title)) return;
    if ((it.ch === '国防' || it.ch === '军事') && !MIL_RE.test(title)) return;
    if ((it.ch === '国内' || it.ch === '要闻' || it.ch === '法治') && !HARD_RE.test(title)) return;
    if ((it.ch === '财经' || it.ch === '科技') && !IND_RE.test(title)) return;
    const u = normUrl(it.url), nt = normTitle(title);
    if (!nt || exUrl.has(u) || exTitle.has(nt)) return;
    const ts = Number(it.ts) || (it.time ? Date.parse(String(it.time).replace(' ', 'T') + '+08:00') : 0) || 0;
    // GitHub 社区源：热榜按近 7 日活跃、release 按近 30 日发布抓取，单独放宽窗口；其余源口径不变
    const fh = /^GitHub/.test(String(it.src || '')) ? (24 * 30) : (FRESH_HOURS_CH[it.ch] || FRESH_HOURS);
    if (ts && now - ts > fh * 3600 * 1000) return;
    const region = pickRegion(title, it.ch), cat = pickCat(title, it.ch, region), risk = pickRisk(title, cat);
    let score = CH_SCORE[it.ch] || 20;
    // GitHub 社区源是「科技竞争」主线的一手开源信号，优先入包（每批仍受 PER_REFRESH 限制）
    if (/^GitHub/.test(String(it.src || ''))) score += 45;
    if (risk === 'high') score += 16; else if (risk === 'mid') score += 6;
    if (region !== '全球' && region !== '其他') score += 5;
    if (it.summary) score += 5;
    if (title.length >= 12) score += 3;
    out.push({ it: it, nt: nt, u: u, ts: ts, score: score });
  });
  out.sort((a, b) => (b.score - a.score) || (b.ts - a.ts));
  return out;
}

/* 追加：抓取结果 → news_auto.json（原子写），返回 { added, total, keys } */
function appendFromLive(items, root, opts) {
  root = root || __dirname; opts = opts || {};
  const st = loadStore(root);
  // 清理历史自动条目里不符合口径的（口径收紧后自动淘汰）
  st.order = st.order.filter(k => {
    const r = st.items[k];
    if (!r || !r.title || !/^\d{2}-\d{2}$/.test(r.date || '')) { delete st.items[k]; return false; }
    if (!/^u\d{4}lv\d+$/.test(k)) { delete st.items[k]; return false; }
    if (SOFT_RE.test(r.title)) { delete st.items[k]; return false; }
    if (r.cat === 'military' && !MIL_RE.test(r.title)) { delete st.items[k]; return false; }
    if (r.cat === 'domestic' && !HARD_RE.test(r.title)) { delete st.items[k]; return false; }
    if (r.cat === 'industry' && !IND_RE.test(r.title)) { delete st.items[k]; return false; }
    return true;
  });
  const urls = new Set(), titles = new Set();
  st.order.forEach(k => {
    const r = st.items[k]; if (!r) return;
    (r.src || []).forEach(s => { if (s && s.u) urls.add(normUrl(s.u)); });
    titles.add(normTitle(r.title));
  });
  // 人工包（news_inbox.json）已有的链接 / 标题不重复入包
  try {
    const inbox = JSON.parse(fs.readFileSync(path.join(root, 'news_inbox.json'), 'utf8'));
    Object.keys(inbox.articles || {}).forEach(k => {
      const r = inbox.articles[k] || {};
      if (r.title) titles.add(normTitle(r.title));
      (r.secs ? (r.src || []) : []).forEach(s => { if (s && s.u) urls.add(normUrl(s.u)); });
    });
  } catch (e) { /* 无人工包时忽略 */ }
  // v1.1 已有条目索引（自动包 + 人工收件箱 + 上一版 news.js），用于跨源互证与相似标题去重
  const evIndex = [];
  function addIndex(key, title, srcArr, ts) {
    if (!title) return;
    evIndex.push({ key: key, title: title, src: Array.isArray(srcArr) ? srcArr : [], ts: ts || 0 });
  }
  st.order.forEach(k => {
    const r = st.items[k]; if (!r) return;
    addIndex(k, r.title, r.src, stampTs(r.checkedAt || r.date));
  });
  try {
    const inbox = JSON.parse(fs.readFileSync(path.join(root, 'news_inbox.json'), 'utf8'));
    Object.keys(inbox.articles || {}).forEach(k => {
      const r = inbox.articles[k] || {};
      addIndex(k, r.title, r.src, stampTs(r.date));
    });
  } catch (e) { /* 无人工包时忽略 */ }
  try {
    const txt = fs.readFileSync(path.join(root, 'news.js'), 'utf8');
    const j = JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1));
    Object.keys(j.articles || {}).forEach(k => {
      const r = j.articles[k]; if (!r || !r.title) return;
      addIndex(k, r.title, r.src, stampTs(r.checkedAt || r.date));
    });
  } catch (e) { /* 无更新包时忽略 */ }
  const cands = pickCandidates(items, { urls: urls, titles: titles }, opts.now || Date.now());
  const limit = Math.max(1, Math.min(PER_REFRESH, opts.limit || PER_REFRESH));
  const usedKeys = new Set(Object.keys(st.items));
  try { fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8').replace(/"((?:d|m|i|g|u|p|ny)\d+[a-z0-9]?)"\s*:\s*\{/g, (m, k) => { usedKeys.add(k); return m; }); } catch (e) {}
  const addedKeys = [], corroborated = [];
  let skipped = 0;
  for (let i = 0; i < cands.length && addedKeys.length < limit; i++) {
    const c = cands[i];
    const raw0 = toAutoRaw(c.it, '');
    if (!raw0) continue;
    // 同事件判定：命中人工包 / 已有自动条目 → 不同源则并入信源（多源印证），同源则去重跳过
    const hitEv = evIndex.find(e => sameEvent(e.title, c.it.title, e.ts, c.ts));
    if (hitEv) {
      const target = st.items[hitEv.key];
      const srcOrg = orgRoot(c.it.src);
      const dupOrg = hitEv.src.some(s => orgRoot(s && s.org) === srcOrg);
      const dupUrl = hitEv.src.some(s => s && s.u && normUrl(s.u) === c.u);
      if (target && !dupOrg && !dupUrl && (target.corrob || 1) < 6) {
        target.src.push({ l: SRC_LVL[c.it.src] || 'B', org: c.it.src, ch: '多源印证 · ' + (c.it.ch || '要闻'), u: c.u });
        target.corrob = (target.corrob || 1) + 1;
        target.corrobSrc = (target.corrobSrc || [(target.src[0] && target.src[0].org) || srcOrg]).concat(c.it.src);
        target.snote = String(target.snote || '').replace(/另经 \d+ 家来源互证[^。]*。/, '') +
          '另经 ' + target.corrob + ' 家来源互证：' + target.corrobSrc.join('、') + '。';
        hitEv.src = target.src;
        corroborated.push(hitEv.key);
      } else skipped++;
      continue;
    }
    // key：u + 日期 MMDD + lv + 序号（满足 u\d{4}[a-z0-9]+ 规范，且不与人工包撞 key）
    const dm = raw0.date.replace('-', '');
    let seq = 1, key = '';
    do { key = 'u' + dm + 'lv' + String(seq).padStart(2, '0'); seq++; } while (usedKeys.has(key) || st.items[key]);
    usedKeys.add(key); titles.add(c.nt); urls.add(c.u);
    st.items[key] = raw0; st.order.push(key); addedKeys.push(key);
    addIndex(key, raw0.title, raw0.src, c.ts);
  }
  while (st.order.length > AUTO_MAX) {
    const old = st.order.shift();
    delete st.items[old];
  }
  if (addedKeys.length) {
    st.updatedAt = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }).slice(0, 16);
    saveStore(root, st);
  }
  return { added: addedKeys.length, keys: addedKeys, corroborated: corroborated, skipped: skipped, total: st.order.length };
}

module.exports = { toAutoRaw, officialFix, titleSim, sameEvent, orgRoot, pickRegion, pickCat, pickRisk, pickTags, pickSub, pickCandidates, appendFromLive, loadStore, saveStore, REGION_OK, AUTO_MAX, PER_REFRESH, VOCAB, FRESH_HOURS_CH };

/* 命令行自检：node auto_news.js sample.json [limit] —— 只打印将要入包的条目，不写文件 */
if (require.main === module) {
  const f = process.argv[2];
  if (!f) { console.log('用法：node auto_news.js <实时快讯JSON文件> [limit]（只预览，不写盘）'); process.exit(0); }
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  const items = Array.isArray(j) ? j : (j.items || []);
  const cands = pickCandidates(items, { urls: new Set(), titles: new Set() });
  const n = Number(process.argv[3] || PER_REFRESH);
  cands.slice(0, n).forEach((c, i) => {
    const raw = toAutoRaw(c.it, '');
    if (!raw) return;
    console.log(String(i + 1).padStart(2, '0'), raw.cat.padEnd(8), raw.region, raw.risk.padEnd(4), raw.lvl, '|', raw.title.slice(0, 34), '|', raw.tags.join('/'));
  });
  console.log('候选 ' + cands.length + ' 条，预览 ' + Math.min(n, cands.length) + ' 条');
}
