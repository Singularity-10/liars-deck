// @ts-nocheck
/**
 * 50-game.js — Game 组件（游戏主界面）
 * 职责：Game 组件（游戏主界面，~1100 行）
 * 本文件不解构 React，直接使用 50 顶部已声明的全局符号
 * useState / useEffect / useRef / useCallback / useMemo / useReducer
 * / memo / h (createElement) / Fragment
 * 以及 Icon / Card / ToastBox / useTimer / DealingAnimation /
 * RussianRoulette / PlayerHand / ErrorBoundary / TavernAudio 等
 * 对外暴露：Game
  */

// ── 终局演出 ──
// 大标题逐字浮现（blur+scale 入场，之后持续脉冲）
function finaleTitle(phase) {
  const txt = phase === 'draw' ? '平局' : (phase === 'won' ? '胜利' : '出局');
  const cls = phase === 'draw' ? 'finale-draw' : (phase === 'won' ? 'finale-win' : 'finale-lose');
  return h('div', { className: 'finale-title ' + cls },
    [...txt].map((ch, i) => h('span', { key: i, style: { '--d': (0.12 + i * 0.14) + 's' } }, ch)),
  );
}
// 纸屑/灰雨规格：确定性伪随机（每次渲染样式稳定，不受 RNG 磁带影响——纯视觉层）
const FINALE_CONFETTI = Array.from({ length: 16 }, (_, i) => {
  const r = n => { const x = Math.sin(i * 97.13 + n * 41.7) * 10000; return x - Math.floor(x); };
  const colors = ['var(--c-accent)', 'var(--c-danger-bright)', 'var(--c-success)', 'hsl(190 70% 58%)'];
  return {
    left: Math.round(r(1) * 100) + '%',
    '--d': (r(2) * 2.2).toFixed(2) + 's',
    '--sway': Math.round((r(3) - 0.5) * 120) + 'px',
    '--rot': Math.round(360 + r(4) * 720) + 'deg',
    background: colors[i % colors.length],
  };
});

// ── 联机聊天清洗（竞品 cleanName 思路） ──
// React 渲染已默认转义（无 XSS 面）
// 发送/接收/转发三条链路统一走此函数
const CHAT_TEXT_MAX = 120, CHAT_NAME_MAX = 12;
function sanitizeChatText(s) {
  return String(s == null ? '' : s)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, CHAT_TEXT_MAX);
}
function sanitizeChatName(s) {
  return String(s == null ? '' : s)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, CHAT_NAME_MAX) || '匿名酒客';
}

// ── 表情快捷互动 ──
// 8 个快捷表情（单机/联机通用）：气泡浮现在玩家头像上方 2.5s 自动消散
// AI 反应决策在 30-ai.js 的 aiReactToEmote（按局势+人格回应，最多 1 名 AI 回应）
const EMOTE_LIST = [
  { id: 'smirk',  icon: 'EmoteSmirk',  label: '坏笑' },
  { id: 'laugh',  icon: 'EmoteLaugh',  label: '大笑' },
  { id: 'sweat',  icon: 'EmoteSweat',  label: '流汗' },
  { id: 'gasp',   icon: 'EmoteGasp',   label: '惊恐' },
  { id: 'hmph',   icon: 'EmoteHmph',   label: '挑衅' },
  { id: 'cheers', icon: 'EmoteCheers', label: '干杯' },
  { id: 'thumb',  icon: 'EmoteThumb',  label: '点赞' },
  { id: 'ask',    icon: 'EmoteAsk',    label: '问号' },
];
const EMOTE_VALID = new Set(EMOTE_LIST.map(e => e.id));
const EMOTE_LIVE_MS = 2500;   // 气泡存活时长
const EMOTE_CD_MS = 3000;     // 发送冷却（防刷屏）
const EMOTE_GLOBAL_MS = 1500; // 全桌节流——多人各自 3s 冷却叠加仍可 0.75s/个，host 层再压一道

// ── 断线超时自动离席（竞品 forfeit 思路，host 侧调度） ──
// 纯函数：给定断线时状态，返回需要依次 dispatch 的合成动作序列
// （先推进阻塞点再清人），空数组=当前状态无需动作（延迟到超时重算）
function playerLeftActions(s, pid) {
  if (!s || !s.players || !s.players[pid]) return [];
  const p = s.players[pid];
  if (!p.alive || !p.isHuman) return []; // 已死/非人 -> 无需离席
  const acts = [];
  const ph = s.phase;
  if (ph === 'player_turn' && s.curPlayer === pid) {
    if (p.hand.length) acts.push({ type: 'PLAY', ids: [p.hand[0].id] });
    else acts.push({ type: 'CONTINUE' });
  } else if (ph === 'challenge_phase' && s.curPlayer === pid) {
    acts.push({ type: 'CONTINUE' });
  } else if (ph === 'peek_phase' && s.lastClaim && s.lastClaim.playerId === pid) {
    acts.push({ type: 'PEEK_REVEAL', ids: [] });
  } else if (ph === 'reconsider_phase' && s.challengerId === pid) {
    acts.push({ type: 'RECONSIDER', decision: 'continue' });
  } else if (ph === 'event' && ((s.eventChoice && s.eventChoice.chooserId === pid) || (!s.eventChoice && s.curPlayer === pid))) {
    // 事件阻塞两态：抉择事件（离席者选第一项）/ 无抉择事件（派 BEGIN_DEALING 推进）；抉择者是别人时不推进
    if (s.eventChoice && s.eventChoice.chooserId === pid) {
      const first = (s.eventChoice.choices || [])[0];
      if (first) acts.push({ type: 'EVENT_CHOICE', choiceId: first.id });
    } else {
      acts.push({ type: 'BEGIN_DEALING' });
    }
  }
  acts.push({ type: 'PLAYER_LEFT', pid });
  return acts;
}

// ── AI 节奏可调（竞品 aiSpeed 思路） ──
// 合法区间 [0.5, 3]，非法值静默回落 1x；六处 AI 延时统一除以倍率
const AI_SPEEDS = [0.5, 1, 2, 3];
function aiSpeedFactor() {
  try {
    const v = parseFloat(localStorage.getItem('ld_ai_speed'));
    return AI_SPEEDS.includes(v) ? v : 1;
  } catch (e) { return 1; }
}
function aiDelay(ms) { return Math.round(ms / aiSpeedFactor()); }

// ── 酒客档案（竞品 guest-profile 思路，我方口径） ──
// 本场行为 → 动态称号+引语，终局呈现；优先级从上到下
// ps = st.playerStats[pid]（出牌/质疑/中弹计数），p = player（吹牌成功/轮盘存活在 player 上）
function guestTitle(ps, p) {
  const s = ps || {};
  const play = s.playCount || 0, chal = s.challengeCount || 0,
    shot = s.shotCount || 0, bluff = (p && p.bluffSuccessCount) || 0,
    survived = (p && p.survivedCount) || 0;
  if (chal >= 3 && shot === 0) return { title: '猎谎人', quote: '一句迟疑，已经足够让你闻到谎言。' };
  if (bluff >= 2) return { title: '千面赌徒', quote: '没人能从你的眼神里分清真牌与假话。' };
  if (play >= 3 && bluff === 0 && shot === 0) return { title: '守誓酒客', quote: '在满桌谎话里，诚实反而成了最锋利的伪装。' };
  if (survived >= 2) return { title: '空膛余生', quote: '左轮记得你的手温，却始终没能留下你。' };
  if (shot >= 2) return { title: '铁头赌客', quote: '子弹认得你的头，可你偏偏不肯认输。' };
  if (play >= 12) return { title: '深桌常客', quote: '你已经懂得让每一次落牌都留有余味。' };
  return { title: '雾中新客', quote: '酒保还在等你露出第一张底牌。' };
}

// ── 玩家详情浮层：点击 HUD 头像/名字查看参与者详细状态 ──
// AI 具体参数（honestChance 等）不展示
function PlayerDetailPanel({ st, pid, onClose }) {
  const p = st.players.find(x => x.id === pid);
  if (!p) return null;
  const rd = (st.roles || {})[pid] ? ROLES.find(r => r.id === st.roles[pid]) : null;
  const rn = rd ? ((I18N[getLang()].roles || {})[rd.id] || {}) : null;
  const ps = (st.playerStats || {})[pid] || {};
  const handN = (p.hand || []).length || p.handCount || 0;
  const libN = (p.library || []).length || p.libraryCount || 0;
  const aliveN = st.players.filter(x => x.alive).length;
  const bluffTarget = Math.max(2, aliveN);
  const frozen = (st.frozen || {})[pid] || [];
  const known = (st.knownStats || {})[pid];
  const charge = (st.skillCharges || {})[pid] || {};
  const cd = (st.skillCd || {})[pid] || {};
  const isMe = p.isLocal;
  const row = (k, v, accent) => h('div', { key: k, style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 0', borderBottom: '1px solid rgba(255,255,255,0.05)' } },
    h('span', { style: { fontSize: 12, color: 'var(--c-text-dim)' } }, k),
    h('span', { style: { fontSize: 12, fontWeight: 600, color: accent || 'var(--c-text)' } }, v));
  const tag = (text, color, bg) => h('span', { key: text, style: { fontSize: 10, color, background: bg, padding: '2px 8px', borderRadius: 8, border: '1px solid ' + color.replace(')', ',0.3)').replace('hsl', 'hsla') } }, text);
  return h('div', { style: { position: 'fixed', inset: 0, zIndex: 900, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }, onClick: onClose },
    h('div', { style: { width: 'min(86vw, 340px)', maxHeight: '80vh', overflowY: 'auto', background: 'var(--c-panel, hsl(0 30% 8%))', border: '1px solid rgba(180,30,30,0.35)', borderRadius: 12, padding: '18px 20px' }, onClick: e => e.stopPropagation() },
      // 头部：纹章 + 名字 + 角色徽标
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 } },
        h('div', { style: { color: 'var(--c-accent)', display: 'flex' } }, aiCrest(p, 40) || h(Icon.User, { size: 40 })),
        h('div', { style: { flex: 1 } },
          h('div', { style: { fontSize: 18, fontWeight: 700 } }, p.name, isMe && h('span', { style: { fontSize: 12, color: 'var(--c-danger-bright)', marginLeft: 6 } }, '（你）')),
          h('div', { style: { display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap' } },
            rd && tag(rn.name || rd.id, 'hsl(280 60% 72%)', 'rgba(147,51,234,0.12)'),
            p.persona && tag(String(p.persona), 'var(--c-ice)', 'rgba(34,211,238,0.1)'),
            !p.isHuman && tag('AI', 'var(--c-text-dim)', 'rgba(255,255,255,0.05)'),
          ),
        ),
        h('button', { className: 'btn btn-ghost', style: { padding: '4px 8px' }, onClick: onClose }, h(Icon.ArrowLeft, { size: 16 })),
      ),
      // 状态标签行
      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 } },
        !p.alive && tag('已出局', 'var(--c-text-dim)', 'rgba(255,255,255,0.04)'),
        p.alive && st.curPlayer === pid && tag('回合中', 'var(--c-danger-bright)', 'rgba(200,30,30,0.12)'),
        st.challengerId === pid && tag('质疑中', 'hsl(38 92% 50%)', 'rgba(245,158,11,0.12)'),
        st.immuneId === pid && tag('轮盘免疫', 'var(--c-success)', 'rgba(34,197,94,0.1)'),
        st.spectateId === pid && tag('观战中', 'hsl(250 60% 70%)', 'rgba(139,92,246,0.1)'),
        st.lastCaughtPid === pid && tag('上局被抓', 'var(--c-danger)', 'rgba(200,30,30,0.08)'),
      ),
      // 牌况
      h('div', { style: { fontSize: 12, color: 'var(--c-accent)', letterSpacing: 2, margin: '10px 0 2px' } }, '牌况'),
      row('手牌', String(handN)),
      row('个人牌库', String(libN), libN === 0 ? 'var(--c-danger-bright)' : null),
      frozen.length > 0 && row('被冻结牌', String(frozen.length) + ' 张', 'hsl(250 60% 70%)'),
      // 计数
      h('div', { style: { fontSize: 12, color: 'var(--c-accent)', letterSpacing: 2, margin: '10px 0 2px' } }, '本局计数'),
      row('出牌次数', String(ps.playCount || 0)),
      row('质疑次数', String(ps.challengeCount || 0)),
      row('中弹次数', String(ps.shotCount || 0)),
      (ps.revived || 0) > 0 && row('复活次数', String(ps.revived), 'var(--c-success)'),
      row('吹牌成功', (p.bluffSuccessCount || 0) + ' / ' + bluffTarget + '（达标即胜）'),
      row('轮盘存活', String(p.survivedCount || 0) + ' / 3'),
      // 技能
      rd && h('div', null,
        h('div', { style: { fontSize: 12, color: 'var(--c-accent)', letterSpacing: 2, margin: '10px 0 2px' } }, '技能'),
        row('技能', (rn.name || rd.id) + '·' + (rd.trigger === 'once' ? '每局 1 次' : rd.trigger === 'cd' ? '冷却制' : '被动')),
        rd.trigger === 'once' && row('剩余次数', String(charge[rd.id] ?? (ONCE_ROLE_IDS.has(rd.id) ? 1 : 0))),
        rd.trigger === 'cd' && row('冷却状态', (st.skillCd || {})[pid] && (st.skillCd || {})[pid][rd.id] != null ? '第 ' + (st.skillCd || {})[pid][rd.id] + ' 轮已用' : '可用'),
      ),
      // 画像（仅本机有数据时显示——联机客户端自动隐藏）
      known && h('div', null,
        h('div', { style: { fontSize: 12, color: 'var(--c-accent)', letterSpacing: 2, margin: '10px 0 2px' } }, '你的观察画像'),
        row('记录样本', String((known.bluffs || 0) + (known.honest || 0)) + ' 局'),
        row('吹牌记录', String(known.bluffs || 0)),
        row('诚实记录', String(known.honest || 0)),
      ),
      h('p', { style: { fontSize: 10, color: 'var(--c-text-faint)', marginTop: 10, textAlign: 'center' } }, '点击空白处关闭'),
    ),
  );
}

// ── 大话骰（骰子模式）桌面 ──
// 独立平行状态机（21-dice.js）驱动，单机限定；转盘演出复用 RussianRoulette

// 骰面 pip 点阵（3×3 网格格位 0-8）
const DICE_PIP_MAP = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

// "×× 断线 · 剩余 Ns 可重连"，1s tick 自倒计时，归零自动消失（host 会随即落地离席）
function LeftBanner({ name, deadline }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, Math.ceil((deadline - now) / 1000));
  if (left <= 0) return null;
  return h('div', { style: { position: 'fixed', top: 0, left: 0, right: 0, zIndex: 45, display: 'flex', justifyContent: 'center', pointerEvents: 'none' } },
    h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, background: 'rgba(60,40,10,0.88)', border: '1px solid var(--c-accent-dim, #8a6a3a)', borderTop: 'none', borderRadius: '0 0 10px 10px', padding: '5px 16px', fontSize: 12, color: 'var(--c-accent-bright, #e9c877)' } },
      '⚠ ' + name + ' 断线 · ' + left + 's 内可重连'),
  );
}

function DiceFace({ v, size = 40, dim = false }) {
  return h('div', { style: { width: size, height: size, borderRadius: size * 0.2, background: dim ? 'var(--c-border)' : 'hsl(40 25% 90%)', border: '2px solid ' + (dim ? 'hsl(0 12% 24%)' : 'hsl(40 20% 65%)'), display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gridTemplateRows: 'repeat(3,1fr)', padding: size * 0.13, boxSizing: 'border-box', flexShrink: 0 } },
    DICE_PIP_MAP[v].map(i => h('div', { key: i, style: { display: 'flex', alignItems: 'center', justifyContent: 'center' } },
      h('div', { style: { width: size * 0.15, height: size * 0.15, borderRadius: '50%', background: dim ? 'var(--c-text-faint)' : 'hsl(0 5% 14%)' } }))),
  );
}

function DiceTable({ dst, dispatch, onQuit, onRouletteDone, myPid = 0, skipPenalty = false, turnLimit = DEFAULT_TURN_LIMIT }) { // 联机 myPid 泛化（单机=0）
  const [bidCount, setBidCount] = useState(1);
  const [bidFace, setBidFace] = useState(2);
  // 骰局首遇提示（一次即记，localStorage 去重）
  const [diceFtue, setDiceFtue] = useState(() => { try { return !localStorage.getItem('ld_dice_ftue'); } catch (e) { return false; } });
  const dismissDiceFtue = () => { setDiceFtue(false); try { localStorage.setItem('ld_dice_ftue', '1'); } catch (e) {} };
  const me = dst.players[myPid];
  const cur = dst.players[dst.curPlayer];
  const myTurn = dst.phase === 'bid' && dst.curPlayer === myPid && me && me.alive;
  const aliveCount = dst.players.filter(p => p.alive).length;
  const totalDice = aliveCount * DICE_PER_HAND;
  const lb = dst.lastBid;

  // 跟随当前叫点把选择器吸附到最小合法加码附近
  useEffect(() => {
    if (!lb) return;
    setBidCount(Math.min(lb.count, totalDice));
    setBidFace(Math.min(6, lb.face + 1));
  }, [lb && lb.count, lb && lb.face]);

  const legal = diceLegalBid(dst, bidCount, bidFace);

  const doBid = () => {
    if (!legal) return;
    try { Sfx.play('diceBid'); } catch (e) {} // 叫点音效
    dispatch({ type: 'DICE_BID', pid: myPid, count: bidCount, face: bidFace });
  };
  const doCall = () => {
    try { Sfx.play('challenge'); } catch (e) {}
    dispatch({ type: 'DICE_CALL', pid: myPid });
  };
  // 行动时限：轮到我叫点时倒计时，到点自动叫最小合法叫点（无更大叫点则叫开）；0 = 不限时
  const diceSecs = myTurn ? turnLimit : 0;
  const diceLeft = useTimer({
    active: true, paused: false, isHuman: true, duration: diceSecs,
    onTimeout: () => {
      const mb = diceMinBid(dst);
      if (mb) dispatch({ type: 'DICE_BID', pid: myPid, count: mb.count, face: mb.face });
      else dispatch({ type: 'DICE_CALL', pid: myPid });
      try { Sfx.play('diceBid'); } catch (e) {}
      toast.info(mb ? '超时，已自动叫点' : '超时，已自动叫开');
    },
  });

  // ── 转盘演出 ──
  if (dst.phase === 'roulette' && dst.roulettePending) {
    const pend = dst.roulettePending;
    return h(RussianRoulette, {
      playerName: dst.players[pend.pid] ? dst.players[pend.pid].name : '?',
      isHit: pend.isHit,
      shotNumber: pend.shot,
      difficulty: dst.difficulty,
      shift: 0,
      skipPenalty: skipPenalty, // 改 prop 下传
      onComplete: onRouletteDone,
    });
  }

  // ── 结算 ──
  if (dst.phase === 'won') {
    const win = dst.winner && dst.winner.id === myPid;
    return h('div', { className: 'overlay' },
      h('div', { className: 'panel animate-slide-up', style: { textAlign: 'center', padding: 28, maxWidth: 340 } },
        h('div', { style: { display: 'flex', justifyContent: 'center', marginBottom: 10 } }, h(Icon[win ? 'Crown' : 'Skull'] || Icon.Crown, { size: 44 })),
        h('h2', { style: { fontFamily: 'var(--font-title)', fontSize: 24, fontWeight: 'bold', color: win ? 'var(--c-accent)' : 'var(--c-text-dim)' } },
          win ? '骰桌赢家！' : '骰桌失意'),
        h('p', { style: { fontSize: 12, color: 'var(--c-text-dim)', marginTop: 6 } },
          win ? '全场只剩你一人还坐得稳——今晚的酒钱省下了' : ('胜者：' + (dst.winner ? dst.winner.name : '?'))),
        h('button', { className: 'btn btn-primary', style: { marginTop: 18, width: '100%' }, onClick: onQuit }, '回到主菜单'),
      ),
    );
  }

  // ── 开盅演出 ──
  if (dst.phase === 'reveal' && dst.callResult) {
    const cr = dst.callResult;
    const loser = dst.players[cr.loserPid];
    return h('div', { className: 'overlay', style: { zIndex: 42 }, onClick: e => { if (e.target === e.currentTarget) dispatch({ type: 'DICE_REVEAL_DONE' }); } },
      h('div', { className: 'panel animate-slide-up', style: { textAlign: 'center', padding: '24px 28px', maxWidth: 420 } },
        h('h2', { style: { fontFamily: 'var(--font-title)', fontSize: 18, marginBottom: 4 } }, '开盅验点'),
        h('p', { style: { fontSize: 12, color: 'var(--c-text-dim)', marginBottom: 14 } },
          '叫点「' + cr.needed + ' 个 ' + cr.face + '」 · 全场实际 ' + cr.total + ' 个（1 为万能' + (cr.face === 1 ? '，叫 1 只数真 1' : '') + '）'),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 } },
          dst.players.map(p => p.alive && h('div', { key: p.id, style: { display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'center', flexWrap: 'wrap' } },
            h('span', { style: { fontSize: 12, color: p.id === cr.loserPid ? 'var(--c-danger)' : 'var(--c-text-dim)', width: 64, textAlign: 'right' } }, p.name),
            (p.id === myPid ? me.dice : p.dice || []).map((v, i) => h(DiceFace, { key: i, v: v, size: 30 })),
            p.id !== myPid && h('span', { style: { fontSize: 12, color: 'var(--c-text-faint)', width: 88, textAlign: 'left' } }, '（' + (p.dice || []).filter(d => d === cr.face || (cr.face !== 1 && d === 1)).length + ' 个 ' + cr.face + (cr.face !== 1 && (p.dice || []).some(d => d === 1) ? '，含万能 1' : '') + '）'),
          )),
        ),
        h('div', { style: { fontSize: 14, fontWeight: 'bold', color: 'var(--c-danger)', marginBottom: 14 } },
          cr.exact
            ? '恰好命中！' + (loser ? loser.name + (loser.isAI ? '' : '（你）') + ' 叫开反而受罚' : '') // v189 精准开盅
            : loser ? (loser.name + (loser.isAI ? '' : '（你）') + ' 判定失败，上桌受罚') : '判定失败'),
        h('button', { className: 'btn btn-primary', style: { width: '100%' }, onClick: () => dispatch({ type: 'DICE_REVEAL_DONE' }) }, '认命 · 转轮盘'),
      ),
    );
  }

  // ── 主牌桌 ──
  return h('div', { key: 'screen-dice', style: { animation: 'fade-in 0.35s ease', padding: '8px 10px 120px', maxWidth: 560, margin: '0 auto' } },
    // 首遇提示条（bid 阶段显示）
    diceFtue && dst.phase === 'bid' && h('div', { className: 'panel animate-slide-up', style: { margin: '0 0 10px', padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 10 } },
      h('span', { style: { display: 'inline-flex', color: 'var(--c-accent)', flexShrink: 0 } }, h(Icon.Dices, { size: 20 })),
      h('div', { style: { flex: 1, fontSize: 12, color: 'var(--c-text-dim)', lineHeight: 1.5 } },
        h('b', { style: { color: 'var(--c-text-bright)' } }, '大话骰'), '：每人 5 骰偷看，轮番叫「N 个 X」，只能加码或叫开。1 是万能骰（叫 1 除外）；开盅验点——恰好等于叫点数时叫开者反而输，输家上命运转盘。'),
      h('button', { className: 'btn btn-ghost', style: { padding: '4px 10px', flexShrink: 0 }, onClick: dismissDiceFtue }, '知道了'),
    ),
    // 顶部状态
    h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: 'var(--c-text-dim)', padding: '4px 4px 8px' } },
      h('span', null, '第 ' + dst.round + ' 局 · 存活 ' + aliveCount + ' · 全场骰 ' + totalDice),
      h('span', null, dst.shots > 0 ? '命运转盘已开 ' + dst.shots + ' 次' : '骰桌首局'),
      h('button', { className: 'btn btn-ghost', style: { padding: '2px 10px', fontSize: 12 }, onClick: onQuit }, '退出'),
    ),
    // 对手骰盅区
    h('div', { style: { display: 'flex', justifyContent: 'center', gap: 'clamp(10px,3vw,28px)', flexWrap: 'wrap', padding: '6px 0' } },
      dst.players.filter(p => p.id !== myPid).map(p => {
        const isCur = p.id === dst.curPlayer && dst.phase === 'bid';
        const isBidder = lb && lb.pid === p.id;
        return h('div', { key: p.id, style: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, opacity: p.alive ? 1 : 0.35, border: `1px solid ${isCur && p.alive ? 'hsl(0 45% 32%)' : 'var(--c-border-soft)'}`, borderRadius: 8, padding: '8px 10px', background: isCur && p.alive ? 'rgba(180,30,30,0.08)' : 'transparent' } },
          p.alive
            ? h('div', { style: { display: 'flex', gap: 3 } }, [0, 1, 2, 3, 4].map(i => h('div', { key: i, style: { width: 22, height: 22, borderRadius: 4, background: 'var(--c-border)', border: '1px solid hsl(0 12% 26%)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: 'hsl(0 8% 32%)' } }, '?')))
            : h('div', { style: { color: 'var(--c-text-faint)' } }, h(Icon.Skull, { size: 20 })),
          h('span', { style: { fontSize: 12, fontWeight: isCur ? 600 : 400, color: p.alive ? 'var(--c-text)' : 'var(--c-text-faint)', textDecoration: p.alive ? 'none' : 'line-through' } }, p.name),
          isBidder && h('div', { style: { fontSize: 10, color: 'var(--c-accent)', background: 'rgba(200,160,50,0.15)', border: '1px solid rgba(180,30,30,0.3)', padding: '1px 8px', borderRadius: 12 } }, lb.count + ' 个 ' + lb.face),
        );
      }),
    ),
    // 中央：当前叫点 + 我方骰
    h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, padding: '18px 0' } },
      h('div', { style: { border: '1px solid var(--c-border)', borderRadius: 999, padding: '8px 26px', background: 'var(--c-input-bg)' } },
        h('span', { style: { fontSize: 12, color: 'var(--c-text-dim)', marginRight: 8 } }, '当前叫点'),
        h('span', { style: { fontSize: 18, fontWeight: 'bold', fontFamily: 'var(--font-title)', color: lb ? 'var(--c-text-bright)' : 'var(--c-text-dim)' } },
          lb ? (lb.count + ' 个 ' + lb.face) : '任意起叫'),
      ),
      // 叫点历史（最近 6 条，越早越淡）—
      (dst.bidLog || []).length > 0 && h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center', maxWidth: 480 } },
        dst.bidLog.slice(-6).map((b, i, arr) => {
          const bp = dst.players[b.pid];
          return h('span', { key: i, style: { fontSize: 11, color: i === arr.length - 1 ? 'var(--c-text)' : 'var(--c-text-faint)', opacity: 0.45 + 0.55 * (i + 1) / arr.length, background: 'rgba(0,0,0,0.2)', border: '1px solid var(--c-border-soft)', borderRadius: 10, padding: '2px 9px' } },
            (bp ? bp.name : '?') + ' ' + b.count + '个' + b.face);
        }),
      ),
      h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' } },
        me.alive ? (me.dice.length ? me.dice.map((v, i) => h(DiceFace, { key: i, v: v, size: 46 })) : [0, 1, 2, 3, 4].map(i => h('div', { key: 'm' + i, style: { width: 46, height: 46, borderRadius: 9, background: 'var(--c-border)', border: '2px solid hsl(0 12% 24%)' } }))) : h('span', { style: { fontSize: 12, color: 'var(--c-text-faint)' } }, '你已出局（观局中）')),
      h('span', { style: { fontSize: 12, color: 'var(--c-text-dim)' } }, me.alive ? ('你的「' + (lb ? lb.face : bidFace) + '」：' + me.dice.filter(d => d === (lb ? lb.face : bidFace)).length + ' 个') : ''),
    ),
    // 操作区 / 等待提示
    dst.phase === 'bid' && h('div', { style: { position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 40, background: 'linear-gradient(transparent, hsl(0 20% 5%) 45%)', padding: '14px 12px 16px' } },
      myTurn ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 460, margin: '0 auto' } },
        // 行动时限倒计时（不限时不显示）
        diceLeft > 0 ? h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'center' } },
          h('span', { style: { fontSize: 12, color: 'var(--c-text-dim)' } }, '剩余'),
          h('span', { role: 'timer', 'aria-label': '剩余 ' + diceLeft + ' 秒', style: { fontSize: 14, fontFamily: 'monospace', minWidth: 28, textAlign: 'center', fontWeight: diceLeft <= 5 ? 'bold' : 'normal', color: diceLeft <= 5 ? 'var(--c-danger-bright)' : 'var(--c-text)' } }, String(diceLeft)),
          h('span', { style: { fontSize: 12, color: 'var(--c-text-dim)' } }, '秒'),
        ) : null,
        // 点数选择行
        h('div', { style: { display: 'flex', gap: 6, justifyContent: 'center' } },
          DICE_FACES.map(f => h('button', {
            key: f,
            className: 'btn ' + (bidFace === f ? 'btn-primary' : 'btn-outline'),
            onClick: () => setBidFace(f),
            style: { flex: 1, maxWidth: 56, height: 40, padding: 0, fontSize: 14, fontWeight: 'bold' },
          }, String(f))),
        ),
        // 数量步进行
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, justifyContent: 'center' } },
          h('button', { className: 'btn btn-outline', style: { width: 52, height: 42, padding: 0, fontSize: 18 }, onClick: () => setBidCount(c => Math.max(1, c - 1)) }, '−'),
          h('span', { style: { fontSize: 24, fontWeight: 'bold', fontFamily: 'var(--font-title)', minWidth: 90, textAlign: 'center', color: legal ? 'var(--c-text-bright)' : 'var(--c-text-faint)' } }, bidCount + ' 个 ' + bidFace),
          h('button', { className: 'btn btn-outline', style: { width: 52, height: 42, padding: 0, fontSize: 18 }, onClick: () => setBidCount(c => Math.min(totalDice, c + 1)) }, '+'),
        ),
        // 叫点 / 叫开按钮
        h('div', { style: { display: 'flex', gap: 10 } },
          h('button', { className: 'btn btn-primary', style: { flex: 2, height: 46 }, disabled: !legal, onClick: doBid },
            h(Icon.Play, { size: 14 }), '叫 ' + bidCount + ' 个 ' + bidFace),
          lb && h('button', { className: 'btn btn-outline', style: { flex: 1, height: 46, color: 'hsl(0 60% 62%)', borderColor: 'hsl(0 40% 32%)' }, onClick: doCall },
            h(Icon.Eye, { size: 14 }), '叫开'),
        ),
      ) : h('div', { style: { textAlign: 'center', fontSize: 12, color: 'var(--c-text-dim)', padding: 8 } },
        cur ? ('等待 ' + cur.name + ' 叫点...') : ''),
    ),
  );
}

function Game() {
  const [st, rawDispatch] = useReducer(wrappedReducer, INIT);
  // 大话骰（骰子模式）平行状态机——单机限定，联机协议扩展留 backlog
  const [turnLimit, setTurnLimit] = useState(DEFAULT_TURN_LIMIT); // 行动时限秒数（0=不限），联机随开局下发
  const turnLimitRef = useRef(DEFAULT_TURN_LIMIT); turnLimitRef.current = turnLimit;
  const [gameKind, setGameKind] = useState('cards'); // 'cards' | 'dice'
  const gameKindRef = useRef('cards'); gameKindRef.current = gameKind; // conn handler 读最新玩法
  const [dst, diceDispatch] = useReducer(diceReducer, null);
  const dstRef = useRef(dst); dstRef.current = dst;
  // 批二：Replay 开关移到 dispatch 包装层同步判定原 effect 同步存在渲染-提交窗口
  // isMpClient 已变而 effect 未跑时，一次 reducer 可能该录没录/不该录却录
  const isMpClientRef = useRef(false);
  const dispatch = useCallback(function (action) {
    Replay.enabled = !isMpClientRef.current;
    rawDispatch(action);
  }, []);
  const [screen, setScreen] = useState('idle');
  const [hkHint, setHkHint] = useState(false);
  const achDoneRef = useRef(null);
  const [mode, setMode] = useState('single');
  // 骰局本机 pid 在 DiceTable 渲染处惰性求值
  const [paused, setPaused] = useState(false);
  const [resultTab, setResultTab] = useState(0); // 终局面板 tab（0单局 1累计 2趋势）
  const [endHistory, setEndHistory] = useState(null); // 本机对局历史快照
  const [quitConfirm, setQuitConfirm] = useState(false); // 1：退出二次确认
  const [leftAnn, setLeftAnn] = useState(null); // 断线横幅 {pid,name,deadline}（host 本地+client 经 meta 同步）
  const mpEntryRef = useRef({ playMode: 'cards', difficulty: 'normal' }); // 门户配置屏→大厅预选
  const setupHostConnRef = useRef(null); // 房主侧单连接处理（开局/转移共用）
  const fullSnapRef = useRef(null);      // host 完整快照（房主转移用，内测妥协：含各家手牌）
  const takingOverRef = useRef(false);   // 接管流程防重入
  const lastHostSeenRef = useRef(Date.now()); // 最近收到房主消息的时间（静默超时判掉线用）
  const leftDeadlinesRef = useRef({});        // pid -> 掉线者自动离席截止时间（host 侧 tick 检查，比 setTimeout 可靠）
  const reconnectFnRef = useRef(null);        // 最新 reconnectToHost 闭包（静默超时调用）
  const wasHostRef = useRef(false);      // 本浏览器是否做过/正在做房主（原房主只重连不接管，防双房主）
  const [srMsg, setSrMsg] = useState(''); // 读屏播报（aria-live，视觉隐藏）
  const srPrevRef = useRef({ phase: '', rid: '' });
  const [mpPlayers, setMpPlayers] = useState([]);
  const [isHost, setIsHost] = useState(false);
  const [chatMsgs, setChatMsgs] = useState([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  // 表情互动——气泡列表 [{pid, emote, ts}]；aiHonest 记录 AI 最近一次出牌诚实度（host 权威，反应决策用）
  const [emotes, setEmotes] = useState([]);
  const [says, setSays] = useState([]); // 角色台词气泡（纯本地展示，不走网络）
  const sayUsedRef = useRef(new Set()); // 本局已用台词（同句不重复）
  const sayCoolRef = useRef(0);         // 全局冷却，防多人同时刷屏
  const [finaleSay, setFinaleSay] = useState(null); // 终局面板的定场台词（面板常驻展示）
  const [emoteOpen, setEmoteOpen] = useState(false);
  const emoteCdRef = useRef(0);
  const emoteGateRef = useRef(0); // 全桌表情节流闸（host 权威）
  const aiHonestRef = useRef({});   // pid -> true(诚实) | false(撒谎) | undefined(未知)
  const emoteTimersRef = useRef([]);
  const [replayOpen, setReplayOpen] = useState(null); // null 关闭 | { data } 回放查看器（data=null 表示用本局日志）
  const mpRef = useRef(null),
    aiRef = useRef(null),
    revRef = useRef(null);
  const stRef = useRef(st);
  stRef.current = st;
  useEffect(() => { if (screen !== 'idle') menuAnimatedRef.current = true; }, [screen]); // 反转：离开主菜单才标记已播（原条件写反，冷启动后首次重渲染即吞掉入场动画）
  const prevRevivedRef = useRef(false);
  useEffect(() => {
    if (st.revived && !prevRevivedRef.current) {
      toast.success(h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 6 } }, h(Icon.Sparkles, { size: 14 }), '有玩家从死亡中复活，重新加入对局！'));
    }
    prevRevivedRef.current = st.revived;
  }, [st.revived]);
  useEffect(() => { if (st.phase !== 'peek_phase') setPeekSel([]); }, [st.phase]);
  // 牌局音效：state diff 驱动（出牌/质疑/轮盘结果/终局），Sfx 与氛围音乐独立开关
  const prevStSfxRef = useRef(null);
  useEffect(() => {
    const prev = prevStSfxRef.current;
    prevStSfxRef.current = st;
    if (!prev || prev === st) return;
    if (st.lastClaim !== prev.lastClaim && st.lastClaim) Sfx.play('card');
    if (st.phase !== prev.phase && (st.phase === 'reveal')) Sfx.play('challenge');
    if (st.phase !== prev.phase && st.phase === 'event') Sfx.play('uiEvent'); // 事件卡弹出音
    if (st.rouletteResult !== prev.rouletteResult && st.rouletteResult) {
      Sfx.play(st.rouletteResult === 'dead' ? 'shot' : 'safe');
    }
    if (st.phase !== prev.phase) {
      if (st.phase === 'won') Sfx.play('win');
      else if (st.phase === 'lost') Sfx.play('lose');
    }
  }, [st]);
  // 骰局音效：state diff 驱动
  const prevDiceSfxRef = useRef(null);
  useEffect(() => {
    const prev = prevDiceSfxRef.current;
    prevDiceSfxRef.current = dst;
    if (!prev || prev === dst) return;
    try {
      if (!prev.shots && dst.shots && dst.phase === 'bid') { Sfx.play('diceShake'); setTimeout(() => Sfx.play('diceLand'), 550); } // 开局摇盅+落盅
      if (dst.lastBid !== prev.lastBid && dst.lastBid) Sfx.play('diceBid');       // 叫点（含 AI 落子）
      if (dst.phase !== prev.phase && dst.phase === 'reveal') { Sfx.play('diceOpen'); setTimeout(() => Sfx.play('diceReveal'), 450); } // 开盅+揭晓
      if (dst.roulettePending !== prev.roulettePending && dst.roulettePending) Sfx.play(dst.roulettePending.isHit ? 'shot' : 'safe'); // 转盘结果
      if (dst.phase !== prev.phase) {
        if (dst.phase === 'won') Sfx.play('win');
        else if (dst.phase === 'lost') Sfx.play('lose');
      }
    } catch (e) {}
  }, [dst]);
  const connRef = useRef(null);
  const localPlayerIdRef = useRef(null);
  const roomIdRef = useRef(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [connVersion, setConnVersion] = useState(0);
  const reconnectTimerRef = useRef(null);
  const [currentUser, setCurrentUser] = useState(() => {
    const s = loadSession();
    if (s) { const u = getUser(s.name); return u ? { name: s.name, ...u } : null; }
    return null;
  });
  const [authMode, setAuthMode] = useState(false);
  const [authR, authClosing] = useExitAnim(authMode, 250); // 登录弹窗退出动画
  const [peekSel, setPeekSel] = useState([]);
  const gameStartRef = useRef(0);
  const menuAnimatedRef = useRef(false);
  const { isPlaying: musicOn, toggle: toggleMusic, start: startMusic } = useTavernAmbience();
  const isMpClient = mode === 'multiplayer' && !isHost;
  isMpClientRef.current = isMpClient;

  // 联机客户端不录回放（权威状态在房主，客户端日志不完整）
  // Replay.enabled 改由 dispatch 包装层同步（上一行 ref 已就绪）

  const active = screen === 'playing' && st.phase !== 'idle' && st.phase !== 'won' && st.phase !== 'lost' && st.phase !== 'draw';
  const curP = useMemo(() => st.players.find(p => p.id === st.curPlayer), [st.players, st.curPlayer]);
  const human = curP?.isHuman && curP?.alive && curP?.isLocal;
  const canAct = active && human && !paused;
  const peekActor = st.phase === 'peek_phase' ? st.players.find(p => p.id === st.lastClaim?.playerId) : null;
  const reconActor = st.phase === 'reconsider_phase' ? st.players.find(p => p.id === st.challengerId) : null;
  const isPeekHuman = peekActor?.isHuman && peekActor?.isLocal;
  const isReconHuman = reconActor?.isHuman && reconActor?.isLocal;
  const dur = turnSeconds(mode === 'multiplayer' ? turnLimit : DEFAULT_TURN_LIMIT, st.phase, st.frenzy);
    // 技能播报（lastSkill 变化去重）+ 读心者偷看横幅（4 秒自隐）
  const lastSkillKeyRef = React.useRef('');
  const skillFxKeyRef = React.useRef(0);
  const [peekBanner, setPeekBanner] = React.useState(null);
  const [skillFx, setSkillFx] = React.useState(null);
  const skipPenaltyRef = React.useRef(false); // 跳过惩罚动画偏好（对局开始时快照）
  React.useEffect(function () { try { skipPenaltyRef.current = localStorage.getItem('ld_skip_penalty') === '1'; } catch (e) {} }, []);
  const [detailPid, setDetailPid] = React.useState(null);
  React.useEffect(() => {
    const ls = st.lastSkill;
    if (!ls) return;
    const key = [ls.pid, ls.roleId, ls.round, ls.kind].join('-');
    if (lastSkillKeyRef.current === key) return;
    lastSkillKeyRef.current = key;
    skillFxKeyRef.current++;
    const who = (st.players.find(p => p.id === ls.pid) || {}).name || '?';
    const whoP = st.players.find(p => p.id === ls.pid) || {};
    const rI18n = (I18N[getLang()].roles || {})[ls.roleId] || {};
    const roleName = rI18n.name || '技能';
    const rIcon = (ROLES.find(r => r.id === ls.roleId) || {}).icon || 'Sparkles';
    let text = '';
    if (ls.kind === 'autoSave') text = who + ' ' + roleName + '显灵，免死一次！（献祭 1 张手牌）';
    else if (ls.kind === 'bountyBonus') text = who + ' 质疑成功，吹牌计数 +1';
    else if (ls.kind === 'buff') text = who + ' 请全场喝酒：下一轮出牌上限 +1';
    else if (ls.kind === 'peek') text = who + ' 发动了「' + roleName + '」';
    else if (ls.kind === 'retarget') text = who + ' 改写了目标牌面 → ' + ls.suit;
    else if (ls.kind === 'transform') text = who + ' 发动了「' + roleName + '」';
    if (text) {
      setSkillFx({ text, rIcon, crest: aiCrest(whoP, 18) });
      setTimeout(() => setSkillFx(null), 2600);
    }
  }, [st.lastSkill, st.players]);
  React.useEffect(() => {
    const pr = st.peekReveal;
    if (!pr) return;
    setPeekBanner(pr);
    const t = setTimeout(() => setPeekBanner(null), 4200);
    return () => clearTimeout(t);
  }, [st.peekReveal]);

  const onTimeout = useCallback(() => {
    const s = stRef.current;
    const mpClient = mode === 'multiplayer' && !isHost;
  const doAct = (act) => {
      if (mpClient) {
        const conn = connRef.current;
        if (conn && conn.open) { try { conn.send({ type: 'game_action', action: act }); } catch (e) {} }
      } else dispatch(act);
    };
    if (s.phase === 'player_turn') {
      const p = s.players.find(x => x.id === s.curPlayer);
      if (p?.isHuman && p?.alive && p?.isLocal) {
        if (p.hand.length) { doAct({ type: 'PLAY', ids: [p.hand[0].id] });
          toast.info('超时，自动出了一张牌'); } else { doAct({ type: 'CONTINUE' });
          toast.info('手牌为空，已跳过'); }
      }
    } else if (s.phase === 'challenge_phase') {
      const p = s.players.find(x => x.id === s.curPlayer);
      if (p?.isHuman && p?.isLocal) { doAct({ type: 'CONTINUE' });
        toast.info('超时，自动跟牌'); }
    } else if (s.phase === 'peek_phase') {
      const p = s.players.find(x => x.id === s.lastClaim?.playerId);
      if (p?.isHuman && p?.isLocal) { doAct({ type: 'PEEK_REVEAL', ids: [] });
        toast.info('超时，未展示牌'); }
    } else if (s.phase === 'reconsider_phase') {
      const p = s.players.find(x => x.id === s.challengerId);
      if (p?.isHuman && p?.isLocal) { doAct({ type: 'RECONSIDER', decision: 'continue' });
        toast.info('超时，自动跟牌'); }
    }
  }, [mode, isHost]);
  const timer = useTimer({ active, paused, isHuman: human && (st.phase === 'player_turn' || st.phase === 'challenge_phase') || isPeekHuman || isReconHuman, duration: dur, onTimeout });

  // ── 读屏播报（竞品 aria-live 播报区思路）——关键状态变化生成客话短句 ──
  useEffect(() => {
    const prev = srPrevRef.current;
    const cur = st.players.find(p => p.id === st.curPlayer);
    const isMe = cur && cur.isLocal;
    let msg = '';
    if (st.phase !== prev.phase) {
      if (st.phase === 'player_turn' && isMe) msg = '轮到你出牌';
      else if (st.phase === 'challenge_phase' && isMe) msg = '是否质疑？';
      else if (st.phase === 'roulette') msg = '左轮转动';
      else if (st.phase === 'event') msg = '事件发生';
    }
    if (st.challengeResult && st.challengeResult !== prev.rid) {
      msg = st.challengeResult === 'honest' ? '质疑失败，对方是诚实的' : '质疑成功，对方在撒谎';
    }
    if (st.rouletteResult && st.rouletteResult !== prev.rid) {
      msg = st.rouletteResult === 'dead' ? '枪响，有玩家出局' : '空膛，安然无恙';
    }
    if (msg) setSrMsg(msg + '。');
    srPrevRef.current = { phase: st.phase, rid: st.challengeResult || st.rouletteResult || '' };
  }, [st.phase, st.challengeResult, st.rouletteResult, st.curPlayer, st.players]);

  // ── AI 抉择自动处理（单机或联机 host 的 AI；人类 chooser 由其客户端 dispatch） ──
  useEffect(() => {
    if (st.phase !== 'event' || !st.event || !st.event.choices || !st.eventChoice || st.eventResult) return;
    if (isMpClient) return; // 联机客户端不代 AI 做抉择，host 端统一处理
    const chooser = st.players.find(p => p.id === st.eventChoice.chooserId);
    if (!chooser || chooser.isHuman) return;
    const t = setTimeout(() => {
      dispatch({ type: 'EVENT_CHOICE', choiceId: aiPickChoice(st.event, chooser) });
    }, 900);
    return () => clearTimeout(t);
  }, [st.phase, st.eventChoice, st.eventResult, st.event]);

  const startSingle = useCallback((diff, cfgs, selectedAIs, inc, sort, maxPlay = 5, playMode = 'cards') => {
    setMode('single');
    setScreen('playing');
    setIsHost(false);
    connRef.current = null;
    localPlayerIdRef.current = null;
    // 埋点：单机开局（未配置统计 provider 时静默跳过，不影响游戏）
    try {
      if (typeof LDAnalytics !== 'undefined') {
        LDAnalytics.track('game_start', {
          mode: 'single', playMode, difficulty: diff, aiCount: (selectedAis || []).length,
        });
      }
    } catch (e) { /* 统计异常不影响开局 */ }
    if (playMode === 'dice') {
      // 大话骰——1 玩家 + 所选 AI，平行状态机接管对局
      setGameKind('dice');
      dispatch({ type: 'RESET' }); // 清牌局残留
      diceDispatch({
        type: 'DICE_START',
        difficulty: diff,
        players: [
          { name: (currentUser && currentUser.name) || '你', isAI: false },
          ...selectedAIs.map(i => ({ name: AI_NAMES[i] || ('酒客' + (i + 1)), isAI: true, personality: ['conservative', 'aggressive', 'impatient'][i % 3] })),
        ],
      });
    } else {
      setGameKind('cards');
      diceDispatch({ type: 'DICE_RESET' }); // 清骰局残留
      dispatch({ type: 'START', difficulty: diff, aiConfigs: cfgs, selectedAIs: selectedAIs, incrementalRoulette: inc, autoSortHand: sort, maxPlay: maxPlay });
    }
    startMusic();
  }, [startMusic]);

  // ── 房主侧单连接处理（v180：抽至组件级，开局与房主转移共用） ──
  setupHostConnRef.current = (c) => {
    c.on('close', () => {
      const pid = c.playerId;
      if (pid == null) return;
      if (mpRef.current) mpRef.current.conns = mpRef.current.conns.filter(x => x !== c);
      toast.info('玩家断开连接，等待重连...');
      // 断线可视化——host 横幅 + 广播 client 同步展示（原 toast 一闪而过，旁观者不知情）
      const offP = stRef.current && stRef.current.players && stRef.current.players[pid];
      setLeftAnn({ pid: pid, name: (offP && offP.name) || '玩家', deadline: Date.now() + 90000 });
      mpRef.current.conns.forEach(ec => {
        if (ec.open) try { ec.send({ type: 'meta', subType: 'PLAYER_OFFLINE', pid: pid, name: (offP && offP.name) || '玩家', leftAt: Date.now() }); } catch (e) {}
      });
      // 90s 未重连 → 自动离席（先推进阻塞点再清人，动作序列见 playerLeftActions）
      if (leftTimersRef.current[pid]) clearTimeout(leftTimersRef.current[pid]);
      leftTimersRef.current[pid] = setTimeout(() => {
        delete leftTimersRef.current[pid];
        const s = stRef.current;
        const p = s && s.players && s.players[pid];
        if (!p || !p.alive || !p.isHuman) return; // 已重连后复活判定在此（重连会清 timer，这里是兜底）
        playerLeftActions(s, pid).forEach(a => dispatch(a));
        toast.info((p.name || '玩家') + ' 长时间未重连，已自动离席');
        setLeftAnn(null); // 离席落地，撤横幅
        if (mpRef.current && mpRef.current.conns) mpRef.current.conns.forEach(ec => {
          if (ec.open) try { ec.send({ type: 'meta', subType: 'PLAYER_ONLINE', pid: pid }); } catch (e) {}
        });
      }, 90000);
    });
    c.on('data', data => {
      if (data?.type === 'client_left' && gameKindRef.current === 'dice') {
        diceDispatch({ type: 'DICE_PLAYER_LEFT', pid: c.playerId }); // 骰局断线即出局
        return;
      }
      // 骰局动作——host 权威校验后推进（骰局 state 与牌局 st 平行，走 diceDispatch）
      if (data?.type === 'dice_action') {
        if (gameKindRef.current !== 'dice') return;
        const act = data.action;
        if (!act || !['DICE_BID', 'DICE_CALL', 'DICE_REVEAL_DONE', 'DICE_ROULETTE_DONE'].includes(act.type)) return;
        const d = dstRef.current;
        if (!d) return;
        if (act.type === 'DICE_BID') {
          if (d.phase !== 'bid' || act.pid !== d.curPlayer) return;
          if (!diceLegalBid(d, act.count, act.face)) return;
        } else if (act.type === 'DICE_CALL') {
          if (d.phase !== 'bid' || act.pid !== d.curPlayer || !d.lastBid) return;
        } else if (act.type === 'DICE_REVEAL_DONE') {
          if (d.phase !== 'reveal') return;
        } else if (act.type === 'DICE_ROULETTE_DONE') { // 多端各自收尾，首个推进后其余被拒（幂等）
          if (d.phase !== 'roulette') return;
        }
        diceDispatch(act);
        return;
      }
      if (data?.type === 'game_action') {
        const act = data.action;
        const s = stRef.current;
        const pid = c.playerId;
        const allowed = ['PLAY', 'CHALLENGE', 'CONTINUE', 'PEEK_REVEAL', 'RECONSIDER', 'BEGIN_DEALING', 'EVENT_CHOICE', 'SKILL_USE', 'SET_DIFF'];
        if (!allowed.includes(act.type)) return;
        if (act.type === 'SKILL_USE') {
          // 仅角色本人可发动（引擎 skillAvailable 再校验一层）
          if (pid !== act.pid) return;
          dispatch(act);
          return;
        }
        if (act.type === 'EVENT_CHOICE') {
          // 仅抉择者本人可选
          const ec = s.eventChoice;
          if (!ec || pid !== ec.chooserId) return;
          dispatch(act);
          return;
        }
        if (act.type === 'BEGIN_DEALING') {
          if (s.phase !== 'event') return;
          dispatch(act);
          return;
        }
        const p = s.players.find(x => x.id === pid);
        if (!p || !p.alive) return;
        if (act.type === 'PEEK_REVEAL') {
          if (s.phase !== 'peek_phase') return;
          if (s.lastClaim?.playerId !== pid) return;
          const maxPeek = Math.min(3, s.tableCards.length - 1);
          if (act.ids && act.ids.length > maxPeek) return;
          if (act.ids && !act.ids.every(id => s.tableCards.some(c => c.id === id))) return;
        } else if (act.type === 'RECONSIDER') {
          if (s.phase !== 'reconsider_phase') return;
          if (s.challengerId !== pid) return;
          if (!['challenge', 'continue'].includes(act.decision)) return;
        } else {
          if (pid !== s.curPlayer) return;
          if (act.type === 'PLAY') {
            if (s.phase !== 'player_turn') return;
            const handIds = p.hand.map(card => card.id);
            if (!act.ids || !act.ids.every(id => handIds.includes(id))) return;
          }
          if (act.type === 'CHALLENGE') {
            if (s.phase !== 'challenge_phase') return;
            if (act.cid !== pid) return;
          }
          if (act.type === 'CONTINUE') {
            if (s.phase !== 'player_turn' && s.phase !== 'challenge_phase') return;
          }
        }
        dispatch(act);
      } else if (data?.type === 'meta') {
        // 房主广播的元信息，房主自己也会收到
        if (data.subType === 'PAUSE') setPaused(true);
        else if (data.subType === 'RESUME') setPaused(false);
        else if (data.subType === 'PLAYER_OFFLINE') setLeftAnn({ pid: data.pid, name: data.name, deadline: (data.leftAt || Date.now()) + 90000 });
        else if (data.subType === 'PLAYER_ONLINE') setLeftAnn(prev => (prev && prev.pid === data.pid) ? null : prev);
      } else if (data?.type === 'chat') {
        // host 接收侧清洗后再入列/转发
        const msg = { name: sanitizeChatName(data.name), text: sanitizeChatText(data.text), time: Date.now() };
        setChatMsgs(prev => [...prev.slice(-50), msg]);
        try { Sfx.play('uiChat'); } catch (e) {} // 消息到达提示音
        mpRef.current.conns.forEach(ec => {
          if (ec.open) try { ec.send({ type: 'chat', ...msg }); } catch (e) {}
        });
      } else if (data?.type === 'emote') {
        // 表情互动——host 校验合法性与发送者存活后入列、调度 AI 反应并广播
        if (!EMOTE_VALID.has(data.emote)) return;
        try { Sfx.play('uiChat'); } catch (e) {} // 表情到达提示音
        { // 全桌节流（host 权威）——超频直接丢弃，不广播不气泡
          const now = Date.now();
          if (now - emoteGateRef.current < EMOTE_GLOBAL_MS) return;
          emoteGateRef.current = now;
        }
        const pid = c.playerId;
        const s = stRef.current;
        const sender = s && s.players && s.players[pid];
        if (!sender || !sender.alive) return;
        pushEmote(pid, data.emote);
        scheduleAiEmoteReaction(data.emote, s);
        mpRef.current.conns.forEach(ec => {
          if (ec.open) try { ec.send({ type: 'emote', pid, emote: data.emote }); } catch (e) {}
        });
      } else if (data?.type === 'client_left') {
        try { c.close(); } catch (e) {}
      }
    });
  };

  const startMulti = useCallback((rid, pls, host, mp, difficulty = 'normal', playMode = 'cards', turnLimit = DEFAULT_TURN_LIMIT) => {
    mpRef.current = mp;
    setTurnLimit(turnLimit);
    // 信令层自动重连：WebSocket 意外断开时 PeerJS 默认不恢复，这里主动 reconnect
    if (mp && mp.peer && !mp._sigBound) {
      mp._sigBound = true;
      mp.peer.on('disconnected', () => {
        try { if (!mp.peer.destroyed) mp.peer.reconnect(); } catch (e) {}
      });
    }
    setIsHost(host);
    wasHostRef.current = !!host; // 原房主标记：掉线后只重连不接管
    setMpPlayers(pls);
    roomIdRef.current = rid;
    gameStartRef.current = Date.now();
    setMode('multiplayer');
    setScreen('playing');
    // 埋点：联机开局
    try {
      if (typeof LDAnalytics !== 'undefined') {
        LDAnalytics.track('game_start', {
          mode: 'multiplayer', playMode, players: (pls || []).length, isHost: !!host,
        });
      }
    } catch (e) { /* 统计异常不影响开局 */ }
    const humanLobbyIdx = pls.findIndex(p => p.isLocal);
    localPlayerIdRef.current = humanLobbyIdx;
    connRef.current = !host && mp ? (mp.conns?.[0] || null) : null;
    if (mp) mp.inGame = true;
    const setupHostConnListener = (c) => { if (setupHostConnRef.current) setupHostConnRef.current(c); };
    if (host && mp) {
      mp.onReconnect = (conn) => {
        const onReconnectData = (data) => {
          if (data?.type === 'reconnect') {
            try { conn.off('data', onReconnectData); } catch (e) {}
            const s = stRef.current;
            const targetP = s.players.find(p => p.name === data.name && !p.isLocal && !p.isAI);
            if (targetP) {
              conn.playerId = targetP.id;
              // 重连成功 → 清除该玩家的断线离席计时器
              if (leftTimersRef.current[targetP.id]) { clearTimeout(leftTimersRef.current[targetP.id]); delete leftTimersRef.current[targetP.id]; }
              const oldConns = mp.conns.filter(c => c.playerId === targetP.id);
              oldConns.forEach(oc => { try { oc.close(); } catch (e) {} });
              mp.conns = mp.conns.filter(c => c.playerId !== targetP.id);
              mp.conns.push(conn);
              const safe = toPublicState(s, targetP.id);
              try { conn.send({ type: 'state_sync', state: safe }); } catch (e) {}
              toast.info(targetP.name + ' 已重连');
              setLeftAnn(null);
              mp.conns.forEach(ec => {
                if (ec.open && ec !== conn) try { ec.send({ type: 'meta', subType: 'PLAYER_ONLINE', pid: targetP.id }); } catch (e) {}
              });
              setupHostConnListener(conn);
            } else {
              try { conn.send({ type: 'host_returned_lobby' }); } catch (e) {}
              try { conn.close(); } catch (e) {}
            }
          }
        };
        conn.on('data', onReconnectData);
      };
      // 观战者接管（v188）：发 spectate 版 game_start（无座位认领）+ 全量公开态；骰局暂不支持
      mp.onSpectator = (conn) => {
        conn.spectator = true;
        if (!mp.spectators) mp.spectators = [];
        mp.spectators = mp.spectators.filter(sc => sc !== conn && sc.open);
        mp.spectators.push(conn);
        if (gameKindRef.current === 'dice') {
          try { conn.send({ type: 'join_rejected', reason: '骰局暂不支持观战' }); } catch (e) {}
          try { conn.close(); } catch (e) {}
          return;
        }
        const s = stRef.current;
        try {
          conn.send({ type: 'game_start', spectate: true, players: s.players.map(p => ({ id: p.id, name: p.name, isHost: p.id === localPlayerIdRef.current, isAI: !!p.isAI, ready: true })), playMode: 'cards', turnLimit: turnLimitRef.current });
          conn.send({ type: 'state_sync', state: toPublicState(s, -1) }); // 观战视角：不匹配任何座位 → 全员手牌剥离
        } catch (e) {}
        toast.info('一位观众进入了直播间');
      };
    }
    if (host && mp && mp.conns) {
      const clientPlayerIds = pls
        .map((p, i) => ({ p, i }))
        .filter(({ p }) => !p.isHost && !p.isAI)
        .map(({ i }) => i);
      mp.conns.forEach((c, ci) => {
        c.playerId = clientPlayerIds[ci] ?? (ci + 1);
        setupHostConnListener(c);
      });
    }
    if (playMode === 'dice') {
      // 联机大话骰——host 权威：host 建局摇骰广播；client 由 dice_state_sync 接管
      setGameKind('dice');
      dispatch({ type: 'RESTART' }); // 清牌局残留
      // AI 补位—
      // AI 动作由既有 host 权威 effect 驱动，dst 变化自动广播 client，无需新协议
      const humanN = pls.filter(p => !p.isAI).length;
      const totalN = pls.length;
      const fillPool = ['独眼杰克', '瘸腿老汤姆', '红发玛丽'].filter(n => !pls.some(p => p.name === n));
      const aiFill = fillPool.slice(0, Math.max(0, 4 - totalN));
      const DICE_PERSONAS = ['conservative', 'aggressive', 'impatient'];
      diceDispatch({
        type: 'DICE_START',
        difficulty: difficulty,
        players: [
          ...pls.map(p => p.isAI
            ? { name: p.name, isAI: true, personality: DICE_PERSONAS[totalN % 3] }
            : { name: p.name, isAI: false }),
          ...aiFill.map((name, i) => ({ name: name, isAI: true, personality: DICE_PERSONAS[(totalN + i) % 3] })),
        ],
      });
      startMusic();
      return;
    }
    setGameKind('cards');
    diceDispatch({ type: 'DICE_RESET' });
    // 「不用等凑齐人，随时开局」
    // 只有 host 补位：client 端状态由 host 广播覆盖，本地补位只会造成短暂不一致
    const aiFill = host ? aiFillPlayers(pls, 4) : [];
    const mpStart = aiFill.length ? [...pls, ...aiFill] : pls;
    if (aiFill.length) toast.info('人数不足，已补 ' + aiFill.length + ' 位 AI 酒客');
    dispatch({ type: 'START', difficulty: difficulty, mpPlayers: mpStart, incrementalRoulette: true, autoSortHand: true }); // 两项锁定开启（host 权威，SYNC_STATE 广播覆盖 client 本地壳值）
    startMusic();
  }, [startMusic]);

  const broadcastThrottleRef = useRef({ last: 0, pending: null, timer: null });
  const broadcastState = useCallback((state) => {
    const mp = mpRef.current;
    if (!mp || !mp.conns || mp.conns.length === 0) return;
    const now = Date.now();
    const THROTTLE_MS = 16;
    const doBroadcast = (s) => {
      broadcastThrottleRef.current.last = Date.now();
      broadcastThrottleRef.current.pending = null;
      if (broadcastThrottleRef.current.timer) {
        clearTimeout(broadcastThrottleRef.current.timer);
        broadcastThrottleRef.current.timer = null;
      }
      mp.conns.forEach((c, ci) => {
        if (!c.open) return;
        const clientPlayerIdx = c.playerId ?? (ci + 1);
        const safe = toPublicState(s, clientPlayerIdx);
        try { c.send({ type: 'state_sync', state: safe }); } catch (e) {}
      });
      // 观众同步（v188）：全量公开态（不匹配任何座位 → 无手牌）
      if (mp.spectators) mp.spectators.forEach(sc => {
        if (!sc.open) return;
        try { sc.send({ type: 'state_sync', state: toPublicState(s, -1) }); } catch (e) {}
      });
    };
    if (now - broadcastThrottleRef.current.last >= THROTTLE_MS) {
      doBroadcast(state);
    } else {
      broadcastThrottleRef.current.pending = state;
      if (!broadcastThrottleRef.current.timer) {
        const delay = THROTTLE_MS - (now - broadcastThrottleRef.current.last);
        broadcastThrottleRef.current.timer = setTimeout(() => {
          const pending = broadcastThrottleRef.current.pending;
          if (pending) doBroadcast(pending);
          else broadcastThrottleRef.current.timer = null;
        }, delay);
      }
    }
  }, []);

  // ── 表情快捷互动 ──
  // 入列本机气泡（2.5s 后自动移除；联机 client 的气泡统一由 host 广播驱动）
  const pushEmote = useCallback((pid, emoteId) => {
    const item = { pid, emote: emoteId, ts: Date.now() };
    setEmotes(prev => [...prev.slice(-12), item]);
    const t = setTimeout(() => {
      setEmotes(prev => prev.filter(e => e.ts !== item.ts));
    }, EMOTE_LIVE_MS + 200);
    emoteTimersRef.current.push(t);
  }, []);

  // 角色台词入列（3.8s 自动移除；全局 1.6s 冷却；同屏最多 3 条）
  const pushSay = useCallback((pid, text) => {
    if (!text || pid == null) return false;
    const now = Date.now();
    if (now - sayCoolRef.current < 1600) return false;
    sayCoolRef.current = now;
    const item = { pid, text, ts: now };
    setSays(prev => [...prev.slice(-2), item]);
    const t = setTimeout(() => { setSays(prev => prev.filter(s => s.ts !== item.ts)); }, 3800);
    emoteTimersRef.current.push(t);
    return true;
  }, []);

  // AI 表情反应调度（单机/host 权威侧）：每名存活 AI 独立判定，至多 1 名回应（防刷屏）
  const scheduleAiEmoteReaction = useCallback((emoteId, stateOverride) => {
    const s = stateOverride || stRef.current;
    if (!s || !s.players) return;
    const ais = s.players.filter(p => p.isAI && p.alive);
    for (const ai of ais) {
      const react = aiReactToEmote(emoteId, {
        persona: ai.persona || null,
        wasLastBluff: aiHonestRef.current[ai.id] === false,
        wasCaught: s.lastCaughtPid != null && s.lastCaughtPid === ai.id,
      });
      if (react) {
        const t = setTimeout(() => pushEmote(ai.id, react), 600 + Math.random() * 1200);
        emoteTimersRef.current.push(t);
        return;
      }
    }
  }, [pushEmote]);

  // 玩家发送表情（单机/联机通用；3s 冷却防刷屏；联机 client 发后等 host 广播）
  const sendEmote = useCallback((emoteId) => {
    if (!EMOTE_VALID.has(emoteId)) return;
    const now = Date.now();
    if (now - emoteCdRef.current < EMOTE_CD_MS) return;
    emoteCdRef.current = now;
    setEmoteOpen(false);
    if (mode === 'multiplayer' && !isHost) {
      const conn = connRef.current;
      if (conn && conn.open) { try { conn.send({ type: 'emote', emote: emoteId }); } catch (e) {} }
      return;
    }
    const me = stRef.current && stRef.current.players.find(p => p.isLocal);
    if (!me) return;
    pushEmote(me.id, emoteId);
    scheduleAiEmoteReaction(emoteId, null);
    if (mode === 'multiplayer' && isHost) {
      const now2 = Date.now();
      if (now2 - emoteGateRef.current >= EMOTE_GLOBAL_MS) { // 全桌节流同闸
        emoteGateRef.current = now2;
        mpRef.current && mpRef.current.conns && mpRef.current.conns.forEach(ec => {
          if (ec.open) try { ec.send({ type: 'emote', pid: me.id, emote: emoteId }); } catch (e) {}
        });
      }
    }
  }, [mode, isHost, pushEmote, scheduleAiEmoteReaction]);

  useEffect(() => {
    if (isHost || mode !== 'multiplayer') return;
    const conn = connRef.current;
    if (!conn) return;
    const handler = (data) => {
      lastHostSeenRef.current = Date.now(); // 任何来自房主的消息都算心跳
      if (data?.type === 'meta') {
        if (data.subType === 'PAUSE') setPaused(true);
        else if (data.subType === 'RESUME') setPaused(false);
      } else if (data?.type === 'chat') {
        // client 接收侧同样清洗（host 已洗过，双保险防转发链外旁路）
        setChatMsgs(prev => [...prev.slice(-50), { name: sanitizeChatName(data.name), text: sanitizeChatText(data.text), time: data.time }]);
      } else if (data?.type === 'emote') {
        // host 广播的表情气泡（pid 已由 host 校验）
        if (EMOTE_VALID.has(data.emote) && data.pid != null) pushEmote(data.pid, data.emote);
      }
    };
    conn.on('data', handler);
    return () => { try { conn.off?.('data', handler); } catch (e) {} };
  }, [isHost, mode, connVersion, pushEmote]);

  const sendChat = useCallback(() => {
    const text = sanitizeChatText(chatInput); // 发送侧统一清洗
    if (!text) return;
    const myName = sanitizeChatName(st.players.find(p => p.isLocal)?.name || '我');
    if (isHost) {
      const msg = { name: myName, text, time: Date.now() };
      setChatMsgs(prev => [...prev.slice(-50), msg]);
      mpRef.current?.conns?.forEach(c => {
        if (c.open) try { c.send({ type: 'chat', ...msg }); } catch (e) {}
      });
    } else if (connRef.current?.open) {
      try { connRef.current.send({ type: 'chat', name: myName, text }); } catch (e) {}
    }
    setChatInput('');
  }, [chatInput, isHost, st.players]);

  // 批二：重连临时 peer 与 timer 引用
  const reconPeerRef = useRef(null);
  const reconTimersRef = useRef([]);
  const reconTimer = function (fn, ms) { const t = setTimeout(fn, ms); reconTimersRef.current.push(t); return t; };
  // 联机玩家断线离席计时器（host 侧，pid -> timer）
  const leftTimersRef = useRef({});
  // 对局卸载时清理重连残留
  const reconCleanup = function () {
    reconTimersRef.current.forEach(function (t) { clearTimeout(t); });
    reconTimersRef.current = [];
    Object.keys(leftTimersRef.current).forEach(function (k) { clearTimeout(leftTimersRef.current[k]); });
    leftTimersRef.current = {};
    try { reconPeerRef.current?.destroy?.(); } catch (e) {}
    reconPeerRef.current = null;
  };
  // v180 房主转移：重连目标——先原房主地址，两轮失败后改连继任房主地址
  const connectHostTarget = (rid, attempt) => `ld-${rid}-${attempt <= 2 ? 'h' : 'h2'}`;
  // 原房主掉线后，由在线真人中座次最靠前者用最后快照接管（内测妥协：快照含各家手牌）
  // 原房主（wasHostRef）只重连不接管，防止信令恢复后双房主；接管成功后广播链自动恢复
  // 信令瞬时不稳时 new Peer 可能长时间不 open 也不报错 → 10 秒超时重建，最多 3 次
  const attemptTakeOver = (n) => {
    if (n > 3) { takingOverRef.current = false; toast.error('接任房主失败，请返回重进'); return false; }
    const snap = fullSnapRef.current;
    const rid = roomIdRef.current;
    if (!snap || !rid) return false;
    const src = snap.gameKind === 'dice' ? snap.dst : snap.st;
    if (!src || !src.players) return false;
    const myPid = localPlayerIdRef.current;
    const humans = src.players.filter(p => p.isHuman && p.alive && p.id !== myPid && p.id !== snap.hostPid).map(p => p.id); // 排除原房主（掉线者）
    if (humans.length && Math.min(...humans) < (myPid == null ? Infinity : myPid)) return false; // 有更靠前的真人，归他接管
    takingOverRef.current = true;
    try { connRef.current?.close?.(); } catch (e) {}
    connRef.current = null;
    try { reconPeerRef.current?.destroy?.(); } catch (e) {}
    reconPeerRef.current = null;
    try { mpRef.current?.peer?.destroy?.(); } catch (e) {}
    const peer = new Peer('ld-' + rid + '-h2', { debug: 0, config: ICE_CONFIG });
    const mp = { peer, conns: [], inGame: true };
    mpRef.current = mp;
    const myName = myPid != null && src.players[myPid] ? (src.players[myPid].name || '玩家') : '玩家';
    let settled = false;
    // 复刻原房主的 reconnect 协议：老 client 报名字 → 对号入座 → 下发公开态；join=掉线者刷新后从大厅回座
    peer.on('connection', conn => {
      const onData = (data) => {
        if (data?.type !== 'reconnect' && data?.type !== 'join') return;
        try { conn.off('data', onData); } catch (e) {}
        const s = stRef.current;
        const targetP = s && s.players.find(p => p.name === data.name && !p.isLocal && !p.isAI);
        if (targetP) {
          conn.playerId = targetP.id;
          if (leftTimersRef.current[targetP.id]) { clearTimeout(leftTimersRef.current[targetP.id]); delete leftTimersRef.current[targetP.id]; }
          mp.conns = mp.conns.filter(c => c.playerId !== targetP.id);
          mp.conns.push(conn);
          try { conn.send({ type: 'meta', subType: 'HOST_TAKEN', name: myName }); } catch (e) {}
          if (data.type === 'join') {
            // 掉线者经大厅回座（join 协议）：补发 welcome + game_start，让 client 端大厅流程直接进对局屏
            try { conn.send({ type: 'welcome', playerId: targetP.id }); } catch (e) {}
            try { conn.send({ type: 'game_start', players: s.players.map(p => ({ id: p.id, name: p.name, isHost: p.id === localPlayerIdRef.current, isAI: !!p.isAI, ready: true })), playMode: gameKindRef.current === 'dice' ? 'dice' : 'cards', turnLimit: turnLimitRef.current }); } catch (e) {}
          }
          try { conn.send({ type: 'state_sync', state: toPublicState(s, targetP.id) }); } catch (e) {}
          setLeftAnn(null);
          mp.conns.forEach(ec => { if (ec.open && ec !== conn) try { ec.send({ type: 'meta', subType: 'PLAYER_ONLINE', pid: targetP.id }); } catch (e) {} });
          if (setupHostConnRef.current) setupHostConnRef.current(conn);
        } else {
          try { conn.send({ type: 'host_returned_lobby' }); } catch (e) {}
          try { conn.close(); } catch (e) {}
        }
      };
      conn.on('data', onData);
    });
    const retry = () => { if (settled) return; settled = true; try { peer.destroy(); } catch (e) {} setTimeout(() => attemptTakeOver(n + 1), 1500); };
    peer.on('open', () => {
      settled = true;
      wasHostRef.current = true;
      setIsHost(true);
      setReconnecting(false);
      // 座位号以快照为准：除掉线房主外的唯一真人就是自己（继任条件已保证），修正 localPlayerIdRef 可能的历史偏差
      const meP = src.players.find(p => p.isHuman && p.alive && p.id !== snap.hostPid);
      const myPid2 = meP ? meP.id : myPid;
      localPlayerIdRef.current = myPid2;
      if (snap.gameKind === 'dice' && snap.dst) {
        diceDispatch({ type: 'SYNC_DICE', state: snap.dst });
      } else if (snap.st) {
        // 牌局按新视角重标 isLocal（快照是原房主视角）
        dispatch({ type: 'SYNC_STATE', state: { ...snap.st, players: snap.st.players.map(pl => ({ ...pl, isLocal: pl.id === myPid2 })) } });
      }
      if (snap.turnLimit != null) setTurnLimit(snap.turnLimit);
      // 掉线的其他真人：挂 90s 自动离席计时 + 断线横幅（与原房主侧断连处理一致）
      src.players.filter(p => p.isHuman && p.alive && p.id !== myPid).forEach(p => {
        setLeftAnn({ pid: p.id, name: p.name || '玩家', deadline: Date.now() + 90000 });
        if (leftTimersRef.current[p.id]) clearTimeout(leftTimersRef.current[p.id]);
        leftDeadlinesRef.current[p.id] = Date.now() + 90000; // 截止时间由快照 interval 的 host tick 检查执行
      });
      toast.success('你已接任房主，牌局继续');
      takingOverRef.current = false;
    });
    peer.on('error', (err) => { try { localStorage.setItem('__to_err', String(err && err.type || err)); } catch (e) {} if (!settled && !peer.open) retry(); else takingOverRef.current = false; });
    setTimeout(() => { if (!settled && !peer.open) retry(); }, 10000);
    return true;
  };

  const takeOverHost = () => attemptTakeOver(1);

  const reconnectToHost = useCallback(() => {
    if (isHost) return;
    const rid = roomIdRef.current;
    if (!rid) return;
    setReconnecting(true);
    reconCleanup(); // 清上轮残留 peer/timer
    toast.info('连接断开，正在重连...');
    if (takeOverHost()) return; // 满足继任条件则直接接管，不再重连旧地址

    const tryReconnect = (attempt) => {
      if (attempt > 5) {
        reconCleanup();
        setReconnecting(false);
        toast.error('重连失败，返回主菜单');
        try { mpRef.current?.destroy?.(); } catch (e) {}
        mpRef.current = null;
        connRef.current = null;
        localPlayerIdRef.current = null;
        setScreen('idle');
        setMode('single');
        setIsHost(false);
        dispatch({ type: 'RESTART' });
        return;
      }
      try {
        const mp = mpRef.current;
        if (!mp || !mp.peer) {
          try { reconPeerRef.current?.destroy?.(); } catch (e) {} // 销毁上一次重试的半成品 peer
          const newPeer = new Peer({ debug: 0, config: ICE_CONFIG });
          reconPeerRef.current = newPeer;
          newPeer.on('open', () => {
            const conn = newPeer.connect(connectHostTarget(rid, attempt), { reliable: true, serialization: 'json' });
            conn.on('open', () => {
              mpRef.current = { peer: newPeer, conns: [conn], destroy: () => newPeer.destroy(), inGame: true };
              connRef.current = conn;
              const myName = st.players.find(p => p.isLocal)?.name || '玩家';
              conn.send({ type: 'reconnect', name: myName });
              const onInitialSync = (data) => {
                if (data?.type === 'state_sync') {
                  dispatch({ type: 'SYNC_STATE', state: data.state });
                  reconTimersRef.current.forEach(function (t) { clearTimeout(t); });
                  reconTimersRef.current = [];
                  reconPeerRef.current = null; // newPeer 已转正为正式连接
                  setReconnecting(false);
                  setConnVersion(v => v + 1);
                  toast.success('重连成功');
                  try { conn.off('data', onInitialSync); } catch (e) {}
                } else if (data?.type === 'host_returned_lobby') {
                  setReconnecting(false);
                  connRef.current = null;
                  localPlayerIdRef.current = null;
                  try { mpRef.current?.destroy?.(); } catch (e) {}
                  mpRef.current = null;
                  setScreen('idle');
                  setMode('single');
                  setIsHost(false);
                  dispatch({ type: 'RESTART' });
                  toast.info('房主已结束游戏');
                }
              };
              conn.on('data', onInitialSync);
            });
            conn.on('error', () => {
              reconTimer(() => tryReconnect(attempt + 1), 2000);
            });
          });
          newPeer.on('error', () => {
            reconTimer(() => tryReconnect(attempt + 1), 2000);
          });
        } else {
          const conn = mp.peer.connect(connectHostTarget(rid, attempt), { reliable: true, serialization: 'json' });
          conn.on('open', () => {
            mp.conns = [conn];
            mp.inGame = true;
            connRef.current = conn;
            const myName = st.players.find(p => p.isLocal)?.name || '玩家';
            conn.send({ type: 'reconnect', name: myName });
            const onInitialSync = (data) => {
              if (data?.type === 'state_sync') {
                dispatch({ type: 'SYNC_STATE', state: data.state });
                setReconnecting(false);
                setConnVersion(v => v + 1);
                toast.success('重连成功');
                try { conn.off('data', onInitialSync); } catch (e) {}
              } else if (data?.type === 'host_returned_lobby') {
                setReconnecting(false);
                connRef.current = null;
                localPlayerIdRef.current = null;
                try { mpRef.current?.destroy?.(); } catch (e) {}
                mpRef.current = null;
                setScreen('idle');
                setMode('single');
                setIsHost(false);
                dispatch({ type: 'RESTART' });
                toast.info('房主已结束游戏');
              }
            };
            conn.on('data', onInitialSync);
          });
          conn.on('error', () => {
            reconTimer(() => tryReconnect(attempt + 1), 2000);
          });
        }
      } catch (e) {
        reconTimer(() => tryReconnect(attempt + 1), 2000);
      }
    };
    tryReconnect(1);
  }, [isHost, st.players]);
  reconnectFnRef.current = reconnectToHost;

  useEffect(function () {
    return function () {
      reconTimersRef.current.forEach(function (t) { clearTimeout(t); });
      reconTimersRef.current = [];
      try { reconPeerRef.current?.destroy?.(); } catch (e) {}
      reconPeerRef.current = null;
    };
  }, []);
  const reconnectingRef = useRef(false);
  useEffect(() => { reconnectingRef.current = reconnecting; }, [reconnecting]);
  useEffect(() => {
    if (isHost || mode !== 'multiplayer') return;
    const conn = connRef.current;
    if (!conn) return;
    const onClose = () => {
      if (!reconnectingRef.current) {
        reconnectToHost();
      }
    };
    conn.on('close', onClose);
    return () => { try { conn.off?.('close', onClose); } catch (e) {} };
  }, [isHost, mode, connVersion, reconnectToHost]);

  const sendAction = useCallback((action) => {
    if (mode === 'multiplayer' && !isHost) {
      const conn = connRef.current;
      if (conn && conn.open) {
        if (['PLAY', 'CHALLENGE', 'CONTINUE', 'PEEK_REVEAL', 'RECONSIDER', 'EVENT_CHOICE', 'SKILL_USE'].includes(action.type)) {
          dispatch(action);
        }
        try { conn.send({ type: 'game_action', action }); } catch (e) {}
      }
    } else {
      dispatch(action);
    }
  }, [mode, isHost]);

  // 暂停/继续：房主切换时广播给客户端
  const togglePause = useCallback(() => {
    const next = !paused;
    setPaused(next);
    if (mode === 'multiplayer' && isHost) {
      const mp = mpRef.current;
      if (mp && mp.conns) {
        mp.conns.forEach(c => {
          if (c.open) try { c.send({ type: 'meta', subType: next ? 'PAUSE' : 'RESUME' }); } catch (e) {}
        });
      }
    }
  }, [paused, mode, isHost]);

  useEffect(() => {
    if (mode !== 'multiplayer' || !isHost) return;
    broadcastState(st);
  }, [mode, isHost, st, broadcastState]);

  // ── v133 P0-①：联机人类回合超时托管（host 权威） ──
  // 挂机玩家会无限阻塞全场。player_turn 超时自动出首张牌
  // challenge_phase 超时自动放过（CONTINUE）；单机不受影响（mode 门）
  useEffect(() => {
    if (mode !== 'multiplayer' || !isHost || paused) return undefined;
    if (!st || !st.players) return undefined;
    const turnP = st.players[st.curPlayer];
    if (!turnP || !turnP.isHuman || !turnP.alive) return undefined;
    // 不限时（档位为 0）不代打：先判等待时间再挂计时器
    if (!hostProxyMs(turnLimit, st.phase)) return undefined;
    let ms = 0, act = null;
    if (st.phase === 'player_turn') {
      ms = hostProxyMs(turnLimit, 'player_turn');
      act = () => {
        const s = stRef.current;
        if (!s || s.phase !== 'player_turn' || s.curPlayer !== st.curPlayer) return;
        const hand = s.players[s.curPlayer] && s.players[s.curPlayer].hand;
        if (hand && hand.length > 0) {
          dispatch({ type: 'PLAY', pid: s.curPlayer, ids: [hand[0].id] });
          toast.warning((s.players[s.curPlayer].name || '玩家') + ' 超时，已自动出牌');
        }
      };
    }    else if (st.phase === 'challenge_phase') {
      ms = hostProxyMs(turnLimit, 'challenge_phase');
      act = () => {
        const s = stRef.current;
        if (!s || s.phase !== 'challenge_phase' || s.curPlayer !== st.curPlayer) return;
        dispatch({ type: 'CONTINUE', pid: s.curPlayer });
        toast.warning((s.players[s.curPlayer].name || '玩家') + ' 超时，已自动放过');
      };
    }
    if (!act) return undefined;
    const t = setTimeout(act, ms);
    return () => clearTimeout(t);
  }, [mode, isHost, paused, st]);

  // ── v180 房主转移：host 定期广播完整快照（3 秒一拍，供继任者接管重建牌局） ──
  useEffect(() => {
    if (mode !== 'multiplayer' || !isHost) return undefined;
    const iv = setInterval(() => {
      const mp = mpRef.current;
      if (!mp || !mp.conns) return;
      // 掉线者自动离席（deadline 到点执行；写在此 tick 里比 setTimeout 可靠）
      Object.entries(leftDeadlinesRef.current).forEach(([pidStr, dl]) => {
        if (Date.now() < dl) return;
        const pid = Number(pidStr);
        delete leftDeadlinesRef.current[pid];
        const sNow = stRef.current;
        const pp = sNow && sNow.players && sNow.players[pid];
        if (!pp || !pp.alive || !pp.isHuman) { setLeftAnn(prev => (prev && prev.pid === pid) ? null : prev); return; }
        playerLeftActions(sNow, pid).forEach(a => dispatch(a));
        toast.info((pp.name || '玩家') + ' 长时间未重连，已自动离席');
        setLeftAnn(prev => (prev && prev.pid === pid) ? null : prev);
      });
      const snap = { gameKind: gameKindRef.current, st: stRef.current, dst: dstRef.current, turnLimit: turnLimitRef.current, hostPid: localPlayerIdRef.current };
      try { localStorage.setItem('__snap_send', String(Date.now())); } catch (e) {}
      mp.conns.forEach(c => { if (c.open) try { c.send({ type: 'host_snap', snap }); } catch (e) {} });
    }, 3000);
    return () => clearInterval(iv);
  }, [mode, isHost]);

  // ── v180 房主静默超时：PeerJS 对端销毁不一定触发 close，快照 3s 一拍，10s 无消息即视为掉线 ──
  useEffect(() => {
    if (mode !== 'multiplayer' || isHost) return undefined;
    const iv = setInterval(() => {
      if (reconnectingRef.current || takingOverRef.current || wasHostRef.current) return; // 接管成功后自己是房主，收不到消息属正常，不再触发重连
      if (!connRef.current) return;
      if (gameStartRef.current && Date.now() - gameStartRef.current < 15000) return;
      if (Date.now() - lastHostSeenRef.current > 10000) {
        lastHostSeenRef.current = Date.now(); // 先重置，避免接管失败后每 2s 重触发
        reconnectFnRef.current();
      }
    }, 2000);
    return () => clearInterval(iv);
  }, [mode, isHost]);

  // 骰局广播—
  useEffect(() => {
    if (gameKind !== 'dice' || mode !== 'multiplayer' || !isHost || !dst) return;
    const mp = mpRef.current;
    if (!mp || !mp.conns) return;
    mp.conns.forEach((c, ci) => {
      if (!c.open) return;
      const pid = c.playerId ?? (ci + 1);
      try { c.send({ type: 'dice_state_sync', state: toDicePublicState(dst, pid) }); } catch (e) {}
    });
  }, [gameKind, mode, isHost, dst]);

  useEffect(() => {
    if (mode !== 'multiplayer' || isHost) return;
    const conn = connRef.current;
    if (!conn) return;
    const handler = (data) => {
      if (data && data.type === 'state_sync') {
        dispatch({ type: 'SYNC_STATE', state: data.state });
      } else if (data && data.type === 'host_snap') {
        fullSnapRef.current = data.snap || null; try { localStorage.setItem('__snap_recv', String(Date.now())); } catch (e) {} // 房主快照：仅掉线接管时使用，不进渲染
      } else if (data && data.type === 'dice_state_sync') { // 骰局同步接管（host 公开态）
        diceDispatch({ type: 'SYNC_DICE', state: data.state });
      } else if (data && data.type === 'meta') {
        if (data.subType === 'HOST_TAKEN') toast.info((data.name || '玩家') + ' 已接任房主');
        else if (data.subType === 'PAUSE') setPaused(true);
        else if (data.subType === 'RESUME') setPaused(false);
      } else if (data && data.type === 'host_returned_lobby') {
        connRef.current = null;
        localPlayerIdRef.current = null;
        try { mpRef.current?.destroy?.(); } catch (e) {}
        mpRef.current = null;
        setScreen('idle');
        setMode('single');
        setIsHost(false);
        dispatch({ type: 'RESTART' });
        toast.info('房主已返回大厅');
      }
    };
    conn.on('data', handler);
    return () => { try { conn.off('data', handler); } catch (e) {} };
  }, [mode, isHost, connVersion]);

  const onEventContinue = useCallback(() => {
    sendAction({ type: 'BEGIN_DEALING' });
  }, [sendAction]);

  const handleDealingDone = useCallback(() => {
    const s = stRef.current;
    if (s.round >= 5) {
      const over = s.players.filter(p => p.alive && p.hand.length > 10);
      if (over.length > 0) {
        toast.warning('疲劳机制生效：手牌超过10张的玩家已自动弃牌');
      }
    }
    const aliveCount = s.players.filter(p => p.alive).length;
    const frenzyThreshold = 8 - (4 - aliveCount) * 2;
    if (!s.frenzy && aliveCount >= 2 && s.round >= frenzyThreshold) {
      toast.error(h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 6 } }, h(Icon.Flame, { size: 14 }), '狂热化阶段！计时减少5秒，中枪概率翻倍，万能牌失效！'));
    }
    sendAction({ type: 'DEAL_COMPLETE' });
  }, [sendAction]);

  useEffect(() => {
    if (isMpClient) return;
    if (st.phase !== 'library_dealt' || paused) return;
    const t1 = setTimeout(() => {
      sendAction({ type: 'LIBRARY_REDEAL' });
    }, 2000);
    return () => clearTimeout(t1);
  }, [st.phase, paused, isMpClient]);

  useEffect(() => {
    if (isMpClient) return;
    if (st.phase !== 'ai_turn' || paused || (mode === 'multiplayer' && !isHost)) return;
    if (st.spectateId !== null && st.curPlayer === st.spectateId) return; // 观战者由专门 effect 跳过
    const ai = st.players.find(p => p.id === st.curPlayer && !p.isHuman && p.alive);
    if (!ai) return;
    // AI 主动技能策略——先发动技能，本拍不派 AI_PLAY
    const skillPending = aiWantsSkill(st, ai.id);
    if (skillPending) {
      aiRef.current = setTimeout(() => sendAction({ type: 'SKILL_USE', pid: ai.id, skillId: roleOf(st, ai.id) }), aiDelay(300));
      return () => { if (aiRef.current) clearTimeout(aiRef.current); };
    }
    const aiOpts = {
      noise: (AI_NOISE[st.difficulty] || {}).play || 0,
      diff: st.difficulty,
      // 出牌上限 + B1 局势感知
      maxPlay: st.maxPlay ?? 5,
      persona: ai.persona || null,
      round: st.round,
      aliveCount: st.players.filter(p => p.alive).length,
      lastCaught: st.lastCaughtPid != null && st.lastCaughtPid === ai.id,
      frozen: activeFrozen(st, ai.id),
      blind: isBlackout(st), // 长夜：AI 也看不到自己的牌，盲打
      frenzy: !!st.frenzy, // 狂化轮透传：J 万能失效
    };
    const localPlay = () => {
      const d = aiPlay(ai.hand, st.targetSuit, ai.personality, ai.customConfig, aiOpts);
      aiHonestRef.current[ai.id] = d.honest; // 表情反应决策用（undefined=盲打未知）
      aiRef.current = setTimeout(() => {
        d.cards.length ? sendAction({ type: 'AI_PLAY', pid: ai.id, cards: d.cards }) : sendAction({ type: 'CONTINUE' });
      }, aiDelay(400 + Math.random() * 400));
      return () => { if (aiRef.current) clearTimeout(aiRef.current); };
    };
    // LLM 大脑：单机 + 已配置 Key 时走 GLM 决策（10s 超时/坏输出自动回落本地 AI）
    if (mode === 'single' && LlmAI.enabled() && !aiOpts.blind) {
      let cancelled = false;
      const fzSet = new Set(aiOpts.frozen || []);
      LlmAI.decidePlay({ st: st, ai: ai, target: st.targetSuit, frozenSet: fzSet }, () => {
        const d = aiPlay(ai.hand, st.targetSuit, ai.personality, ai.customConfig, aiOpts);
        return { cards: d.cards };
      }).then(r => {
        if (cancelled || !r) return;
        if (r.honest !== undefined) aiHonestRef.current[ai.id] = r.honest; // LLM 局同样记录诚实度
        LlmAI.announce(ai.name, r, '出牌', r.cards.map(c => c.suit === 'J' ? 'J' : c.suit).join('+') + ' → 声明 ' + st.targetSuit);
        // 演出让位：LLM 等待本身即演出，结果就绪后 400ms 固定节奏即出
        aiRef.current = setTimeout(() => {
          r.cards.length ? sendAction({ type: 'AI_PLAY', pid: ai.id, cards: r.cards }) : sendAction({ type: 'CONTINUE' });
        }, aiDelay(400));
      });
      return () => { cancelled = true; if (aiRef.current) clearTimeout(aiRef.current); };
    }
    return localPlay();
  }, [st.phase, st.curPlayer, st.players, st.targetSuit, st.reversed, st.frozen, st.spectateId, st.round, st.blackoutUntil, st.roles, st.skillCharges, st.skillCd, paused, mode, isHost, isMpClient]);

  useEffect(() => {
    if (isMpClient) return;
    if (st.phase !== 'player_turn' || paused) return;
    if (st.spectateId !== null && st.curPlayer === st.spectateId) return; // 观战者由专门 effect 跳过
    const hm = st.players.find(p => p.id === st.curPlayer && p.isHuman && p.alive);
    if (!hm || hm.hand.length > 0) return;
    const t = setTimeout(() => sendAction({ type: 'CONTINUE' }), 800);
    return () => clearTimeout(t);
  }, [st.phase, st.curPlayer, st.players, paused, isMpClient]);

  // 手牌全被冻结的玩家：无法出牌，自动让过（引擎让过时解冻）
  useEffect(() => {
    if (isMpClient) return;
    if (st.phase !== 'player_turn' || paused) return;
    const hm = st.players.find(p => p.id === st.curPlayer && p.isHuman && p.alive);
    if (!hm || hm.hand.length === 0) return;
    const fz = new Set(activeFrozen(st, hm.id));
    const playable = hm.hand.filter(c => !fz.has(c.id));
    if (playable.length > 0) return;
    toast.info('手牌全部被冻结，跳过本回合');
    const t = setTimeout(() => sendAction({ type: 'CONTINUE' }), 900);
    return () => clearTimeout(t);
  }, [st.phase, st.curPlayer, st.players, st.frozen, paused, isMpClient]);

  useEffect(() => {
    if (isMpClient) return;
    if (st.phase !== 'challenge_phase' || paused || (mode === 'multiplayer' && !isHost)) return;
    const ai = st.players.find(p => p.id === st.curPlayer && !p.isHuman && p.alive);
    if (!ai) return;
    const lastP = st.players.find(p => p.id === st.lastClaim?.playerId);
    // 读出牌者画像吹牌率（host 有权威 knownStats；单机同理）
    const kp = (st.knownStats || {})[st.lastClaim?.playerId];
    const bluffRate = kp && kp.bluffs + kp.honest > 0 ? kp.bluffs / (kp.bluffs + kp.honest) : null;
    const should = aiChallenge(st.lastClaim?.count ?? 1, lastP?.hand.length ?? 0, st.round, st.difficulty, ai.personality, ai.customConfig, (AI_NOISE[st.difficulty] || {}).challenge || 0, {
      persona: ai.persona || null,
      round: st.round,
      aliveCount: st.players.filter(p => p.alive).length,
      handCount: ai.hand.length,
      lastCaught: st.lastCaughtPid != null && st.lastCaughtPid === ai.id,
      bluffRate,
    });
    const localChallenge = () => {
      aiRef.current = setTimeout(() => {
        if (should) {
          sendAction({ type: 'CHALLENGE', cid: ai.id }); // AI 一律普通质疑
        } else {
          sendAction({ type: 'CONTINUE' });
        }
      }, aiDelay(400 + Math.random() * 400));
      return () => { if (aiRef.current) clearTimeout(aiRef.current); };
    };
    // LLM 大脑：质疑决策（10s 超时回落本地启发式）
    if (mode === 'single' && LlmAI.enabled() && lastP) {
      let cancelled = false;
      LlmAI.decideChallenge({ st: st, ai: ai, claimer: lastP, claimCount: st.lastClaim?.count ?? 1 }, () => ({ should: should })).then(r => {
        if (cancelled || !r) return;
        LlmAI.announce(ai.name, r, r.should ? '质疑' : '过牌', r.should ? '质疑 ' + (lastP ? lastP.name : '') : '选择不质疑');
        aiRef.current = setTimeout(() => {
          if (r.should) {
            sendAction({ type: 'CHALLENGE', cid: ai.id });           } else {
            sendAction({ type: 'CONTINUE' });
          }
        }, aiDelay(400)); // 演出让位
      });
      return () => { cancelled = true; if (aiRef.current) clearTimeout(aiRef.current); };
    }
    return localChallenge();
  }, [st.phase, st.curPlayer, st.players, st.lastClaim, st.round, st.difficulty, paused, mode, isHost, isMpClient]);

  useEffect(() => {
    if (isMpClient) return;
    if (st.phase !== 'peek_phase' || paused || (mode === 'multiplayer' && !isHost)) return;
    const claimer = st.players.find(p => p.id === st.lastClaim?.playerId);
    if (!claimer || claimer.isHuman) return;
    const maxPeek = Math.min(3, st.tableCards.length - 1);
    aiRef.current = setTimeout(() => {
      const honest = isHonest(st.tableCards, st.targetSuit, st.frenzy);
      let ids = [];
      if (honest) {
        const truthCards = st.tableCards.filter(c => (st.targetSuit || 'A').includes(c.suit) || c.suit === 'J');
        ids = truthCards.slice(0, 1 + Math.floor(Math.random() * Math.min(2, maxPeek))).map(c => c.id);
      } else {
        const truthCards = st.tableCards.filter(c => (st.targetSuit || 'A').includes(c.suit) || c.suit === 'J');
        if (truthCards.length > 0 && Math.random() < 0.6) {
          ids = truthCards.slice(0, 1 + Math.floor(Math.random() * Math.min(2, truthCards.length, maxPeek))).map(c => c.id);
        }
      }
      sendAction({ type: 'PEEK_REVEAL', ids });
    }, aiDelay(600 + Math.random() * 600));
    return () => { if (aiRef.current) clearTimeout(aiRef.current); };
  }, [st.phase, st.lastClaim, st.tableCards, st.targetSuit, paused, mode, isHost, isMpClient]);

  useEffect(() => {
    if (isMpClient) return;
    if (st.phase !== 'reconsider_phase' || paused || (mode === 'multiplayer' && !isHost)) return;
    const challenger = st.players.find(p => p.id === st.challengerId);
    if (!challenger || challenger.isHuman) return;
    aiRef.current = setTimeout(() => {
      const peeked = st.peekedCards;
      const truthPeeked = peeked.filter(c => (st.targetSuit || 'A').includes(c.suit) || c.suit === 'J').length;
      let challengeProb = 0.5;
      if (peeked.length > 0) {
        challengeProb = 1 - (truthPeeked / peeked.length) * 0.7;
      }
      if (challenger.personality === 'aggressive') challengeProb += 0.15;
      if (challenger.personality === 'conservative') challengeProb -= 0.15;
      const decision = Math.random() < challengeProb ? 'challenge' : 'continue';
      sendAction({ type: 'RECONSIDER', decision });
    }, aiDelay(600 + Math.random() * 600));
    return () => { if (aiRef.current) clearTimeout(aiRef.current); };
  }, [st.phase, st.challengerId, st.peekedCards, st.targetSuit, paused, mode, isHost, isMpClient]);

  useEffect(() => {
    if (isMpClient) return;
    if (st.phase !== 'reveal' || paused) return;
    revRef.current = setTimeout(() => sendAction({ type: 'REVEAL_COMPLETE' }), 2000 + st.tableCards.length * 200);
    return () => { if (revRef.current) clearTimeout(revRef.current); };
  }, [st.phase, st.tableCards.length, paused, isMpClient]);

  useEffect(() => {
    if (isMpClient) return;
    if (st.skipId === null) return;
    if (st.phase !== 'player_turn' && st.phase !== 'ai_turn') return;
    if (st.curPlayer !== st.skipId) return;
    if (paused) return;
    const skipped = st.players.find(p => p.id === st.skipId);
    toast.info((skipped?.name || '玩家') + ' 跳过本回合');
    const t = setTimeout(() => dispatch({ type: 'SKIP_TURN' }), 1200);
    return () => clearTimeout(t);
  }, [st.phase, st.curPlayer, st.skipId, paused, isMpClient]);

  // 观战状态下事件播报自动继续（观战者无需手点"继续"，留 2.2s 读报时间）
  useEffect(() => {
    if (isMpClient) return;
    if (st.spectateId === null) return;
    if (paused) return;
    if (st.phase !== 'event' || !st.event) return;
    // 抉择等待态不自动跳：等 chooser 决策（AI 由上方 effect 代选）
    if (st.event.choices && st.eventChoice && !st.eventResult) return;
    const t = setTimeout(() => sendAction({ type: 'BEGIN_DEALING' }), 2200);
    return () => clearTimeout(t);
  }, [st.phase, st.event, st.eventChoice, st.eventResult, st.spectateId, paused, isMpClient, sendAction]);

  // 5：首次轮到玩家出牌时提示快捷键（每局一次；观战不弹）
  const hkToastRef = useRef(false);
  useEffect(() => {
    if (hkToastRef.current) return;
    if (st.spectateId !== null) return;
    if (st.phase !== 'player_turn') return;
    const me = st.players.find(p => p.isHuman && p.isLocal);
    if (!me || st.curPlayer !== me.id) return;
    hkToastRef.current = true;
    toast.info('快捷键：1~9 选牌 · Space 出牌 · Z 清空 · F 跟牌 · D 质疑（顶栏键盘图标可随时查看）');
  }, [st.phase, st.curPlayer, st.players, st.spectateId]);

  useEffect(() => { ftueCheck(st); }, [st]);

  // 观战者：轮到时自动跳过；质疑阶段轮到时自动跟牌
  const spectateToastRef = useRef(false);
  useEffect(() => {
    if (isMpClient) return;
    if (st.spectateId === null) return;
    if (paused) return;
    const isSpectatorTurn = st.curPlayer === st.spectateId;
    if (!isSpectatorTurn) return;
    if (st.phase === 'challenge_phase') {
      const t = setTimeout(() => sendAction({ type: 'CONTINUE' }), 900);
      return () => clearTimeout(t);
    }
    if (st.phase === 'player_turn' || st.phase === 'ai_turn') {
      const sp = st.players.find(p => p.id === st.spectateId);
      if (sp?.isHuman && !spectateToastRef.current) { spectateToastRef.current = true; toast.info('你正在观战，本回合跳过'); } // 降噪：观战提示仅首次弹
      const t = setTimeout(() => dispatch({ type: 'SKIP_SPECTATE' }), 1100);
      return () => clearTimeout(t);
    }
  }, [st.phase, st.curPlayer, st.spectateId, paused, isMpClient]);

  useEffect(() => {
    if (isMpClient) return;
    if (st.phase !== 'ai_turn' || paused) return;
    const ai = st.players.find(p => p.id === st.curPlayer && !p.isHuman && p.alive);
    if (!ai) return;
    if ((ai.hand || []).length === 0 && (ai.library || []).length === 0) {
      const t = setTimeout(() => sendAction({ type: 'CONTINUE' }), 600);
      return () => clearTimeout(t);
    }
  }, [st.phase, st.curPlayer, st.players, paused, isMpClient]);

  useEffect(() => {
    if (isMpClient) return;
    if (st.phase !== 'challenge_phase' || paused) return;
    const p = st.players.find(p => p.id === st.curPlayer && p.alive);
    if (p && (p.hand || []).length === 0 && (p.library || []).length === 0) {
      const t = setTimeout(() => sendAction({ type: 'CONTINUE' }), 600);
      return () => clearTimeout(t);
    }
  }, [st.phase, st.curPlayer, st.players, paused, isMpClient]);

  useEffect(() => {
    if (st.phase !== 'challenge_phase' || paused) return;
    const hm = st.players.find(p => p.id === st.curPlayer && p.isHuman && p.alive && p.isLocal);
    if (!hm) return;
    const h = e => {
      if (e.key === 'f' || e.key === 'F' || e.key === 'w' || e.key === 'W') { e.preventDefault();
        sendAction({ type: 'CONTINUE' }); } else if (e.key === 'd' || e.key === 'D' || e.key === 'q' || e.key === 'Q') { e.preventDefault();
        sendAction({ type: 'CHALLENGE', cid: hm.id }); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [st.phase, st.curPlayer, st.players, paused]);

  // 快捷键：出牌阶段 1~9 选牌 / Space·Enter 出牌 / Z 清选（经 ld-hk 事件转发给 PlayerHand）
  useEffect(() => {
    if (st.phase !== 'player_turn' || paused) return;
    const hm = st.players.find(p => p.id === st.curPlayer && p.isHuman && p.alive && p.isLocal);
    if (!hm) return;
    const hk = e => {
      if (e.key >= '1' && e.key <= '9') { e.preventDefault(); window.dispatchEvent(new CustomEvent('ld-hk', { detail: { k: 'toggle', i: Number(e.key) - 1 } })); }
      else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); window.dispatchEvent(new CustomEvent('ld-hk', { detail: { k: 'play' } })); }
      else if (e.key === 'z' || e.key === 'Z') { e.preventDefault(); window.dispatchEvent(new CustomEvent('ld-hk', { detail: { k: 'clear' } })); }
    };
    window.addEventListener('keydown', hk);
    return () => window.removeEventListener('keydown', hk);
  }, [st.phase, st.curPlayer, st.players, paused]);

  // 快捷键：Esc 关闭事件横幅（等价点"继续"）
  useEffect(() => {
    if (st.phase !== 'event') return;
    const hk = e => { if (e.key === 'Escape') { e.preventDefault(); sendAction({ type: 'BEGIN_DEALING' }); } };
    window.addEventListener('keydown', hk);
    return () => window.removeEventListener('keydown', hk);
  }, [st.phase, sendAction]);

  // ── 角色台词——三个触发点（开局寒暄 / 被质疑开牌 / 终局） ──
  // 纯本地演出：不经网络、不改引擎状态；联机各端各自演出（与表情的 host 广播不同，台词无一致性要求）
  const greetKeyRef = useRef(null);
  useEffect(() => { // 开局寒暄：每局一次，只让一位 AI 开口
    if (gameKind !== 'cards') return;
    if (st.phase !== 'player_turn' && st.phase !== 'ai_turn') return;
    const key = 'greet:' + ((st.stats || {}).totalGames ?? 0);
    if (greetKeyRef.current === key) return;
    greetKeyRef.current = key;
    sayUsedRef.current = new Set(); // 新一局：台词去重清零
    if (Math.random() > chatterScale()) return;
    const ais = st.players.filter(p => !p.isHuman && p.alive);
    if (!ais.length) return;
    const ai = ais[Math.floor(Math.random() * ais.length)];
    // timer 入 emoteTimersRef（随局清理），不随 deps 重跑取消——players 在 900ms 内必变
    const t = setTimeout(() => pushSay(ai.id, pickLine(ai.name, 'greet', sayUsedRef.current)), 900);
    emoteTimersRef.current.push(t);
  }, [st.phase, st.players, st.stats, gameKind, pushSay]);

  const pressSeenRef = useRef(null);
  useEffect(() => { // 被质疑开牌：被质疑的 AI 低概率回一句
    if (gameKind !== 'cards' || st.phase !== 'reveal' || !st.lastClaim) return;
    if (pressSeenRef.current === st.lastClaim) return;
    pressSeenRef.current = st.lastClaim;
    const ai = st.players.find(p => p.id === st.lastClaim.playerId && !p.isHuman);
    if (!ai || Math.random() > chatterScale() * 0.55) return;
    const t = setTimeout(() => pushSay(ai.id, pickLine(ai.name, 'pressed', sayUsedRef.current)), 700);
    emoteTimersRef.current.push(t);
  }, [st.phase, st.players, st.lastClaim, gameKind, pushSay]);

  // 成就：终局判定 + 解锁持久化 + toast（单机 / 联机房主；每局只算一次）
  useEffect(() => {
    if (st.phase !== 'won' && st.phase !== 'lost' && st.phase !== 'draw') return;
    const key = st.phase + ':' + ((st.stats || {}).totalGames ?? 0);
    if (achDoneRef.current === key) return;
    achDoneRef.current = key;
    // 终局台词——赢家是 AI 说胜词；人类赢则一位 AI 认栽（与成就同 key，每局一次）
    try {
      setFinaleSay(null);
      if (gameKind === 'cards' && Math.random() < chatterScale()) {
        const w = st.players.find(p => p.alive);
        const aiWon = !!(w && !w.isHuman);
        const speaker = aiWon ? w : st.players.find(p => !p.isHuman);
        const text = speaker ? pickLine(speaker.name, aiWon ? 'win' : 'lose', sayUsedRef.current) : null;
        if (speaker && text) {
          const snap = { name: speaker.name, text: text };
          const t = setTimeout(() => setFinaleSay(snap), 600); // 面板滑入后开口
          emoteTimersRef.current.push(t);
        }
      }
    } catch (e) {}
    // 成就保持 单机/host（判定依赖部分私密字段，客户端公开态不全）
    if (mode !== 'multiplayer' || isHost) {
      const newly = unlockAchievements(st);
      if (newly.length) try { Sfx.play('uiAch'); } catch (e) {} // 成就解锁音
      newly.slice(0, 3).forEach(a => toast.success('解锁成就「' + a.name + '」'));
      // 角色档案记账——同桌 AI 各 +1 场，跨阈值弹解锁提示
      try { // 骰局走 dst 独立状态机不经此 effect，再以 gameKind 兜底——仅经典牌局口径（与成就一致）
        if (gameKindRef.current === 'dice') throw 0;
        const crossed = recordLoreGame(aiNamesInState(st));
        crossed.forEach(function (c) { toast.info('解锁「' + c.name + '」生平 · 第 ' + c.part + ' 段'); });
      } catch (e) {}
      if (newly.length > 3) toast.info('另解锁 ' + (newly.length - 3) + ' 个成就，主菜单可查看');
    }
    // 对局历史 + ELO（与成就同 key 去重，防 StrictMode/重渲染重复记录）
    try {
      const meIdx = st.players.findIndex(p => p.isHuman && p.isLocal);
      const idx = meIdx >= 0 ? meIdx : 0;
      const ordered = [st.players[idx], ...st.players.filter((_, i) => i !== idx)];
      setEndHistory(recordMatch({
        difficulty: st.difficulty,
        result: st.phase === 'won' ? 'win' : st.phase === 'draw' ? 'draw' : 'loss',
        rounds: st.round || 0,
        winReason: st.winReason || null,
        players: ordered.map(p => ({
          name: p.name, alive: p.alive,
          playCount: (st.playerStats[p.id] || {}).playCount || 0,
          challengeCount: (st.playerStats[p.id] || {}).challengeCount || 0,
          shotCount: (st.playerStats[p.id] || {}).shotCount || 0,
          bluffSuccessCount: p.bluffSuccessCount || 0,
        })),
        myRevived: !!st.revived,
      }));
    } catch (e) { /* 历史记录失败不影响终局 */ }
    // 连败计数（单机牌局）：连败 2 局起结算页提供"让 AI 温和一点"；胜/平清零
    if (mode !== 'multiplayer' && gameKindRef.current !== 'dice') {
      try {
        if (st.phase === 'lost') localStorage.setItem('liar_loss_streak', String(((+localStorage.getItem('liar_loss_streak')) || 0) + 1));
        else localStorage.setItem('liar_loss_streak', '0');
      } catch (e) {}
    }
  }, [st.phase, st.stats, mode, isHost]);

  const onPlay = useCallback(ids => {
    sendAction({ type: 'PLAY', ids });
    // 预取：dispatch 后用 reducer 重放构造新局面，趁玩家操作时间预热首个 AI 决策（同签名请求与正式调用去重合并）
    if (mode !== 'single' || !LlmAI.enabled()) return;
    Replay.replaying = true; // 预取重放不进回放记录
    try {
      const next = wrappedReducer(stRef.current, { type: 'PLAY', ids: ids });
      if (next === stRef.current) return;
      const nxt = next.players.find(p => p.id === next.curPlayer && !p.isHuman && p.alive);
      if (!nxt) return;
      if (next.phase === 'challenge_phase' && next.lastClaim) {
        const claimer = next.players.find(p => p.id === next.lastClaim.playerId);
        if (claimer && nxt.id !== claimer.id) {
          LlmAI.decideChallenge({ st: next, ai: nxt, claimer: claimer, claimCount: next.lastClaim.count }, function () { return { should: false }; }).catch(function (e) {});
        }
      } else if (next.phase === 'player_turn' && !isBlackout(next)) {
        const fz = new Set(activeFrozen(next, nxt.id));
        LlmAI.decidePlay({ st: next, ai: nxt, target: next.targetSuit, frozenSet: fz }, function () {
          const d = aiPlay(nxt.hand, next.targetSuit, nxt.personality, nxt.customConfig, { maxPlay: next.maxPlay ?? 5, persona: nxt.persona || null, round: next.round, aliveCount: next.players.filter(p => p.alive).length, frozen: activeFrozen(next, nxt.id), blind: false });
          return { cards: d.cards };
        }).catch(function (e) {});
      }
    } catch (e) {} finally { Replay.replaying = false; }
  }, [sendAction, st, mode]);
  const onChallenge = useCallback(() => { const hm = st.players.find(p => p.id === st.curPlayer && p.isHuman && p.isLocal); if (hm) sendAction({ type: 'CHALLENGE', cid: hm.id }); }, [st.players, st.curPlayer, sendAction]);
  const onContinue = useCallback(() => sendAction({ type: 'CONTINUE' }), [sendAction]);
  const onPeekReveal = useCallback(ids => sendAction({ type: 'PEEK_REVEAL', ids }), [sendAction]);
  const onReconsider = useCallback(decision => sendAction({ type: 'RECONSIDER', decision }), [sendAction]);
  const onRoulette = useCallback(dead => sendAction({ type: 'ROULETTE', dead }), [sendAction]);
  const onRestart = useCallback(() => {
    if (mode === 'multiplayer') {
      if (isHost) {
        const mp = mpRef.current;
        if (mp) {
          mp.inGame = false;
          if (mp.conns) {
            mp.conns.forEach(c => {
              try { if (c.open) c.send({ type: 'host_returned_lobby' }); } catch (e) {}
            });
          }
          try { mp.destroy?.(); } catch (e) {}
        }
        mpRef.current = null;
        connRef.current = null;
        localPlayerIdRef.current = null;
        setScreen('lobby');
        setMode('multiplayer');
        setIsHost(true);
        dispatch({ type: 'RESTART' });
      }
    } else {
      dispatch({ type: 'RESTART' });
    }
  }, [mode, isHost]);

  // ── 大话骰 AI 回合驱动（单机+联机 host 侧；client 剥离态无 AI 骰不跑） ──
  useEffect(() => {
    if (gameKind !== 'dice' || !dst || dst.phase !== 'bid' || paused) return undefined;
    if (mode === 'multiplayer' && !isHost) return undefined; // AI 判定要读真实骰，host 权威
    const ai = dst.players[dst.curPlayer];
    if (!ai || !ai.isAI || !ai.alive) return undefined;
    const aliveCount = dst.players.filter(p => p.alive).length;
    const noise = (AI_NOISE[dst.difficulty] || {}).play || 0;
    const t = setTimeout(() => {
      const s = dstRef.current;
      if (!s || s.phase !== 'bid') return;
      // 叫开判断：当前叫点可疑时按人格/难度概率掀桌（v189：传 bidLog 记牌）
      if (s.lastBid && aiDiceCallOpen(ai.dice, s.lastBid, aliveCount, ai.personality, ai.customConfig, noise, s.difficulty, s.bidLog || null)) {
        diceDispatch({ type: 'DICE_CALL', pid: s.curPlayer });
        return;
      }
      const bid = aiDiceBid(ai.dice, s.lastBid, aliveCount, ai.personality, ai.customConfig, s.bidLog || null);
      diceDispatch({ type: 'DICE_BID', pid: ai.id, count: bid.count, face: bid.face });
    }, aiDelay(600 + Math.random() * 600));
    return () => clearTimeout(t);
  }, [gameKind, dst, paused]);

  // 骰局真人回合超时托管（联机 host 侧）：到点代叫最小合法叫点，无更大叫点则叫开；不限时不托管
  useEffect(() => {
    if (gameKind !== 'dice' || mode !== 'multiplayer' || !isHost || paused || !dst) return undefined;
    if (dst.phase !== 'bid') return undefined;
    const p = dst.players[dst.curPlayer];
    if (!p || !p.isHuman || !p.alive) return undefined;
    const ms = hostProxyMs(turnLimit, 'player_turn');
    if (!ms) return undefined;
    const t = setTimeout(() => {
      const s = dstRef.current;
      if (!s || s.phase !== 'bid' || s.curPlayer !== dst.curPlayer) return;
      const mb = diceMinBid(s);
      if (mb) diceDispatch({ type: 'DICE_BID', pid: s.curPlayer, count: mb.count, face: mb.face });
      else diceDispatch({ type: 'DICE_CALL', pid: s.curPlayer });
      toast.warning(((s.players[s.curPlayer] || {}).name || '玩家') + ' 超时，已自动' + (mb ? '叫点' : '叫开'));
    }, ms);
    return () => clearTimeout(t);
  }, [gameKind, mode, isHost, paused, dst, turnLimit]);

  // 骰子局轮盘演出完成后推进状态机
  const onDiceRouletteDone = useCallback(() => {
    sendDiceAction({ type: 'DICE_ROULETTE_DONE' });
  }, []);

  // 骰局动作统一联机门—
  // 乐观执行会显示错误 total；RTT 内等待 dice_state_sync，回合制可接受
  const sendDiceAction = useCallback((act) => {
    if (mode === 'multiplayer' && !isHost) {
      const conn = connRef.current;
      if (conn && conn.open) { try { conn.send({ type: 'dice_action', action: act }); } catch (e) {} }
      return;
    }
    diceDispatch(act);
  }, [mode, isHost]);

  const quitGame = useCallback(() => {
    const isSpectator = mode === 'multiplayer' && mpRef.current?.spectator; // 观战者退出：不扣信誉分、不当玩家离席（v188）
    setGameKind('cards'); diceDispatch({ type: 'DICE_RESET' }); // 骰子局一并清理
    reconCleanup(); // 退出同时清断线离席计时器与重连残留
    const s = stRef.current;
    if (mode === 'multiplayer' && currentUser && !isSpectator) {
      const penalty = calcQuitPenalty(s);
      if (penalty > 0) {
        const newRep = updateReputation(currentUser.name, -penalty);
        setCurrentUser(prev => prev ? { ...prev, reputation: newRep } : prev);
        toast.warning('中途退出，扣除 ' + penalty + ' 信誉分');
      }
    }
    if (mode === 'multiplayer') {
      const mp = mpRef.current;
      if (mp) {
        if (isHost) {
          if (mp.conns) mp.conns.forEach(c => {
            try { if (c.open) c.send({ type: 'host_returned_lobby' }); } catch (e) {}
          });
        } else {
          const conn = connRef.current;
          if (conn && conn.open) {
            try { conn.send({ type: 'client_left' }); } catch (e) {}
          }
        }
        try { mp.destroy?.(); } catch (e) {}
      }
      mpRef.current = null;
      connRef.current = null;
      localPlayerIdRef.current = null;
    }
    dispatch({ type: 'RESTART' });
    setScreen('idle');
    setMode('single');
    setIsHost(false);
    setPaused(false);
  }, [mode, isHost, currentUser]);

  const onBack = useCallback(() => {
    reconCleanup(); // 返回大厅同时清断线离席计时器与重连残留
    if (mode === 'multiplayer') {
      if (isHost) {
        if (mpRef.current?.conns) {
          mpRef.current.conns.forEach(c => {
            try { if (c.open) c.send({ type: 'host_returned_lobby' }); } catch (e) {}
          });
        }
      } else {
        const conn = connRef.current;
        if (conn && conn.open) {
          try { conn.send({ type: 'client_left' }); } catch (e) {}
        }
      }
    }
    try { mpRef.current?.destroy?.(); } catch (e) {}
    mpRef.current = null;
    connRef.current = null;
    localPlayerIdRef.current = null;
    setScreen('idle');
    setMode('single');
    setIsHost(false);
    setPaused(false);
    dispatch({ type: 'RESTART' });
  }, [mode, isHost]);

  const opponents = st.players.filter(p => !p.isLocal);
  const humanPlayer = st.players.find(p => p.isLocal);
  const totalCardsLeft = humanPlayer ? (humanPlayer.hand || []).length + (humanPlayer.library || []).length : 0;
  const deckRound = Math.floor(st.round / 8) + 1;
  const eventsUntil = st.round === 0 ? 3 : (3 - (st.round % 3)) || 3;
  const isUrgent = timer <= 5 && timer > 0;
  // 主题感知氛围：监听 data-theme 变化，按主题生成不同粒子（尘埃/雪花/光斑）
  const [themeName, setThemeName] = useState(document.body.dataset.theme || 'tavern');
  useEffect(() => {
    const ob = new MutationObserver(() => setThemeName(document.body.dataset.theme || 'tavern'));
    ob.observe(document.body, { attributes: true, attributeFilter: ['data-theme'] });
    return () => ob.disconnect();
  }, []);
  const ambientDusts = useMemo(() => {
    const conf = themeName === 'snow' ? { n: 18, top: () => 0, size: () => 3 + Math.random() * 2.5, dur: () => 7 + Math.random() * 7 }
      : themeName === 'desert' ? { n: 9, top: () => 58 + Math.random() * 40, size: () => 6 + Math.random() * 7, dur: () => 11 + Math.random() * 10 }
      : { n: 14, top: () => 15 + Math.random() * 80, size: () => 2 + Math.random() * 2.5, dur: () => 9 + Math.random() * 9 };
    return Array.from({ length: conf.n }, () => ({
      left: 2 + Math.random() * 96,
      top: conf.top(),
      size: conf.size(),
      dur: conf.dur(),
      delay: -Math.random() * 16,
    }));
  }, [themeName]);
  // 倾斜时晃动最猛，纵深第一载体
  const ambientFloats = useMemo(() => Array.from({ length: 4 }, () => ({
    left: 5 + Math.random() * 90,
    top: 20 + Math.random() * 75,
    size: 5 + Math.random() * 2,
    dur: 5 + Math.random() * 3.5,
    delay: -Math.random() * 9,
  })), []);

  return h('div', { style: { position: 'relative', minHeight: '100svh', overflow: 'hidden', zIndex: 2 } },
    // 读屏播报区（视觉隐藏，aria-live 对状态变化自动念出）
    h('div', { className: 'sr-only', 'aria-live': 'polite', role: 'status' }, srMsg),
    h('div', { className: 'bg-ambient', style: { position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 0 } },
      // far=远景大光斑(-180) / mid=烟烛暗角(-60) / near=悬浮粒子(+140，晃动最明显)
      h('div', { className: 'bg-far', style: { position: 'absolute', inset: 0 } },
        // 铺底于光斑之下
        themeName === 'tavern' && h('div', { style: { position: 'absolute', inset: 0,
          background: 'var(--tex-wood, none), repeating-linear-gradient(180deg, transparent 0px, transparent 118px, rgba(200,163,106,0.05) 118px, rgba(200,163,106,0.05) 120px, transparent 120px, transparent 240px), linear-gradient(180deg, #33261701 0%, #2e2214 55%, #241a0f 100%)',
          opacity: 0.9 } }),
        themeName === 'tavern' && h('div', { style: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '16vh', minHeight: 90,
          background: 'var(--tex-bar, none), linear-gradient(180deg, #4a3620 0%, #3c2c19 40%, #2f2213 100%)',
          boxShadow: '0 -1px 0 rgba(233,200,119,0.22), 0 -4px 14px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,235,190,0.08)' } }),
        h('div', { style: { position: 'absolute', inset: 0, background: 'rgba(32,20,10,0.24)' } }),
        h('div', { style: { position: 'absolute', top: 0, left: '50%', transform: 'translateX(-50%)', width: 900, height: 600, background: 'radial-gradient(ellipse at 50% 0%,var(--c-glow-top) 0%,var(--c-glow-side) 30%,transparent 70%)' } }),
        h('div', { style: { position: 'absolute', top: 0, left: '50%', transform: 'translateX(-50%)', width: 600, height: 350, background: 'radial-gradient(ellipse at 50% 0%,var(--c-glow-top2) 0%,transparent 60%)', animation: 'pulse 4s ease-in-out infinite' } }),
        h('div', { style: { position: 'absolute', bottom: 0, left: '50%', transform: 'translateX(-50%)', width: 1000, height: 500, background: 'radial-gradient(ellipse at 50% 100%,var(--c-glow-bottom) 0%,transparent 40%,transparent 75%)' } }),
        h('div', { style: { position: 'absolute', left: 0, top: '33%', width: 400, height: 300, background: 'radial-gradient(ellipse at 0% 50%,var(--c-glow-side) 0%,transparent 70%)' } }),
        h('div', { style: { position: 'absolute', right: 0, top: '33%', width: 400, height: 300, background: 'radial-gradient(ellipse at 100% 50%,var(--c-glow-side) 0%,transparent 70%)' } }),
      ),
      h('div', { className: 'bg-mid', style: { position: 'absolute', inset: 0 } },
        h('div', { style: { position: 'absolute', inset: 0, background: 'radial-gradient(ellipse at center,transparent 40%,var(--c-vignette) 100%)' } }),
        h('div', { style: { position: 'absolute', inset: 0, opacity: 0.03, background: 'radial-gradient(ellipse at 30% 60%,var(--c-smoke1) 0%,transparent 50%),radial-gradient(ellipse at 70% 40%,var(--c-smoke2) 0%,transparent 50%)', animation: 'smoke-drift 12s ease-in-out infinite' } }),
        // 氛围层：烛光摇曳（左右两团，错相）
        h('div', { className: 'ambient-candle', style: { left: '-6%', bottom: '-12%', width: '46vw', height: '46vw', background: 'radial-gradient(circle, var(--c-candle1), transparent 65%)' } }),
        h('div', { className: 'ambient-candle', style: { right: '-8%', top: '-14%', width: '40vw', height: '40vw', background: 'radial-gradient(circle, var(--c-candle2), transparent 65%)', animationDelay: '-3.4s', animationDuration: '9.5s' } }),
      ),
      h('div', { className: 'bg-near', style: { position: 'absolute', inset: 0 } },
        ...(themeName === 'snow'
          ? ambientDusts.map((d, i) => h('div', { key: 'snow' + i, className: 'ambient-snow', style: { left: d.left + '%', top: d.top + '%', width: d.size, height: d.size, animationDuration: d.dur + 's', animationDelay: d.delay + 's' } }))
          : themeName === 'desert'
            ? ambientDusts.map((d, i) => h('div', { key: 'ember' + i, className: 'ambient-ember', style: { left: d.left + '%', top: d.top + '%', width: d.size, height: d.size, animationDuration: d.dur + 's', animationDelay: d.delay + 's' } }))
            : ambientDusts.map((d, i) => h('div', { key: 'dust' + i, className: 'ambient-dust', style: { left: d.left + '%', top: d.top + '%', width: d.size, height: d.size, animationDuration: d.dur + 's', animationDelay: d.delay + 's' } }))),
      ),
      h('div', { className: 'bg-float', style: { position: 'absolute', inset: 0 } },
        ...ambientFloats.map((d, i) => h('div', { key: 'float' + i, className: 'ambient-float', style: { left: d.left + '%', top: d.top + '%', width: d.size, height: d.size, animationDuration: d.dur + 's', animationDelay: d.delay + 's' } })),
      ),
    ),
    screen === 'idle' && h(MainMenu, {
      onStart: startSingle,
      onMultiplayer: (pm, diff) => { // 配置屏携带玩法/难度进大厅预选
        mpEntryRef.current = { playMode: pm || 'cards', difficulty: diff || 'normal' };
        if (currentUser) setScreen('lobby');
        else setAuthMode(true);
      },
      user: currentUser,
      onLogout: () => { clearSession();
        setCurrentUser(null); },
      skipAnim: menuAnimatedRef.current
    }),
    authR && h(AuthModal, { onCloseWrap: authClosing,  onAuth: (u) => { setCurrentUser(u);
        setAuthMode(false);
        setScreen('lobby'); }, onClose: () => setAuthMode(false) }),
    screen === 'lobby' && h(Lobby, { entryMode: mpEntryRef.current, onStart: startSingle, onMultiStart: startMulti, onBack, user: currentUser, onLogout: () => { clearSession();
        setCurrentUser(null); } }),
    // ── 骰子模式对局屏（平行状态机 dst 驱动，单机限定） ──
    screen === 'playing' && gameKind === 'dice' && dst && h(DiceTable, { dst, dispatch: sendDiceAction, turnLimit, onQuit: quitGame, onRouletteDone: onDiceRouletteDone, myPid: (mode === 'multiplayer' && !isHost && localPlayerIdRef.current != null) ? localPlayerIdRef.current : 0, skipPenalty: skipPenaltyRef.current }),
    screen === 'playing' && active && h('div', { key: 'screen-playing', style: { animation: 'fade-in 0.35s ease' } }, // 对局屏切入淡入（Fragment→div 包裹；纯 opacity 不影响 fixed 子元素与布局）
      // 观战徽章（v188）：联机中且自己不在任何座位 → 看牌局不出牌
      mode === 'multiplayer' && mpRef.current?.spectator && !st.players.some(p => p.isLocal) && h('div', {
        style: { position: 'fixed', top: 8, left: 10, zIndex: 30, fontSize: 11, fontWeight: 600, color: 'hsl(190 70% 70%)', background: 'rgba(0,0,0,0.3)', padding: '2px 10px', borderRadius: 10, display: 'flex', alignItems: 'center', gap: 4, pointerEvents: 'none', userSelect: 'none' } },
        h(Icon.Eye, { size: 11 }), '观战中 · 看牌局不出牌'),
      mode === 'multiplayer' && roomIdRef.current && h('div', {
        title: '点击复制房号', onClick: () => { try { navigator.clipboard.writeText(roomIdRef.current); toast.info('房号已复制'); } catch (e) {} },
        style: { position: 'fixed', top: 8, right: 10, zIndex: 30, fontSize: 11, color: 'var(--c-text-faint)', background: 'rgba(0,0,0,0.25)', padding: '2px 10px', borderRadius: 10, pointerEvents: 'auto', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, userSelect: 'none' } },
        '房间 ' + roomIdRef.current, h(Icon.Copy, { size: 10 })),
      mode === 'multiplayer' && leftAnn && h(LeftBanner, { key: 'left-banner', name: leftAnn.name, deadline: leftAnn.deadline }),
      st.frenzy && h('div', { className: 'frenzy-overlay' }),
      detailPid != null && h(PlayerDetailPanel, { st, pid: detailPid, onClose: () => setDetailPid(null) }),
      st.stains.length > 0 && h('div', { style: { position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 1, overflow: 'hidden' } },
        st.stains.map((s, i) => h('div', {
          key: i,
          style: {
            position: 'absolute',
            left: s.x + '%',
            top: s.y + '%',
            width: s.size,
            height: s.size,
            borderRadius: '50%',
            transform: `translate(-50%,-50%) rotate(${s.rotation}deg) scale(${s.scale})`,
            background: s.type === 'wine' ?
              'radial-gradient(ellipse at 30% 30%, rgba(80,30,15,0.6) 0%, rgba(60,20,10,0.4) 40%, rgba(40,15,5,0.1) 70%, transparent 100%)' :
              'radial-gradient(ellipse at 40% 35%, rgba(180,20,20,0.7) 0%, rgba(140,15,15,0.5) 35%, rgba(100,10,10,0.2) 65%, transparent 100%)',
            opacity: s.opacity,
            filter: `blur(${s.blur}px)`,
            boxShadow: s.type === 'blood' ? '0 0 8px rgba(180,20,20,0.3)' : 'none',
          }
        }))
      ),
      h('div', {
        className: 'panel',
        style: { padding: '6px 12px', margin: '8px 10px', display: 'flex', flexDirection: 'column', gap: 4, background: st.frenzy ? 'rgba(40,8,8,0.92)' : undefined }
      },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
          // 8：顶栏小按钮热区扩容（padding 撑触控面 + 负 margin 保持视觉密度）
          h('button', { className: 'btn btn-ghost', style: { padding: '8px 10px', margin: '-7px -2px', fontSize: 12, color: 'var(--c-danger)', flexShrink: 0 }, onClick: () => setQuitConfirm(true) }, '退出'),
          isHost && h('button', { className: 'btn btn-ghost', style: { padding: '8px 10px', margin: '-7px -2px', fontSize: 12, color: paused ? 'var(--c-success)' : 'var(--c-accent)', flexShrink: 0 }, onClick: togglePause }, paused ? '继续' : '暂停'),
          h('button', { className: 'btn btn-ghost', title: '快捷键说明', style: { padding: '8px 10px', margin: '-7px -2px', display: 'inline-flex', alignItems: 'center', color: 'var(--c-ice)', flexShrink: 0 }, onClick: () => setHkHint(v => !v) }, h(Icon.Keyboard, { size: 13 })),
          hkHint && h('div', { style: { position: 'fixed', top: 44, right: 10, zIndex: 80, background: 'var(--c-border-soft)', border: '1px solid hsl(0 15% 25%)', borderRadius: 8, padding: '10px 14px', boxShadow: '0 8px 24px rgba(0,0,0,0.5)', fontSize: 12, color: 'hsl(0 10% 65%)', lineHeight: 2, pointerEvents: 'none' } },
            h('div', { style: { fontWeight: 600, color: 'var(--c-accent)', marginBottom: 2 } }, '快捷键'),
            h('div', null, h('b', { style: { color: 'var(--c-ice)' } }, '1~9'), ' 选牌 / 取消选牌'),
            h('div', null, h('b', { style: { color: 'var(--c-ice)' } }, 'Space'), ' 确认出牌　', h('b', { style: { color: 'var(--c-ice)' } }, 'Z'), ' 清空选择'),
            h('div', null, h('b', { style: { color: 'var(--c-ice)' } }, 'F / W'), ' 跟牌　', h('b', { style: { color: 'var(--c-ice)' } }, 'D / Q'), ' 质疑'),
            h('div', null, h('b', { style: { color: 'var(--c-ice)' } }, 'Esc'), ' 关闭事件横幅'),
          ),
          h('span', { style: { fontSize: 12, color: 'hsl(35 30% 80%)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0 } }, h(Icon.Swords, { size: 11 }), '第' + st.round + '轮'),
          h('span', { style: { fontSize: 10, color: 'var(--c-accent)', display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 } }, h(Icon.Sparkles, { size: 10 }), '事件' + eventsUntil + '回合后'),
          st.spectateId !== null && h('span', { style: { fontSize: 10, color: 'hsl(200 70% 65%)', display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 } },
            h(Icon.Eye, { size: 10 }), ((st.players.find(function (q) { return q.id === st.spectateId; }) || {}).name || '玩家') + ' 观战'),
          isBlackout(st) && h('span', { style: { fontSize: 10, color: 'hsl(250 60% 70%)', display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 } }, '长夜·手牌不可见'),
          (st.rouletteShift || 0) > 0 && h('span', { style: { fontSize: 10, color: 'hsl(0 75% 60%)', display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 } }, '天崩·中弹+' + st.rouletteShift + '/6'),
          st.fatigueActive && h('span', { style: { fontSize: 10, color: 'hsl(280 60% 65%)', background: 'rgba(147,51,234,0.1)', padding: '1px 5px', borderRadius: 4, border: '1px solid rgba(147,51,234,0.2)', flexShrink: 0 } }, '疲劳'),
          st.frenzy && h('span', { className: 'frenzy-badge', style: { flexShrink: 0 } }, h(Icon.Flame, { size: 11 }), '狂热化'),
          h('span', { style: { fontSize: 10, color: 'hsl(190 70% 55%)', background: 'rgba(34,211,238,0.08)', padding: '1px 5px', borderRadius: 4, border: '1px solid rgba(34,211,238,0.15)', flexShrink: 0 } }, h('span', { style: { color: 'var(--c-ice)', display: 'inline-flex' } }, h(Icon.Angel, { size: 9 })), h('span', { style: { color: 'hsl(25 95% 60%)', display: 'inline-flex' } }, h(Icon.Demon, { size: 9 })), '×' + Math.max(1, 4 - Math.floor((st.round - 1) / 2))),
          st.reversed && h('span', { style: { fontSize: 10, color: 'hsl(38 92% 50%)', background: 'rgba(245,158,11,0.1)', padding: '1px 5px', borderRadius: 4, flexShrink: 0 } }, '逆时针'),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, marginLeft: 'auto', flexShrink: 0 } },
            st.players.map(p => h('div', { key: p.id, style: { display: 'flex', alignItems: 'center', gap: 3 } },
              h('span', { style: { width: 7, height: 7, borderRadius: '50%', background: p.alive ? (p.id === st.curPlayer ? 'var(--c-danger)' : 'var(--c-success)') : 'var(--c-text-faint)', flexShrink: 0 } }),
              h('span', { onClick: () => setDetailPid(p.id), title: '查看状态', style: { cursor: 'pointer', fontSize: 10, color: p.alive ? (p.isLocal ? 'var(--c-danger-bright)' : 'var(--c-text-dim)') : 'var(--c-text-faint)', textDecoration: p.alive ? 'none' : 'line-through', maxWidth: 48, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, p.name),
              st.roles && st.roles[p.id] && (function () {
                const rd = ROLES.find(r => r.id === st.roles[p.id]);
                if (!rd) return null;
                const rn = (I18N[getLang()].roles || {})[rd.id] || {};
                return h('span', { key: 'role' + p.id, title: rn.name || rd.id, style: { color: 'hsl(280 60% 72%)', display: 'inline-flex', flexShrink: 0 } }, h(Icon[rd.icon], { size: 10 }));
              })(),
              // 撒谎率画像 chip（样本≥2 才显示；联机客户端无数据自动隐藏）
              (function () {
                const ks2 = (st.knownStats || {})[p.id];
                if (!ks2) return null;
                const n2 = ks2.bluffs + ks2.honest;
                if (n2 < 2) return null;
                const rate2 = ks2.bluffs / n2;
                const bucket2 = rate2 > 0.6 ? 2 : rate2 >= 0.3 ? 1 : 0;
                const labels2 = I18N[getLang()].ui.liarBuckets;
                const colors2 = ['var(--c-success)', 'var(--c-accent)', 'var(--c-danger-bright)'];
                return h('span', {
                  key: 'liar' + p.id,
                  title: labels2[bucket2] + ' · ' + Math.round(rate2 * 100) + '%',
                  style: { color: colors2[bucket2], display: 'inline-flex', flexShrink: 0 },
                }, h(Icon.Masks, { size: 10 }));
              })(),
            )),
          ),
        ),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
          h('span', { style: { fontSize: 12, color: 'var(--c-text-dim)', display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0 } }, h(Icon.Timer, { size: 11 }), '当前回合：'),
          h('span', { style: { fontSize: 12, fontWeight: 600, color: 'var(--c-text-bright)', flexShrink: 0 } }, (st.players.find(p => p.id === st.curPlayer)?.name || '?') + ' ' + (st.phase === 'player_turn' ? '决策中' : st.phase === 'ai_turn' ? '思考中' : st.phase === 'challenge_phase' ? '质疑中' : st.phase === 'peek_phase' ? '展示中' : st.phase === 'reconsider_phase' ? '考虑中' : st.phase === 'reveal' ? '揭晓中' : st.phase === 'roulette' ? '轮盘中' : st.phase === 'dealing' ? '发牌中' : st.phase === 'event' ? '事件中' : '')),
          dur > 0 && h(Fragment, null,
            h('div', { style: { flex: 1, height: 5, borderRadius: 4, background: 'var(--c-border-soft)', overflow: 'hidden', minWidth: 40 } },
              h('div', { style: { height: '100%', borderRadius: 4, background: isUrgent ? 'var(--c-danger-bright)' : 'var(--c-danger)', width: `${dur > 0 ? (timer / dur) * 100 : 0}%`, transition: 'width 0.3s linear' } }),
            ),
            h('span', { style: { fontSize: 12, fontFamily: 'monospace', color: isUrgent ? 'var(--c-danger-bright)' : 'var(--c-text-dim)', fontWeight: isUrgent ? 'bold' : 'normal', minWidth: 24, textAlign: 'right' } }, '' + timer + 's'),
          ),
        ),
      ),
      h('div', { style: { display: 'flex', justifyContent: 'center', gap: 'clamp(12px,3vw,32px)', padding: '8px', flexWrap: 'wrap' } },
        opponents.map(opp => {
          const isCur = opp.id === st.curPlayer,
            dead = !opp.alive,
            isClaimer = st.lastClaim?.playerId === opp.id;
          const handLen = opp.hand?.length || opp.handCount || 0,
            libLen = opp.library?.length || opp.libraryCount || 0;
          // 该对手最近的表情气泡（2.5s 内）
          const oppEmote = (() => {
            for (let i = emotes.length - 1; i >= 0; i--) if (emotes[i].pid === opp.id) return emotes[i];
            return null;
          })();
          const oppEmoteDef = oppEmote && EMOTE_LIST.find(e => e.id === oppEmote.emote);
          // 该对手当前的台词气泡（与表情气泡错位不重叠）
          const oppSay = dead ? null : (() => { for (let i = says.length - 1; i >= 0; i--) if (says[i].pid === opp.id) return says[i]; return null; })();
          return h('div', { key: opp.id, onClick: () => setDetailPid(opp.id), title: '查看' + opp.name + '的状态', style: { cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, opacity: dead ? 0.4 : 1, transition: 'opacity 0.3s', border: `1px solid ${isCur && !dead ? 'hsl(0 45% 32%)' : 'var(--c-border-soft)'}`, borderRadius: 8, padding: '8px 12px', background: isCur && !dead ? 'rgba(180,30,30,0.08)' : 'transparent', position: 'relative' } },
            oppEmoteDef && h('div', { key: 'emote' + oppEmote.ts, className: 'emote-bubble', title: oppEmoteDef.label, style: { position: 'absolute', top: -30, left: '50%', transform: 'translateX(-50%)', zIndex: 30, background: 'var(--c-input-bg)', border: '1px solid var(--c-border)', borderRadius: 999, padding: '3px 10px', display: 'flex', alignItems: 'center', color: 'var(--c-text-bright)', boxShadow: '0 4px 12px rgba(0,0,0,0.45)', pointerEvents: 'none' } },
              h(Icon[oppEmoteDef.icon] || Icon.EmoteAsk, { size: 18 }),
            ),
            // 角色台词气泡（3.8s 自动消失；有表情气泡时上移一行错位）——对手卡直接子级
            oppSay && h('div', { key: 'say' + oppSay.ts, style: { position: 'absolute', top: oppEmoteDef ? -62 : -34, left: '50%', transform: 'translateX(-50%)', zIndex: 31, maxWidth: 190, width: 'max-content', background: 'var(--c-input-bg)', border: '1px solid var(--c-accent-dim, var(--c-accent))', borderRadius: 10, padding: '4px 10px', fontSize: 12, lineHeight: 1.45, color: 'var(--c-text-bright)', boxShadow: '0 4px 12px rgba(0,0,0,0.45)', pointerEvents: 'none', whiteSpace: 'normal', textAlign: 'center', animation: 'emote-pop 0.3s ease' } }, oppSay.text),
            h('div', {
              style: {
                width: isCur ? 64 : 52,
                height: isCur ? 64 : 52,
                borderRadius: '50%',
                border: `2px solid ${dead ? 'var(--c-border-soft)' : isCur ? 'var(--c-danger)' : 'var(--c-border)'}`,
                background: isCur ? 'rgba(180,30,30,0.15)' : 'var(--c-input-bg)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                animation: isCur && !dead ? 'pulse-glow 1.5s ease-in-out infinite' : 'none',
                transition: 'all 0.3s',
                position: 'relative'
              }
            },
              dead ? h('div', { style: { color: 'var(--c-text-faint)' } }, h(Icon.Skull, { size: isCur ? 22 : 18 })) : h('div', { style: { color: 'var(--c-accent)' } }, aiCrest(opp, isCur ? 24 : 20) || h(Icon.User, { size: isCur ? 22 : 18 })),
              isCur && !dead && h('div', { style: { position: 'absolute', bottom: -4, right: -4, width: 12, height: 12, borderRadius: '50%', background: 'var(--c-danger)', border: '2px solid hsl(0 30% 3%)' } }),
              // 掉线角标——横幅之外常驻提示（头像左上，黄点+断线图标），重连即随 leftAnn 清除
              !dead && leftAnn && leftAnn.pid === opp.id && h('div', { title: opp.name + ' 掉线中', style: { position: 'absolute', top: -4, left: -4, width: 16, height: 16, borderRadius: '50%', background: 'hsl(40 85% 55%)', border: '2px solid hsl(0 20% 8%)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 5, animation: 'pulse-glow 1.5s ease-in-out infinite' } },
                h(Icon.WifiOff || Icon.Wifi, { size: 9, style: { color: 'hsl(0 20% 8%)' } })),
            ),
            h('span', { style: { fontSize: 12, fontWeight: 500, color: dead ? 'var(--c-text-faint)' : 'var(--c-text)', textDecoration: dead ? 'line-through' : 'none' } }, opp.name),
            !dead && h('div', { key: 'hand' + handLen, className: 'num-pop', style: { display: 'flex', gap: 2, alignItems: 'center' } },
              handLen > 0 ?
                h(Fragment, null,
                  Array.from({ length: Math.min(handLen, 5) }).map((_, j) => h('div', { key: j, style: { width: 16, height: 22, borderRadius: 4, marginLeft: j > 0 ? -6 : 0, background: 'linear-gradient(135deg,rgba(180,30,30,0.5),rgba(180,30,30,0.8))', border: '1px solid rgba(180,30,30,0.4)' } })),
                  handLen > 5 && h('span', { style: { fontSize: 10, color: 'var(--c-text-dim)', marginLeft: 2 } }, `+${handLen - 5}`),
                ) :
                h('span', { style: { fontSize: 12, color: 'var(--c-text-faint)', fontStyle: 'italic' } }, '无手牌'),
            ),
            !dead && h('div', { style: { fontSize: 10, color: libLen === 0 ? 'var(--c-danger-bright)' : 'var(--c-text-faint)', marginTop: 2 } },
              `牌库: ${libLen}`,
            ),
            st.phase === 'challenge_phase' && isClaimer && h('div', { style: { fontSize: 12, color: 'var(--c-accent)', background: 'rgba(200,160,50,0.15)', border: '1px solid rgba(180,30,30,0.3)', padding: '2px 8px', borderRadius: 12 } }, `出了 ${st.lastClaim?.count ?? 0} 张`),
          );
        }),
      ),
      // 自己的表情气泡（主屏层 fixed 底部居中，任意 phase 可见；2.5s 消散）
      (() => {
        const meP = st.players.find(p => p.isLocal);
        if (!meP) return null;
        for (let i = emotes.length - 1; i >= 0; i--) {
          if (emotes[i].pid === meP.id) {
            const def = EMOTE_LIST.find(e => e.id === emotes[i].emote);
            if (def) return h('div', { key: 'myemote' + emotes[i].ts, className: 'emote-bubble', style: { position: 'fixed', bottom: 150, left: '50%', transform: 'translateX(-50%)', zIndex: 45, pointerEvents: 'none' } },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, background: 'var(--c-input-bg)', border: '1px solid var(--c-accent-dim, var(--c-accent))', borderRadius: 999, padding: '3px 12px', color: 'var(--c-text-bright)', boxShadow: '0 4px 12px rgba(0,0,0,0.45)', animation: 'emote-pop 0.3s ease' } },
                h('span', { style: { fontSize: 12, color: 'var(--c-text-dim)' } }, '你'),
                h(Icon[def.icon] || Icon.EmoteAsk, { size: 18 }),
              ),
            );
          }
        }
        return null;
      })(),
      h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '16px 0', gap: 12, minHeight: 160 } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, border: '1px solid var(--c-border)', borderRadius: 999, padding: '6px 18px', background: 'var(--c-input-bg)' } },
          h('span', { style: { fontSize: 12, color: 'var(--c-text-dim)' } }, '目标牌面'),
          h('span', { style: { fontSize: 24, fontWeight: 'bold', display: 'flex', gap: 2 } },
            (st.targetSuit || 'A').split('').map((ch, i) => h('span', { key: i, style: { color: SUIT_COLOR[ch] || '#fff' } }, i > 0 ? '·' + ch : ch)), // 双色 'AK' → 'A·K'
          ),
        ),
        st.tableCards.length > 0 && h('div', {
          key: 'tbl-' + st.phase + '-' + st.tableCards.length, // phase/张数变化时重挂载重播入场动画
          className: st.phase === 'challenge_phase' && st.lastClaim && !st.challengeResult ? 'animate-shake' : '', // 质疑窗口桌牌抖动一次
          style: { display: 'flex', justifyContent: 'center', position: 'relative', height: 90 }
        },
          st.tableCards.map((c, i) => {
            const n = st.tableCards.length;
            const mid = (n - 1) / 2;
            const offset = i - mid;
            const maxAngle = Math.min(n * 3, 20);
            const angle = n > 1 ? offset * (maxAngle * 2 / (n - 1)) : 0;
            const xOff = n > 1 ? offset * (Math.min(28, 200 / n)) : 0;
            const yOff = Math.abs(offset) * 3;
            return h('div', {
              key: c.id,
              // 轮盘阶段整叠扫向弃牌堆（左下），reveal 阶段保持亮牌
              className: st.phase === 'roulette' ? 'animate-card-sweep' : 'animate-card-deal',
              style: {
                animationDelay: `${st.phase === 'roulette' ? i * 0.07 : i * 0.1}s`,
                position: 'absolute',
                left: `calc(50% + ${xOff}px)`,
                top: yOff,
                transform: `translateX(-50%) rotate(${angle}deg)`,
                transformOrigin: 'bottom center',
                zIndex: i,
              }
            },
              h('div', null,
                h(Card, {
                  frenzy: st.frenzy,
                  card: (function () {
                    if (st.phase === 'reveal' || st.challengeResult) return c;
                    if (st.phase === 'peek_phase' && st.lastClaim?.playerId === humanPlayer?.id) return c;
                    if (st.phase === 'reconsider_phase' && st.challengerId === humanPlayer?.id && st.peekedCards.some(pc => pc.id === c.id)) return c;
                    return null;
                  })(),
                  faceDown: (function () {
                    if (st.phase === 'reveal' || st.challengeResult) return false;
                    if (st.phase === 'peek_phase' && st.lastClaim?.playerId === humanPlayer?.id) return false;
                    if (st.phase === 'reconsider_phase' && st.challengerId === humanPlayer?.id) return !st.peekedCards.some(pc => pc.id === c.id);
                    return true;
                  })(),
                  small: true
                }),
              ),
            );
          }),
        ),
        st.lastClaim && st.phase !== 'reveal' && !st.challengeResult && h('div', { style: { fontSize: 12, color: 'var(--c-text-dim)' } },
          st.lastClaim.playerId === humanPlayer?.id
            ? `你出了 ${st.lastClaim.count} 张，声称全部是 ${fmtTarget(st.lastClaim.suit)}`
            : `对手声称全部是 ${fmtTarget(st.lastClaim.suit)}`),
        st.challengeResult && h('div', { className: 'animate-slide-up', style: { padding: '8px 20px', borderRadius: 8, background: st.challengeResult === 'honest' ? 'rgba(16,185,129,0.15)' : 'rgba(239,68,68,0.15)', border: `1px solid ${st.challengeResult === 'honest' ? 'rgba(16,185,129,0.3)' : 'rgba(239,68,68,0.3)'}` } },
          h('span', { style: { fontWeight: 'bold', fontSize: 14, color: st.challengeResult === 'honest' ? '#10b981' : '#ef4444' } },
            st.challengeResult === 'honest' ? '诚实！' : '撒谎！'),
          st.challengerId != null && h('p', { style: { fontSize: 12, color: 'var(--c-text-dim)', marginTop: 4 } }, `${st.players.find(p => p.id === st.challengerId)?.name} 发起了质疑`),
        ),
      ),
      st.phase === 'challenge_phase' && st.lastClaim && canAct && h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, padding: '16px 0' } },
        h('p', { style: { fontSize: 14, color: 'var(--c-text-dim)', textAlign: 'center' } }, `对手声称出了 ${st.lastClaim?.count ?? '?'} 张 ${fmtTarget(st.targetSuit)}`),
        h('div', { 'data-ftue': 'claimrow', style: { display: 'flex', gap: 12 } },
          h('button', { className: 'btn btn-outline', onClick: onContinue }, h(Icon.ArrowLeft, { size: 14 }), '跟牌继续'),
          h('button', { className: 'btn btn-danger', onClick: onChallenge }, h(Icon.Crosshairs, { size: 14 }), '质疑开牌'),
        ),
        h('p', { style: { fontSize: 12, color: 'var(--c-text-faint)' } }, '快捷键: F 跟牌 · D 质疑'),
      ),
      st.phase === 'peek_phase' && st.lastClaim && (function () {
        const claimer = st.players.find(p => p.id === st.lastClaim.playerId);
        const isClaimer = claimer?.isLocal && claimer?.isHuman;
        const maxPeek = Math.min(3, st.tableCards.length - 1);
        if (!isClaimer) return h('div', { style: { textAlign: 'center', padding: '16px 0' } },
          h('p', { style: { fontSize: 14, color: 'var(--c-text-dim)' } }, '等待对方展示牌...'));
        const togglePeek = id => {
          setPeekSel(prev => prev.includes(id) ? prev.filter(x => x !== id) : (prev.length < maxPeek ? [...prev, id] : prev));
        };
        return h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, padding: '16px 0' } },
          h('p', { style: { fontSize: 14, color: 'var(--c-accent)', textAlign: 'center' } }, '你被质疑了！选择1-' + maxPeek + '张牌展示给质疑方'),
          h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' } },
            st.tableCards.map(c => {
              const sel = peekSel.includes(c.id);
              return h('div', {
                key: c.id,
                onClick: () => togglePeek(c.id),
                style: {
                  width: 50,
                  height: 70,
                  borderRadius: 4,
                  cursor: 'pointer',
                  background: sel ? 'rgba(16,185,129,0.2)' : 'hsl(0 15% 10%)',
                  border: sel ? '2px solid var(--c-success)' : '2px solid var(--c-border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 18,
                  color: SUIT_COLOR[c.suit] || '#fff',
                  transition: 'all 0.2s',
                  transform: sel ? 'translateY(-4px)' : 'none',
                }
              }, c.suit, c.mod === 'angel' && h('span', { style: { color: 'var(--c-ice)' } }, h(Icon.Angel, { size: 11 })), c.mod === 'demon' && h('span', { style: { color: 'hsl(25 95% 60%)' } }, h(Icon.Demon, { size: 11 })));
            }),
          ),
          h('div', { style: { display: 'flex', gap: 12 } },
            h('button', { className: 'btn btn-outline', onClick: () => { onPeekReveal([]); } }, '不展示'),
            h('button', { className: 'btn btn-primary', disabled: peekSel.length < 1, onClick: () => onPeekReveal(peekSel) },
              '展示' + (peekSel.length > 0 ? '(' + peekSel.length + ')' : '')),
          ),
        );
      })(),
      st.phase === 'reconsider_phase' && st.lastClaim && (function () {
        const challenger = st.players.find(p => p.id === st.challengerId);
        const isChallenger = challenger?.isLocal && challenger?.isHuman;
        if (!isChallenger) return h('div', { style: { textAlign: 'center', padding: '16px 0' } },
          h('p', { style: { fontSize: 14, color: 'var(--c-text-dim)' } }, '等待质疑方决定...'));
        return h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, padding: '16px 0' } },
          h('p', { style: { fontSize: 14, color: 'var(--c-accent)', textAlign: 'center' } }, '对方展示了' + st.peekedCards.length + '张牌，是否继续质疑？'),
          h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' } },
            st.tableCards.map(c => {
              const peeked = st.peekedCards.some(pc => pc.id === c.id);
              return h('div', {
                key: c.id,
                style: {
                  width: 50,
                  height: 70,
                  borderRadius: 4,
                  background: peeked ? 'hsl(0 15% 10%)' : 'hsl(0 20% 15%)',
                  border: peeked ? '2px solid var(--c-accent)' : '2px solid var(--c-border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 18,
                  color: peeked ? (SUIT_COLOR[c.suit] || '#fff') : 'var(--c-text-faint)',
                  position: 'relative',
                }
              }, peeked ? h('span', null, c.suit, c.mod === 'angel' && h('span', { style: { color: 'var(--c-ice)' } }, h(Icon.Angel, { size: 11 })), c.mod === 'demon' && h('span', { style: { color: 'hsl(25 95% 60%)' } }, h(Icon.Demon, { size: 11 }))) : '?');
            }),
          ),
          h('div', { style: { display: 'flex', gap: 12 } },
            h('button', { className: 'btn btn-outline', onClick: () => onReconsider('continue') }, h(Icon.ArrowLeft, { size: 14 }), '跟牌继续'),
            h('button', { className: 'btn btn-danger', onClick: () => onReconsider('challenge') }, h(Icon.Crosshairs, { size: 14 }), '继续质疑'),
          ),
        );
      })(),
    ),
    skillFx && h('div', { key: skillFxKeyRef.current, className: 'skill-banner', style: { position: 'fixed', top: 64, left: '50%', zIndex: 76, background: 'linear-gradient(135deg, rgba(20,14,10,0.92), rgba(30,20,14,0.88))', border: '1px solid var(--c-accent-dim, var(--c-accent))', borderRadius: 8, padding: '9px 20px', display: 'flex', alignItems: 'center', gap: 10, boxShadow: '0 6px 26px rgba(0,0,0,0.55), 0 0 14px rgba(200,160,50,0.12)', pointerEvents: 'none', animation: 'skill-banner 2.6s ease forwards' } },
      h('span', { style: { color: 'var(--c-accent)', display: 'inline-flex', filter: 'drop-shadow(0 0 5px rgba(200,160,50,0.5))' } },
        skillFx.crest || h(Icon[skillFx.rIcon] || Icon.Sparkles, { size: 18 })),
      h('span', { style: { fontSize: 12, fontWeight: 600, color: 'var(--c-text)', letterSpacing: '0.02em' } }, skillFx.text),
    ),
        peekBanner && (function () {
      // 只有读心者本机能看到牌面（联机在广播层过滤）
      const me = st.players.find(p => p.isHuman && p.isLocal);
      if (!me || peekBanner.readerId !== me.id) return null;
      const tn = (st.players.find(p => p.id === peekBanner.targetId) || {}).name || '?';
      const c = peekBanner.card || {};
      return h('div', { style: { position: 'fixed', top: 120, left: '50%', transform: 'translateX(-50%)', zIndex: 76, background: 'var(--c-border-soft)', border: '1px solid hsl(200 60% 35%)', borderRadius: 8, padding: '10px 18px', display: 'flex', alignItems: 'center', gap: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.5)' } },
        h(Icon.Eye, { size: 15 }),
        h('span', { style: { fontSize: 12, color: 'hsl(200 60% 70%)' } }, '读心者偷看到 ' + tn + ' 的一张牌：'),
        h('span', { style: { fontSize: 14, fontWeight: 700, color: SUIT_COLOR[c.suit] || '#fff' } },
          c.suit, c.mod === 'angel' ? ' 天使' : c.mod === 'demon' ? ' 恶魔' : ''),
      );
    })(),
    st.phase === 'player_turn' && h('div', { style: { position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 30, padding: '24px 16px 12px', background: 'linear-gradient(to top,hsla(0,30%,3%,0.95) 0%,hsla(0,30%,3%,0.8) 70%,transparent 100%)' } },
      // 角色技能按钮（自己回合可发动）
      (function () {
        const me = st.players.find(p => p.isHuman && p.isLocal && p.alive);
        if (!me || me.id !== st.curPlayer) return null;
        const rid = roleOf(st, me.id);
        if (!rid) return null;
        const def = ROLES.find(r => r.id === rid);
        if (!def || def.trigger === 'passive') return null;
        const rI18n = (I18N[getLang()].roles || {})[rid] || {};
        const chk = skillAvailable(st, me.id);
        const reasonText = { used: '已用完', cd: '冷却中', turn: '非你回合', noJunk: '没有杂牌', noAngel: '没有天使牌', noTarget: '无目标', needBluff: '需先成功吹牌', armed: '已布防', passive: '被动技能' }[chk.reason] || '';
        return h('div', { 'data-ftue': 'skill', style: { display: 'flex', justifyContent: 'center', marginBottom: 8 } },
          h('button', {
            className: 'btn ' + (chk.ok ? 'btn-primary' : 'btn-outline'),
            style: { padding: '7px 16px', fontSize: 12, opacity: chk.ok ? 1 : 0.55, display: 'inline-flex', alignItems: 'center', gap: 5 },
            disabled: !chk.ok,
            title: rI18n.desc || '',
            onClick: function () { chk.ok && sendAction({ type: 'SKILL_USE', pid: me.id, skillId: rid }); }
          },
            h(Icon[def.icon], { size: 13 }),
            h('span', null, (rI18n.name || def.id) + '·' + (chk.ok ? (rI18n.action || '发动') : reasonText)),
          ),
        );
      })(),
      h(PlayerHand, {
        hand: visibleHand(curP, { multiplayer: mode === 'multiplayer', isHost: isHost }),
        targetSuit: st.targetSuit,
        onPlay,
        disabled: canAct,
        autoSort: st.autoSortHand,
        maxPlay: st.maxPlay ?? 5,
        libraryCount: curP?.library?.length ?? 0,
        frenzy: st.frenzy,
        frozenIds: new Set(activeFrozen(st, curP?.id)),
        blackout: isBlackout(st),
      }),
    ),
    active && st.phase === 'library_dealt' && h('div', { className: 'overlay', style: { zIndex: 38 } },
      h('div', { className: 'panel animate-slide-up', style: { textAlign: 'center', padding: '28px 36px', maxWidth: 340 } },
        h('span', { style: { display: 'inline-flex', marginBottom: 10 } }, h(Icon.Joker, { size: 40 })),
        h('h2', { style: { fontFamily: 'var(--font-title)', fontSize: 18, fontWeight: 'bold', marginBottom: 8, color: 'var(--c-accent)' } }, '牌库已空'),
        h('p', { style: { fontSize: 12, color: 'var(--c-text-dim)', lineHeight: 1.6 } }, '所有玩家的牌已用尽，酒保正把弃牌区的牌收拢洗匀，即将重新发牌...'),
        h('div', { style: { marginTop: 16, width: 40, height: 3, background: 'var(--c-danger)', borderRadius: 4, margin: '16px auto 0', animation: 'pulse 1s ease-in-out infinite' } }),
      ),
    ),
    active && st.phase === 'dealing' && h(DealingAnimation, { players: st.players, onComplete: isMpClient ? () => {} : handleDealingDone }),
    active && st.phase === 'event' && st.event && h('div', { className: 'overlay' },
      h('div', { className: 'panel animate-slide-up', 'data-ftue': 'event', style: { textAlign: 'center', padding: 32, maxWidth: 360 } },
        h('span', { style: { display: 'inline-flex', marginBottom: 12 } }, h(Icon[st.event.icon] || Icon.Sparkles, { size: 46 })),
        h('h2', { style: { fontFamily: 'var(--font-title)', fontSize: 24, fontWeight: 'bold', marginBottom: 8 } }, (I18N[getLang()].events[st.event.type] && I18N[getLang()].events[st.event.type].name) || st.event.name),
        h('p', { style: { fontSize: 14, color: 'var(--c-text-dim)', lineHeight: 1.6 } }, (I18N[getLang()].events[st.event.type] && I18N[getLang()].events[st.event.type].desc) || st.event.desc),
        st.eventResult && st.eventResult.lines && st.eventResult.lines.length > 0 && h('div', {
          style: { marginTop: 10, padding: '10px 12px', background: 'var(--c-border-soft)', border: '1px solid var(--c-border)', borderRadius: 8, textAlign: 'left' },
        },
          st.eventResult.lines.map(function (l, i) {
            return h('p', { key: i, style: { fontSize: 12, color: 'hsl(42 25% 68%)', lineHeight: 1.7, margin: 0 } }, '· ' + l);
          }),
        ),
        // ── 抉择事件选择 UI（未选时渲染；本机为 chooser 时可点） ──
        st.event.choices && st.eventChoice && !st.eventResult && (function () {
          const evT = I18N[getLang()].events[st.event.type] || {};
          const chooser = st.players.find(function (p) { return p.id === st.eventChoice.chooserId; });
          const isMyPick = chooser && chooser.isHuman && chooser.isLocal && !isMpClient || (isMpClient && chooser && chooser.isLocal && chooser.isHuman);
          const dictChoices = evT.choices || [];
          return h('div', { style: { marginTop: 14, display: 'flex', flexDirection: 'column', gap: 8 } },
            h('p', { style: { fontSize: 12, color: 'var(--c-accent)', fontWeight: 600 } },
              isMyPick ? '轮到你抉择' : (chooser ? chooser.name + ' 正在抉择……' : '')),
            st.event.choices.map(function (c, ci) {
              const t = dictChoices[ci] || c;
              return h('button', {
                key: c.id,
                disabled: !isMyPick,
                className: 'btn ' + (c.risk >= 0.5 ? 'btn-outline' : 'btn-primary'),
                // 9：高风险项警示描边（暗红边+左侧警示条），配合已有 ⚠ 前缀，颜色语义与风险一致
                style: { width: '100%', textAlign: 'left', padding: '10px 14px', opacity: isMyPick ? 1 : 0.5, cursor: isMyPick ? 'pointer' : 'not-allowed', ...(c.risk >= 0.5 ? { borderColor: 'hsl(0 45% 38%)', boxShadow: 'inset 3px 0 0 hsl(0 55% 45%)' } : {}) },
                onClick: function () { if (isMyPick) sendAction({ type: 'EVENT_CHOICE', choiceId: c.id }); },
              },
                h('div', { style: { fontSize: 14, fontWeight: 700, color: 'hsl(30 15% 90%)' } }, (c.risk >= 0.5 ? '⚠ ' : '') + t.label),
                h('div', { style: { fontSize: 12, color: 'var(--c-text-dim)', marginTop: 3 } }, t.desc),
              );
            }),
          );
        })(),
        !(st.event.choices && st.eventChoice && !st.eventResult) && h('button', { className: 'btn btn-primary', style: { marginTop: 20 }, onClick: onEventContinue }, '继续'),
      ),
    ),
    active && st.phase === 'roulette' && curP && h(RussianRoulette, {
      playerName: curP.name,
      isHit: st.rouletteResult === 'dead',
      shotNumber: st.rouletteShots,
      difficulty: st.difficulty,
      shift: st.rouletteShift || 0,
      onComplete: isMpClient ? () => {} : () => onRoulette(st.rouletteResult === 'dead'),
      skipPenalty: skipPenaltyRef.current,
    }),
    screen === 'playing' && (st.phase === 'won' || st.phase === 'lost' || st.phase === 'draw') && h('div', { className: 'overlay' + (st.phase === 'won' ? ' finale-victory-bg' : st.phase === 'lost' ? ' finale-lose-bg' : '') },
      st.phase !== 'draw' && h('div', { className: 'finale-burst' }),
      st.phase !== 'draw' && h('div', { className: 'finale-confetti' }, FINALE_CONFETTI.map((sp, i) => h('i', { key: i, style: sp }))),
      h('div', { className: 'panel animate-slide-up', style: { textAlign: 'center', padding: 32, maxWidth: 400, width: '90%' } },
        finaleTitle(st.phase),
        h('p', { style: { fontSize: 14, color: 'var(--c-text-dim)', marginTop: 8 } },
          st.phase === 'draw' ? '5次目标牌变化后无人出局，本局平局' :
          st.winReason === 'survive3' ? (st.phase === 'won' ? '你在轮盘中3次存活，赢得胜利！' : `${st.winner?.name || ''} 在轮盘中3次存活，赢得胜利`) :
          st.winReason === WIN_REASON_BLUFF ? (st.phase === 'won' ? '你累计撒谎成功次数达标，赢得胜利！' : `${st.winner?.name || ''} 累计撒谎成功次数达标，赢得胜利`) :
          st.phase === 'won' ? '你是最后的幸存者！' : (st.winner ? `${st.winner.name} 成为了最后的赢家` : '游戏结束')),
        // 胜者定格卡（纹章+轮盘存活+诈牌战绩）
        st.winner && h('div', { className: 'finale-card', style: { flexDirection: 'column', gap: 3 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            aiCrest(st.winner, 22) && h('span', { style: { color: 'var(--c-accent)', display: 'inline-flex' } }, aiCrest(st.winner, 22)),
            h('span', { style: { fontSize: 14, fontWeight: 700, color: st.phase === 'won' ? 'var(--c-accent)' : 'var(--c-danger-deep)' } }, st.winner.name),
          ),
          h('span', { style: { fontSize: 12, color: 'var(--c-text-dim)' } }, (st.winner.survivedCount || 0) + ' 次轮盘存活 · ' + (st.winner.bluffSuccessCount || 0) + ' 次诈牌得手'),
        ),
        // 终局定场台词（赢家 AI 的胜词 / 败者的认栽；仅取自已解锁生平）
        finaleSay && h('div', { style: { margin: '12px auto 0', padding: '8px 12px', maxWidth: 320, border: '1px solid hsla(42,60%,40%,0.35)', borderRadius: 10, background: 'hsla(42,60%,40%,0.08)', textAlign: 'left', animation: 'emote-pop 0.35s ease' } },
          h('div', { style: { fontSize: 12, fontWeight: 600, color: 'var(--c-accent)', marginBottom: 3 } }, finaleSay.name),
          h('div', { style: { fontSize: 13, lineHeight: 1.5, color: 'var(--c-text)' } }, '“' + finaleSay.text + '”'),
        ),
        // 终局面板三 tab（单局数据 / 累计战绩 / 历史趋势）
        h('div', { style: { display: 'flex', gap: 6, marginTop: 20 } },
          ['单局数据', '累计战绩', '历史趋势'].map((label, i) =>
            h('button', { key: i, className: 'btn ' + (resultTab === i ? 'btn-primary' : 'btn-outline'), style: { flex: 1, padding: '6px 0', fontSize: 12, borderRadius: 8 }, onClick: () => setResultTab(i) }, label),
          ),
        ),
        resultTab === 1 && h('div', { className: 'panel', style: { margin: '12px 0', padding: 16, textAlign: 'left' } },
          // ELO 徽章
          endHistory && h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 } },
            h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8 } },
              h('span', { style: { fontSize: 18, fontWeight: 'bold', color: 'var(--c-accent)' } }, endHistory.elo),
              h('span', { style: { fontSize: 12, color: 'var(--c-text-dim)' } }, 'ELO'),
            ),
            endHistory.matches[0] && endHistory.matches[0].eloAfter !== endHistory.matches[0].eloBefore && (() => {
              const d = endHistory.matches[0].eloAfter - endHistory.matches[0].eloBefore;
              return h('span', { style: { fontSize: 12, fontWeight: 600, color: d > 0 ? 'var(--c-success)' : 'var(--c-danger-bright)' } }, (d > 0 ? '+' : '') + d + ' 本局');
            })(),
          ),
          h('h3', { style: { fontSize: 12, fontWeight: 600, marginBottom: 8 } }, '战绩统计'),
          h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 12 } },
            h('span', { style: { color: 'var(--c-text-dim)' } }, '总局数'), h('span', { style: { textAlign: 'right' } }, st.stats.totalGames),
            h('span', { style: { color: 'var(--c-text-dim)' } }, '胜场'), h('span', { style: { textAlign: 'right', color: 'var(--c-success)' } }, st.stats.wins),
            h('span', { style: { color: 'var(--c-text-dim)' } }, '败场'), h('span', { style: { textAlign: 'right', color: 'var(--c-danger-bright)' } }, st.stats.losses),
            h('span', { style: { color: 'var(--c-text-dim)' } }, '最长连胜'), h('span', { style: { textAlign: 'right' } }, st.stats.maxWinStreak),
            st.stats.totalGames > 0 && h(Fragment, null, h('span', { style: { color: 'var(--c-text-dim)' } }, '胜率'), h('span', { style: { textAlign: 'right' } }, `${Math.round(st.stats.wins / st.stats.totalGames * 100)}%`)),
          ),
          // 最近 20 局 ELO 折线
          endHistory && h('div', { style: { marginTop: 14 } },
            h('div', { style: { fontSize: 12, fontWeight: 600, marginBottom: 6, color: 'var(--c-accent)' } }, 'ELO 走势（最近 20 局）'),
            h(LineChart, { matches: endHistory.matches }),
          ),
        ),
        resultTab === 0 && h('div', { className: 'panel', style: { margin: '12px 0', padding: 16, textAlign: 'left' } },
          h('h3', { style: { fontSize: 12, fontWeight: 600, marginBottom: 12 } }, '本局数据'),
          (() => {
            const maxVal = Math.max(1, ...st.players.map(p => {
              const s = st.playerStats[p.id] || { playCount: 0, challengeCount: 0, shotCount: 0 };
              return Math.max(s.playCount, s.challengeCount, s.shotCount);
            }));
            const barH = 100;
            return h('div', { style: { display: 'flex', justifyContent: 'space-around', alignItems: 'flex-end', height: barH + 30, marginBottom: 8 } },
              st.players.map((p, pi) => {
                const s = st.playerStats[p.id] || { playCount: 0, challengeCount: 0, shotCount: 0 };
                return h('div', { key: p.id, style: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, flex: 1, minWidth: 0 } },
                  h('div', { style: { display: 'flex', gap: 3, alignItems: 'flex-end', height: barH } },
                    h('div', { className: 'stat-bar-grow', style: { '--d': (0.55 + pi * 0.09).toFixed(2) + 's', width: 12, height: `${(s.playCount / maxVal) * barH}px`, background: 'var(--c-danger-bright)', borderRadius: '3px 3px 0 0', minHeight: s.playCount > 0 ? 3 : 0, position: 'relative' } },
                      s.playCount > 0 && h('span', { style: { position: 'absolute', top: -14, left: '50%', transform: 'translateX(-50%)', fontSize: 10, color: 'var(--c-text-dim)', whiteSpace: 'nowrap' } }, s.playCount)),
                    h('div', { className: 'stat-bar-grow', style: { '--d': (0.55 + pi * 0.09 + 0.06).toFixed(2) + 's', width: 12, height: `${(s.challengeCount / maxVal) * barH}px`, background: 'var(--c-accent)', borderRadius: '3px 3px 0 0', minHeight: s.challengeCount > 0 ? 3 : 0, position: 'relative' } },
                      s.challengeCount > 0 && h('span', { style: { position: 'absolute', top: -14, left: '50%', transform: 'translateX(-50%)', fontSize: 10, color: 'var(--c-text-dim)', whiteSpace: 'nowrap' } }, s.challengeCount)),
                    h('div', { className: 'stat-bar-grow', style: { '--d': (0.55 + pi * 0.09 + 0.12).toFixed(2) + 's', width: 12, height: `${(s.shotCount / maxVal) * barH}px`, background: 'var(--c-success)', borderRadius: '3px 3px 0 0', minHeight: s.shotCount > 0 ? 3 : 0, position: 'relative' } },
                      s.shotCount > 0 && h('span', { style: { position: 'absolute', top: -14, left: '50%', transform: 'translateX(-50%)', fontSize: 10, color: 'var(--c-text-dim)', whiteSpace: 'nowrap' } }, s.shotCount)),
                  ),
                  aiCrest(p, 14) && h('div', { style: { color: 'var(--c-accent)', opacity: p.alive ? 1 : 0.4, display: 'inline-flex' } }, aiCrest(p, 14)),
                                    h('span', { style: { fontSize: 10, color: p.alive ? 'var(--c-text)' : 'var(--c-text-faint)', textDecoration: p.alive ? 'none' : 'line-through', textAlign: 'center', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' } }, p.name),
                );
              })
            );
          })(),
          h('div', { style: { display: 'flex', justifyContent: 'center', gap: 16, marginTop: 4, fontSize: 12 } },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 4 } },
              h('div', { style: { width: 10, height: 10, background: 'var(--c-danger-bright)', borderRadius: 4 } }),
              h('span', { style: { color: 'var(--c-text-dim)' } }, '出牌'),
            ),
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 4 } },
              h('div', { style: { width: 10, height: 10, background: 'var(--c-accent)', borderRadius: 4 } }),
              h('span', { style: { color: 'var(--c-text-dim)' } }, '质疑'),
            ),
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 4 } },
              h('div', { style: { width: 10, height: 10, background: 'var(--c-success)', borderRadius: 4 } }),
              h('span', { style: { color: 'var(--c-text-dim)' } }, '开枪'),
            ),
          ),
          h('div', { style: { display: 'flex', justifyContent: 'space-around', marginTop: 12, fontSize: 12 } },
            st.players.map(p => h('div', { key: p.id, style: { textAlign: 'center', flex: 1 } },
              h('div', { style: { color: 'hsl(190 70% 55%)', display: 'flex', alignItems: 'center', gap: 2 } }, h(Icon.Shield, { size: 10 }), '' + (p.survivedCount || 0)),
              h('div', { style: { color: 'hsl(280 60% 65%)', display: 'flex', alignItems: 'center', gap: 2 } }, h(Icon.Masks, { size: 10 }), '' + (p.bluffSuccessCount || 0)),
            )),
          ),
          // ── 酒客档案——本场行为 → 动态称号+引语（竞品 guest-profile 思路） ──
          (() => {
            const me = st.players.find(p => p.isLocal);
            if (!me) return null; // 观战视角无档案
            const g = guestTitle(st.playerStats[me.id], me);
            return h('div', { style: { marginTop: 14, padding: '10px 12px', background: 'var(--c-panel-strong)', borderRadius: 8, border: '1px solid var(--c-border)', textAlign: 'center' } },
              h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 } },
                h('span', { style: { fontSize: 10, color: 'var(--c-text-faint)', letterSpacing: 2 } }, '本场档案'),
                h('span', { style: { fontFamily: 'var(--font-title)', fontSize: 14, fontWeight: 600, color: 'var(--c-accent)' } }, g.title),
              ),
              h('p', { style: { fontSize: 12, color: 'var(--c-text-dim)', fontStyle: 'italic', marginTop: 4 } }, '“' + g.quote + '”'),
            );
          })(),
        ),
        resultTab === 2 && (() => {
          // 历史趋势——最近 20 局五维雷达（出牌/质疑/中枪/撒谎/复活）
          const aggRes = endHistory ? aggregateDims(endHistory.matches, 20) : aggregateDims([], 20);
          const hist = endHistory ? endHistory.matches.slice(0, 20) : [];
          const w = hist.filter(m => m.result === 'win').length, l = hist.filter(m => m.result === 'loss').length;
          return h('div', { className: 'panel', style: { margin: '12px 0', padding: 16, textAlign: 'left' } },
            h('h3', { style: { fontSize: 12, fontWeight: 600, marginBottom: 12 } }, `最近 ${hist.length} 局趋势`),
            hist.length === 0 ?
              h('p', { style: { fontSize: 12, color: 'var(--c-text-faint)', textAlign: 'center', padding: '24px 0' } }, '暂无对局记录——完成一局后这里会出现你的五维画像') :
              h(Fragment, null,
                h(RadarChart, { agg: aggRes.agg, raw: aggRes.raw }),
                h('div', { style: { display: 'flex', justifyContent: 'center', gap: 14, fontSize: 12, marginTop: 8 } },
                  h('span', { style: { color: 'var(--c-success)' } }, `胜 ${w}`),
                  h('span', { style: { color: 'var(--c-danger-bright)' } }, `负 ${l}`),
                  h('span', { style: { color: 'var(--c-text-dim)' } }, `平 ${hist.length - w - l}`),
                ),
              ),
          );
        })(),
        // ── 连败降档（8）：单机连败 2 局起，主动给"温和一点"出口 ──
        !isMpClient && st.phase === 'lost' && st.difficulty !== 'easy' && (() => {
          let streak = 0;
          try { streak = (+localStorage.getItem('liar_loss_streak')) || 0; } catch (e) {}
          if (streak < 2) return null;
          return h('div', { style: { margin: '14px auto 0', padding: '8px 12px', maxWidth: 320, border: '1px solid hsla(42,60%,40%,0.35)', borderRadius: 10, background: 'hsla(42,60%,40%,0.08)' } },
            h('p', { style: { fontSize: 12, color: 'var(--c-text-dim)', margin: 0, lineHeight: 1.5 } }, `已经连输 ${streak} 局了——要不要让 AI 温和一点？`),
            h('button', {
              className: 'btn btn-outline', style: { marginTop: 6, padding: '6px 14px', fontSize: 12, borderRadius: 8 },
              onClick: () => {
                sendAction({ type: 'SET_DIFF', difficulty: 'easy' }); // RESTART 续局读 st.difficulty——下一局立即生效
                try { localStorage.setItem('liar_loss_streak', '0'); } catch (e) {}
                toast.success('已切换到简单难度——AI 会经常犯错、很少质疑你');
              }
            }, '让 AI 温和一点（简单难度）'),
          );
        })(),
        // ── 结算页引导（9）：没接云端大脑的玩家，首局结束后指路向导 ──
        !isMpClient && st.difficulty !== undefined && !LlmAI.enabled() && (() => {
          let guideDone = false;
          try { guideDone = localStorage.getItem('liar_llm_guide_done') === '1'; } catch (e) {}
          if (guideDone) return null; // 关过向导/已接过 → 不打扰
          return h('div', { style: { margin: '14px auto 0' } },
            h('button', {
              className: 'btn btn-sm btn-outline', style: { fontSize: 12, borderRadius: 8 },
              onClick: () => {
                try { localStorage.setItem('liar_open_llm', '1'); } catch (e) {} // 回主菜单后自动展开设置→AI 大脑
                toast.info('回到主菜单后自动打开云端大脑设置');
                onBack();
              }
            }, '想让 AI 像真人一样"思考"？接入云端大脑 →'),
          );
        })(),
        h('div', { style: { display: 'flex', gap: 12, justifyContent: 'center' } },
          isMpClient ?
            h('p', { style: { fontSize: 12, color: 'var(--c-text-dim)' } }, '等待房主操作...') :
            h(Fragment, null,
              h('button', { className: 'btn btn-primary', onClick: onRestart }, h(Icon.RotateCcw, { size: 14 }), '再来一局'),
              h('button', { className: 'btn btn-outline', onClick: onBack }, h(Icon.ArrowLeft, { size: 14 }), '返回菜单'),
            ),
        ),
        // ── 回放入口（联机客户端隐藏——客户端没有完整日志） ──
        !isMpClient && h('div', { style: { display: 'flex', gap: 12, justifyContent: 'center', marginTop: 10 } },
          h('button', {
            className: 'btn btn-sm btn-outline', disabled: !Replay.actions.length,
            title: Replay.actions.length ? '逐步回放本局' : '本局没有可回放的记录',
            onClick: () => setReplayOpen({ data: null }),
          }, h(Icon.Play, { size: 12 }), '观看回放'),
          h('button', {
            className: 'btn btn-sm btn-outline',
            onClick: () => {
              const code = window.prompt('粘贴回放码：');
              if (!code) return;
              try { setReplayOpen({ data: replayImportCode(code) }); }
              catch (e) { window.alert('回放码无效：' + ((e && e.message) || e)); }
            },
          }, h(Icon.Copy, { size: 12 }), '导入回放码'),
        ),
      ),
    ),
    reconnecting && h('div', { className: 'overlay', style: { zIndex: 100 } },
      h('div', { className: 'panel', style: { textAlign: 'center', padding: 32 } },
        h('div', { style: { display: 'flex', justifyContent: 'center', marginBottom: 16 } }, h(Icon.Undo2, { size: 46 })),
        h('h2', { style: { fontFamily: 'var(--font-title)', fontSize: 24, fontWeight: 'bold', marginBottom: 8 } }, '连接断开'),
        h('p', { style: { fontSize: 14, color: 'var(--c-text-dim)' } }, '正在尝试重新连接...'),
      ),
    ),
    // ── 回放查看器（最高层覆盖） ──
    replayOpen && h(ReplayView, { data: replayOpen.data, onClose: () => setReplayOpen(null) }),
    paused && h('div', { className: 'overlay' },
      h('div', { className: 'panel', style: { textAlign: 'center', padding: 32 } },
        h('span', { style: { fontSize: 40, display: 'block', marginBottom: 16 } }, h(Icon.Pause, { size: 48 })),
        h('h2', { style: { fontFamily: 'var(--font-title)', fontSize: 24, fontWeight: 'bold', marginBottom: 8 } }, '游戏已暂停'),
        isHost && h('button', { className: 'btn btn-primary', onClick: () => setPaused(false), style: { marginTop: 16 } }, h(Icon.Play, { size: 16 }), '继续游戏'),
      ),
    ),
    // ── 1：退出二次确认（防误触毁局；联机局明示信誉分代价） ──
    quitConfirm && h('div', { className: 'overlay', onClick: e => { if (e.target === e.currentTarget) setQuitConfirm(false); } },
      h('div', { className: 'panel animate-slide-up', style: { textAlign: 'center', padding: 28, width: '90%', maxWidth: 340 } },
        h('h2', { style: { fontFamily: 'var(--font-title)', fontSize: 18, fontWeight: 'bold', marginBottom: 10 } }, '退出游戏'),
        h('p', { style: { fontSize: 14, color: 'var(--c-text-dim)', lineHeight: 1.6 } },
          st.spectateId != null ? '确定退出观战？'
            : mode === 'multiplayer'
              ? (currentUser && calcQuitPenalty(st) > 0 ? `中途退出将扣除 ${calcQuitPenalty(st)} 信誉分，确定退出？` : '确定退出当前联机房间？')
              : '本局进度将丢失，确定退出？'),
        h('div', { style: { display: 'flex', gap: 10, marginTop: 18, justifyContent: 'center' } },
          h('button', { className: 'btn btn-primary', onClick: () => setQuitConfirm(false) }, h(Icon.Play, { size: 14 }), '继续游戏'),
          h('button', { className: 'btn btn-outline', style: { color: 'var(--c-danger)', borderColor: 'hsl(0 40% 30%)' }, onClick: () => { setQuitConfirm(false); quitGame(); } }, '确定退出'),
        ),
      ),
    ),
    // ── 表情快捷栏（单机/联机通用，右下角固定；联机时为聊天按钮让位） ──
    screen === 'playing' && active && h('div', { style: { position: 'fixed', right: 16, bottom: mode === 'multiplayer' ? 76 : 16, zIndex: 60, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8 } },
      emoteOpen && h('div', { className: 'panel animate-slide-up', style: { display: 'flex', gap: 6, padding: '8px 10px', borderRadius: 999, alignItems: 'center' } },
        EMOTE_LIST.map(e => h('button', {
          key: e.id,
          onClick: () => sendEmote(e.id),
          title: e.label,
          'aria-label': '表情：' + e.label,
          style: { width: 36, height: 36, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--c-border-soft)', border: '1px solid var(--c-border)', color: 'var(--c-text-bright)', cursor: 'pointer', padding: 0 }
        }, h(Icon[e.icon], { size: 20 }))),
      ),
      h('button', {
        className: 'btn btn-outline',
        onClick: () => setEmoteOpen(o => !o),
        'aria-label': '表情快捷栏',
        title: '表情',
        style: { width: 44, height: 44, borderRadius: '50%', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }
      }, h(Icon.EmoteSmirk, { size: 20 })),
    ),
    mode === 'multiplayer' && h('div', { style: { position: 'fixed', right: 16, bottom: 16, zIndex: 60 } },
      chatOpen && h('div', { className: 'panel', style: { width: 280, maxHeight: 320, display: 'flex', flexDirection: 'column', marginBottom: 8, padding: 0, overflow: 'hidden' } },
        h('div', { style: { padding: '10px 12px', borderBottom: '1px solid var(--c-border)', fontSize: 12, fontWeight: 600, display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
          '聊天',
          h('button', { className: 'btn btn-sm btn-ghost', onClick: () => setChatOpen(false), style: { padding: '12px 14px', margin: '-10px -12px', height: 'auto' } }, '✕'), // 8：热区扩至约40px，负margin保持视觉占位
        ),
        h('div', { style: { flex: 1, overflowY: 'auto', padding: 8, display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 200 } },
          chatMsgs.length === 0 && h('div', { style: { fontSize: 12, color: 'var(--c-text-dim)', textAlign: 'center', padding: 16 } }, '暂无消息'),
          chatMsgs.map((m, i) => h('div', { key: i, style: { fontSize: 12, border: '1px solid var(--c-border)', borderRadius: 8, padding: '5px 9px', background: 'var(--c-border-soft)' } },
            h('span', { style: { color: 'var(--c-accent)', fontWeight: 600 } }, m.name + ': '),
            h('span', { style: { color: 'var(--c-text)' } }, m.text)
          ))
        ),
        h('div', { style: { display: 'flex', gap: 4, padding: 8, borderTop: '1px solid var(--c-border)' } },
          h('input', {
            type: 'text',
            value: chatInput,
            onChange: e => setChatInput(e.target.value),
            onKeyDown: e => { if (e.key === 'Enter') sendChat(); },
            placeholder: '输入消息...',
            maxLength: 100,
            style: { flex: 1, background: 'var(--c-border-soft)', border: '1px solid var(--c-border)', borderRadius: 4, padding: '6px 10px', color: 'hsl(0 8% 88%)', fontSize: 12, outline: 'none' }
          }),
          h('button', { className: 'btn btn-sm btn-primary', onClick: sendChat, style: { padding: '4px 10px' } }, '发送'),
        )
      ),
      h('button', {
        className: 'btn btn-primary',
        onClick: () => setChatOpen(o => !o),
        style: { width: 48, height: 48, borderRadius: '50%', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18 }
      }, h(Icon.MessageCircle, { size: 16 })),
    ),
    h(ToastBox),
  );
}
