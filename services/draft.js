/**
 * 一句话填写适配层（对接窗口 · 队友 B）
 * 契约：resolveDraft({ text, draft }) → data:{ draft, missing, question }
 *   draft 只含 pickupPoint / dropoffPoint / deadlineAt，缺项为 null
 *   missing 为待补字段数组；question 为一句追问或 null
 * MOCK_DRAFT=true  → 本地规则模拟（明确标注“模拟”，不接任何大模型）
 * MOCK_DRAFT=false → 云函数 agent（action='resolveDraft'），由 A 在云端接入
 *                  B 验证过的 TeleAgent 官方接口，凭据只留在云端。
 * 安全约定：无论哪条路径，返回的 draft 都重新核验地点选项与时间格式，
 *           清除多余字段；本层永远不会创建订单。
 */
const CONFIG = require('../config/index');
const mockDraft = require('./mock/draft');

const {applyModelDraft} = require('./rules');
function sanitizeDraft(raw) {
  return applyModelDraft(raw).draft;
}
function normalizeResult(r,text) {
  if (!r || !r.ok || !r.data || !r.data.draft) {
    return {ok:false,code:(r && r.code)||'BAD_RESPONSE',message:(r && r.message)||CONFIG.ERROR_TEXT.BAD_RESPONSE};
  }
  const data=applyModelDraft(r.data.draft,Date.now(),text);
  if (CONFIG.MOCK_DRAFT && data.missing.length && r.data.question) data.question=r.data.question;
  return {ok:true,data};
}

function callCloud(text, draft) {
  return new Promise(function (resolve) {
    if (!wx.cloud) {
      resolve({ ok: false, code: 'NOT_IMPLEMENTED', message: '当前基础库不支持云开发' });
      return;
    }
    let done = false;
    const timer = setTimeout(function () {
      if (done) return;
      done = true;
      resolve({ ok: false, code: 'TIMEOUT', message: CONFIG.ERROR_TEXT.TIMEOUT });
    }, CONFIG.DRAFT_TIMEOUT_MS);

    wx.cloud
      .callFunction({
        name: CONFIG.AGENT_FUNCTION,
        data: { action: 'resolveDraft', text: text, draft: draft }
      })
      .then(function (res) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(res && res.result);
      })
      .catch(function (err) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve({ ok: false, code: 'NETWORK', message: (err && err.errMsg) || CONFIG.ERROR_TEXT.NETWORK });
      });
  });
}

/**
 * @param {{text:string, draft:Object}} input 当前表单已有值会一并传入做合并
 * @returns Promise<{ok, data:{draft,missing,question}}>
 */
function resolveDraft(input) {
  const text = (input && input.text ? String(input.text) : '').trim();
  const draft = sanitizeDraft(input && input.draft);
  if (!text) {
    return Promise.resolve({ ok: false, code: 'INVALID_INPUT', message: '请先输入一句话描述' });
  }
  const p = CONFIG.MOCK_DRAFT ? mockDraft.resolve(text, draft) : callCloud(text, draft);
  return p.then(r=>normalizeResult(r,text));
}

module.exports = { resolveDraft: resolveDraft, sanitizeDraft: sanitizeDraft };