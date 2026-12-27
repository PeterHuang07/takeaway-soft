'use strict';
/**
 * 校园顺路代取 · 草稿规则（核心实现）
 *
 * 规则参考：团队项目/services/rules.js（resolveDraft / applyModelDraft）。
 * 本文件供两处共用并保持一致：
 *   1) TeleAgent 专家“校园顺路代取助手”的代码工具（resources/run.js 调用）
 *   2) cloudfunctions/agent 云函数部署副本（超时/模拟由 index.js 处理，规则不改）
 * 修改任一处后必须同步另一处。
 *
 * 行为约定（与《交接与验收.md》一致）：
 *   - 只输出三个字段的草稿：pickupPoint / dropoffPoint / deadlineAt；多余字段一律清除。
 *   - 地点只能取地点表 value；“送到/放到/送至/箭头”之后的地点是交付点；其余是取餐点。
 *   - 宿舍未指明楼栋 → 清空交付点并追问，不猜楼栋。
 *   - 校外（商场/万达/写字楼/地铁等）→ 拒绝回填，说明校内范围。
 *   - 时间按北京时间固定 UTC+8 解释；“今晚八点”= 20:00；过去时间不自动顺延到明天，改为追问。
 *   - 时间必须在北京时间当前时刻之后且不超过 168 小时。
 */

const places = require('./places');

const FIELDS = ['pickupPoint', 'dropoffPoint', 'deadlineAt'];
const TZ_MS = 8 * 60 * 60 * 1000;        // 北京时间固定 UTC+8
const WEEK_MS = 7 * 24 * 60 * 60 * 1000; // 未来 168 小时窗口
const OUTSIDE = /校外|商场|万达|写字楼|地铁/; // 校外交付一律拒绝回填
const CN_NUM = '零一二三四五六七八九';

function pad2(n) { return String(n).padStart(2, '0'); }

/** 归一化：去空白；“点/栋”前的中文数字转阿拉伯数字（含“十X点”）。 */
function normalize(text) {
  return String(text === null || text === undefined ? '' : text)
    .replace(/\s+/g, '')
    .replace(/十([一二三四五六七八九]?)(?=点)/g, function (_, n) {
      return String(10 + CN_NUM.indexOf(n || '零'));
    })
    .replace(/[一二三四五六七八九](?=点|栋)/g, function (n) {
      return String(CN_NUM.indexOf(n));
    });
}

/** 把任意候选归到地点表 value；不命中返回 null（绝不编造地点）。 */
function toPoint(list, raw) {
  if (typeof raw !== 'string') return null;
  const v = normalize(raw);
  const hit = list.find(function (p) {
    return p.value === v || p.label === v
      || (p.aliases || []).indexOf(v) >= 0 || p.label === v + '楼下';
  });
  return hit ? hit.value : null;
}

/** 时间语义校验：格式 + 自洽 + 未来窗口。返回 {accept, ts}，ts 用于区分“已过去”。 */
function checkDeadline(value, now) {
  const bad = { accept: false, ts: NaN };
  if (typeof value !== 'string') return bad;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+08:00$/.test(value)) return bad;
  const ts = Date.parse(value);
  if (!Number.isFinite(ts)) return bad;
  if (new Date(ts + TZ_MS).toISOString().slice(0, 19) !== value.slice(0, 19)) return bad;
  const inWindow = ts > now && ts <= now + WEEK_MS;
  return { accept: inWindow, ts: ts };
}

/**
 * 二次校验 / 模型输出清洗：任何来源（用户旧草稿、模型输出、外部接口）的三字段之外
 * 一律丢弃；地点必须映射到地点表 value；时间必须落在未来 168 小时窗口。
 * 返回 {draft, missing, question}；缺项顺序固定 pickupPoint、dropoffPoint、deadlineAt。
 */
function applyModelDraft(raw, now, text) {
  if (now === undefined || now === null) now = Date.now();
  const src = (raw && typeof raw === 'object') ? raw : {};
  const outside = OUTSIDE.test(String(text || ''))
    || OUTSIDE.test(String(src.dropoffPoint === null || src.dropoffPoint === undefined ? '' : src.dropoffPoint));
  const time = checkDeadline(src.deadlineAt, now);
  const draft = {
    pickupPoint: toPoint(places.PICKUP_POINTS, src.pickupPoint),
    dropoffPoint: outside ? null : toPoint(places.DROPOFF_POINTS, src.dropoffPoint),
    deadlineAt: time.accept ? src.deadlineAt : null
  };
  const missing = FIELDS.filter(function (k) { return !draft[k]; });
  const parts = [];
  if (!draft.pickupPoint) parts.push('请补充取餐点（东门、南门、西门、北门或菜鸟驿站）');
  if (!draft.dropoffPoint) parts.push(outside
    ? '交付点超出校内范围，请改选1至8栋楼下'
    : '请补充交付楼栋（1至8栋楼下）');
  if (!draft.deadlineAt) parts.push(Number.isFinite(time.ts) && time.ts <= now
    ? '时间已过去，不会自动顺延到明天：需要改为更晚时间吗'
    : '请补充最晚送达时间（北京时间，未来7天内）');
  return { draft: draft, missing: missing, question: parts.length ? parts.join('，') + '？' : null };
}

/**
 * 规则解析：一句话 → 三字段草稿。
 * 合并语义：新明确值覆盖旧值；未提及项保留；明确无效的改动清空对应旧值。
 * now 应传可信北京时间对应的时间戳（测试用固定时钟；生产用 Date.now()）。
 */
function resolveDraft(text, base, options) {
  options = options || {};
  const now = options.now ? +options.now : Date.now();
  // 上一轮草稿先过二次校验：清除多余字段（ownerId、手机号、发布命令等不保留）
  const d = applyModelDraft(base || null, now, '').draft;
  const s = normalize(text);

  // “送到 / 放到 / 送至 / 箭头”之前的最近地点是取餐点来源，之后是交付点来源
  const seg = s.split(/送到|放到|送至|→|->/);
  const from = seg[0];
  const to = seg.length > 1 ? seg[seg.length - 1] : undefined;

  // 取餐点：命中一个地点别名 → 覆盖；多个或“取餐/取件”却无法定位 → 清空并追问
  const pickupHits = places.PICKUP_POINTS.filter(function (p) {
    return (p.aliases || []).some(function (a) {
      return from.indexOf(a) >= 0 || from.indexOf(p.label) >= 0;
    });
  });
  if (pickupHits.length === 1) d.pickupPoint = pickupHits[0].value;
  else if (pickupHits.length > 1 || /取餐|取件/.test(from)) d.pickupPoint = null;

  // 交付点：目标侧的“N栋”；无楼栋（含“宿舍/寝室”）→ 清空旧值
  const target = to === undefined ? from : to;
  const dorm = /(\d+)栋/.exec(target);
  if (dorm) d.dropoffPoint = 'dorm_' + dorm[1];
  else if (to !== undefined || /宿舍|寝室/.test(s)) d.dropoffPoint = null;

  // 最晚时间：口语时钟 + 相对天数；“N天后”/ 明天 / 后天；日期按北京时间计算
  const clock = /(\d{1,2})[:：点](\d{1,2}|半)?/.exec(s);
  if (clock) {
    let hour = Number(clock[1]);
    if (/晚上|今晚|夜里|下午|傍晚/.test(s) && hour < 12) hour += 12;
    const minute = clock[2] === '半' ? 30 : Number(clock[2] || 0) % 60;
    const rel = /(\d+)天后/.exec(s);
    let offset = rel ? Number(rel[1]) : (/后天/.test(s) ? 2 : (/明天|明晚|明早/.test(s) ? 1 : 0));
    offset = Math.min(offset, 16);
    const date = new Date(now + TZ_MS + offset * 86400000).toISOString().slice(0, 10);
    d.deadlineAt = date + 'T' + pad2(hour) + ':' + pad2(minute) + ':00+08:00';
  }

  // 二次校验：地点 value、时间窗口、范围外清空，再重算 missing / question
  return applyModelDraft(d, now, s);
}

module.exports = {
  resolveDraft: resolveDraft,
  applyModelDraft: applyModelDraft,
  normalize: normalize,
  places: places,
  FIELDS: FIELDS,
  WEEK_MS: WEEK_MS
};
