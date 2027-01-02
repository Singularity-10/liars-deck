// @ts-nocheck
/**
 * 00-constants.js
 * 职责：集中管理所有游戏常量与配置
 * 对外暴露：GAME_VERSION, AI_NAMES, AI_PRESETS, ALL_SUITS, TARGET_SUITS, EVENTS
 * GAME_RULES, SUIT_COLOR, SUIT_BORDER, MOD_GLOW, MOD_STYLE
 * STATS_KEY, defaultStats, USER_DB_KEY, SESSION_KEY
   */

// 游戏版本号：发版.py 自动注入（与 index.html title 同步替换；唯一事实源 = VERSION.txt）
const GAME_VERSION = 'v189';

// ── AI 配置 ──
// AI 元信息绑定：以 AI_META 为单一事实源——名字/人格/纹章在此一次性绑死
const AI_META = [
  { name: '独眼杰克', persona: null,        crest: 'CrestJack'  },
  { name: '瘸腿老汤姆', persona: null,      crest: 'CrestTom'   },
  { name: '红发玛丽', persona: null,        crest: 'CrestMary'  },
  { name: '铁手比尔', persona: null,        crest: 'CrestBill'  },
  { name: '幸运露西', persona: 'lucky',     crest: 'CrestLucy'  },
  { name: '侦探格雷', persona: 'observer',  crest: 'CrestGrey'  },
  { name: '疯刀疤', persona: 'berserker',   crest: 'CrestScar'  },
  { name: '夜鸦', persona: 'stalker',      crest: 'CrestRaven' },
];
const AI_NAMES = AI_META.map(function (m) { return m.name; });

const AI_PRESETS = [
  { honestChance: 60, challengeChance: 25, maxCards: 3, minCards: 1 }, // 老汤姆 conservative
  { honestChance: 35, challengeChance: 60, maxCards: 4, minCards: 1 },
  { honestChance: 50, challengeChance: 40, maxCards: 4, minCards: 2 }, // 红发玛丽 impatient
  { honestChance: 25, challengeChance: 75, maxCards: 3, minCards: 1 },
  { honestChance: 40, challengeChance: 45, maxCards: 5, minCards: 2 }, // 幸运露西 lucky
  { honestChance: 60, challengeChance: 15, maxCards: 3, minCards: 1 }, // 侦探格雷 observer
  { honestChance: 50, challengeChance: 30, maxCards: 6, minCards: 2 },  // 疯刀疤 berserker
  { honestChance: 55, challengeChance: 65, maxCards: 3, minCards: 1 }, // 夜鸦 stalker
];

// AI_PERSONAS / AI_CRESTS 由顶部 AI_META 派生
const AI_PERSONAS = AI_META.reduce(function (o, m, i) { if (m.persona) o[i] = m.persona; return o; }, {});
const AI_CRESTS = AI_META.map(function (m) { return m.crest; });

// ── 牌面花色 ──
/** @type {readonly ('A'|'K'|'Q')[]} */
const TARGET_SUITS = ['A', 'K', 'Q'];
/** @type {readonly ('A'|'K'|'Q'|'J')[]} */
const ALL_SUITS = ['A', 'K', 'Q', 'J'];
// 双色目标池（两牌面同时有效）；J 是万能牌，与"目标"语义重叠，故不设 JQ 组合
/** @type {readonly ('AK'|'AQ'|'KQ')[]} */
const TARGET_DUALS = ['AK', 'AQ', 'KQ'];

// 目标牌面显示格式化——'AK' → 'A·K'，单色 'A' → 'A'
function fmtTarget(t) {
  return (t || 'A').split('').join('·');
}

const GAME_RULES = [
  { game: 'cards', icon: 'Joker', title: '核心规则', desc: '轮流出牌，声称全是目标牌面（A/K/Q）。真话谎话随你——J 可冒充任何牌面。' },
  { game: 'cards', icon: 'Cylinder', title: '质疑与轮盘', desc: '下家可质疑：撒谎者上轮盘，冤枉好人自己上轮盘。中弹概率越滚越高，出局即淘汰。' },
  { game: 'cards', icon: 'Sparkles', title: '特殊牌', desc: '天使护谎免罚；恶魔反噬，让冤枉你的质疑者连开两枪。' },
  { game: 'cards', icon: 'Users', title: '角色与事件', desc: '开局随机角色、随机事件搅局——首遇时局内会教你。活到最后即胜。' },
  // 大话骰规则介绍 1 卡扩 4 卡（对齐牌局结构；规则口径逐条取自 21-dice.js）
  { game: 'dice', icon: 'Dices', title: '骰盅与偷看', desc: '开局每人 5 枚骰子，摇盅后只有自己能偷看。场上骰子总数 = 存活人数 × 5，你看到的只是冰山一角。' },
  { game: 'dice', icon: 'Swords', title: '叫点与万能 1', desc: '轮番叫「N 个 X 点」。下家必须加码：要么数量往上抬，要么数量不变、点数往上升。开盅时 1 点可以当任何点数计数（叫 1 除外，只数真 1）——1 多的点数最硬。' },
  { game: 'dice', icon: 'Eye', title: '开盅验点 · 精准反杀', desc: '不跟了就叫「开」：全场开盅数 X 点。凑不够，吹牛的人输；成立，叫开的人输；恰好等于叫点数——叫开的人反而输！押「正好」也是武器。' },
  { game: 'dice', icon: 'Skull', title: '命运转盘', desc: '输家上命运转盘——和牌局同一个转盘，弹巢越滚越满，中弹即出局。活到最后即胜。' },
];
;

const EVENTS = [
  { type: 'flood', name: '洪水', desc: '巨浪席卷全场，每位玩家的一半手牌被冲入弃牌区', icon: 'Flood' },
  { type: 'doom', name: '厄运', desc: '厄运缠身，连续触发三个互不相同的随机事件', icon: 'Doom' },
  { type: 'mushroom_cloud', name: '蘑菇云', desc: '蘑菇云腾起，随机两名玩家立即接受一次轮盘惩罚', icon: 'Mushroom' },
  { type: 'hope_q', name: '希望？', desc: '一线希望？一名随机玩家进入观战，下次发牌时回归', icon: 'HopeQ' },
  { type: 'inspire', name: '激发', desc: '使用过天使或恶魔牌的玩家受到反噬，各失去两张非目标牌', icon: 'Inspire' },
  { type: 'meteor', name: '陨石', desc: '陨石连续坠落十次，每次将一张随机手牌轰入弃牌区', icon: 'Meteor' },
  { type: 'avalanche', name: '雪崩', desc: '雪崩封山，随机冻结八张手牌，直到下一轮才能使用', icon: 'Avalanche' },
  { type: 'blacktide', name: '黑潮', desc: '黑潮侵蚀，五张随机牌被永久放逐（全场至多十五张，满后黑潮失效）', icon: 'BlackTide' },
  { type: 'hope_bang', name: '希望！', desc: '真正的希望！中弹概率重置，离场者全部复活并立即接受一次惩罚', icon: 'HopeBang' },
  { type: 'long_night', name: '长夜', desc: '长夜降临，黑潮卷走五张牌，两回合内所有人都看不到自己的手牌', icon: 'LongNight' },
  { type: 'skyfall', name: '天崩', desc: '天崩地裂，其余所有事件同时降临，中弹概率永久提升，此事件本场不再出现', icon: 'Skyfall' },
  { type: 'switch_dir', name: '转换', desc: '时空倒转，出牌顺序立即反转', icon: 'SwitchDir' },
  // ── C1/C2：抉择事件（weight 0.6 稀有于自然事件；不进厄运/天崩连锁） ──
  { type: 'dice_game', name: '骰子桌', desc: '角落的骰子声诱惑着你——押一把，还是走开？', icon: 'Dices', weight: 0.6, choices: [
    { id: 'bet', label: '押一把', desc: '一半天下：全场对手各弃 2 张；一半深渊：自己弃 4 张', risk: 1 },
    { id: 'leave', label: '收手', desc: '从自己牌库摸 1 张，酒馆重归平静', risk: 0 },
  ] },
  { type: 'black_market', name: '黑市交易', desc: '帷幕后的商人向你招手——情报有价，看你肯出什么。', icon: 'Masks', weight: 0.6, choices: [
    { id: 'buy', label: '买情报', desc: '弃 2 张手牌，从黑市翻出 2 张来路不明的牌入手', risk: 0 },
    { id: 'sell', label: '卖情报', desc: '随机一名对手摸 2 张，自己摸 3 张', risk: 0.5 },
  ] },
  { type: 'sheriff', name: '治安官', desc: '治安官敲了敲桌子，问你要个说法。', icon: 'Shield', weight: 0.6, choices: [
    { id: 'report', label: '举报', desc: '随机一名对手立即接受一次轮盘惩罚', risk: 1 },
    { id: 'calm', label: '息事宁人', desc: '全场中弹概率重置回 1/6', risk: 0 },
  ] },
  { type: 'tornado', name: '龙卷风', desc: '风暴正在逼近，你是护住家当，还是任其掠过？', icon: 'Zap', weight: 0.6, choices: [
    { id: 'protect', label: '护牌', desc: '自己弃 2 张，风暴卷走全场随机 3 张牌（放逐）', risk: 0.5 },
    { id: 'gamble', label: '乘风', desc: '自己摸 2 张，但全场中弹概率永久 +1', risk: 1 },
  ] },
  { type: 'duel', name: '决斗', desc: '一个醉汉把左轮拍在桌上，指名要和你单挑。', icon: 'Swords', weight: 0.6, choices: [
    { id: 'fight', label: '应战', desc: '你和随机一名对手各开一枪', risk: 1 },
    { id: 'yield', label: '认怂', desc: '自己弃 3 张手牌，对手获得 1 张', risk: 0 },
  ] },
  { type: 'treasure', name: '藏宝图', desc: '一张泛黄的地图在桌上流转——挖，还是卖？', icon: 'Crown', weight: 0.6, choices: [
    { id: 'dig', label: '挖宝', desc: '一半是宝：自己摸 4 张；一半是坑：自己 3 张手牌被放逐', risk: 1 },
    { id: 'sell', label: '卖图', desc: '所有存活玩家各摸 1 张', risk: 0 },
  ] },
];

// ── 牌面颜色与边框 ──
const SUIT_COLOR = { A: '#ef4444', K: '#10b981', Q: '#a855f7', J: '#eab308' };
const SUIT_BORDER = { A: '#dc2626', K: '#059669', Q: '#7c3aed', J: '#ca8a04' };

// ── 特殊牌（天使/恶魔）的光效与标签 ──
const MOD_GLOW = {
  normal: { glow: 'rgba(255,255,255,0.25)', shadow: '0 0 8px rgba(255,255,255,0.15)', label: '普通' },
  angel: { glow: 'rgba(34,211,238,0.45)', shadow: '0 0 12px rgba(34,211,238,0.3)', label: '天使' },
  demon: { glow: 'rgba(251,146,60,0.5)', shadow: '0 0 12px rgba(251,146,60,0.35)', label: '恶魔' },
};

const MOD_STYLE = {
  normal: { bg: 'linear-gradient(135deg,#1a1210,#1e1614)', border: '#555' },
  angel: { bg: 'linear-gradient(135deg,#0c1a1e,#0e1e22)', border: '#22d3ee' },
  demon: { bg: 'linear-gradient(135deg,#1e0e08,#221208)', border: '#fb923c' },
};

// ── 行动时限（联机建房时房主选，全桌统一；0 = 不限时） ──
const TURN_LIMIT_OPTIONS = [0, 30, 45, 60, 90];
const DEFAULT_TURN_LIMIT = 30;
const CHALLENGE_SECONDS = 15;      // 质疑/偷看/反悔阶段时限
const HOST_GRACE_MS = 15000;       // 房主代打比玩家本地倒计时多等的时间

// ── WebRTC 连接配置（大厅与对局屏共用；原为 40-lobby 组件局部常量，50-game 引用即 ReferenceError——v133 起重连失败与接管挂起的共同根因） ──
const ICE_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'turn:openrelay.metered.ca:80', username: 'openrelayproject', credential: 'openrelayproject' },
    { urls: 'turn:openrelay.metered.ca:443', username: 'openrelayproject', credential: 'openrelayproject' },
    { urls: 'turn:openrelay.metered.ca:443?transport=tcp', username: 'openrelayproject', credential: 'openrelayproject' }
  ]
};

// ── localStorage 键名 ──
const STATS_KEY = '__ld_stats';
const USER_DB_KEY = 'ld_users';
const SESSION_KEY = 'ld_session';

// ── 战绩默认值 ──
const defaultStats = {
  totalGames: 0,
  wins: 0,
  losses: 0,
  maxWinStreak: 0,
  currentWinStreak: 0,
};
