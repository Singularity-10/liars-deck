/**
 * test-lore.js — v172/v173 角色档案白盒
 * 用法：node test-lore.js
 * 断言：档案完整 / 逐段解锁阈值 / 台词零解锁不泄露 / 本局去重 /
 *       台词密度系数 / 记账口径（真实引擎 START 后的玩家结构——v172 教训：isAI 恒 undefined）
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
// 记账不依赖真实时间
globalThis.Date = Date;

const FILES = ['00-constants.js', '10-utils.js', '25-roles.js', '20-engine.js', '36-lore.js'];
const code = FILES.map(m => fs.readFileSync(path.join(__dirname, '..', 'js', m), 'utf8')).join('\n;\n');
const api = new Function(code + '\nreturn { CHAR_LORE, CHAR_LINES, LORE_THRESHOLDS, pickLine, recordLoreGame, unlockedParts, loreNextGap, chatterScale, aiNamesInState, reducer, AI_NAMES, __INIT: INIT };')();
const { CHAR_LORE, CHAR_LINES, LORE_THRESHOLDS, pickLine, recordLoreGame, unlockedParts, loreNextGap, chatterScale, aiNamesInState, reducer, AI_NAMES } = api;

let fails = 0, checks = 0;
function assert(c, m) { checks++; if (!c) { console.log('  ✗ ' + m); fails++; } else console.log('  ✓ ' + m); }
const reset = () => { for (const k of Object.keys(store)) delete store[k]; };

console.log('档案完整性');
assert(Object.keys(CHAR_LORE).length === 8, '8 名角色档案');
assert(Object.keys(CHAR_LORE).every(n => AI_NAMES.includes(n)), '档案角色均在 AI 名单内');
assert(Object.values(CHAR_LORE).every(c => c.title && c.quote && c.parts.length === 4 && c.tags.length === 3), '每人：称号 + 引言 + 4 段生平 + 3 标签');
assert(LORE_THRESHOLDS.join() === '1,2,5,10', '阈值 1/2/5/10 场');
assert(Object.keys(CHAR_LINES).length === 8 && Object.keys(CHAR_LINES).every(n => CHAR_LORE[n]), '台词覆盖全部 8 人且名字对得上');
let linesOk = true, maxLen = 0;
for (const n of Object.keys(CHAR_LINES)) for (const k of ['greet', 'pressed', 'win', 'lose']) {
  const arr = CHAR_LINES[n][k];
  if (!CHAR_LINES[n].voice || !arr || !arr.length) linesOk = false;
  for (const l of arr || []) { maxLen = Math.max(maxLen, l.text.length); if (!(l.need >= 0 && l.need <= 4)) linesOk = false; }
}
assert(linesOk, '每人：说话风格 + 寒暄/被质疑/胜/负四类台词，need ∈ [0,4]');
assert(maxLen <= 34, '台词最长 ' + maxLen + ' 字（气泡 2 行内）');
assert(Object.values(CHAR_LINES).some(L => L.greet.some(l => l.need > 0) && L.pressed.some(l => l.need > 0)), '寒暄与被质疑均含身世台词');

console.log('逐段解锁');
reset();
assert(unlockedParts('夜鸦') === 0 && loreNextGap('夜鸦') === 1, '初始 0 段，差 1 场');
let c = recordLoreGame(['夜鸦', '幸运露西']);
assert(c.length === 2 && c[0].part === 1, '首局同桌两人 → 各解锁第 1 段');
assert(unlockedParts('夜鸦') === 1 && loreNextGap('夜鸦') === 1, '第 1 段后差 1 场');
recordLoreGame(['夜鸦']); recordLoreGame(['夜鸦']); recordLoreGame(['夜鸦']);
assert(unlockedParts('夜鸦') === 2 && loreNextGap('夜鸦') === 1, '4 场 → 2 段，差 1 场');
c = recordLoreGame(['夜鸦', '幸运露西', '幸运露西']); // 名单重名不现实（玩家名唯一），此处借重名推露西场次并验证逐项累计
assert(c.length === 2 && c.some(x => x.name === '夜鸦' && x.part === 3) && c.some(x => x.name === '幸运露西' && x.part === 2), '一次终局两条提示：夜鸦 5 场第 3 段 + 露西 3 场第 2 段');
assert(loreNextGap('夜鸦') === 5, '第 3 段后差 5 场');
// 用 loreNextGap 驱动推进到阈值边界，不靠手数
while (loreNextGap('夜鸦') > 1) c = recordLoreGame(['夜鸦']);
assert(c.length === 0 && unlockedParts('夜鸦') === 3, '阈值前 1 场：无新解锁');
c = recordLoreGame(['夜鸦']);
assert(c.length === 1 && c[0].part === 4 && unlockedParts('夜鸦') === 4 && loreNextGap('夜鸦') === 0, '到 10 场 → 恰解锁第 4 段，全解锁');
c = recordLoreGame(['夜鸦']);
assert(c.length === 0 && unlockedParts('夜鸦') === 4, '全解锁后继续对局：计数仍涨但不再提示');
c = recordLoreGame(['不存在的角色', '你']);
assert(c.length === 0, '非档案角色不入账');

console.log('台词不剧透');
reset();
let leak = 0, picked = 0;
for (let i = 0; i < 400; i++) for (const n of AI_NAMES) for (const k of ['greet', 'pressed', 'win', 'lose']) {
  const t = pickLine(n, k, null);
  if (t) { picked++; if (CHAR_LINES[n][k].find(l => l.text === t).need > 0) leak++; }
}
assert(picked > 1000 && leak === 0, '零解锁 ' + picked + ' 次抽样无一条 need>0 台词');
recordLoreGame(['夜鸦']);
const seen = new Set();
for (let i = 0; i < 200; i++) { const t = pickLine('夜鸦', 'greet', null); if (t) seen.add(t); }
assert(seen.size === 2 && [...seen].some(t => CHAR_LINES['夜鸦'].greet.find(l => l.text === t).need === 1), '解锁 1 段 → 寒暄恰为 need≤1 的 2 条');
const used = new Set(); const got = [];
for (let i = 0; i < 10; i++) { const t = pickLine('夜鸦', 'greet', used); if (t) got.push(t); }
assert(got.length === 2 && got[0] !== got[1], '本局去重：同句不重复，用尽即静默');
store.ld_play_mode = 'fast'; const f = chatterScale();
store.ld_play_mode = 'immersive'; const im = chatterScale();
delete store.ld_play_mode; const d = chatterScale();
assert(f === 0.25 && im === 1 && d === 0.6, '密度系数 快速 ' + f + ' / 沉浸 ' + im + ' / 默认 ' + d);

console.log('记账口径（真实引擎玩家结构）');
reset();
const st = reducer(api.__INIT, { type: 'START', difficulty: 'normal', aiConfigs: [], selectedAIs: [0, 3, 6] }); // 选 3 名酒客（空选=单人局立即终局）
const names = aiNamesInState(st);
assert(names.length === 3 && names.every(n => CHAR_LORE[n]), '默认建局 → 3 名 AI 且全部有档案：' + names.join('、'));
assert(st.players.every(p => p.isAI === undefined), '前提复现：引擎玩家对象确无 isAI 字段（v172 漏洞成因）');
assert(!st.players.some(p => p.isHuman && names.includes(p.name)), '人类玩家不进记账名单');
const before = JSON.parse(JSON.stringify(store.ld_lore || null));
c = recordLoreGame(aiNamesInState(st));
assert(c.length === 3 && c.every(x => x.part === 1), '真实对局结束 → 同桌 3 人各解锁第 1 段');
assert(names.every(n => unlockedParts(n) === 1), '终局后三人均为 1 段');
assert(aiNamesInState(null).length === 0 && aiNamesInState({}).length === 0, '空状态安全');

console.log(fails ? '\n✗ ' + fails + ' 项失败 / 共 ' + checks + ' 项' : '\n全部通过：' + checks + ' 项断言');
process.exit(fails ? 1 : 0);
