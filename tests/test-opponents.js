/**
 * test-opponents.js — v177 单机对手名单（不选=随机，固定+随机补齐）白盒
 * 用法：node test-opponents.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const store = {};
globalThis.localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
};
const FILES = ['00-constants.js', '10-utils.js', '25-roles.js', '20-engine.js', '36-lore.js'];
const code = FILES.map(m => fs.readFileSync(path.join(__dirname, '..', 'js', m), 'utf8')).join('\n;\n');
const api = new Function(code + '\nreturn { pickOpponents, loadFixedOpponents, AI_NAMES, reducer, INIT };')();
const { pickOpponents, loadFixedOpponents, AI_NAMES, reducer, INIT } = api;

let fails = 0, checks = 0;
function assert(c, m) { checks++; if (!c) { console.log('  ✗ ' + m); fails++; } else console.log('  ✓ ' + m); }
const reset = () => { for (const k of Object.keys(store)) delete store[k]; };
const uniq = a => new Set(a).size === a.length;

console.log('不选 = 随机');
for (const empty of [undefined, null, [], '垃圾']) {
  const r = pickOpponents(empty);
  assert(r.length === 3 && uniq(r) && r.every(i => i >= 0 && i < AI_NAMES.length), '无固定(' + JSON.stringify(empty) + ') → 3 名不重复');
}
let varied = false; const first = pickOpponents([]).join();
for (let i = 0; i < 30; i++) if (pickOpponents([]).join() !== first) varied = true;
assert(varied, '连续 30 局全随机：名单会变');

console.log('固定 + 随机补齐');
let ok = true;
for (let i = 0; i < 200; i++) {
  const f = pickOpponents([5]);
  if (!(f.length === 3 && f[0] === 5 && uniq(f))) ok = false;
}
assert(ok, '固定 1 名：排首位，另 2 名每局随机补齐且不重复');
ok = true; const seenFill = new Set();
for (let i = 0; i < 200; i++) {
  const f = pickOpponents([7, 2]);
  if (!(f.length === 3 && f[0] === 7 && f[1] === 2 && f[2] !== 7 && f[2] !== 2)) ok = false;
  seenFill.add(f[2]);
}
assert(ok && seenFill.size >= 6, '固定 2 名：保持顺序，第 3 名随机（200 局出现 ' + seenFill.size + ' 种）');
assert(pickOpponents([3, 4, 5]).join() === '3,4,5', '固定 3 名：原样');
assert(pickOpponents([9, -1, 2.5, 2, 2]).length === 3 && pickOpponents([9, -1, 2.5, 2, 2])[0] === 2, '越界/小数/重复被清洗');
assert(pickOpponents([1, 2, 3, 4]).join() === '1,2,3', '超过 3 名截断');
let i = 0; const seq = () => { i++; return (i % 7) / 7; };
assert(pickOpponents([], 3, seq).length === 3, '可注入随机源');

console.log('持久化');
reset();
assert(Array.isArray(loadFixedOpponents()) && loadFixedOpponents().length === 0, '从未固定 → []（=随机）');
store.ld_fixed_opponents = '[4,6]';
assert(loadFixedOpponents().join() === '4,6', '已固定读回');
store.ld_fixed_opponents = '{坏存档';
assert(loadFixedOpponents().length === 0, '坏存档 → 回落随机不崩');
delete store.ld_fixed_opponents; store.ld_fixed_opponents = '"字符串"';
assert(loadFixedOpponents().length === 0, '非数组 → 回落随机');

console.log('与引擎衔接');
const picks = pickOpponents([1]);
const st = reducer(INIT, { type: 'START', difficulty: 'normal', aiConfigs: picks.map(() => ({})), selectedAIs: picks });
assert(st.players.length === 4 && st.players.filter(p => !p.isHuman).length === 3, '补齐后的名单交给引擎 → 4 人局');
const bad = reducer(INIT, { type: 'START', difficulty: 'normal', aiConfigs: [], selectedAIs: [] });
assert(bad.players.length === 1 && bad.players[0].isHuman, '前提复现：空名单直接交给引擎 = 只有玩家 1 人（引擎不会随机，所以随机必须在菜单层做）');

console.log(fails ? '\n✗ ' + fails + ' 项失败 / 共 ' + checks + ' 项' : '\n全部通过：' + checks + ' 项断言');
process.exit(fails ? 1 : 0);
