/**
 * 本地模拟订单后台（仅 USE_MOCK=true 时使用）
 * 与队友 A 的云函数契约保持一致：action 分发、ok/data/code/message、
 * 状态机 PENDING→ACCEPTED→PICKED_UP→COMPLETED（仅 PENDING 可 CANCELLED）、
 * requestId 去重、接单幂等、第三人权限隔离、过期按“服务端时间”判断。
 * 数据存在小程序本地缓存，退出重进可恢复（对应验收：我的订单由“云端”恢复）。
 * 模拟身份仅用于本地演示三个视角；真实环境由云函数 OPENID 区分。
 */
const CONFIG = require('../../config/index');
const F = require('../../utils/format');

const KEY_ORDERS = 'mock_orders_v1';
const KEY_USER = 'mock_current_user_v1';
const KEY_SEED = 'mock_seeded_v1';

const USERS = [
  { id: 'mock_account_1', name: '模拟账号一' },
  { id: 'mock_account_2', name: '模拟账号二' },
  { id: 'mock_account_3', name: '模拟账号三' }
];

function readOrders() {
  try { return wx.getStorageSync(KEY_ORDERS) || []; } catch (e) { return []; }
}
function writeOrders(list) { wx.setStorageSync(KEY_ORDERS, list); }
function getCurrentUser() {
  try { return wx.getStorageSync(KEY_USER) || USERS[0].id; } catch (e) { return USERS[0].id; }
}
function setCurrentUser(id) {
  if (USERS.some(function (u) { return u.id === id; })) wx.setStorageSync(KEY_USER, id);
}
function now() { return Date.now(); }
function delay(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function ok(data) { return { ok: true, data: data }; }
function fail(code, message) { return { ok: false, code: code, message: message }; }
function validPoint(points, v) { return points.some(function (p) { return p.value === v; }); }
function isExpired(o, t) { return o.status === 'PENDING' && Date.parse(o.deadlineAt) <= t; }
function roleOf(o, uid) {
  if (o.ownerId === uid) return 'owner';
  if (o.assigneeId === uid) return 'assignee';
  return 'visitor';
}

/** 公开卡片：不含身份与交接进展（对未接单的其他人只给这些） */
function publicView(o) {
  return {
    _id: o._id,
    pickupPoint: o.pickupPoint,
    dropoffPoint: o.dropoffPoint,
    deadlineAt: o.deadlineAt,
    status: o.status,
    createdAt: o.createdAt,
    viewerRole: 'visitor'
  };
}

/** 完整视图：仅发单人与接单人可见 */
function fullView(o, uid) {
  const v = publicView(o);
  v.viewerRole = roleOf(o, uid);
  v.updatedAt = o.updatedAt;
  v.acceptedAt = o.acceptedAt || null;
  v.pickedUpAt = o.pickedUpAt || null;
  v.completedAt = o.completedAt || null;
  v.cancelledAt = o.cancelledAt || null;
  return v;
}

function makeOrder(id, owner, assignee, pickup, dropoff, deadlineTs, status, t, extra) {
  const o = {
    _id: id,
    pickupPoint: pickup,
    dropoffPoint: dropoff,
    deadlineAt: F.toISO8(new Date(deadlineTs)),
    status: status,
    ownerId: owner,
    assigneeId: assignee || null,
    requestId: 'seed_' + id,
    createdAt: F.toISO8(new Date(t - 3600 * 1000)),
    updatedAt: F.toISO8(new Date(t)),
    acceptedAt: null,
    pickedUpAt: null,
    completedAt: null,
    cancelledAt: null
  };
  if (extra) Object.keys(extra).forEach(function (k) { o[k] = extra[k]; });
  return o;
}

/** 首次运行造演示数据：待接 / 过期 / 已接 / 已完成 各若干 */
function ensureSeed() {
  if (wx.getStorageSync(KEY_SEED)) return;
  const t = now();
  const H = 3600 * 1000;
  const M = 60 * 1000;
  const orders = [
    // 共同样例：东门外卖架 → 3栋楼下（队友二发布，默认账号可接）
    makeOrder('o_demo_1', 'mock_account_2', null, 'east_gate_rack', 'dorm_3', t + 2 * H, 'PENDING', t),
    makeOrder('o_demo_2', 'mock_account_2', null, 'cainiao_station', 'dorm_5', t + 3 * H, 'PENDING', t),
    // 默认账号自己发布的待接单（演示“取消订单”）
    makeOrder('o_demo_3', 'mock_account_1', null, 'west_gate_station', 'dorm_1', t + 4 * H, 'PENDING', t),
    // 默认账号发布、已被账号二接走（演示“标记已取餐/确认收餐”双端）
    makeOrder('o_demo_4', 'mock_account_1', 'mock_account_2', 'east_gate_rack', 'dorm_2', t + 1.5 * H, 'ACCEPTED', t, {
      acceptedAt: F.toISO8(new Date(t - 10 * M))
    }),
    // 过期样例：不出现在可接列表，接单返回 EXPIRED
    makeOrder('o_demo_5', 'mock_account_2', null, 'south_gate_rack', 'dorm_2', t - 30 * M, 'PENDING', t - 2 * H),
    // 已完成历史
    makeOrder('o_demo_6', 'mock_account_1', 'mock_account_2', 'north_gate_station', 'dorm_6', t - 2 * H, 'COMPLETED', t - 5 * H, {
      acceptedAt: F.toISO8(new Date(t - 5 * H)),
      pickedUpAt: F.toISO8(new Date(t - 4 * H)),
      completedAt: F.toISO8(new Date(t - 3 * H))
    })
  ];
  writeOrders(orders);
  wx.setStorageSync(KEY_SEED, true);
}

/** 重置演示数据（仅模拟模式的开发辅助） */
function resetDemo() {
  wx.removeStorageSync(KEY_ORDERS);
  wx.removeStorageSync(KEY_SEED);
  ensureSeed();
}

async function handle(action, payload) {
  await delay(CONFIG.MOCK_LATENCY_MS);
  ensureSeed();
  const uid = getCurrentUser();
  const orders = readOrders();
  const t = now();
  const o = payload.orderId ? orders.find(function (x) { return x._id === payload.orderId; }) : null;

  switch (action) {
    case 'create': {
      const requestId = payload.requestId;
      if (!requestId) return fail('INVALID_INPUT', '缺少请求编号');
      // 去重：同一发单人 + requestId 只落一单
      const dup = orders.find(function (x) { return x.ownerId === uid && x.requestId === requestId; });
      if (dup) return ok({ order: fullView(dup, uid) });
      if (!validPoint(CONFIG.PICKUP_POINTS, payload.pickupPoint)) return fail('INVALID_INPUT', '请选择取餐点');
      if (!validPoint(CONFIG.DROPOFF_POINTS, payload.dropoffPoint)) return fail('INVALID_INPUT', '请选择交付点');
      const ts = Date.parse(payload.deadlineAt);
      if (isNaN(ts) || ts <= t || ts > t+604800000) return fail('INVALID_INPUT', '最晚送达时间需晚于当前时间');
      const order = {
        _id: 'o_' + t.toString(36) + Math.random().toString(36).slice(2, 8),
        pickupPoint: payload.pickupPoint,
        dropoffPoint: payload.dropoffPoint,
        deadlineAt: F.toISO8(new Date(ts)),
        status: 'PENDING',
        ownerId: uid,
        assigneeId: null,
        requestId: requestId,
        createdAt: F.toISO8(new Date(t)),
        updatedAt: F.toISO8(new Date(t)),
        acceptedAt: null,
        pickedUpAt: null,
        completedAt: null,
        cancelledAt: null
      };
      orders.unshift(order);
      writeOrders(orders);
      return ok({ order: fullView(order, uid) });
    }

    case 'list': {
      if (payload.scope === 'open') {
        const list = orders
          .filter(function (x) { return x.status === 'PENDING' && !isExpired(x, t) && x.ownerId !== uid; })
          .sort(function (a, b) { return Date.parse(a.deadlineAt) - Date.parse(b.deadlineAt); })
          .map(publicView);
        return ok({ orders: list });
      }
      if (payload.scope === 'mine') {
        const list = orders
          .filter(function (x) { return x.ownerId === uid || x.assigneeId === uid; })
          .sort(function (a, b) { return Date.parse(b.createdAt) - Date.parse(a.createdAt); })
          .map(function (x) { return fullView(x, uid); });
        return ok({ orders: list });
      }
      return fail('INVALID_INPUT', 'scope 需为 open 或 mine');
    }

    case 'get': {
      if (!o) return fail('INVALID_INPUT', '订单不存在');
      const role = roleOf(o, uid);
      if (o.status === 'PENDING' && !isExpired(o,t)) {
        return ok({ order: role === 'visitor' ? publicView(o) : fullView(o, uid) });
      }
      // 已接单及之后：仅双方可见详情
      if (role === 'visitor') return ok({order:{_id:o._id,status:o.status,viewerRole:role,summary:true}});
      return ok({ order: fullView(o, uid) });
    }

    case 'accept': {
      if (!o) return fail('INVALID_INPUT', '订单不存在');
      if (o.ownerId === uid) return fail('INVALID_INPUT', '不能接自己发布的订单');
      if (o.status !== 'PENDING') {
        if (o.assigneeId === uid) {
          // 同一接单人断网重试：幂等返回成功
          if (o.status === 'ACCEPTED') return ok({ order: fullView(o, uid) });
          return fail('INVALID_STATE', '订单已进入下一状态，请刷新');
        }
        if (o.status === 'CANCELLED') return fail('INVALID_STATE', '订单已取消');
        return fail('ORDER_TAKEN', '已被接单');
      }
      if (isExpired(o, t)) return fail('EXPIRED', '订单已过期，不能再被接单');
      o.status = 'ACCEPTED';
      o.assigneeId = uid;
      o.acceptedAt = F.toISO8(new Date(t));
      o.updatedAt = o.acceptedAt;
      writeOrders(orders);
      return ok({ order: fullView(o, uid) });
    }

    case 'pickup': {
      if (!o) return fail('INVALID_INPUT', '订单不存在');
      if (o.assigneeId !== uid) return fail('FORBIDDEN', '只有接单人可以标记已取餐');
      if (o.status !== 'ACCEPTED') {
        return fail('INVALID_STATE', o.status === 'PICKED_UP' ? '已标记取餐，等待发单人确认' : '当前状态不能标记取餐');
      }
      o.status = 'PICKED_UP';
      o.pickedUpAt = F.toISO8(new Date(t));
      o.updatedAt = o.pickedUpAt;
      writeOrders(orders);
      return ok({ order: fullView(o, uid) });
    }

    case 'complete': {
      if (!o) return fail('INVALID_INPUT', '订单不存在');
      if (o.ownerId !== uid) return fail('FORBIDDEN', '只有发单人可以确认收餐');
      if (o.status !== 'PICKED_UP') {
        return fail('INVALID_STATE', o.status === 'ACCEPTED' ? '接单人尚未取餐，暂不能确认收餐' : '当前状态不能确认收餐');
      }
      o.status = 'COMPLETED';
      o.completedAt = F.toISO8(new Date(t));
      o.updatedAt = o.completedAt;
      writeOrders(orders);
      return ok({ order: fullView(o, uid) });
    }

    case 'cancel': {
      if (!o) return fail('INVALID_INPUT', '订单不存在');
      if (o.ownerId !== uid) return fail('FORBIDDEN', '只有发单人可以取消订单');
      if (o.status !== 'PENDING') return fail('INVALID_STATE', '仅待接单订单可取消');
      o.status = 'CANCELLED';
      o.cancelledAt = F.toISO8(new Date(t));
      o.updatedAt = o.cancelledAt;
      writeOrders(orders);
      return ok({ order: fullView(o, uid) });
    }

    default:
      return fail('INVALID_INPUT', '未知操作');
  }
}

module.exports = {
  handle: handle,
  USERS: USERS,
  getCurrentUser: getCurrentUser,
  setCurrentUser: setCurrentUser,
  resetDemo: resetDemo
};