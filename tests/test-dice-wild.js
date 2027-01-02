/**
 * test-dice-wild.js — v189 骰局规则扩展白盒（纯函数层）
 * 用法：node tests/test-dice-wild.js
 * 断言：A2 万能 1 计数（叫 1 除外）/ A1 精准开盅判定 / AI 兼容（bidLog 记牌不炸、万能期望生效）
 */
'use strict';
const fs = require('fs');
const path = require('path');
let fails = 0, checks = 0;
function assert(c, m) { checks++; if (!c) { console.log('  ✗ ' + m); fails++; } else console.log('  ✓ ' + m); }

const store = {};
globalThis.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
globalThis.Math = Math;
const read = m => fs.readFileSync(path.join(__dirname, '..', 'js', m), 'utf8');
const code = ['00-constants.js', '10-utils.js', '20-engine.js', '21-dice.js', '30-ai.js'].map(read).join('\n;\n');
const api = new Function(code + '\nreturn { diceCountFace, diceReducer, diceLegalBid, aiDiceBid, aiDiceCallOpen, DICE_FACES, rouletteHit };')();
const { diceCountFace, diceReducer, diceLegalBid, aiDiceBid, aiDiceCallOpen, DICE_FACES } = api;

// ── A2 万能 1：diceCountFace ──
const mkSt = (diceSets) => ({
  phase: 'bid', curPlayer: 0, round: 1, shots: 0, lastBid: null, bidLog: [], callResult: null, roulettePending: null, winner: null, mode: 'dice', difficulty: 'normal',
  players: diceSets.map((dice, i) => ({ id: i, name: 'P' + i, isAI: i > 0, persona: null, personality: 'aggressive', customConfig: null, alive: true, dice })),
});
const st = mkSt([[2, 3, 1, 1, 5], [4, 4, 1, 6, 6], [1, 1, 2, 2, 2]]);
assert(diceCountFace(st, 2) === 9, '万能 1：2 的计数 = 真2×4 + 万能1×5 = 9（实际 ' + diceCountFace(st, 2) + '）');
assert(diceCountFace(st, 1) === 5, '叫 1 只数真 1（实际 ' + diceCountFace(st, 1) + '）');
assert(diceCountFace(st, 4) === 7, '万能 1：4 的计数 = 真4×2 + 万能1×5 = 7');
assert(diceCountFace(st, 6) === 7, '万能 1：6 的计数 = 真6×2 + 万能1×5 = 7');

// ── A1 精准开盅：DICE_CALL 判定 ──
// 场上 3 人共 15 骰；构造 2 的总数恰好 = 5（真2×3 + 万能1×2 = 5）
const stExact = mkSt([[2, 3, 5, 6, 4], [4, 4, 6, 6, 1], [1, 1, 2, 2, 2]]);
stExact.lastBid = { count: 7, face: 2, pid: 1 };
stExact.curPlayer = 0;
const r1 = diceReducer(stExact, { type: 'DICE_CALL', pid: 0 });
assert(r1.phase === 'reveal' && r1.callResult, '精准开盅：进入 reveal');
assert(r1.callResult.total === 7 && r1.callResult.needed === 7, '精准开盅：total=needed=7');
assert(r1.callResult.exact === true, '精准开盅：exact 标记');
assert(r1.callResult.win === false && r1.callResult.loserPid === 0, '精准开盅：叫开者(0)反而输');

// 成立但非精准：构造 3 的总数 = 6 > 叫点 4 → 叫开者输
const stWin = mkSt([[3, 3, 1, 1, 5], [4, 3, 1, 6, 6], [1, 1, 2, 2, 2]]);
stWin.lastBid = { count: 4, face: 3, pid: 1 };
stWin.curPlayer = 0;
const r2 = diceReducer(stWin, { type: 'DICE_CALL', pid: 0 });
assert(r2.callResult.win === true && r2.callResult.exact === false && r2.callResult.loserPid === 0, '成立非精准：叫开者(0)输');

// 不成立：构造 5 的总数 = 2 < 叫点 3 → 叫点者输
const stLose = mkSt([[2, 3, 4, 4, 5], [4, 6, 2, 6, 6], [2, 4, 2, 2, 2]]);
stLose.lastBid = { count: 3, face: 5, pid: 1 };
stLose.curPlayer = 0;
const r3 = diceReducer(stLose, { type: 'DICE_CALL', pid: 0 });
assert(r3.callResult.win === false && r3.callResult.exact === false && r3.callResult.loserPid === 1, '不成立：叫点者(1)输');

// 叫 1 精准也适用：真 1 恰好 = 叫点
const stOne = mkSt([[1, 2, 3, 4, 5], [1, 4, 4, 6, 6], [1, 2, 2, 2, 2]]);
stOne.lastBid = { count: 3, face: 1, pid: 1 };
stOne.curPlayer = 0;
const r4 = diceReducer(stOne, { type: 'DICE_CALL', pid: 0 });
assert(r4.callResult.exact === true && r4.callResult.loserPid === 0, '叫 1 精准：真1×3 恰好 → 叫开者输（引擎已修 loserPid）');

// ── 合法性不受影响 ──
assert(diceLegalBid({ players: st.players, lastBid: null }, 1, 1) === true, '合法性：起叫 1 个 1 仍合法');

// ── D1 AI：bidLog 记牌不炸 + 万能期望生效 ──
const diceAI = [1, 1, 3, 5, 5];
for (let i = 0; i < 50; i++) {
  const b0 = aiDiceBid(diceAI, null, 3, 'aggressive', null);
  if (!b0 || b0.count < 1 || b0.count > 15 || !DICE_FACES.includes(b0.face)) { assert(false, 'AI 起叫越界：' + JSON.stringify(b0)); break; }
  if (i === 49) assert(true, 'AI 起叫 50 次全在合法域');
}
for (let i = 0; i < 50; i++) {
  const b1 = aiDiceBid(diceAI, { count: 4, face: 2, pid: 1 }, 3, 'conservative', null, [{ pid: 1, count: 4, face: 2 }, { pid: 0, count: 5, face: 3 }]);
  if (!b1 || !DICE_FACES.includes(b1.face) || !(b1.count > 4 || (b1.count === 4 && b1.face > 2))) { assert(false, 'AI 跟叫非法：' + JSON.stringify(b1)); break; }
  if (i === 49) assert(true, 'AI 带 bidLog 跟叫 50 次全合法（加码成立）');
}
// 叫 1 的期望低于叫 2-6：AI 起叫偏好应倾向非 1 点（万能加成）
let oneCount = 0;
for (let i = 0; i < 200; i++) { if (aiDiceBid([2, 2, 3, 5, 6], null, 3, 'conservative', null).face === 1) oneCount++; }
assert(oneCount < 40, 'AI 起叫偏好非 1 点（200 次 1 点占比 ' + oneCount + '% < 20%）');
// 叫开：万能修正下 1 点叫高数更易被叫开（真 1 期望低）
let callOne = 0, callSix = 0;
for (let i = 0; i < 200; i++) {
  if (aiDiceCallOpen([2, 3, 4, 5, 6], { count: 5, face: 1, pid: 1 }, 3, 'conservative', null, 1, 'normal')) callOne++;
  if (aiDiceCallOpen([1, 2, 3, 4, 6], { count: 5, face: 6, pid: 1 }, 3, 'conservative', null, 1, 'normal')) callSix++;
}
assert(callOne > callSix, '万能修正：AI 对「8 个 1」比对「8 个 6（自己有 1 张万能）」更倾向叫开（' + callOne + ' vs ' + callSix + '）');
// 记牌：同点反复被叫 → 更不敢叫开；换点频繁 → 更敢叫开
let memoUp = 0, memoDown = 0;
for (let i = 0; i < 200; i++) {
  if (!aiDiceCallOpen([4, 4, 4, 2, 5], { count: 6, face: 4, pid: 1 }, 3, 'balanced', null, 1, 'normal', [{ pid: 1, count: 4, face: 4 }, { pid: 0, count: 5, face: 4 }, { pid: 2, count: 5, face: 4 }])) memoUp++;
  if (!aiDiceCallOpen([4, 4, 4, 2, 5], { count: 6, face: 4, pid: 1 }, 3, 'balanced', null, 1, 'normal', [{ pid: 1, count: 4, face: 4 }, { pid: 0, count: 4, face: 2 }, { pid: 2, count: 4, face: 3 }, { pid: 0, count: 4, face: 5 }, { pid: 0, count: 5, face: 4 }])) memoDown++;
}
assert(memoUp > memoDown, '记牌：同点被反复叫更不敢开（不叫开 ' + memoUp + ' > ' + memoDown + '）');

console.log(fails === 0 ? `\n全部通过（${checks} 项）` : `\n失败 ${fails}/${checks}`);
process.exit(fails === 0 ? 0 : 1);
