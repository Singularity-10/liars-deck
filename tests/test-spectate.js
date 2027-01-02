/**
 * test-spectate.js — v188 观战模式白盒（纯函数层）
 * 用法：node tests/test-spectate.js
 * 断言：toPublicState(s, -1) 观战视角剥离全部手牌且不破坏公共字段 /
 *       观战视角与玩家视角隔离（玩家仍能看自己的手牌）/
 *       观战不会误标 isLocal
 */
'use strict';
const fs = require('fs');
const path = require('path');
let fails = 0, checks = 0;
function assert(c, m) { checks++; if (!c) { console.log('  ✗ ' + m); fails++; } else console.log('  ✓ ' + m); }

const store = {};
globalThis.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
const read = m => fs.readFileSync(path.join(__dirname, '..', 'js', m), 'utf8');
const code = ['00-constants.js', '10-utils.js', '20-engine.js'].map(read).join('\n;\n');
const api = new Function(code + '\nreturn { toPublicState };')();
const { toPublicState } = api;

// 构造一个 3 人对局态：每人 2 张手牌
const mkSt = () => ({
  phase: 'player_turn',
  curPlayer: 0,
  round: 1,
  immuneId: 1,
  frozen: { 0: 2, 1: 1, 2: 1 },
  frozenAdds: [{ playerId: 0, n: 2 }, { playerId: 1, n: 1 }],
  peekCard: { id: 'x' },
  peekedCards: [{ id: 'y' }],
  peekReveal: { readerId: 2, cards: [{ id: 'z' }] },
  tableCards: [{ id: 't1' }],
  lastClaim: { suit: 'S' },
  lastSkill: { pid: 0 },
  knownStats: {},
  discardPile: [{ id: 'd1' }],
  banishedPile: [{ id: 'b1' }],
  players: [
    { id: 0, name: '房主', isHuman: true, alive: true, hand: [{ id: 'h0a' }, { id: 'h0b' }], library: [{ id: 'l0' }] },
    { id: 1, name: '客户', isHuman: true, alive: true, hand: [{ id: 'h1a' }, { id: 'h1b' }], library: [] },
    { id: 2, name: 'AI酒客', isHuman: false, isAI: true, alive: true, hand: [{ id: 'h2a' }], library: [] },
  ],
});

const S = toPublicState(mkSt(), -1); // 观战视角：viewerId=-1 不匹配任何座位

assert(S.players.every(p => p.hand.length === 0), '观战视角：全员手牌清空');
assert(S.players.every(p => p.handCount >= 0), '观战视角：保留 handCount 供显示');
assert(S.players.every(p => !p.isLocal), '观战视角：无人被标 isLocal');
assert(S.players.every(p => p.library.length === 0), '观战视角：全员牌库清空');
assert(S.immuneId === null, '观战视角：免死目标不泄露（immuneId 清空）');
assert(S.frozen && Object.keys(S.frozen).length === 0, '观战视角：冻结信息不泄露');
assert(S.frozenAdds.length === 0, '观战视角：冻结附加不泄露');
assert(S.peekCard === null && S.peekedCards.length === 0 && S.peekReveal === null, '观战视角：窥视/读心/揭示信息全剥离');
assert(S.knownStats && Object.keys(S.knownStats).length === 0, '观战视角：已知统计不泄露');
assert(S.discardPile.length === 0 && S.banishedPile.length === 0, '观战视角：弃牌堆/放逐堆清空');
assert(S.tableCards.length === 1 && S.tableCards[0].id === 't1', '观战视角：桌面明牌保留');
assert(S.lastClaim && S.lastClaim.suit === 'S', '观战视角：当前声称保留（观战核心信息）');
assert(S.lastSkill && S.lastSkill.pid === 0, '观战视角：技能使用记录保留');
assert(S.players.map(p => p.name).join(',') === '房主,客户,AI酒客', '观战视角：玩家名与顺序不变');

const P0 = toPublicState(mkSt(), 0); // 玩家视角对照
assert(P0.players[0].hand.length === 2 && P0.players[0].isLocal, '玩家视角对照：座位 0 仍看得到自己的手牌');
assert(P0.players[1].hand.length === 0, '玩家视角对照：他人手牌仍被剥离');

console.log(fails === 0 ? `\n全部通过（${checks} 项）` : `\n失败 ${fails}/${checks}`);
process.exit(fails === 0 ? 0 : 1);
