/**
 * 订单接口适配层（对接窗口 · 队友 A）
 * 页面只调用本文件，不直接接触 wx.cloud。
 * USE_MOCK=true  → 本地模拟后台（services/mock/store.js，契约一致）
 * USE_MOCK=false → wx.cloud.callFunction({ name:'orders', data:{ action, ... } })
 * 返回统一为 Promise<{ ok:true, data } | { ok:false, code, message }>，永不 reject。
 */
const CONFIG = require('../config/index');
const mockStore = require('./mock/store');

function callCloud(action, payload) {
  return new Promise(function (resolve) {
    if (!wx.cloud) {
      resolve({ ok: false, code: 'NOT_IMPLEMENTED', message: '当前基础库不支持云开发' });
      return;
    }
    wx.cloud
      .callFunction({
        name: CONFIG.ORDERS_FUNCTION,
        data: Object.assign({ action: action }, payload)
      })
      .then(function (res) {
        const r = res && res.result;
        if (r && typeof r.ok === 'boolean') {
          if (!r.ok && !r.message) r.message = CONFIG.ERROR_TEXT[r.code] || '操作失败';
          resolve(r);
        } else {
          resolve({ ok: false, code: 'BAD_RESPONSE', message: CONFIG.ERROR_TEXT.BAD_RESPONSE });
        }
      })
      .catch(function (err) {
        resolve({
          ok: false,
          code: 'NETWORK',
          message: (err && err.errMsg) || CONFIG.ERROR_TEXT.NETWORK
        });
      });
  });
}

function pageOrder(order) {
  return Object.assign({}, order, {_id: order.orderId});
}

async function cloudOrders(action, payload) {
  if (action !== 'list') {
    const result = await callCloud(action, payload);
    if (!result.ok) return result;
    if (result.data && result.data.orderId) return {ok: true, data: {order: pageOrder(result.data)}};
    return {ok: false, code: 'BAD_RESPONSE', message: CONFIG.ERROR_TEXT.BAD_RESPONSE};
  }
  const orders = [];
  let cursor;
  do {
    const query = {scope: payload.scope, limit: 40};
    if (cursor) query.cursor = cursor;
    const result = await callCloud('list', query);
    if (!result.ok) return result;
    const page = result.data;
    if (!page || !Array.isArray(page.items) || (page.nextCursor && page.nextCursor === cursor)) {
      return {ok: false, code: 'BAD_RESPONSE', message: CONFIG.ERROR_TEXT.BAD_RESPONSE};
    }
    for (const item of page.items) {
      if (payload.scope === 'mine' || item.canAccept) orders.push(pageOrder(item));
    }
    cursor = page.nextCursor;
  } while (cursor);
  if (payload.scope === 'open') orders.sort((a,b) => Date.parse(a.deadlineAt) - Date.parse(b.deadlineAt));
  return {ok: true, data: {orders}};
}

function call(action, payload) {
  if (CONFIG.USE_MOCK) return mockStore.handle(action, payload || {});
  return cloudOrders(action, payload || {});
}

module.exports = {
  locate: (orderId, data) => CONFIG.USE_MOCK ? Promise.resolve({ok:false}) :
    callCloud('locate', {...data,orderId}),
  /** 发单：{ pickupPoint, dropoffPoint, deadlineAt, requestId } → data.order */
  create: function (data) { return call('create', data); },
  /** 列表：scope='open'（可接）| 'mine'（我的）→ data.orders（含 viewerRole） */
  list: function (scope) { return call('list', { scope: scope }); },
  /** 详情：→ data.order（含 viewerRole；第三人看已接详情返回 FORBIDDEN） */
  get: function (orderId) { return call('get', { orderId: orderId }); },
  /** 接单：待接且未过期 → ACCEPTED；冲突返回 ORDER_TAKEN */
  accept: function (orderId) { return call('accept', { orderId: orderId }); },
  /** 接单人标记已取餐：ACCEPTED → PICKED_UP */
  pickup: function (orderId) { return call('pickup', { orderId: orderId }); },
  /** 发单人确认收餐：PICKED_UP → COMPLETED */
  complete: function (orderId) { return call('complete', { orderId: orderId }); },
  /** 发单人取消：仅 PENDING → CANCELLED */
  cancel: function (orderId) { return call('cancel', { orderId: orderId }); }
};