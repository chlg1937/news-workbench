/* 生成外置新闻更新包 news.js —— 数据来自官方信源真实报道 */
const fs = require('fs');
const path = require('path');
const TAG = require(path.join(__dirname, 'tag_norm'));

function art(o) {
  return {
    cat: o.cat, region: o.region, date: o.date, risk: o.risk || 'low', lvl: o.lvl || 'A',
    title: o.title, lede: o.lede,
    secs: [
      ['事件进展', o.progress],
      ['影响研判', o.judge],
      ['观察要点', o.watch]
    ],
    meta: [
      ['时间', o.metaTime || '2026-' + o.date],
      ['主体', o.actor],
      ['影响维度', o.dim],
      ['风险等级', o.risk === 'high' ? '高' : o.risk === 'mid' ? '中' : '低'],
      ['信源等级', o.lvl + ' · ' + o.org]
    ],
    tags: o.tags,
    src: [{ l: o.lvl, org: o.org, ch: o.ch, u: o.url }],
    snote: '本条依据 ' + o.org + ' 于 2026-' + o.date + ' 发布的公开报道整理，链接可核对原文。',
    fresh: 1
  };
}

function stampCN() {
  const d = new Date(Date.now() + 8 * 3600000);
  const p = n => String(n).padStart(2, '0');
  return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes());
}
function normTitle(s) {
  return String(s || '').replace(/[\s_\p{P}\p{S}]/gu, '').toLowerCase();
}
function coerceArticle(k, raw) {
  if (!raw || !raw.title) return null;
  let a;
  if (raw.secs && raw.meta && raw.src) {
    a = Object.assign({}, raw);
  } else {
    a = art(Object.assign({ date: raw.date || stampCN().slice(5, 10) }, raw));
  }
  a.cat = a.cat || 'domestic';
  // 旧「重大新闻」分类已取消：中国相关并入国内要闻，其余并入国际新闻
  if (a.cat === 'news') a.cat = (a.region === '中国' ? 'domestic' : 'policy');
  a.region = a.region || '—';
  a.date = a.date || stampCN().slice(5, 10);
  a.risk = a.risk || 'low';
  a.lvl = a.lvl || 'B';
  a.tags = TAG.normList(Array.isArray(a.tags) ? a.tags : []).tags;
  a.src = Array.isArray(a.src) && a.src.length ? a.src : [{ l: a.lvl, org: '公开信源', ch: '原文链接待补', u: '' }];
  if (raw.chain && !a.chain) a.chain = raw.chain;
  a.fresh = 1;
  a.checkedAt = stampCN();
  return a;
}
function addKey(keys, cat, k) {
  if (!cat) return;
  if (!keys[cat]) keys[cat] = [];
  if (keys[cat].indexOf(k) < 0) keys[cat].push(k);
}

const A = {
  u1211a: art({ cat:'domestic', region:'中国', date:'12-11', risk:'mid', lvl:'A',
    title:'中央经济工作会议在京举行，部署明年经济工作',
    lede:'中央经济工作会议 12 月 9 日至 10 日在北京举行，习近平出席会议并发表重要讲话。会议提出培育和激发内需潜力、构建就业友好型发展方式、推进“人工智能+”行动、加快“十五五”规划 109 项重大工程和“六张网”建设，并强调统筹发展和安全。',
    progress:'会议 12 月 9—10 日在北京举行，明确明年经济工作重点：提高居民收入、优化消费品以旧换新、加快培育银发经济等新增长点；出台全国统一大市场建设“一个条例、三张清单”；构建房地产发展新模式，控增量、去库存。',
    judge:'会议把扩大内需列为首要问题，并以居民增收与重大工程投资双轮驱动稳增长；“人工智能+”和统一大市场建设进入落地阶段，对产业升级与消费预期均有牵引作用。',
    watch:'关注“十五五”109 项重大工程与“六张网”的项目清单、统一大市场条例与三张清单的出台节奏、房地产新模式配套政策。',
    actor:'中共中央、国务院', dim:'宏观经济 / 消费 / 投资 / 产业政策', tags:['中央经济工作会议','扩大内需','人工智能+','十五五'],
    org:'央视网 · 时政新闻眼', ch:'2026-12-11 明年经济工作部署解读', url:'https://news.cctv.com/2026/12/11/ARTI23zKavTs3i3H40LoFfnj261211.shtml' }),

  u1211b: art({ cat:'domestic', region:'中国', date:'12-11', lvl:'A',
    title:'我国汽车 1—11 月出口首次突破 1000 万辆',
    lede:'中国汽车工业协会消息，今年 1 至 11 月我国汽车出口 1030.3 万辆，首次突破 1000 万辆，其中新能源汽车出口占比过半，实现数量与结构双突破。',
    progress:'中汽协 12 月 10 日发布数据，前 11 个月汽车出口 1030.3 万辆，新能源汽车出口占比超过一半，出口结构由数量扩张转向结构优化。',
    judge:'汽车出海提前跨过千万辆门槛，且新能源占比过半，说明我国汽车产业在全球市场的竞争优势正从成本转向技术与产业链完整度。',
    watch:'关注全年出口最终数据、新能源汽车出口占比变化、主要出口目的地贸易政策与本地化产能布局。',
    actor:'中国汽车工业协会', dim:'汽车出口 / 新能源汽车 / 外贸', tags:['汽车出口','新能源汽车','千万辆','外贸'],
    org:'央视新闻 · 早啊新闻来了', ch:'2026-12-11 汽车出口突破千万辆', url:'https://ysxw.cctv.cn/article.html?toc_style_id=feeds_default&item_id=15806256485497982159&channelId=1119' }),

  u1211c: art({ cat:'domestic', region:'中国', date:'12-11', lvl:'A',
    title:'世界最大直径高铁盾构隧道崇太长江隧道贯通',
    lede:'12 月 10 日，世界最大直径高铁盾构隧道——崇太长江隧道贯通。隧道全长 14.25 公里，连接上海崇明区与江苏太仓市，建成通车后将首次实现高铁过江不减速。',
    progress:'崇太长江隧道 12 月 10 日贯通，全长 14.25 公里，为沪渝蓉高铁沪宁段关键控制性工程，直径居世界高铁盾构隧道首位。',
    judge:'贯通意味着高铁过江不再降速的技术路径得到验证，对长三角一体化交通和超大直径盾构装备产业链均有标志性意义。',
    watch:'关注隧道后续铺轨与联调进度、全线通车时间、超大直径盾构装备国产化率。',
    actor:'中国铁路 / 沪渝蓉高铁建设单位', dim:'重大工程 / 轨道交通 / 装备制造', tags:['崇太长江隧道','高铁盾构','重大工程'],
    org:'央视新闻 · 早啊新闻来了', ch:'2026-12-11 崇太长江隧道贯通', url:'https://ysxw.cctv.cn/article.html?toc_style_id=feeds_default&item_id=15806256485497982159&channelId=1119' }),

  u1211d: art({ cat:'domestic', region:'中国', date:'12-11', lvl:'A',
    title:'医保局：前 11 月跨省异地就医直接结算惠及 3.4 亿人次',
    lede:'国家医保局数据显示，2026 年 1—11 月全国跨省异地就医直接结算 3.4 亿人次，减少群众垫付 2007.58 亿元；职工医保个人账户省内家庭共济金额达 574.78 亿元。',
    progress:'国家医保局公布最新数据，跨省直接结算 3.4 亿人次、减少垫付逾 2000 亿元，职工医保个账省内家庭共济金额 574.78 亿元。',
    judge:'跨省结算规模持续扩大，反映医保全国统筹与公共服务均等化推进成效；家庭共济盘活个账沉淀资金，提升医保使用效率。',
    watch:'关注医保法 2027 年 1 月 1 日施行后的配套细则、跨省结算目录扩围、家庭共济范围是否进一步放宽。',
    actor:'国家医保局', dim:'医疗保障 / 民生 / 公共服务', tags:['医保','跨省结算','家庭共济','民生'],
    org:'国家医保局 / 央视新闻', ch:'2026-12-11 医保结算数据发布', url:'https://finance.sina.cn/2026-12-11/detail-inkctemu6014216.d.html' }),

  u1211e: art({ cat:'domestic', region:'中国', date:'12-11', lvl:'A',
    title:'我国牵头制定的榨菜国际标准正式发布实施',
    lede:'近日，由我国牵头制定的榨菜国际标准正式发布实施，这是我国在果蔬及其制品领域发布的第 3 项国际标准。',
    progress:'我国牵头制定的榨菜国际标准正式发布实施，为果蔬制品领域第 3 项由中国主导的国际标准。',
    judge:'中国传统特色食品从国内标准走向国际标准，有助于提升出口话语权与产业规范度，也是标准国际化的可复制样本。',
    watch:'关注该标准在主要进口国的采信情况、后续果蔬制品国际标准立项。',
    actor:'国家标准委 / 相关行业协会', dim:'国际标准 / 食品 / 贸易', tags:['国际标准','榨菜','食品标准'],
    org:'央视新闻 · 早啊新闻来了', ch:'2026-12-11 榨菜国际标准发布', url:'https://ysxw.cctv.cn/article.html?toc_style_id=feeds_default&item_id=15806256485497982159&channelId=1119' }),

  u1211f: art({ cat:'domestic', sub:'政策法规', region:'中国', date:'12-11', lvl:'A',
    title:'国家体育总局印发《奥运争光计划纲要（2026—2035 年）》',
    lede:'国家体育总局印发《奥运争光计划纲要（2026—2035 年）》，提出到 2035 年优势项目与基础大项、“三大球”、夏冬项目全面均衡发展，并强化国家队管理与反兴奋剂、治理“饭圈”乱象。',
    progress:'纲要明确 2035 年目标，提出加强国家队训练、参赛、反兴奋剂及自媒体管理，规范运动员广告代言，综合治理竞技体育领域“饭圈”乱象。',
    judge:'这是未来十年竞技体育发展的顶层文件，既强调优势项目巩固，也补上基础大项与“三大球”短板，同时把队伍治理与商业行为规范纳入制度框架。',
    watch:'关注各运动项目实施方案、国家队管理办法修订、商业代言规范细则。',
    actor:'国家体育总局', dim:'体育政策 / 竞技体育 / 治理', tags:['奥运争光计划','体育总局','政策法规'],
    org:'国家体育总局 / 央视新闻', ch:'2026-12-11 奥运争光计划纲要印发', url:'https://finance.sina.cn/2026-12-11/detail-inkctemu6014216.d.html' }),

  u1211g: art({ cat:'policy', region:'东亚', date:'12-11', risk:'high', lvl:'A',
    title:'日本在北海道部署远程导弹，外交部：以“防卫”为名行军事扩张之实',
    lede:'12 月 11 日外交部例行记者会上，发言人毛宁就日本在北海道部署长距离进攻导弹表示，此举明显超出“专守防卫”范畴，敦促日方立即停止加剧地区紧张和军事对立的行为。',
    progress:'日本 12 月 11 日在北海道部署长距离进攻导弹；外交部发言人毛宁当天回应称，日方以“防御”为名提升进攻能力，暴露再军事化动向，中方高度关切并敦促停止。',
    judge:'日本远程打击能力部署与安保战略调整同步推进，正在改变东北亚安全态势；“专守防卫”原则被实质突破，可能引发地区军技与部署的连锁反应。',
    watch:'关注日本安保战略草案最终文本、远程导弹部署规模与位置、俄方与美方回应、中方后续外交与军事应对。',
    actor:'中国外交部 / 日本防卫省', dim:'地区安全 / 日本军事 / 中日关系', tags:['日本','远程导弹','北海道','专守防卫'],
    org:'央视新闻 / 腾讯新闻', ch:'2026-12-11 外交部例行记者会', url:'https://news.qq.com/rain/a/20261211A0D8NC00' }),

  u1211h: art({ cat:'policy', region:'中东', date:'12-11', risk:'mid', lvl:'A',
    title:'以色列新一届政府通过议会信任投票，埃森科特出任总理',
    lede:'以色列新一届政府通过议会信任投票，埃森科特宣誓就任总理。此前相关组阁进程持续数周，新政府将面对加沙与黎巴嫩方向的持续安全压力。',
    progress:'以色列新一届政府通过议会信任投票，埃森科特出任总理，组阁进程落地。',
    judge:'新政府上台意味着以色列在加沙与北部战线的政策将进入新的执行期，地区冲突走向仍取决于安全内阁的組成人选与后续军事部署。',
    watch:'关注新政府关键部长人选、加沙停火谈判立场、对黎巴嫩与伊朗的政策表述。',
    actor:'以色列议会 / 埃森科特政府', dim:'中东局势 / 以色列政治', tags:['以色列','组阁','埃森科特'],
    org:'央视新闻 · 国际速递', ch:'2026-12-11 以色列新政府通过信任投票', url:'http://www.shhjyg.com/shaqjyg/shaqjyg/xwdt/u1ai2475.html' }),

  u1211i: art({ cat:'policy', region:'俄乌', date:'12-11', risk:'mid', lvl:'A',
    title:'普京年度记者会：发展对华关系是俄外交优先方向',
    lede:'俄罗斯总统普京 12 月 10 日举行年度记者会，持续约 4 小时，谈及俄乌冲突、俄中关系等话题。他表示发展对华关系是俄外交优先方向之一，并再次邀请泽连斯基赴莫斯科对话。',
    progress:'普京 10 日举行约 4 小时年度记者会，表示俄方将回应乌方袭船行为，再次邀请泽连斯基赴莫斯科对话，并强调对华关系优先级。',
    judge:'俄方在年度记者会上同时释放对乌强硬与对华重视的信号，说明其外交重心在西方压力持续背景下进一步向东倾斜。',
    watch:'关注俄乌技术性谈判进展、俄方对华经贸与能源合作具体安排、记者会后续政策落地。',
    actor:'俄罗斯总统普京', dim:'俄乌冲突 / 中俄关系 / 外交', tags:['普京','俄乌','中俄关系'],
    org:'环球网 / 央视新闻', ch:'2026-12-11 普京年度记者会', url:'http://www.shhjyg.com/shaqjyg/shaqjyg/xwdt/u1ai2475.html' }),

  u1211j: art({ cat:'policy', region:'美国', date:'12-11', risk:'mid', lvl:'A',
    title:'美国众议院通过临时拨款法案，避免联邦政府部分停摆',
    lede:'美国众议院 12 月 9 日以 344 票赞成、74 票反对通过政府临时拨款法案，为大部分政府支出提供资金至 2027 年 3 月 19 日，使联邦政府免于从 12 月 12 日起部分停摆。',
    progress:'众议院 9 日以 344:74 通过临时拨款法案，资金覆盖至 2027 年 3 月 19 日；此前特朗普曾把拨款僵局与全球撤军停援威胁挂钩。',
    judge:'临时拨款暂时化解了年底停摆风险，但把预算争议推迟到明年 3 月；此前“撤军停援”威胁未形成正式政策文件，仍需跟踪。',
    watch:'关注参议院表决与总统签署、2027 年 3 月拨款到期前的谈判、撤军停援备忘录草案是否正式签署。',
    actor:'美国众议院 / 联邦政府', dim:'美国预算 / 政府停摆 / 对外援助', tags:['美国','临时拨款','政府停摆'],
    org:'央视新闻 / 国安新闻速递', ch:'2026-12-11 美众议院通过临时拨款', url:'http://www.shhjyg.com/shaqjyg/shaqjyg/xwdt/u1ai2475.html' }),

  u1211k: art({ cat:'military', region:'美国', date:'12-11', risk:'mid', lvl:'B',
    title:'美国拟 2027 年开展天基导弹拦截器测试',
    lede:'据公开报道，美国计划在 2027 年开展天基导弹拦截器测试，推进太空领域导弹拦截能力验证；同期日本安保战略草案出现允许核武器运进日本的例外规定表述。',
    progress:'美方计划 2027 年进行天基导弹拦截器测试，相关能力建设进入验证阶段；日本安保战略草案同步出现核武运输例外规定表述。',
    judge:'天基拦截若推进，将改变战略稳定与太空军事化格局；日本安保政策松动与美方部署相互呼应，区域安全环境趋于复杂。',
    watch:'关注美方测试预算与时间表、日本安保战略草案定稿、相关国际条约约束与各方反应。',
    actor:'美国国防部 / 日本防卫省', dim:'太空军事 / 导弹防御 / 地区安全', tags:['天基拦截','太空军事','日本安保'],
    org:'国安新闻速递（综合公开报道）', ch:'2026-12-11 美天基拦截测试计划', url:'http://www.shhjyg.com/shaqjyg/shaqjyg/xwdt/u1ai2475.html' }),

  u1211l: art({ cat:'industry', region:'中国', date:'12-11', lvl:'A',
    title:'世界首个 350 兆瓦压缩空气储能电站“能储一号”并网发电',
    lede:'12 月 10 日，世界首个 350 兆瓦压缩空气储能电站“能储一号”在山东泰安一次并网成功。项目储能 8 小时、释能 4 小时，系统综合效率超 70%，关键设备 100% 国产化。',
    progress:'“能储一号”在山东泰安一次并网成功，预计年发电 4.64 亿千瓦时、年节约标煤约 15 万吨、减排二氧化碳约 39 万吨；实现地上三项、地下三项技术首创。',
    judge:'350 兆瓦级盐穴压缩空气储能完成工程化验证，标志我国长时储能从示范走向商业化；关键设备全部国产化，为储能装备产业链打开增量空间。',
    watch:'关注后续连续运行数据、商业化复制项目选址、盐穴资源利用率与“一库多储”储氢储氦拓展。',
    actor:'中国能建数科集团', dim:'新型储能 / 能源装备 / 双碳', tags:['压缩空气储能','能储一号','长时储能','首台套'],
    org:'环球网 / 中国能建', ch:'2026-12-11 能储一号并网发电', url:'https://www.huanqiu.com/article/4UNgmcMsZrb' }),

  u1211m: art({ cat:'industry', region:'中国', date:'12-11', lvl:'A',
    title:'国机重装 1880 毫米高端硅钢热轧产线正式投产',
    lede:'由国机重装机电液总成套的安赛乐米塔尔津西 1880 毫米热连轧生产线正式投产，设计年产能 363.5 万吨，可批量提供宽幅高牌号无取向硅钢，服务新能源与高效电机产业。',
    progress:'该产线 2026 年获评国家标志性重大外资项目，由成都重机和二重装备共同负责成套，投产后瞄准高端电工钢结构性供给缺口。',
    judge:'高端无取向硅钢是新能源汽车驱动电机与风电、家电节能电机的关键材料，产线投产提升国内高牌号产品自给能力，也体现重装装备的集成创新实力。',
    watch:'关注产线达产节奏、高牌号产品良率与客户端认证、后续同类产线订单。',
    actor:'国机重装 / 安赛乐米塔尔津西', dim:'冶金装备 / 电工钢 / 新能源材料', tags:['国机重装','硅钢','高端装备','新能源材料'],
    org:'德阳市人民政府', ch:'2026-12-11 高端硅钢产线投产', url:'https://www.deyang.gov.cn/Info/1982153.htm' }),

  u1211n: art({ cat:'industry', region:'中国', date:'12-11', lvl:'A',
    title:'成都电气首台套 6 万 Nm³/h 空分组合式压缩机试车成功',
    lede:'成都产投集团旗下成都电气自主研发的首台套 6 万 Nm³/h 空分轴流+离心组合式压缩机在河北项目现场完成喘振试验，各项运行指标优异，通过投产前关键验证。',
    progress:'机组搭载 ICTA3 第三代工业压缩机技术，融合轴流大流量与离心高单级压比优势，依托级间冷却实现近等温压缩，完成关键验证后进入系统联调。',
    judge:'大型空分核心动设备国产化取得突破，技术源自航空发动机压气机气动设计，在大流量工况下具备节能降碳优势，为后续批量化应用积累工程数据。',
    watch:'关注系统联调与正式投产供气、同类项目订单、ICTA3 技术在其他流程工业的拓展。',
    actor:'成都电气 / 成都产投集团', dim:'通用机械 / 空分装备 / 首台套', tags:['空分压缩机','首台套','国产化','首台套突破'],
    org:'中国通用机械工业协会', ch:'2026-12-11 首台套空分压缩机试车', url:'https://www.cgmia.org.cn/Web/News/Detail/27199' }),

  u1211o: art({ cat:'industry', region:'中国', date:'12-11', lvl:'A',
    title:'西南油气田首台分体式燃驱发动机远程自动启停运行成功',
    lede:'中国石油西南油气田重庆气矿五百梯增压东站 1250 千瓦分体式燃气压缩机 3 号机组一键启停改造项目试运投产已安全运行超 3 个月，实现就地与远程一键启停。',
    progress:'改造以可编程逻辑控制器为核心，升级阀门、润滑、启动系统及控制程序，新增自动盘车与灵敏急停功能；机组日处理气量约 30 万方，累计处理气量超 4000 万方。',
    judge:'燃驱压缩机组远程自动启停是增压站无人值守的关键一步，提升天然气增压站智能化与本质安全水平，为同类型机组改造提供可复制样本。',
    watch:'关注该模式在其它增压站的推广、无人值守站场建设标准、压缩机自动化控制系统国产化进展。',
    actor:'中国石油西南油气田公司', dim:'油气装备 / 智能化 / 燃驱压缩机组', tags:['燃驱发动机','远程启停','油气装备','智能化'],
    org:'工人日报客户端 / 云南网', ch:'2026-12-11 分体式燃驱发动机启停成功', url:'https://news.yunnan.cn/system/2026/12/11/034216247.shtml' }),

  u1211p: art({ cat:'news', region:'中国', date:'12-11', risk:'mid', lvl:'A',
    title:'侵华日军 731 部队细菌战设备采购档案首次公开',
    lede:'哈尔滨市档案馆与侵华日军第 731 部队罪证陈列馆联合公布 15 件档案，形成于 1940 至 1942 年，记录该部队向日本商业机构订购细菌实验设备的往来信函。',
    progress:'档案记录 731 部队通过日本特殊工业株式会社订购血清干燥机、高压灭菌器等细菌实验设备；一份 1940 年合同显示一次订购 20 台。',
    judge:'新公布档案以原始商业合同与信函链条还原细菌战准备过程，为历史罪证提供可核验的一手材料，也支撑对相关责任主体的持续追责。',
    watch:'关注档案数字化公开范围、后续史料整理发布、相关史料在教育与研究中的应用。',
    actor:'哈尔滨市档案馆 / 731 部队罪证陈列馆', dim:'历史 / 史料公开 / 国际法', tags:['731部队','细菌战','档案公开'],
    org:'新华网 / 央视新闻', ch:'2026-12-11 731 部队罪证档案公布', url:'https://ysxw.cctv.cn/article.html?toc_style_id=feeds_default&item_id=15806256485497982159&channelId=1119' })
};

const fallback = {
  version: '2026-12-11 17:00',
  source: '央视网 / 新华网 / 外交部 / 中国能建 / 环球网 等官方公开报道',
  articles: A,
  keys: {
    domestic: ['u1211a','u1211b','u1211c','u1211d','u1211e'],
    policy:   ['u1211g','u1211h','u1211i','u1211j'],
    military: ['u1211k'],
    industry: ['u1211l','u1211m','u1211n','u1211o'],
    dompol:   ['u1211f'],
    news:     ['u1211p']
  },
  trackAdd: {
    t2: ['u1211i'],
    t8: ['u1211n'],
    t6: ['u1211l']
  }
};

const inboxPath = path.join(__dirname, 'news_inbox.json');
const usingInbox = fs.existsSync(inboxPath);
const input = usingInbox
  ? JSON.parse(fs.readFileSync(inboxPath, 'utf8'))
  : fallback;
const version = usingInbox ? stampCN() : fallback.version;

/* ---------- key 唯一性校验（防止静默换稿） ----------
   页面内置条目的 key 不能作为新增条目的 key 复用：refreshAll 遇到同 key 会替换正文，
   界面过去只报「新增 0 条」，正文却已换掉。生成器在此显式标出，由人工/自动化改正。
   推荐新 key 格式：u + MMDD + 序号，如 u1214a。 */
const htmlPath = path.join(__dirname, 'index.html');
const builtInKeys = new Set();
if (fs.existsSync(htmlPath)) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const re = /"(?:d|m|i|g|u|p|ny)\d+[a-z0-9]?"\s*:\s*\{/g;
  let mm;
  while ((mm = re.exec(html))) builtInKeys.add(mm[1]);
}
const keyReuse = Object.keys(input.articles || {}).filter(k => builtInKeys.has(k));
const keyBadFormat = Object.keys(input.articles || {}).filter(k => !/^u\d{4}[a-z0-9]+$/.test(k));
if (keyReuse.length) console.warn('⚠ key 与页面内置条目复用（会静默换稿）：' + keyReuse.join(', '));
if (keyBadFormat.length) console.warn('⚠ key 建议改为 u+MMDD+序号（如 u1214a）：' + keyBadFormat.join(', '));

const articles = {}, seenTitle = {}, skipped = [];
Object.keys(input.articles || {}).forEach(k => {
  const a = coerceArticle(k, input.articles[k]);
  if (!a) return;
  const nt = normTitle(a.title);
  if (!nt || seenTitle[nt]) { skipped.push(k); return; }
  seenTitle[nt] = k;
  articles[k] = a;
});

/* ---------- 自动入包：更新按钮联网抓取的实时快讯（news_auto.json） ----------
   只增不改：key 由 auto_news.js 按 u+MMDD+lv+序号 生成，不与人工包、内置条目撞 key；
   标题归一后与人工包重复的自动跳过。人工包（news_inbox.json）仍是深度内容主体。 */
const autoPath = path.join(__dirname, 'news_auto.json');
const autoKeys = [], autoRaw = {};
if (fs.existsSync(autoPath)) {
  try {
    const autoIn = JSON.parse(fs.readFileSync(autoPath, 'utf8'));
    Object.keys(autoIn.items || {}).forEach(k => {
      const raw = autoIn.items[k];
      if (!raw || !raw.title) return;
      const a = coerceArticle(k, raw);
      if (!a) return;
      const nt = normTitle(a.title);
      if (!nt || seenTitle[nt] || articles[k]) return;
      seenTitle[nt] = k;
      articles[k] = a;
      autoRaw[k] = raw;
      autoKeys.push(k);
    });
  } catch (e) { console.warn('⚠ news_auto.json 读取失败（自动入包跳过）：' + e.message); }
}

const keys = {};
Object.keys(input.keys || {}).forEach(cat => {
  if (cat === 'news') return; // 旧分类键不再输出，统一按迁移后的 cat 重建
  (input.keys[cat] || []).forEach(k => { if (articles[k]) addKey(keys, cat, k); });
});
Object.keys(articles).forEach(k => {
  const a = articles[k];
  addKey(keys, a.cat, k);
  if (a.sub === '政策法规' || a.sub === '产业政策') addKey(keys, 'dompol', k);
});

const trackAdd = {};
Object.keys(input.trackAdd || {}).forEach(id => {
  (input.trackAdd[id] || []).forEach(k => { if (articles[k]) addKey(trackAdd, id, k); });
});

/* ---------- 观察矩阵：观点随更新包一起投递 ----------
   来源 views_inbox.json：{ views: { <articleKey>: { event: 'YYYY-MM-DD', items: [...] } } }
   只做结构校验，不做窗口判断 —— 窗口由页面 viewsHTML() 在渲染时硬校验，
   这样即使观点越窗，也留档可追溯，不会被生成器悄悄丢掉。 */
const viewsPath = path.join(__dirname, 'views_inbox.json');
const viewsIn = fs.existsSync(viewsPath) ? JSON.parse(fs.readFileSync(viewsPath, 'utf8')) : {};
const views = {}, viewsDropped = [];
Object.keys(viewsIn.views || {}).forEach(k => {
  const b = viewsIn.views[k];
  if (!b || !/^\d{4}-\d{2}-\d{2}$/.test(b.event || '')) { viewsDropped.push(k); return; }
  const items = (b.items || []).filter(v => v && v.who && v.quote);
  if (!items.length) { viewsDropped.push(k); return; }
  views[k] = { event: b.event, items: items };
});

/* ---------- 实时条目进观察矩阵：官方发言人表态类快讯（谈话 / 表态 / 回应 / 答记者问 / 记者会） ----------
   入阵三要件仍是「原话 + 出处 + 原文链接」：此处原话即官方发布标题原文，出处为发布机构，
   链接为官方原文；标 tier=2（官媒）、auto=1、不带 claim（不进入分析师战绩记账）。
   人工 views_inbox 已挂观点的事件不覆盖，保持人工优先。 */
const AUTO_OBS_RE = /发言|谈话|表态|回应|答记者问|记者会|声明|驳斥|敦促|警告|抗议/;
const AUTO_OBS_SRC = /^(外交部|国防部网|中国海警局|国务院台办|中国军网·战区|中国军网)$/;
let autoObsN = 0;
autoKeys.forEach(k => {
  if (views[k]) return;
  const raw = autoRaw[k] || {};
  const t = String(raw.title || '');
  const srcName = (raw.src && raw.src[0] && raw.src[0].org) || '';
  if (!AUTO_OBS_SRC.test(srcName) || !AUTO_OBS_RE.test(t)) return;
  const iso = /^\d{2}-\d{2}$/.test(raw.date || '') ? '2026-' + raw.date : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return;
  const url = (raw.src && raw.src[0] && raw.src[0].u) || '';
  const mm = /^(外交部|国防部|商务部|交通运输部|应急管理部|国务院台办|国台办|中国海警局|国家[\u4e00-\u9fa5]{2,8}(?:局|委)|[\u4e00-\u9fa5]{2,10}部)/.exec(t);
  const baseWho = mm ? mm[1] : srcName;
  const who = /发言人/.test(t) ? baseWho + '新闻发言人' : baseWho;
  views[k] = {
    event: iso,
    items: [{ who: who, org: srcName, tier: 2, stance: '补充', quote: t,
      src: srcName + '（实时快讯自动入列 · 仅官方标题原话）', url: url, date: iso, auto: 1 }]
  };
  autoObsN++;
});

/* ---------- 内容治理审计：板块配额（防失衡）+ region 12 标准值 + 标签长度 ----------
   配额是"每日下限"，仅作告警不阻塞生成：确实没有合格条目时由报告写明原因。
   周度盘点（sub=周度盘点）与突发灾害不计入配额。 */
const allKeys = Object.keys(articles);
const CAT_QUOTA = { domestic: 2, policy: 2, geo: 2, military: 1, industry: 0 };
const CAT_CN = { domestic: '国内要闻', policy: '国际新闻', geo: '地缘热点', military: '军事动向', industry: '工业领域' };
const REGION_OK = ['中国', '美国', '欧洲', '俄乌', '中东', '东亚', '东南亚', '南亚', '非洲', '拉美', '全球', '其他'];
const catDist = {};
const quotaSeen = {};
const regionBad = [];
const tagBad = [];
const tagDropped = [];
const tagMapped = [];
allKeys.forEach(k => {
  const a = articles[k];
  catDist[a.cat] = (catDist[a.cat] || 0) + 1;
  const isQuotaFree = a.sub === '周度盘点';
  if (!isQuotaFree) quotaSeen[a.cat] = (quotaSeen[a.cat] || 0) + 1;
  if (REGION_OK.indexOf(a.region) < 0) regionBad.push(k + '=' + a.region);
  (a.tags || []).forEach(t => {
    if (String(t).length > 12 || /[，。；、]/.test(String(t))) tagBad.push(k + '=' + t);
    if (!TAG.load().vocab.has(t)) tagBad.push(k + '=' + t + '（非词表词，归一后不应出现）');
  });
  if ((a.tags || []).length < 2 || (a.tags || []).length > 6) tagBad.push(k + '·标签数=' + (a.tags || []).length);
  const rawT = (input.articles[k] && input.articles[k].tags) || [];
  const nr = TAG.normList(rawT);
  nr.dropped.forEach(d => tagDropped.push(k + '=' + d));
  nr.mapped.forEach(m => tagMapped.push(k + ' ' + m));
});
const quotaShort = Object.keys(CAT_QUOTA).filter(c => (quotaSeen[c] || 0) < CAT_QUOTA[c])
  .map(c => CAT_CN[c] + ' ' + (quotaSeen[c] || 0) + '/' + CAT_QUOTA[c]);

/* 严谨性审计（2026-12-17 新增）：字段不靠默认值兜底、标题不重复、枚举合法 */
const riskBad = [], lvlBad = [], fieldMissing = [], dupTitle = [], titleSeen = {};
const urlUsers = {}, dupSource = [];
allKeys.forEach(k => {
  const a = articles[k], raw = (input.articles || {})[k] || autoRaw[k] || {};
  if (['high', 'mid', 'low'].indexOf(a.risk) < 0) riskBad.push(k + '=' + a.risk);
  if (['A', 'B', 'C'].indexOf(a.lvl) < 0) lvlBad.push(k + '=' + a.lvl);
  const miss = [];
  ['cat', 'region', 'date', 'risk', 'lvl', 'title', 'lede'].forEach(f => { if (raw[f] === undefined || raw[f] === '') miss.push(f); });
  if (miss.length) fieldMissing.push(k + ':' + miss.join('/'));
  const tk = String(a.title || '').replace(/[\s\p{P}\p{S}]/gu, '');
  if (tk) { if (titleSeen[tk]) dupTitle.push(k + '=' + titleSeen[tk]); else titleSeen[tk] = k; }
  (a.src || []).forEach(sr => { const u = sr && sr.u; if (u) (urlUsers[u] = urlUsers[u] || []).push(k); });
});
Object.keys(urlUsers).forEach(u => { if (urlUsers[u].length > 1) dupSource.push(urlUsers[u].join('+') + '→' + u.slice(0, 60)); });

if (quotaShort.length) console.warn('⚠ 板块配额未达下限：' + quotaShort.join('，'));
if (regionBad.length) console.warn('⚠ region 非 12 标准值（应改为 中国/美国/欧洲/俄乌/中东/东亚/东南亚/南亚/非洲/拉美/全球/其他）：' + regionBad.slice(0, 12).join('，'));
if (tagBad.length) console.warn('⚠ 标签不规范（应为 2–6 个受控词、≤12 字、不含标点）：' + tagBad.slice(0, 12).join('，'));
if (tagDropped.length) console.warn('⚠ 不在受控词表的标签已丢弃（若要保留，请加进 tag_vocab.json 词表或 alias）：' + tagDropped.slice(0, 12).join('，'));
if (tagMapped.length) console.log('标签别名归并 ' + tagMapped.length + ' 处，例：' + tagMapped.slice(0, 6).join('；'));
if (riskBad.length) console.warn('⚠ risk 枚举非法（应为 high/mid/low）：' + riskBad.slice(0, 12).join('，'));
if (lvlBad.length) console.warn('⚠ lvl 枚举非法（应为 A/B/C）：' + lvlBad.slice(0, 12).join('，'));
if (fieldMissing.length) console.warn('⚠ 原始条目字段缺失（会被默认值兜底，须回改 inbox 显式填写）：' + fieldMissing.slice(0, 12).join('，'));
if (dupTitle.length) console.warn('⚠ 标题归一后重复（同一事件勿一稿两投）：' + dupTitle.slice(0, 12).join('，'));
if (dupSource.length) console.warn('⚠ 多条共用同一链接（须为综述/早报页并如实标注，否则补一手原文）：' + dupSource.slice(0, 8).join('，'));

const linked = allKeys.filter(k => (articles[k].src || []).some(s => /^https?:\/\//i.test(s.u || '')));
const packedViews = Object.keys(views);
const packedViewItems = packedViews.reduce((n, k) => n + views[k].items.length, 0);
const pack = {
  version: version,
  generatedAt: version,
  schema: 'monitor-update/2',
  source: input.source || fallback.source,
  articles: articles,
  keys: keys,
  trackAdd: trackAdd,
  views: views,
  audit: {
    total: allKeys.length,
    autoItems: autoKeys.length,
    withSourceUrl: linked.length,
    missingSourceUrl: allKeys.filter(k => linked.indexOf(k) < 0),
    skippedDuplicate: skipped,
    keyReuse: keyReuse,
    keyBadFormat: keyBadFormat,
    viewArticles: packedViews.length,
    viewItems: packedViewItems,
    autoViewItems: autoObsN,
    viewDropped: viewsDropped,
    catDist: catDist,
    catQuotaShort: quotaShort,
    regionBad: regionBad,
    tagBad: tagBad,
    tagDropped: tagDropped,
    tagMapped: tagMapped,
    riskBad: riskBad,
    lvlBad: lvlBad,
    fieldMissing: fieldMissing,
    dupTitle: dupTitle,
    dupSource: dupSource,
    vocabSize: TAG.load().vocab.size
  }
};

const body = '/* 外置新闻更新包 · 由 make_news_pack.js 生成 · ' + pack.version + ' */\n' +
  'window.NEWS_UPDATE = ' + JSON.stringify(pack, null, 1) + ';\n';
fs.writeFileSync(path.join(__dirname, 'news.js'), body, 'utf8');
console.log('板块分布 ·', Object.keys(CAT_CN).map(c => CAT_CN[c] + ' ' + (catDist[c] || 0)).join(' / '), quotaShort.length ? '· ⚠ 未达配额：' + quotaShort.join('，') : '· 配额达标');
console.log('news.js 已生成 ·', pack.version, '· 条目', pack.audit.total, '（自动入包 ' + autoKeys.length + '）', '· 带原文链接', pack.audit.withSourceUrl, '· 去重跳过', skipped.length, '· 观点', packedViews.length, '篇/' + packedViewItems, '条', '· key复用', keyReuse.length, '· 字节', Buffer.byteLength(body));
