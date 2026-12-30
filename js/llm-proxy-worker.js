/**
 * llm-proxy-worker.js — Cloudflare Worker：智谱 API CORS 代理（部署到 TA 的 workers.dev）
 *
 * 背景：智谱 API 的 OPTIONS 预检不返回 CORS 头（2026-12-30 实测），浏览器直连必失败。
 * 本代理只转发 /api/paas/v4/* 路径（防被滥用作开放代理），透传 Authorization，不存储任何数据。
 *
 * 部署：dash.cloudflare.com → Workers 和 Pages → 创建 Worker → 编辑代码 → 全量粘贴 → 部署
 * 费用：免费计划 10 万请求/天，超出即停不扣费，无需绑卡
 */
export default {
  async fetch(request) {
    const CORS = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'authorization, content-type, user-agent',
      'Access-Control-Max-Age': '86400',
    };

    // 预检：浏览器先发 OPTIONS，必须带全 CORS 头（智谱缺的就是这个）
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS });
    }
    if (request.method !== 'POST') {
      return new Response('POST only', { status: 405, headers: CORS });
    }

    const url = new URL(request.url);
    // 只允许智谱 API 路径——拒绝转发到任意目标（防开放代理被滥用）
    if (!url.pathname.startsWith('/api/paas/v4/')) {
      return new Response(JSON.stringify({ error: { code: '403', message: 'path not allowed' } }), {
        status: 403, headers: { ...CORS, 'Content-Type': 'application/json' },
      });
    }

    const target = 'https://open.bigmodel.cn' + url.pathname + url.search;
    const upstream = await fetch(target, {
      method: 'POST',
      headers: {
        'Content-Type': request.headers.get('Content-Type') || 'application/json',
        'Authorization': request.headers.get('Authorization') || '',
        'User-Agent': 'liars-deck-proxy/1.0',
      },
      body: await request.text(),
    });

    // 原样回传状态码与响应体（401/429 等错误码由前端 friendlyError 人话化）
    const headers = { ...CORS, 'Content-Type': upstream.headers.get('Content-Type') || 'application/json' };
    return new Response(upstream.body, { status: upstream.status, headers });
  },
};
