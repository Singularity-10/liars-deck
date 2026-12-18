// 36-lore.js — 角色档案（v172）：8 名酒客的身世，逐段随对局解锁
// 解锁口径：与该 AI 同桌打完一场经典牌局计 1 场；阈值 [1, 2, 5, 10] 场
// 存档：localStorage ld_lore = { 计数: {名字: 场数}, 版本: 1 }
// 局内带出（v173）：只引用玩家已解锁的段落——未解锁不剧透

const LORE_THRESHOLDS = [1, 2, 5, 10]; // 第 N 段需要的累计场次

const CHAR_LORE = {
  '独眼杰克': {
    title: '码头账房',
    quote: '这条街上没人比我更识牌——我用剩下这只眼发誓。',
    tags: ['谨慎', '低质疑率', '爱虚张'],
    parts: [
      '杰克曾是码头账房，一只眼被债主挑瞎后学会了"用耳朵看牌"。他说洗牌声里藏着一个人的心虚——出老千的人指节会先紧半拍。',
      '他每晚赢的钱都换成铜板，一枚枚投进教堂的捐箱。神父问他在偿还什么，他只说：欠一个再也还不了的人。',
      '那只瞎眼其实没全瞎。阴天的时候它能看见一点光——正好够看清对面玩家攥牌的手，在抖，还是在稳。',
      '码头上都说杰克记着每一笔账。真的那本账簿锁在酒馆第三块地板下面，最后一页写着一个名字——他每晚来，就是在等那个名字走进门。',
    ],
  },
  '瘸腿老汤姆': {
    title: '退役军需官',
    quote: '年轻人，牌桌如战场，活下来比赢漂亮要紧。',
    tags: ['保守', '慢热', '惜牌'],
    parts: [
      '老汤姆的腿是三十年前一场爆炸留下的。军需官当到一半，军火库成了火球，他爬出来时手里还攥着半页物资清单。',
      '他的抚恤金曾被一个笑得很甜的年轻人骗光。那人教他"稳赚的牌局"，从此汤姆只信自己捏着的牌，和眼前这杯掺水的酒。',
      '汤姆有个习惯：每局开局前用拇指摩挲牌背三下。那是军中点验弹药的旧动作——他说好牌坏牌都得先过手，才轮到运气说话。',
      '他枕头底下压着一封没寄出去的信，收件人是当年军火库事故的调查官。写信的那只手每次提到"爆炸原因"就会停住——真相他可能一直知道。',
    ],
  },
  '红发玛丽': {
    title: '流动剧团当家',
    quote: '戏比天大？不，赢钱比天大——戏只是我的开场。',
    tags: ['急躁', '爱挑衅', '快攻'],
    parts: [
      '玛丽带着一个流动剧团跑码头，剧团散在一场瘟疫里。她烧了唯一值钱的戏服，换来这头红发和一身敢跟任何男人拍桌的脾气。',
      '她的台词本里夹着记牌心得：谁在第三出戏时会紧张，谁赢了钱会摸鼻子——观众和牌客，在她眼里是同一种动物。',
      '剧团解散前最后一夜，她在空剧场唱完全场，只有一个人鼓掌。那人的鼓掌节奏她记到今天——每次牌桌上有人用这个节奏敲桌面，她就会故意输一把给他。',
      '她仍未放弃重聚剧团。酒馆的角落里放着她唯一的道具箱，里面有一张旧海报，主演一栏印着三个名字——其余两位如今身在何处，只有酒保的账本可能知道。',
    ],
  },
  '铁手比尔': {
    title: '退役拳手',
    quote: '拳头讲道理讲不通的时候，牌可以。',
    tags: ['莽直', '高质疑', '莽到底'],
    parts: [
      '比尔打过十一场职业拳赛，赢下九场。第十二场他收了钱故意倒地——从此那双手砸铁砧都比别人稳，唯独端酒杯会抖。',
      '拳台上下来的规矩他全带来了牌桌：不偷看、不悔牌、被质疑就用牌面说话。他鄙夷一切"技巧"，尽管他的虚张声势粗糙得像直拳。',
      '他左耳几乎听不见——教练当年嘱咐他别挨太多右勾拳，他没听。所以牌桌上有人小声嘀咕，他会侧过头凑近听，像在听最后读秒。',
      '当年让他打假拳的经纪人如今就住在这条街的尽头。比尔每晚来酒馆，都要路过那扇亮着灯的窗——他还没决定是去道歉，还是去讨回第十二场。',
    ],
  },
  '幸运露西': {
    title: '跳蚤市场摊主',
    quote: '运气是门手艺——跟编织一样，只不过我织的是概率。',
    tags: ['乐天', '手气好', '天马行空'],
    parts: [
      '露西的跳蚤市场摊位上什么都有：半套银餐具、写错年份的怀表、据说能避雷的旧纽扣。她说进货靠运气，卖货靠嘴——两样她都不缺。',
      '她七岁那年抽中过小镇彩票的头奖，奖金被父亲一周喝光。从此她悟出一个道理：运气来了要攥紧，攥紧的方式就是多开几局。',
      '她随身带着一枚磨平的骰子，是当年彩票摊主赔给她的纪念品。她说它每次掷出一点的概率"大概不是六分之一"——她笑起来的时候没人敢反驳。',
      '摊位的暗格里收着一沓当票，全是同一块怀表——她赎了当、当了赎，十几年二十次。表的主人是谁她不说，只说"等它真停了我就收摊"。',
    ],
  },
  '侦探格雷': {
    title: '落魄私家侦探',
    quote: '牌桌上没有谎言，只有没被读完的证据。',
    tags: ['多疑', '精算', '冷面'],
    parts: [
      '格雷破过十七桩案子，第十八桩把他钉在了这间酒馆——委托人死了，卷宗里他签过字，签字的墨迹至今让他不敢再翻那页。',
      '他记牌靠的不是脑子而是习惯：每张打出的牌在他的心里都有一页笔录。他说普通的牌局大约相当于一桩"动机明显但证据不足"的小案。',
      '他办公室的墙上钉着一排 cork 软木板，红线连着十年前的剪报。最近多了一张新剪报——关于这间酒馆的，角落里用铅笔写着"第十九桩"。',
      '他每晚会留最后一枚铜币在吧台上，说这是"证人保护费"。没人懂他在保护谁——直到酒保有天发现，那枚铜币的年份，和十年前悬赏令上的赏格分毫不差。',
    ],
  },
  '疯刀疤': {
    title: '无固定职业',
    quote: '规矩是给怕死的人定的，我不怕——牌也一样。',
    tags: ['狂化', '高吹牌率', '不按常理'],
    parts: [
      '没人知道刀疤脸上的疤是哪来的，他自己讲过十几个版本：火山、决斗、被一头熊救过。每个版本里他都是笑着讲完的。',
      '他曾在马戏团表演"徒手开铁链"，观众散尽后他真的拧断过一根——不是表演，是那天他心情不好。马戏团第二天就把他送走了。',
      '他吹牌从来不管手里是什么牌——他说"牌是死的，气势是活的"。奇怪的是他真的偶尔能赢，赢得对面开始怀疑人生。',
      '据说他有个弟弟，在很远的城市做文书工作，兄弟俩十年没见。刀疤每月往那个地址寄一枚铜板，从未收到回信——他也从未拆开邮局退回的信封。',
    ],
  },
  '夜鸦': {
    title: '不详',
    quote: '看牌的时候别看我——会分心的。',
    tags: ['隐忍', '盯人', '后发制人'],
    parts: [
      '夜鸦从不说自己从哪来。他总在最黑的角落落座，点一杯永远不喝完的酒，第二天黄昏才离开。酒保给他记账，账上名字只画一道墨线。',
      '他出牌极慢，慢到像在等什么。老主顾们说他在"听"牌桌上的呼吸——谁先憋不住，谁就先亮出命门。',
      '曾有人跟踪他到城西旧钟楼，第二天那人在酒馆里逢人便笑，什么都不说。从此没人再跟踪夜鸦，也没人敢问钟楼里有什么。',
      '他的外套内衬缝着一枚旧徽章，图案是月亮衔着钥匙。有收藏家出过天价，他只回了一句："等该开门的那天，它自己会开。"',
    ],
  },
};

const LORE_KEY = 'ld_lore';

function loadLore() {
  try {
    const d = JSON.parse(localStorage.getItem(LORE_KEY) || '{}');
    if (d && typeof d.games === 'object' && d.games) return d;
  } catch (e) {}
  return { games: {} };
}
function saveLore(d) { try { localStorage.setItem(LORE_KEY, JSON.stringify(d)); } catch (e) {} }

/** 已解锁段数（0~4） */
function unlockedParts(name, lore) {
  const g = ((lore || loadLore()).games || {})[name] || 0;
  let n = 0;
  for (let i = 0; i < LORE_THRESHOLDS.length; i++) if (g >= LORE_THRESHOLDS[i]) n = i + 1;
  return n;
}

/**
 * 对局状态里的 AI 名单（记账口径的唯一实现）。
 * 注意：引擎建局时玩家对象只有 isHuman（isAI 已被转换掉）——绝不能用 p.isAI 过滤（v172 教训：恒空）
 * @param {{players: Array}} st
 */
function aiNamesInState(st) {
  return (st && st.players ? st.players : []).filter(function (p) { return !p.isHuman; }).map(function (p) { return p.name; });
}

/**
 * 一局经典牌局结束记账：同桌 AI 各 +1 场。
 * @returns {Array} 新跨过的解锁 [{name, part}]（供 toast）
 */
function recordLoreGame(aiNames) {
  const d = loadLore();
  const crossed = [];
  aiNames.forEach(function (n) {
    if (!CHAR_LORE[n]) return;
    const before = d.games[n] || 0;
    const after = before + 1;
    d.games[n] = after;
    for (let i = 0; i < LORE_THRESHOLDS.length; i++) {
      if (LORE_THRESHOLDS[i] > before && LORE_THRESHOLDS[i] <= after) crossed.push({ name: n, part: i + 1 });
    }
  });
  saveLore(d);
  return crossed;
}

/** 下一档还差几场（0=已全解锁） */
function loreNextGap(name) {
  const g = (loadLore().games || {})[name] || 0;
  for (let i = 0; i < LORE_THRESHOLDS.length; i++) if (g < LORE_THRESHOLDS[i]) return LORE_THRESHOLDS[i] - g;
  return 0;
}

// ── v173：局内台词（A 档人设）────────────────────────────────────────
// 结构：每角色 5 类台词；need = 需解锁到第几段才可用（0=通用口吻，>0=引用已解锁生平）
// 铁律：未解锁的段落绝不出现——pickLine 按 need<=已解锁段数 过滤
const CHAR_LINES = {
  '独眼杰克': { voice: '慢条斯理，爱用看和听的比喻，带着旧账房的算账口吻',
    greet: [{ need: 0, text: '都坐稳了。牌一上手，我听着呢。' }, { need: 1, text: '洗牌声别太急，急了露底——这是账房教我的第一课。' }, { need: 3, text: '阴天我的眼能看见一点光。今晚，是阴天。' }],
    pressed: [{ need: 0, text: '质疑我？行，账要一笔笔算。' }, { need: 2, text: '教堂的捐箱我都敢投，还怕你这一下？' }, { need: 4, text: '你猜我那本账上，有没有你的名字？' }],
    win: [{ need: 0, text: '这局记我头上了——回去好写账。' }],
    lose: [{ need: 0, text: '今晚这页，撕了。' }] },
  '瘸腿老汤姆': { voice: '老兵腔，慢，爱说教，称呼人年轻人',
    greet: [{ need: 0, text: '年轻人，开局别急。牌桌跟战场一个理。' }, { need: 1, text: '这条腿教我一件事：爆炸之前，总有半秒是安静的。' }, { need: 3, text: '牌过三遍手才算数。弹药当年也是这么点验的。' }],
    pressed: [{ need: 0, text: '质疑我？我在更大的爆炸里活下来过。' }, { need: 2, text: '骗我抚恤金那小子，笑得也跟你一样甜。' }, { need: 4, text: '有些信写不完，有些账也一样。' }],
    win: [{ need: 0, text: '活下来的才算赢。今晚算我。' }],
    lose: [{ need: 0, text: '撤退不丢人，丢人的是没记住为什么。' }] },
  '红发玛丽': { voice: '戏腔，脆亮，爱挑衅，把牌桌当舞台',
    greet: [{ need: 0, text: '灯光就位，诸位——今晚这台戏，我来领衔。' }, { need: 1, text: '瘟疫散了我的剧团，散不了我的嗓子。开牌吧。' }, { need: 3, text: '鼓掌的节奏我全都记得。包括你的。' }],
    pressed: [{ need: 0, text: '质疑我？好，这一幕归你了——演砸可别怪我。' }, { need: 2, text: '观众和牌客，我一眼分得清。你是哪种？' }, { need: 4, text: '海报上还空着两个名字。今晚，先欠着。' }],
    win: [{ need: 0, text: '谢幕！这局就叫《玛丽不糊涂》。' }],
    lose: [{ need: 0, text: '行，这幕你演得好。下次我抢回来。' }] },
  '铁手比尔': { voice: '短句，直，拳台比喻，不爱绕弯',
    greet: [{ need: 0, text: '规矩我懂。不偷看，不悔牌。来。' }, { need: 1, text: '十二场拳，九场赢。牌桌算第十三场。' }, { need: 3, text: '左耳听不清。你有话，嘀咕大点声。' }],
    pressed: [{ need: 0, text: '质疑？好。拳头讲不通的时候，牌说话。' }, { need: 2, text: '倒地那种事，我这辈子只干过一次。' }, { need: 4, text: '那条街尽头有扇窗，还亮着灯。等我想明白再说。' }],
    win: [{ need: 0, text: '读秒。十。完事。' }],
    lose: [{ need: 0, text: '行。这局你站到了最后。' }] },
  '幸运露西': { voice: '轻快乐天，爱讲小概率，摊贩口吻',
    greet: [{ need: 0, text: '开工！今晚的运气，摊开看看成色。' }, { need: 1, text: '七岁中过头奖的人，运气是攒着的。' }, { need: 3, text: '这枚骰子掷出一点的概率——反正不是六分之一。' }],
    pressed: [{ need: 0, text: '质疑我？摊上的东西，概不退换哦。' }, { need: 2, text: '我攥运气攥得紧，你这一下可捏不碎。' }, { need: 4, text: '那块怀表还在走。等它停了，我自然收摊。' }],
    win: [{ need: 0, text: '瞧见没，手艺加运气，缺一不可。' }],
    lose: [{ need: 0, text: '这单亏了。明晚补回来。' }] },
  '侦探格雷': { voice: '冷静，陈述句，笔录和证据用语，极少感叹',
    greet: [{ need: 0, text: '各位，牌局开始。我会记下每一张牌。' }, { need: 1, text: '第十八桩案子之后，我只接牌桌上的委托。' }, { need: 3, text: '普通的牌局，相当于动机明显、证据不足的小案。' }],
    pressed: [{ need: 0, text: '质疑。注意，质疑要凭据。' }, { need: 2, text: '谎话有个毛病：第二句总比第一句长。' }, { need: 4, text: '吧台上那枚铜币，是证人保护费。别问保护谁。' }],
    win: [{ need: 0, text: '结案。证据链完整。' }],
    lose: [{ need: 0, text: '本案存疑。卷宗我留着。' }] },
  '疯刀疤': { voice: '嗓门大，跳跃，爱吹牛，危险的玩笑',
    greet: [{ need: 0, text: '都别怂！牌是死的，气势是活的！' }, { need: 1, text: '这疤？熊干的。也可能是火山。你挑一个信！' }, { need: 3, text: '手里的牌我从来不管——管它是什么，先喊出去！' }],
    pressed: [{ need: 0, text: '质疑我？哈！马戏团的铁链我都拧断过！' }, { need: 2, text: '心情不好的时候，我连铁链都不讲道理。' }, { need: 4, text: '往那个地址寄铜板，退回来我也不拆。' }],
    win: [{ need: 0, text: '看见没！气势赢了牌面！' }],
    lose: [{ need: 0, text: '呸，今晚牌不给面子。明晚再吹！' }] },
  '夜鸦': { voice: '低，短，留白，像耳语',
    greet: [{ need: 0, text: '坐。别看我，看牌。' }, { need: 1, text: '酒不喝完，是规矩。牌，也一样。' }, { need: 3, text: '城西有座旧钟楼。别去。' }],
    pressed: [{ need: 0, text: '……质疑我，可以。别跟出来。' }, { need: 2, text: '我在听。谁先憋不住，谁先亮命门。' }, { need: 4, text: '这枚徽章不该开门的时候，谁叫都没用。' }],
    win: [{ need: 0, text: '今晚，门没开。' }],
    lose: [{ need: 0, text: '记住了。你的呼吸声。' }] },
};

/**
 * 取一条台词：只用已解锁段落的条目，本局内同句不重复。
 * @param {string} name AI 名
 * @param {'greet'|'pressed'|'win'|'lose'} kind
 * @param {Set<string>} used 本局已用集合（调用方持有，跨触发去重）
 * @returns {string|null}
 */
function pickLine(name, kind, used) {
  const L = CHAR_LINES[name]; if (!L || !L[kind]) return null;
  const got = unlockedParts(name);
  const pool = L[kind].filter(function (l) { return l.need <= got && !(used && used.has(name + '|' + kind + '|' + l.text)); });
  if (!pool.length) return null;
  const it = pool[Math.floor(Math.random() * pool.length)];
  if (used) used.add(name + '|' + kind + '|' + it.text);
  return it.text;
}

// ── v174：对局模式预设（唯一事实源；设置屏只负责写入，各模块照旧读各自的键）────
// fast 快速 / standard 标准 / immersive 沉浸；未设置 = standard
const PLAY_MODE_KEY = 'ld_play_mode';
const PLAY_MODE_PRESETS = {
  fast:      { label: '快速', speed: 2,   skip: true,  tilt: false, music: false, sfx: true,  chatter: 0.25 },
  standard:  { label: '标准', speed: 1,   skip: false, tilt: true,  music: false, sfx: true,  chatter: 0.6  },
  immersive: { label: '沉浸', speed: 1,   skip: false, tilt: true,  music: true,  sfx: true,  chatter: 1    },
};
function readPlayMode() {
  let m = '';
  try { m = localStorage.getItem(PLAY_MODE_KEY) || ''; } catch (e) {}
  return PLAY_MODE_PRESETS[m] ? m : 'standard';
}
/** 当前模式的预设（未知值回落标准） */
function playModePreset(m) { return PLAY_MODE_PRESETS[m || readPlayMode()] || PLAY_MODE_PRESETS.standard; }

/**
 * 台词密度系数：由当前模式预设决定（快速 0.25 / 标准 0.6 / 沉浸 1）
 */
function chatterScale() { return playModePreset().chatter; }
