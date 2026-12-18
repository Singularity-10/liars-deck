/**
 * test-play-mode.js — v174 对局模式预设白盒
 * 用法：node test-play-mode.js
 * 断言：预设表结构 / 各键取值落点（与各模块读取键名一致）/ 台词密度与预设一致 /
 *       未知值回落标准 / 写入后各读取函数（真实实现）读到预设值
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
const FILES = ['00-constants.js', '10-utils.js', '20-engine.js', '36-lore.js', '50-game.js'];
const code = FILES.map(m => fs.readFileSync(path.join(__dirname, '..', 'js', m), 'utf8')).join('\n;\n');
// 50-game.js 仅取纯函数（不实例化 React）
const api = new Function('React', 'h', code + '\nreturn { PLAY_MODE_PRESETS, readPlayMode, playModePreset, chatterScale, aiSpeedFactor, AI_SPEEDS };')({ createElement(){} }, function () {});
const { PLAY_MODE_PRESETS, readPlayMode, playModePreset, chatterScale, aiSpeedFactor, AI_SPEEDS } = api;

let fails = 0, checks = 0;
function assert(c, m) { checks++; if (!c) { console.log('  ✗ ' + m); fails++; } else console.log('  ✓ ' + m); }
const reset = () => { for (const k of Object.keys(store)) delete store[k]; };
/** 复刻设置屏 applyPlayMode 的落盘动作（键名与 40-menu.js 逐字一致） */
function apply(m) {
  const p = playModePreset(m);
  store.ld_play_mode = m; store.ld_ai_speed = String(p.speed);
  store.ld_skip_penalty = p.skip ? '1' : '0'; store.ld_bg_tilt = p.tilt ? '1' : '0';
  return p;
}

console.log('预设表');
assert(['fast', 'standard', 'immersive'].every(k => PLAY_MODE_PRESETS[k]), '三档齐全');
for (const k of Object.keys(PLAY_MODE_PRESETS)) {
  const p = PLAY_MODE_PRESETS[k];
  assert(p.label && AI_SPEEDS.includes(p.speed) && [p.skip, p.tilt, p.music, p.sfx].every(v => typeof v === 'boolean') && typeof p.chatter === 'number', k + '：档名/节奏合法/四开关布尔/密度数值');
}
const F = PLAY_MODE_PRESETS.fast, S = PLAY_MODE_PRESETS.standard, I = PLAY_MODE_PRESETS.immersive;
assert(F.speed > S.speed && F.skip && !S.skip && !I.skip, '唯快速加速并跳过演出；标准/沉浸完整演出');
assert(!F.tilt && S.tilt && I.tilt, '唯快速背景静止');
assert(I.music && I.chatter === 1 && F.chatter < S.chatter && S.chatter < I.chatter, '沉浸=氛围音开+台词最密，快速最稀');

console.log('读取回落');
reset();
assert(readPlayMode() === 'standard', '未设置 → 标准');
store.ld_play_mode = 'immersive';
assert(readPlayMode() === 'immersive', '已设置 → 沉浸');
store.ld_play_mode = '乱码';
assert(readPlayMode() === 'standard' && playModePreset('乱码') === PLAY_MODE_PRESETS.standard, '未知值 → 回落标准（不崩不空）');

console.log('落盘后各模块真实读取');
for (const m of ['fast', 'standard', 'immersive']) {
  reset(); const p = apply(m);
  assert(readPlayMode() === m, m + '：模式键读回');
  assert(aiSpeedFactor() === p.speed, m + '：对局 aiSpeedFactor 读到 ' + aiSpeedFactor() + 'x');
  assert(chatterScale() === p.chatter, m + '：台词密度 ' + chatterScale());
  assert((store.ld_skip_penalty === '1') === p.skip && (store.ld_bg_tilt === '0') === !p.tilt, m + '：跳过演出/背景倾斜键与预设一致（读取方：=== \'1\' / !== \'0\'）');
}
reset();
assert(aiSpeedFactor() === 1 && chatterScale() === 0.6, '清空后均为默认：1x / 0.6');

console.log(fails ? '\n✗ ' + fails + ' 项失败 / 共 ' + checks + ' 项' : '\n全部通过：' + checks + ' 项断言');
process.exit(fails ? 1 : 0);
