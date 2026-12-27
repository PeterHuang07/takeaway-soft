'use strict';
/**
 * 校园顺路代取 · agent 云函数（队友 B 的流程位，A 在云端部署）
 *
 * ── 接线状态（如实，不得写入“已接通”）──────────────────────────
 * 官方服务端调用协议、竞赛账号发布权限、评委访问条件均【待组委会确认】。
 * 在确认前，默认模式 = “独立示范 + 模拟响应”：本地规则生成草稿，
 * 返回带 simulated:true 与说明；演示与材料一律如此描述。
 *
 * ── 契约（与前端 services/draft.js 对齐）──────────────────────
 * 入参：{ action:'resolveDraft', text:string, draft:{pickupPoint,dropoffPoint,deadlineAt} }
 * 出参：{ ok:true, data:{ draft, missing, question [, simulated, note] } }
 *   - draft 只含三字段，缺项为 null；地点必须映射团队约定 value（rules.js places）
 *   - missing 顺序固定 pickupPoint、dropoffPoint、deadlineAt；齐全时 question=null
 *   - 时间格式 YYYY-MM-DDTHH:mm:ss+08:00（北京时间固定 UTC+8，未来 168 小时内）
 * 失败：{ ok:false, code, message }；超时 code='TIMEOUT'，前端保留手填表单
 *
 * ── 安全约定──────────────────────────────────────────────────
 *   - 云端凭据只走环境变量：AGENT_MODE / AGENT_API_URL / AGENT_API_TOKEN /
 *     AGENT_TIMEOUT_MS；不写进代码、不下发前端、不写入日志（只记配置状态）。
 *   - any 来源（含 live 模型输出）的草稿都在云端再次校验（applyModelDraft）。
 *   - 本函数绝不调用 orders.create，也绝不发布、修改或查询订单。
 *   - AGENT_MODE!='live' 或未配 AGENT_API_URL 时自动回退模拟，绝不虚构地址。
 */

const https = require('https');
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const rules = require('./rules'); // 与专家工具 skills/resolve-draft/resources/rules.js 同源，改动须同步

const DEFAULT_TIMEOUT_MS = 8000; // 须小于前端 DRAFT_TIMEOUT_MS(12s)

function timeoutMs() {
  const n = Number(process.env.AGENT_TIMEOUT_MS);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_TIMEOUT_MS;
}

/** 当前接线模式：仅当 AGENT_MODE=live 且已配置 AGENT_API_URL 才真正外呼 */
function modeOf() {
  return (process.env.AGENT_MODE === 'live' && process.env.AGENT_API_URL)
    ? 'live' : 'mock';
}

exports.main = async function (event) {
  const action = event && event.action;
  if (action === 'resolveDraft') return resolveDraftAction(event);
  if (action === 'ping') {
    return { ok: true, data: { time: new Date().toISOString(), mode: modeOf(), simulated: modeOf() !== 'live' } };
  }
  return { ok: false, code: 'INVALID_INPUT', message: '未知 action；当前仅支持 resolveDraft / ping' };
};

async function resolveDraftAction(event) {
  const text = typeof event.text === 'string' ? event.text.trim() : '';
  if (!text) return { ok: false, code: 'INVALID_INPUT', message: '请先输入一句话描述' };

  const now = Date.now(); // 云端可信时钟（固定 UTC+8 由规则层处理）
  const base = (event && typeof event.draft === 'object' && event.draft) || null;
  const mode = modeOf();
  let out;
  let simulated = false;
  let note = '';

  if (mode === 'live') {
    // 占位调用：协议确认后由 A 按官方文档调整字段；地址与凭据全部来自环境变量
    const upstream = await callUpstream(text, base, new Date(now + 8 * 3600000).toISOString());
    if (upstream.timedOut) {
      return { ok: false, code: 'TIMEOUT', message: '请求超时，请稍后重试（表单内容已保留，不会自动发单）' };
    }
    if (!upstream.ok || !upstream.data || !upstream.data.draft) {
      return { ok: false, code: upstream.code || 'BAD_RESPONSE', message: upstream.message || '返回数据异常，请稍后重试' };
    }
    // 模型输出在云端再次校验：别名归一、多余字段清除、时间窗口重验
    out = rules.applyModelDraft(upstream.data.draft, now, text);
  } else {
    // 独立示范 + 模拟响应：本地规则解析（内部同样经过二次校验）
    simulated = true;
    note = '独立示范+模拟响应：官方服务端调用协议未确认（AGENT_MODE 未设 live 或未配 AGENT_API_URL）';
    out = rules.applyModelDraft(rules.resolveDraft(text, base, { now: now }).draft, now, text);
  }

  return {
    ok: true,
    data: {
      draft: out.draft,
      missing: out.missing,
      question: out.question,
      simulated: simulated,
      note: note
    }
  };
}

/** 对上游的真实 HTTP 调用占位。无 AGENT_API_URL 时不会走到这里。 */
function callUpstream(text, draft, nowIso) {
  return new Promise(function (resolve) {
    let url;
    try {
      url = new URL(process.env.AGENT_API_URL);
    } catch (e) {
      resolve({ ok: false, code: 'BAD_CONFIG', message: 'AGENT_API_URL 无效（仅记录状态，不输出值）' });
      return;
    }
    const payload = JSON.stringify({ action: 'resolveDraft', text: text, draft: draft, now: nowIso });
    const req = https.request({
      hostname: url.hostname,
      port: url.port || 443,
      path: (url.pathname || '/') + (url.search || ''),
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        // 凭据只从环境变量注入，绝不写进代码或日志
        'Authorization': 'Bearer ' + (process.env.AGENT_API_TOKEN || '')
      },
      timeout: timeoutMs()
    }, function (res) {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', function (chunk) { body += chunk; });
      res.on('end', function () {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          resolve({ ok: false, code: 'BAD_RESPONSE', message: '上游状态码 ' + res.statusCode });
          return;
        }
        try {
          resolve(JSON.parse(body));
        } catch (err) {
          resolve({ ok: false, code: 'BAD_RESPONSE', message: '上游返回非 JSON' });
        }
      });
    });
    req.on('timeout', function () {
      req.destroy();
      resolve({ timedOut: true });
    });
    req.on('error', function () {
      resolve({ ok: false, code: 'NETWORK', message: '网络异常，请稍后重试' });
    });
    req.write(payload);
    req.end();
  });
}
