/**
 * test-mp-migration.js — v180 房主转移白盒（纯函数层）
 * 用法：node tests/test-mp-migration.js
 * 断言：离席动作序列的事件两态推进 / 重连目标函数 / 大厅回退与开局协议接线
 */
'use strict';
const fs = require('fs');
const path = require('path');
let fails = 0, checks = 0;
function assert(c, m) { checks++; if (!c) { console.log('  ✗ ' + m); fails++; } else console.log('  ✓ ' + m); }

const store = {};
globalThis.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
const read = m => fs.readFileSync(path.join(__dirname, '..', 'js', m), 'utf8');
const code = ['00-constants.js', '10-utils.js', '20-engine.js', '50-game.js'].map(read).join('\n;\n');
const api = new Function(code + '\nreturn { playerLeftActions, INIT };')();
const { playerLeftActions } = api;

const mk = (over) => ({
  phase: 'player_turn', curPlayer: 0, players: [
    { id: 0, name: '甲', alive: true, isHuman: true, hand: [{ id: 'c1' }] },
    { id: 1, name: '乙', alive: true, isHuman: true, hand: [] },
  ], ...over
});

console.log('离席动作序列（含 v180 event 补丁）');
const a1 = playerLeftActions(mk(), 0);
assert(a1[0].type === 'PLAY' && a1[a1.length - 1].type === 'PLAYER_LEFT', '出牌阻塞：先代打再清人');
const a2 = playerLeftActions(mk({ phase: 'event', curPlayer: 0, eventChoice: { chooserId: 0, choices: [{ id: 'e1' }, { id: 'e2' }] } }), 0);
assert(a2[0].type === 'EVENT_CHOICE' && a2[0].choiceId === 'e1', '抉择事件阻塞：选第一项再清人');
const a3 = playerLeftActions(mk({ phase: 'event', curPlayer: 0, eventChoice: null }), 0);
assert(a3[0].type === 'BEGIN_DEALING' && a3[a3.length - 1].type === 'PLAYER_LEFT', '无抉择事件阻塞：派 BEGIN_DEALING 推进（v180 修复点）');
const a4 = playerLeftActions(mk({ phase: 'event', curPlayer: 0, eventChoice: { chooserId: 1, choices: [{ id: 'x' }] } }), 0);
assert(a4.length === 1 && a4[0].type === 'PLAYER_LEFT', '事件抉择者非本人：直接清人不误推');
assert(playerLeftActions(mk({ players: [Object.assign(mk().players[0], { alive: false })] }), 0).length === 0, '已死玩家无需离席动作');
assert(playerLeftActions(null, 0).length === 0, '空状态安全返回空序列');

console.log('重连目标与接线');
const g = read('50-game.js');
assert(g.includes("attemptTakeOver(n + 1)") && g.includes("setTimeout(() => { if (!settled && !peer.open) retry(); }, 10000)"), '接管信令 10 秒超时自动重试（最多 3 次）');
assert(g.includes("p.id !== snap.hostPid"), '继任判定排除掉线的原房主');
assert(g.includes("isLocal: pl.id === myPid2") && g.includes("localPlayerIdRef.current = myPid2;"), '接管后座位以快照为准并修正本地记录');
assert(g.includes("wasHostRef.current) return; // 接管成功后自己是房主"), '接管成功后静默检测不再触发');
assert(g.includes("ld-' + rid + '-h2'"), '接任房主使用房号+h2 地址');
assert(g.includes("subType: 'HOST_TAKEN'"), '接任后广播 HOST_TAKEN');
const lob = read('40-lobby.js');
assert(lob.includes("joinRoomInner(c, true, 'h2')"), '大厅加入失败自动回退接任房主地址');
assert(lob.includes("ld-${c}-${suffix || 'h'}"), '加入连接目标支持后缀切换');
assert(g.includes("type: 'welcome', playerId: targetP.id") && g.includes("type: 'game_start'"), '回座补发 welcome+game_start 协议');
assert(g.includes("leftDeadlinesRef.current[p.id] = Date.now() + 90000"), '掉线者离席走 tick 截止时间检查');
assert(read('00-constants.js').includes('const ICE_CONFIG'), 'ICE_CONFIG 为全局常量（重连/接管共用）');

console.log('\n' + (fails ? '✗ ' + fails + ' 项失败 / ' + checks : '✓ 全部通过 ' + checks + ' 项'));
process.exit(fails ? 1 : 0);
