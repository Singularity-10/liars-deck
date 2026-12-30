/**
 * test-llm-guide.js — 云端 AI 接入向导白盒（2026-12-28）
 * 用法：node test-llm-guide.js
 * 断言：friendlyError 错误码人话化映射 / 配置读写幂等
 */
'use strict';
const fs = require('fs');
const path = require('path');

let SEED = 20261228;
Math.random = function () { SEED = (SEED * 1103515245 + 12345) % 2147483648; return SEED / 2147483648; };
const store = {};
globalThis.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };

const code = fs.readFileSync(path.join('js', '28-llm.js'), 'utf8');
const LlmAI = new Function(code + '\nreturn LlmAI;')();

let fails = 0, checks = 0;
function assert(c, m) { checks++; if (!c) { console.log('  ✗ ' + m); fails++; } else console.log('  ✓ ' + m); }

console.log('── G1: friendlyError 错误码人话化 ──');
{
  assert(/Key 无效/.test(LlmAI.friendlyError(new Error('HTTP 401'))), '401 → Key 无效提示');
  assert(/Key 无效/.test(LlmAI.friendlyError(new Error('HTTP 403'))), '403 → Key 无效提示');
  assert(/额度/.test(LlmAI.friendlyError(new Error('HTTP 429'))), '429 → 额度用完提示');
  assert(/超时/.test(LlmAI.friendlyError(new Error('Request timeout after 10000ms'))), 'timeout → 超时提示');
  assert(/网络不通/.test(LlmAI.friendlyError(new Error('Failed to fetch'))), '网络错误 → 网络不通提示');
  assert(/还没有填 Key/.test(LlmAI.friendlyError(new Error('no key'))), 'no key → 未填 Key 提示');
  const unknown = LlmAI.friendlyError(new Error('HTTP 500'));
  assert(/连接失败/.test(unknown) && /500/.test(unknown), '未知错误 → 保留原始信息');
}

console.log('── G2: 配置读写幂等（粘贴即通路径依赖）──');
{
  LlmAI.setConfig({ key: ' testkey1234567890123456.testsig ', model: ' glm-4-flash ' });
  const c = LlmAI.getConfig();
  assert(c.key === 'testkey1234567890123456.testsig', 'Key 存取 trim 幂等');
  assert(c.model === 'glm-4-flash', '模型存取 trim 幂等');
  store['liar_llm_on'] = '1';
  assert(LlmAI.enabled() === true, '有 Key + 开关开 → enabled=true');
  store['liar_llm_on'] = '0';
  assert(LlmAI.enabled() === false, '开关关 → enabled=false（即使有 Key）');
  LlmAI.setConfig({ key: '' });
  assert(LlmAI.getConfig().key === '', '清空 Key 生效');
}

console.log('── G3: 端点解析（CORS 代理优先）──');
{
  delete store['liar_llm_proxy'];
  assert(/open\.bigmodel\.cn/.test(LlmAI.endpointFor()), '无代理配置 → 智谱直连');
  store['liar_llm_proxy'] = 'https://test.workers.dev/';
  assert(LlmAI.endpointFor() === 'https://test.workers.dev/api/paas/v4/chat/completions', '代理 base → 拼接 API 路径（尾斜杠归一）');
  store['liar_llm_proxy'] = 'https://x.workers.dev';
  assert(/x\.workers\.dev\/api\/paas\/v4/.test(LlmAI.endpointFor()), '无尾斜杠代理也正确拼接');
}

console.log(fails === 0 ? `\n✓ ${checks} 项断言全部通过` : `\n✗ ${fails}/${checks} 项失败`);
process.exit(fails ? 1 : 0);
