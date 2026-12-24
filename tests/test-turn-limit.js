/**
 * test-turn-limit.js — 行动时限可选档白盒
 * 用法：node tests/test-turn-limit.js
 * 断言：档位常量 / 各阶段本地倒计时秒数 / 房主代打等待 /
 *       骰局最小合法叫点与无更大叫点 / reducer 接受自动叫点
 */
'use strict';
const fs = require('fs');
const path = require('path');

let fails = 0, checks = 0;
function assert(c, m) { checks++; if (!c) { console.log('  ✗ ' + m); fails++; } else console.log('  ✓ ' + m); }

const read = m => fs.readFileSync(path.join(__dirname, '..', 'js', m), 'utf8');
const code = ['00-constants.js', '10-utils.js', '21-dice.js'].map(read).join('\n;\n');
const api = new Function('var rouletteHit = function () { return true; };\n' + code +
  '\nreturn { TURN_LIMIT_OPTIONS, DEFAULT_TURN_LIMIT, CHALLENGE_SECONDS, HOST_GRACE_MS, turnSeconds, hostProxyMs, diceMinBid, diceLegalBid, newDiceState, diceReducer, DICE_PER_HAND };')();
const { TURN_LIMIT_OPTIONS, DEFAULT_TURN_LIMIT, CHALLENGE_SECONDS, HOST_GRACE_MS, turnSeconds, hostProxyMs, diceMinBid, diceLegalBid, newDiceState, diceReducer, DICE_PER_HAND } = api;

console.log('档位常量');
assert(JSON.stringify(TURN_LIMIT_OPTIONS) === '[0,30,45,60,90]', '档位为 不限/30/45/60/90');
assert(DEFAULT_TURN_LIMIT === 30, '默认档 30 秒（保持原出牌手感）');

console.log('本地倒计时');
assert(turnSeconds(30, 'player_turn', false) === 30, '默认档出牌 30 秒');
assert(turnSeconds(60, 'player_turn', false) === 60, '选 60 秒则出牌 60 秒');
assert(turnSeconds(30, 'player_turn', true) === 25, '狂化下出牌减 5 秒');
assert(turnSeconds(30, 'challenge_phase', false) === CHALLENGE_SECONDS, '质疑阶段保持 15 秒');
assert(turnSeconds(30, 'peek_phase', false) === 15 && turnSeconds(30, 'reconsider_phase', false) === 15, '偷看与反悔阶段 15 秒');
assert(turnSeconds(0, 'player_turn', false) === 0 && turnSeconds(0, 'challenge_phase', false) === 0, '不限时：出牌与质疑都不限时');
assert(turnSeconds(5, 'player_turn', true) === 5, '狂化下限 5 秒');
assert(turnSeconds(30, 'reveal', false) === 0, '非行动阶段无倒计时');

console.log('房主代打等待');
assert(hostProxyMs(30, 'player_turn') === 30 * 1000 + HOST_GRACE_MS, '出牌代打 = 档位 + 15 秒宽限');
assert(hostProxyMs(30, 'challenge_phase') === 15 * 1000 + 10000, '质疑代打 = 15 秒 + 10 秒宽限');
assert(hostProxyMs(30, 'player_turn') > turnSeconds(30, 'player_turn', false) * 1000, '代打一定晚于玩家本地倒计时');
assert(hostProxyMs(0, 'player_turn') === 0 && hostProxyMs(0, 'challenge_phase') === 0, '不限时：房主不代打');

console.log('骰局最小合法叫点');
const two = newDiceState({ difficulty: 'normal', players: [{ name: '你', isAI: false }, { name: '甲', isAI: true }] });
const total = two.players.filter(p => p.alive).length * DICE_PER_HAND;
assert(diceMinBid({ ...two, lastBid: null }) && diceMinBid(two).count === 1 && diceMinBid(two).face === 2, '无叫点时为 1 个 2');
let b = diceMinBid({ ...two, lastBid: { count: 2, face: 3, pid: 1 } });
assert(b.count === 2 && b.face === 4, '同量加点');
b = diceMinBid({ ...two, lastBid: { count: 5, face: 6, pid: 1 } });
assert(b && b.count === 6 && b.face === 2, '点数到 6 则加一数量');
b = diceMinBid({ ...two, lastBid: { count: total, face: 6, pid: 1 } });
assert(b === null, '已叫满（全部骰子都是 6）无更大叫点 → null');
for (const lb of [null, { count: 1, face: 2, pid: 1 }, { count: 5, face: 6, pid: 1 }, { count: total - 1, face: 6, pid: 1 }]) {
  const st = { ...two, lastBid: lb, curPlayer: 0 };
  const m = diceMinBid(st);
  assert(!m || diceLegalBid(st, m.count, m.face), '最小叫点始终合法 lb=' + JSON.stringify(lb));
}

console.log('reducer 接受自动叫点');
let st = { ...two, curPlayer: 0, lastBid: null };
const m1 = diceMinBid(st);
const n1 = diceReducer(st, { type: 'DICE_BID', pid: 0, count: m1.count, face: m1.face });
assert(n1 !== st && n1.lastBid && n1.lastBid.count === 1 && n1.lastBid.face === 2, '开局自动叫点被接受');
const prev = { ...n1, curPlayer: 0 };
const n2 = diceReducer(prev, { type: 'DICE_BID', pid: 0, count: 1, face: 2 });
assert(n2 === prev, '重复旧叫点被 reducer 拒绝（状态原样返回）');

console.log('大厅接线');
const lobby = fs.readFileSync(path.join(__dirname, '..', 'js', '40-lobby.js'), 'utf8');
assert(lobby.includes('playMode: mpPlayMode, turnLimit: mpTurnLimit'), '建房开局消息带时限');
assert(lobby.includes('TURN_LIMIT_OPTIONS.includes(data.turnLimit)'), '加入方对时限做白名单校验');
assert(lobby.includes("'行动时限：'"), '建房面板有时限选择器');
const game = fs.readFileSync(path.join(__dirname, '..', 'js', '50-game.js'), 'utf8');
const hostEff = game.slice(game.indexOf('联机人类回合超时托管'));
assert(hostEff.indexOf('if (!hostProxyMs(turnLimit, st.phase)) return undefined;') > -1 && hostEff.indexOf('if (!hostProxyMs(turnLimit, st.phase)) return undefined;') < hostEff.indexOf('let ms = 0, act = null;'), '房主代打：等待时间为零时不挂计时器（不限时不代打）');
const diceEff = game.slice(game.indexOf('骰局真人回合超时托管'));
assert(diceEff.indexOf('if (!ms) return undefined;') > -1 && diceEff.indexOf('if (!ms) return undefined;') < diceEff.indexOf('setTimeout('), '骰局代打：等待时间为零时不挂计时器');
assert(game.includes('const dur = turnSeconds('), '牌局本地倒计时按时限计算');

console.log('\n' + (fails ? '✗ ' + fails + ' 项失败 / ' + checks : '✓ 全部通过 ' + checks + ' 项'));
process.exit(fails ? 1 : 0);
