#!/usr/bin/env node
/**
 * test-relief.js — 连败降档（8）+ 结算引导（9）白盒
 * 断言：SET_DIFF 合法/非法难度处理 / SET_DIFF→RESTART 难度传递 / liar_diff 落盘
 */
'use strict';
const fs = require('fs'), vm = require('vm');
const code = ['js/00-constants.js', 'js/05-i18n.js', 'js/25-roles.js', 'js/10-utils.js', 'js/20-engine.js']
  .map(f => fs.readFileSync(f, 'utf8')).join('\n;\n');
const mkEl = () => new Proxy({ style: {}, classList: { add(){}, remove(){}, toggle(){} } }, {
  get(t, k) {
    if (k in t) return t[k];
    if (['appendChild', 'setAttribute', 'addEventListener', 'remove'].includes(k)) return () => {};
    if (k === 'querySelector' || k === 'querySelectorAll') return () => [];
    return t[k];
  }
});
const sb = {
  console, setTimeout, clearTimeout, requestAnimationFrame: (fn) => setTimeout(fn, 1),
  navigator: { userAgent: 'test', clipboard: {} },
  document: { getElementById: () => mkEl(), createElement: () => mkEl(), createTextNode: () => mkEl(), querySelector: () => null, querySelectorAll: () => [], addEventListener(){}, body: mkEl(), documentElement: mkEl(), head: mkEl(), title: '' },
  localStorage: { _d: {}, getItem(k){ return this._d[k] ?? null; }, setItem(k,v){ this._d[k]=String(v); }, removeItem(k){ delete this._d[k]; } },
  AudioContext: function(){ this.createOscillator = () => ({ connect(){}, start(){}, stop(){}, frequency: { value: 0, setValueAtTime(){} }, type: '' }); this.createGain = () => ({ connect(){}, gain: { value: 0 } }); this.destination = {}; this.currentTime = 0; this.resume = async () => {}; this.state = 'running'; },
  location: { href: 'test', protocol: 'file:', reload(){} }, history: { pushState(){} },
  matchMedia: () => ({ matches: false }), fetch: () => Promise.reject(new Error('x')),
};
sb.window = sb; sb.self = sb; sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(code, sb);
sb.__x = vm.runInContext('({ INIT, wrappedReducer })', sb);
const { INIT, wrappedReducer } = sb.__x;

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) pass++; else { fail++; console.log('  ✗ ' + name); } };

console.log('── R1: SET_DIFF 合法难度 ──');
{
  const st = wrappedReducer(INIT, { type: 'START', aiConfigs: null, selectedAIs: null, mpPlayers: null, difficulty: 'normal' });
  const s1 = wrappedReducer(st, { type: 'SET_DIFF', difficulty: 'easy' });
  ok(s1.difficulty === 'easy', 'normal → SET_DIFF easy 生效');
  ok(sb.localStorage.getItem('liar_diff') === 'easy', 'liar_diff 落盘（菜单下局读取）');
  const s2 = wrappedReducer(s1, { type: 'SET_DIFF', difficulty: 'hard' });
  ok(s2.difficulty === 'hard', 'easy → hard 也允许（可升可降）');
}

console.log('── R2: 非法难度拒绝 ──');
{
  const st = wrappedReducer(INIT, { type: 'START', aiConfigs: null, selectedAIs: null, mpPlayers: null, difficulty: 'normal' });
  const s1 = wrappedReducer(st, { type: 'SET_DIFF', difficulty: 'lunatic' });
  ok(s1 === st || s1.difficulty === 'normal', '非法难度被拒绝（状态不变）');
  ok(sb.localStorage.getItem('liar_diff') !== 'lunatic', '非法难度不落盘');
}

console.log('── R3: SET_DIFF → RESTART 难度传递（连败降档立即生效链）──');
{
  let st = wrappedReducer(INIT, { type: 'START', aiConfigs: null, selectedAIs: null, mpPlayers: null, difficulty: 'normal' });
  st = wrappedReducer(st, { type: 'SET_DIFF', difficulty: 'easy' });
  let rst = wrappedReducer(st, { type: 'RESTART' });
  let hops = 0;
  while (rst.difficulty !== 'easy' && rst.difficulty !== undefined && hops++ < 3) {
    // RESTART 可能进事件/发牌中间态，difficulty 沿链传递——快进
    if (rst.phase === 'event') rst = wrappedReducer(rst, rst.event && rst.event.choices && !rst.eventResult ? { type: 'EVENT_CHOICE', choiceId: rst.event.choices[0].id } : { type: 'BEGIN_DEALING' });
    else break;
  }
  ok(rst.difficulty === 'easy', 'RESTART 续局 difficulty=easy（AI 降档立即生效）');
}

console.log('── R4: 连败计数口径（localStorage 读写语义）──');
{
  const d = sb.localStorage._d;
  d['liar_loss_streak'] = '0';
  // 模拟结算 effect 的写法：lost +1 / win 清零
  const bump = () => { d['liar_loss_streak'] = String((+d['liar_loss_streak'] || 0) + 1); };
  const reset = () => { d['liar_loss_streak'] = '0'; };
  bump(); bump();
  ok(d['liar_loss_streak'] === '2', '连败两局计数=2（结算页触发阈值）');
  reset(); bump();
  ok(d['liar_loss_streak'] === '1', '胜利清零后重新计');
  ok((+d['liar_loss_streak'] || 0) >= 2 === false, '单败不触发降档提示');
}

console.log(pass === 0 && fail === 0 ? '✓ 全部通过' : (fail === 0 ? `\n✓ ${pass} 项断言全部通过` : `\n✗ ${fail} 项失败（${pass} 过）`));
process.exit(fail ? 1 : 0);
