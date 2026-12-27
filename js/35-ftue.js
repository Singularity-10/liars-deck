// @ts-nocheck
/**
 * 35-ftue.js — 首遇即教（FTUE: First-Time User Experience）
 * 职责：新玩家首次遭遇关键机制时，给一条一次性说明；localStorage 跨局去重
 * 同一状态切片最多弹 1 条（一次一条不轰炸，下个切片再弹下一条）
 * 依赖：10-utils.js (toast)、25-roles.js (roleOf)
 * 对外暴露：ftueCheck(st)（50-game 渲染层在 st 变化时调用，内部自带去重与节流）
 * __ftueReset（测试钩子：清空内存态与持久化标记）
 * 设计：回放走独立 ReplayView 快照流不经过本检测；观战（spectateId≠null）不弹
 * 单机/联机通用（基于 st 字段判定）
  */

const FTUE_KEY = 'liars_ftue_seen_v1';

// 8 角色首遇文案（中文名+一句话触发方式；完整规则仍以主菜单规则卡为准）
const FTUE_ROLE_HINTS = {
  swindler:   '【老千】每局 1 次：出牌阶段点技能按钮，可把一张杂牌变为目标牌面',
  bartender:  '【酒保】被动：每 3 轮自动请全场喝酒，下一轮所有人出牌上限 +1',
  bounty:     '【赏金猎人】被动：质疑成功时吹牌计数额外 +1，更快达成吹牌胜利',
  gunslinger: '【神枪手】每局 1 次：提前布防，下一次轮盘必活',
  mindreader: '【读心者】每 3 轮：可发动技能偷看一名对手的一张手牌',
  demonfiend: '【恶魔】每局 1 次：可把一张天使牌变为恶魔牌',
  guardian:   '【天使】被动：轮盘中弹时自动免死一次（庇佑需献祭：弃 1 张手牌入放逐区）',
  chameleon:  '【变色龙】每局 1 次：成功吹牌后，可把目标牌面换成其他花色',
};

// 触发节点（顺序即优先级）：when 命中且未读过 → 弹 text 并标记
// target：指引出现时用黄铜方框框出的 UI 锚点（元素带 data-ftue 属性），null=只弹文字
const FTUE_NODES = [
  {
    id: 'first_play',
    when: (st, me) => st.phase === 'player_turn' && me && st.curPlayer === me.id && (me.hand || []).length > 0,
    text: () => '轮到你了：先点选要出的牌，再选报几张——全是目标牌面就是真话，混入杂牌就是撒谎（下家可以质疑你）',
    target: 'hand',
  },
  {
    id: 'first_claim',
    when: (st, me) => st.phase === 'challenge_phase' && me && st.curPlayer === me.id,
    text: () => '上家刚报了点数：信，就跟着出牌加码；不信，就拍桌「质疑」当场开牌——质疑对了对方上轮盘，错了你自己上',
    target: 'claimrow',
  },
  {
    id: 'role',
    when: (st, me) => me && FTUE_ROLE_HINTS[roleOf(st, me.id)],
    text: (st, me) => FTUE_ROLE_HINTS[roleOf(st, me.id)],
    target: 'skill',
  },
  {
    id: 'jack',
    when: (st, me) => me && (me.hand || []).some(c => c.suit === 'J'),
    text: () => 'J 是万能牌：可当作任意目标牌面（A/K/Q）——它永远算诚实牌',
    target: 'hand',
  },
  {
    id: 'special',
    when: (st, me) => me && (me.hand || []).some(c => c.mod === 'angel' || c.mod === 'demon'),
    text: () => '特殊牌：天使牌=撒谎被质疑时免于轮盘惩罚；恶魔牌=诚实被质疑时，质疑方连开两枪',
    target: 'hand',
  },
  {
    id: 'dual',
    when: (st) => (st.targetSuit || '').includes('·'),
    text: (st) => '双色目标：本轮 ' + st.targetSuit + ' 两种牌面都算诚实，打出其中任意一种都不会被判定撒谎',
    target: null,
  },
  {
    id: 'event',
    when: (st) => !!st.event,
    text: (st) => '随机事件【' + (st.event.name || '???') + '】：' + (st.event.desc || '') + '（每局开始与每 3 回合都会触发，全规则见主菜单规则卡）',
    target: 'event',
  },
  {
    id: 'roulette',
    when: (st) => st.phase === 'roulette',
    text: () => '命运轮盘：这是输家的惩罚——撒谎被抓或质疑错人都要上轮盘；中弹概率随开枪次数递增（1/6 → 2/6 → …），中弹即出局',
    target: 'roulette',
  },
];

// ── 去重存储（localStorage 跨局持久；不可用时退化为内存态） ──
let _seen = null;
function ftueSeenSet() {
  if (_seen) return _seen;
  try { _seen = new Set(JSON.parse(localStorage.getItem(FTUE_KEY) || '[]')); }
  catch (e) { _seen = new Set(); }
  return _seen;
}
function ftueMark(id) {
  ftueSeenSet().add(id);
  try { localStorage.setItem(FTUE_KEY, JSON.stringify([...ftueSeenSet()])); } catch (e) {}
}

// ── 指引方框：黄铜呼吸描边框住目标锚点（data-ftue），点击穿透，随 toast 时长淡出 ──
let _spotTimer = null;
function ftueSpotCSS() {
  if (document.querySelector('style[data-ftue-spot]')) return;
  const s = document.createElement('style');
  s.setAttribute('data-ftue-spot', '');
  s.textContent = [
    '.ftue-spot{position:fixed;z-index:9998;pointer-events:none;border:2px solid var(--c-accent-bright,#F2B84B);',
    'border-radius:14px;box-shadow:0 0 0 4px rgba(242,184,75,.18),0 0 24px rgba(242,184,75,.35),inset 0 0 18px rgba(242,184,75,.10);',
    'animation:ftue-spot-breath 1.6s ease-in-out infinite;transition:opacity .4s ease;}',
    '@keyframes ftue-spot-breath{0%,100%{box-shadow:0 0 0 4px rgba(242,184,75,.18),0 0 24px rgba(242,184,75,.35),inset 0 0 18px rgba(242,184,75,.10)}',
    '50%{box-shadow:0 0 0 7px rgba(242,184,75,.30),0 0 40px rgba(242,184,75,.55),inset 0 0 26px rgba(242,184,75,.16)}}',
    '.ftue-spot .ftue-corner{position:absolute;width:14px;height:14px;border-color:var(--c-gold-hi,#FBE08A);border-style:solid;border-width:0;}',
    '.ftue-spot .c1{top:-3px;left:-3px;border-top-width:3px;border-left-width:3px;border-radius:14px 0 0 0;}',
    '.ftue-spot .c2{top:-3px;right:-3px;border-top-width:3px;border-right-width:3px;border-radius:0 14px 0 0;}',
    '.ftue-spot .c3{bottom:-3px;left:-3px;border-bottom-width:3px;border-left-width:3px;border-radius:0 0 0 14px;}',
    '.ftue-spot .c4{bottom:-3px;right:-3px;border-bottom-width:3px;border-right-width:3px;border-radius:0 0 14px 0;}',
    '@media (prefers-reduced-motion: reduce){.ftue-spot{animation:none}}',
  ].join('');
  document.head.appendChild(s);
}
function ftueSpot(name) {
  if (!name || typeof document === 'undefined') return;
  ftueSpotCSS();
  clearTimeout(_spotTimer);
  document.querySelectorAll('.ftue-spot').forEach(el => el.remove());
  // 锚点可能尚未渲染（React 同帧挂载），重试最多 20 帧
  let tries = 0;
  const tryFind = () => {
    const el = document.querySelector('[data-ftue="' + name + '"]');
    if (!el || !el.getBoundingClientRect) {
      if (++tries < 20) requestAnimationFrame(tryFind);
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) { if (++tries < 20) requestAnimationFrame(tryFind); return; }
    const pad = 6;
    const spot = document.createElement('div');
    spot.className = 'ftue-spot';
    spot.style.left = Math.max(2, r.left - pad) + 'px';
    spot.style.top = Math.max(2, r.top - pad) + 'px';
    spot.style.width = Math.min(window.innerWidth - 4, r.width + pad * 2) + 'px';
    spot.style.height = Math.min(window.innerHeight - 4, r.height + pad * 2) + 'px';
    spot.innerHTML = '<span class="ftue-corner c1"></span><span class="ftue-corner c2"></span><span class="ftue-corner c3"></span><span class="ftue-corner c4"></span>';
    document.body.appendChild(spot);
    // 与 toast（6.5s）同步淡出；期间锚点移动/消失则跟随一次重定位
    const follow = setInterval(() => {
      const el2 = document.querySelector('[data-ftue="' + name + '"]');
      if (!el2 || !document.body.contains(spot)) { clearInterval(follow); return; }
      const r2 = el2.getBoundingClientRect();
      if (r2.width > 4) {
        spot.style.left = Math.max(2, r2.left - pad) + 'px';
        spot.style.top = Math.max(2, r2.top - pad) + 'px';
      }
    }, 400);
    setTimeout(() => { spot.style.opacity = '0'; }, 6300);
    _spotTimer = setTimeout(() => { clearInterval(follow); spot.remove(); }, 6800);
  };
  requestAnimationFrame(tryFind);
}

// ── 检测入口：同一状态切片只跑一次；观战不参与 ──
let _lastTick = null;
function ftueCheck(st) {
  if (!st || !st.players || st.spectateId != null) return; // 观战/回放视角不弹
  if (st.phase === 'idle') return; // 空局（骰局开局时牌局被 RESET）不弹牌局教学
  if (_lastTick === st) return; // 引用锁：同一切片（其他 UI state 变化引起的重渲染）不重复检测
  _lastTick = st;
  const me = st.players.find(p => p.isHuman && p.isLocal);
  for (const node of FTUE_NODES) {
    if (ftueSeenSet().has(node.id)) continue;
    let hit = false;
    try { hit = !!node.when(st, me); } catch (e) { hit = false; }
    if (!hit) continue;
    ftueMark(node.id);
    let msg = '';
    try { msg = node.text(st, me) || ''; } catch (e) { msg = ''; }
    if (msg) toast.info(msg, { duration: 6500 });
    if (node.target) { try { ftueSpot(node.target); } catch (e) {} } // 方框框出所指位置
    return; // 一次一条：下个状态切片再弹下一条
  }
}

/** 测试钩子：清空内存态+持久化标记，回到"全新玩家" */
function __ftueReset() {
  _seen = null;
  _lastTick = null;
  try { localStorage.removeItem(FTUE_KEY); } catch (e) {}
}
