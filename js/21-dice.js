/**
 * 21-dice.js
 * 职责：大话骰（骰子模式）独立规则与状态机
 * 规则：每人 5 骰偷看；轮番叫「N 个 X」；下家须加码（数量+ 或 同量点数+）或叫开
 * 开盅全场验点——达成则叫开者输，未达成则叫点者输；输者上命运转盘，死则出局
 * v189 规则扩展：①万能 1 点——1 可当任意点数计数（叫 1 除外，叫 1 只数真 1）
 * ②精准开盅——开盅时全场点数恰好等于叫点数 → 叫开者反而输（押"正好"也是武器）
 * 范围：单机+联机
 * 依赖：无前置（rouletteHit 由 20-engine.js 全局提供，UI 层调用）
 * 对外暴露：newDiceState, diceReducer, diceLegalBid, diceCanCall, diceCountFace, DICE_FACES
  */

// ── 常量 ──
const DICE_PER_HAND = 5;   // 每人骰数
const DICE_FACES = [1, 2, 3, 4, 5, 6];

/** 摇一把骰（返回 1~6 数组） */
function rollDice(n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(1 + Math.floor(Math.random() * 6));
  return out;
}

/** 新建骰子对局状态（单机：id0=玩家，id1+ 为 AI） */
function newDiceState({ difficulty, players, shots = 0, round = 1 }) {
  const ps = players.map((p, i) => ({
    id: i,
    name: p.name,
    isAI: !!p.isAI,
    persona: p.persona || null,
    personality: p.personality || 'aggressive',
    customConfig: p.customConfig || null,
    alive: true,
    dice: rollDice(DICE_PER_HAND),
  }));
  return {
    mode: 'dice',
    players: ps,
    difficulty: difficulty || 'normal',
    phase: 'bid',            // bid(叫点) | reveal(开盅演出) | roulette(惩罚) | won | lost
    curPlayer: 0,
    lastBid: null,           // { count, face, pid }
    bidLog: [],              // 叫点历史 [{pid,count,face}]（开盅后保留展示，新一轮重开清空）
    callResult: null,        // { callerPid, openPid, loserPid, total, needed, win } 开盅结果
    shots,                   // 转盘累计弹数（存活递增，死亡清零，cards 同构）
    round,
    winner: null,
    roulettePending: null,   // { pid, isHit } 转盘演出排队
  };
}

/**
 * 规则物理同构：bid 阶段骰盅盖着（别人 dice 置空）；reveal/won 全场开盅（dice 公开）—
 * 与"开盅验点=全场验点"的规则一致，host 不做额外保密
  */
function toDicePublicState(dst, viewerPid) {
  const open = dst.phase === 'reveal' || dst.phase === 'won';
  return {
    ...dst,
    players: dst.players.map(p => {
      if (p.id === viewerPid) return { ...p, isLocal: true };
      return { ...p, isLocal: false, dice: open ? p.dice : [], diceCount: p.dice.length };
    }),
  };
}

// ── 规则纯函数 ──

/** 叫点合法性：首个叫点任意（1≤count≤全场骰总数） */
function diceLegalBid(st, count, face) {
  const total = st.players.filter(p => p.alive).length * DICE_PER_HAND;
  if (!DICE_FACES.includes(face)) return false;
  if (!(Number.isInteger(count) && count >= 1 && count <= total)) return false;
  const lb = st.lastBid;
  if (!lb) return true;
  if (count > lb.count) return true;
  return count === lb.count && face > lb.face;
}

/** 最小合法叫点（超时托管用）：有叫点则同量加点或加一，无叫点为 1 个 2；无更大叫点时返回 null（调用方应叫开） */
function diceMinBid(st) {
  const lb = st.lastBid;
  if (!lb) return { count: 1, face: 2 };
  if (lb.face < 6) return { count: lb.count, face: lb.face + 1 };
  const total = st.players.filter(p => p.alive).length * DICE_PER_HAND;
  return lb.count + 1 <= total ? { count: lb.count + 1, face: 2 } : null;
}

/** 是否可叫开（场上有叫点且轮到活人） */
function diceCanCall(st) {
  return !!st.lastBid;
}

/**
 * 全场验点（v189 万能 1）：X 点总数 = 真 X + 万能 1（叫 X=1 时只数真 1）
 */
function diceCountFace(st, face) {
  let n = 0;
  st.players.forEach(p => { if (p.alive) p.dice.forEach(d => { if (d === face || (face !== 1 && d === 1)) n++; }); });
  return n;
}

/** 下一位存活玩家 */
function diceNextAlive(st, from) {
  const n = st.players.length;
  for (let k = 1; k <= n; k++) {
    const idx = (from + k) % n;
    if (st.players[idx].alive) return idx;
  }
  return from;
}

// ── Reducer ──

/**
 * 大话骰状态机（单机；React dispatch 调用）
 * 动作：DICE_BID{pid,count,face} | DICE_CALL{pid} | DICE_REVEAL_DONE |
 * DICE_ROULETTE_DONE | DICE_RESTART
  */
function diceReducer(st, act) {
  if (!st) {
    if (act && act.type === 'DICE_START') {
      return newDiceState({ difficulty: act.difficulty, players: act.players || [], shots: act.shots || 0, round: 1 });
    }
    return st;
  }
  switch (act.type) {
    case 'DICE_BID': {
      if (st.phase !== 'bid') return st;
      if (act.pid !== st.curPlayer) return st;
      const p = st.players[act.pid];
      if (!p || !p.alive) return st;
      if (!diceLegalBid(st, act.count, act.face)) return st;
      return {
        ...st,
        lastBid: { count: act.count, face: act.face, pid: act.pid },
        bidLog: [...(st.bidLog || []), { pid: act.pid, count: act.count, face: act.face }],
        curPlayer: diceNextAlive(st, act.pid),
      };
    }
    case 'DICE_CALL': {
      // 叫开：立即验点并进入开盅演出
      if (st.phase !== 'bid') return st;
      if (act.pid !== st.curPlayer) return st;
      if (!diceCanCall(st)) return st;
      const lb = st.lastBid;
      const total = diceCountFace(st, lb.face);
      // v189 精准开盅：总数恰好等于叫点数 → 叫开者反而输（押"正好"失败）
      const exact = total === lb.count;
      const win = !exact && total >= lb.count; // true = 叫点成立 → 叫开者输
      const loserPid = (win || exact) ? act.pid : lb.pid; // v189：精准时叫开者反而输
      return {
        ...st,
        phase: 'reveal',
        callResult: {
          callerPid: act.pid,
          openPid: lb.pid,
          loserPid,
          total,
          needed: lb.count,
          face: lb.face,
          win,
          exact, // v189：恰好命中（叫开者输）
        },
      };
    }
    case 'DICE_REVEAL_DONE': {
      if (st.phase !== 'reveal') return st;
      const cr = st.callResult;
      if (!cr) return st;
      const loser = st.players[cr.loserPid];
      const aliveCount = st.players.filter(p => p.alive).length;
      // 唯一幸存者兜底
      if (aliveCount <= 1) {
        const w = st.players.find(p => p.alive);
        return { ...st, phase: 'won', winner: w || null };
      }
      // 生死判定：复用全局转盘概率（shots+1 为本次弹位，cards 同构）
      const shot = st.shots + 1;
      const isHit = rouletteHit(shot, st.difficulty, false, false, 0);
      return {
        ...st,
        phase: 'roulette',
        roulettePending: { pid: cr.loserPid, isHit, shot },
        callResult: { ...cr, shot },
      };
    }
    case 'DICE_ROULETTE_DONE': {
      if (st.phase !== 'roulette') return st;
      const pend = st.roulettePending;
      if (!pend) return st;
      const ps = st.players.map(p => {
        if (p.id !== pend.pid) return p;
        return pend.isHit ? { ...p, alive: false } : p; // 死者出局；幸存统一在下方重摇
      });
      // 重置弹数：死者清零无意义，幸存者维持递增（cards incrementalRoulette 同构）
      const nextShots = pend.isHit ? st.shots : st.shots + 1;
      const alive = ps.filter(p => p.alive);
      if (alive.length <= 1) {
        return { ...st, phase: 'won', winner: alive[0] || null, players: ps, shots: 0, roulettePending: null, lastBid: null, callResult: null, bidLog: [] };
      }
      // 幸存者全员重摇，从受罚者下家重新起叫
      const reshuffled = ps.map(p => p.alive ? { ...p, dice: rollDice(DICE_PER_HAND) } : p);
      const cur = diceNextAlive({ players: reshuffled }, pend.pid);
      return {
        ...st,
        phase: 'bid',
        players: reshuffled,
        curPlayer: cur,
        lastBid: null,
        bidLog: [],
        callResult: null,
        shots: nextShots,
        roulettePending: null,
        round: st.round + 1,
      };
    }
    case 'DICE_RESET':
      return null; // 退出骰子局清空平行状态
    case 'SYNC_DICE': // 联机客户端整体接管（host 广播的公开态）
      return act.state || st;
    case 'DICE_PLAYER_LEFT': { // 联机玩家断线离席——出局；若正轮到他则跳至下家
      const ps = st.players.map(p => p.id === act.pid ? { ...p, alive: false } : p);
      const alive = ps.filter(p => p.alive);
      if (alive.length <= 1) return { ...st, phase: 'won', winner: alive[0] || null, players: ps };
      let cur = st.curPlayer;
      if (cur === act.pid || !ps[cur].alive) {
        cur = diceNextAlive({ players: ps }, act.pid);
      }
      return { ...st, players: ps, curPlayer: cur };
    }
    default:
      return st;
  }
}
