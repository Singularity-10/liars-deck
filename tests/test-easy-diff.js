/**
 * test-easy-diff.js — easy 档真降档白盒（2026-12-27 新手反馈修复）
 * 用法：node test-easy-diff.js
 * 断言：easy 质疑率 ≈ normal 的一半 / easy 诚实率上移 / 骰子 easy 掀桌犹豫 / FTUE 新节点存在
 */
'use strict';
const fs = require('fs');
const path = require('path');

let SEED = 20261227;
Math.random = function () { SEED = (SEED * 1103515245 + 12345) % 2147483648; return SEED / 2147483648; };
const store = {};
globalThis.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };

const code = ['00-constants.js', '25-roles.js', '10-utils.js', '20-engine.js', '30-ai.js', '35-ftue.js'].map(m => fs.readFileSync(path.join('js', m), 'utf8')).join('\n;\n');
const { aiChallenge, aiPlay, aiDiceCallOpen, FTUE_NODES } = new Function(code + '\nreturn { aiChallenge, aiPlay, aiDiceCallOpen, FTUE_NODES };')();

let fails = 0, checks = 0;
function assert(c, m) { checks++; if (!c) { console.log('  ✗ ' + m); fails++; } else console.log('  ✓ ' + m); }

// E1: easy 质疑率 ≈ normal 的一半（同参数大样本统计）
{
  const N = 4000;
  let nEasy = 0, nNorm = 0;
  for (let i = 0; i < N; i++) {
    if (aiChallenge(3, 8, 3, 'easy', 'aggressive', null, 0, {})) nEasy++;
    if (aiChallenge(3, 8, 3, 'normal', 'aggressive', null, 0, {})) nNorm++;
  }
  const ratio = nEasy / nNorm;
  assert(ratio > 0.35 && ratio < 0.65, `easy 质疑率 ≈ normal 一半（${nEasy}/${N} vs ${nNorm}/${N}，比值 ${ratio.toFixed(2)}）`);
}
// E2: easy 诚实率上移（aggressive preset honest 35%，easy +15 → 统计诚实占比显著提高）
{
  const N = 1500;
  const mkHand = () => Array.from({ length: 6 }, (_, i) => ({ id: 'c' + i, suit: ['K', 'Q', 'A', 'J', 'K', 'Q'][i], mod: 'normal' }));
  let hEasy = 0, hNorm = 0, playEasy = 0, playNorm = 0;
  for (let i = 0; i < N; i++) {
    const rE = aiPlay(mkHand(), 'A', 'aggressive', null, { diff: 'easy', frozen: [], maxPlay: 5 });
    const rN = aiPlay(mkHand(), 'A', 'aggressive', null, { diff: 'normal', frozen: [], maxPlay: 5 });
    if (rE) { playEasy++; if (rE.honest) hEasy++; }
    if (rN) { playNorm++; if (rN.honest) hNorm++; }
  }
  assert(hEasy > hNorm || (playEasy === 0 && playNorm === 0), `easy 诚实占比 ≥ normal（easy ${hEasy}/${playEasy} vs normal ${hNorm}/${playNorm}）`);
}
// E3: 骰子 easy 掀桌更犹豫（可疑叫点下 easy 命中率 < normal）
{
  const N = 2000;
  let cE = 0, cN = 0;
  const dice = [2, 2, 3, 5, 6]; const lastBid = { count: 8, face: 2 }; // 场上 8 个 2、自家 2 个 → 明显可疑
  for (let i = 0; i < N; i++) {
    if (aiDiceCallOpen(dice, lastBid, 2, 'impatient', null, 0, 'easy')) cE++;
    if (aiDiceCallOpen(dice, lastBid, 2, 'impatient', null, 0, 'normal')) cN++;
  }
  assert(cE < cN * 0.75, `骰子 easy 掀桌率 < normal 75%（${cE}/${N} vs ${cN}/${N}）`);
}
// E4: FTUE 新节点存在且文案非空
{
  const ids = FTUE_NODES.map(n => n.id);
  assert(ids.includes('first_play'), 'FTUE 含 first_play 节点（首次轮到玩家出牌）');
  assert(ids.includes('first_claim'), 'FTUE 含 first_claim 节点（首次面对质疑）');
  const fp = FTUE_NODES.find(n => n.id === 'first_play');
  const fc = FTUE_NODES.find(n => n.id === 'first_claim');
  assert(fp && fp.text({}, { hand: [{ suit: 'A' }] }).length > 10, 'first_play 文案非空');
  assert(fc && fc.text({}, {}).length > 10, 'first_claim 文案非空');
  // 触发条件正确性
  const me = { id: 'p0', isHuman: true, isLocal: true, hand: [{ suit: 'A', mod: 'normal' }] };
  assert(fp.when({ phase: 'player_turn', curPlayer: 'p0' }, me) === true, 'first_play 在玩家回合命中');
  assert(fp.when({ phase: 'player_turn', curPlayer: 'p1' }, me) === false, 'first_play 在他人回合不命中');
  const rl = FTUE_NODES.find(n => n.id === 'roulette');
  assert(rl && rl.text().includes('命运轮盘') && rl.text().includes('惩罚'), 'roulette 文案已增强（输家惩罚口径）');
}

console.log(fails === 0 ? `\n✓ ${checks} 项断言全部通过` : `\n✗ ${fails}/${checks} 项失败`);
process.exit(fails ? 1 : 0);
