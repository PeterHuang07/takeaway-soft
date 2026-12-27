/** 时间与展示工具：统一按北京时间（+08:00）处理，不依赖设备时区 */

function pad(n) {
  return n < 10 ? '0' + n : '' + n;
}

/** 把时间戳换算成北京时间墙面时间分量 */
function wall8(ts) {
  const d = new Date(ts + 8 * 3600 * 1000);
  return {
    y: d.getUTCFullYear(),
    mo: d.getUTCMonth() + 1,
    d: d.getUTCDate(),
    h: d.getUTCHours(),
    mi: d.getUTCMinutes()
  };
}

/** Date → 'YYYY-MM-DDTHH:mm:ss+08:00'（对外统一时间格式） */
function toISO8(date) {
  const p = wall8(date.getTime());
  return p.y + '-' + pad(p.mo) + '-' + pad(p.d) + 'T' + pad(p.h) + ':' + pad(p.mi) + ':00+08:00';
}

/** 'YYYY-MM-DD' + 'HH:mm' → Date（按北京时间解释） */
function buildDeadline(dateStr, timeStr) {
  const a = dateStr.split('-').map(Number);
  const b = timeStr.split(':').map(Number);
  return new Date(Date.UTC(a[0], a[1] - 1, a[2], b[0] - 8, b[1], 0));
}

/** 今天/明天…的北京时间日期串 */
function dateStr8(offsetDays) {
  const p = wall8(Date.now() + (offsetDays || 0) * 86400 * 1000);
  return p.y + '-' + pad(p.mo) + '-' + pad(p.d);
}

/** ISO → { date:'YYYY-MM-DD', time:'HH:mm' }（北京时间） */
function splitISO(iso) {
  const p = wall8(Date.parse(iso));
  return { date: p.y + '-' + pad(p.mo) + '-' + pad(p.d), time: pad(p.h) + ':' + pad(p.mi) };
}

/** '今天 18:40' / '明天 09:00' / '1月8日 18:40' */
function formatDeadline(iso) {
  const ts = Date.parse(iso);
  if (isNaN(ts)) return '';
  const p = wall8(ts);
  const ds = p.y + '-' + pad(p.mo) + '-' + pad(p.d);
  let day;
  if (ds === dateStr8(0)) day = '今天';
  else if (ds === dateStr8(1)) day = '明天';
  else day = p.mo + '月' + p.d + '日';
  return day + ' ' + pad(p.h) + ':' + pad(p.mi);
}

/** '01-08 18:40'，用于进展时间线 */
function formatTime(iso) {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (isNaN(ts)) return '';
  const p = wall8(ts);
  return pad(p.mo) + '-' + pad(p.d) + ' ' + pad(p.h) + ':' + pad(p.mi);
}

/** 展示用过期判断（权威判断在服务端，接单时仍以云端为准） */
function isExpired(iso, nowTs) {
  const ts = Date.parse(iso);
  return !isNaN(ts) && ts <= (nowTs || Date.now());
}

/** '剩 42 分钟' / '剩 1 小时 5 分' / '已过期' */
function remainText(iso, nowTs) {
  const diff = Date.parse(iso) - (nowTs || Date.now());
  if (isNaN(diff)) return '';
  if (diff <= 0) return '已过期';
  const min = Math.ceil(diff / 60000);
  if (min < 60) return '剩 ' + min + ' 分钟';
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? '剩 ' + h + ' 小时 ' + m + ' 分' : '剩 ' + h + ' 小时';
}

function pointLabel(points, value) {
  const p = points.find(function (x) { return x.value === value; });
  return p ? p.label : (value || '');
}

function statusClass(status) {
  return {
    PENDING: 'tag-pending',
    ACCEPTED: 'tag-accepted',
    PICKED_UP: 'tag-picked',
    COMPLETED: 'tag-done',
    CANCELLED: 'tag-cancel'
  }[status] || 'tag-done';
}

module.exports = {
  pad,
  wall8,
  toISO8,
  buildDeadline,
  dateStr8,
  splitISO,
  formatDeadline,
  formatTime,
  isExpired,
  remainText,
  pointLabel,
  statusClass
};