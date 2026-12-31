const {createHash} = require('node:crypto');
const {pickupPoints, dropoffPoints} = require('./locations');

const messages = {
  UNAUTHENTICATED: '请从小程序登录后再操作。',
  INVALID_INPUT: '请检查填写的信息。',
  NOT_FOUND: '订单不存在。',
  FORBIDDEN: '你没有权限进行此操作。',
  EXPIRED: '订单已过期。',
  ORDER_TAKEN: '订单已被接单。',
  INVALID_STATE: '订单状态已变化，请刷新。',
  REQUEST_CONFLICT: '这次提交已关联其他订单内容，请重新提交。',
  INTERNAL_ERROR: '暂时无法操作，请稍后重试。',
};

class OrderError extends Error {
  constructor(code) {
    super(messages[code]);
    this.code = code;
  }
}
const fail = code => { throw new OrderError(code); };
const validId = id => typeof id === 'string' && /^[0-9a-f]{32}$/.test(id);
const invalidTime = date => Number.isNaN(date.getTime());

function readDeadline(value) {
  // Require a date and explicit offset. Reject impossible calendar dates.
  const match = typeof value === 'string' &&
    /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{3})?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.exec(value);
  if (!match) fail('INVALID_INPUT');
  const midnight = new Date(match[1] + 'T00:00:00Z');
  const deadline = new Date(value);
  if (invalidTime(deadline) || invalidTime(midnight) || midnight.toISOString().slice(0, 10) !== match[1]) {
    fail('INVALID_INPUT');
  }
  return deadline;
}

function role(order, actor) {
  if (order.ownerId === actor) return 'owner';
  return order.assigneeId === actor ? 'assignee' : 'visitor';
}

function isOpen(order, now) {
  return order.status === 'PENDING' && order.deadlineAt > now;
}

function view(order, actor, now, detail = false) {
  const viewerRole = role(order, actor);
  const result = {
    orderId: order._id,
    pickupPoint: order.pickupPoint,
    dropoffPoint: order.dropoffPoint,
    deadlineAt: order.deadlineAt.toISOString(),
    status: order.status,
    viewerRole,
    canAccept: viewerRole === 'visitor' && isOpen(order, now),
    expired: order.status === 'PENDING' && order.deadlineAt <= now,
  };
  if (detail && viewerRole !== 'visitor') {
    if (viewerRole === 'owner' && order.status === 'PICKED_UP' && order.position &&
        +now - order.position.at < 45000) result.position = order.position;
    for (const field of ['createdAt', 'updatedAt', 'acceptedAt', 'pickedUpAt', 'completedAt', 'cancelledAt']) {
      if (order[field]) result[field] = order[field].toISOString();
    }
  }
  return result;
}

const transitions = {
  pickup: {viewer: 'assignee', before: 'ACCEPTED', after: 'PICKED_UP', dateField: 'pickedUpAt'},
  complete: {viewer: 'owner', before: 'PICKED_UP', after: 'COMPLETED', dateField: 'completedAt'},
  cancel: {viewer: 'owner', before: 'PENDING', after: 'CANCELLED', dateField: 'cancelledAt'},
};

function change(order, action, actor, now) {
  const viewer = role(order, actor);
  if (action === 'accept') {
    if (viewer === 'owner') fail('FORBIDDEN');
    if (viewer === 'assignee' && ['ACCEPTED', 'PICKED_UP', 'COMPLETED'].includes(order.status)) return null;
    if (order.assigneeId) fail('ORDER_TAKEN');
    if (order.status !== 'PENDING') fail('INVALID_STATE');
    if (!isOpen(order, now)) fail('EXPIRED');
    return {status: 'ACCEPTED', assigneeId: actor, acceptedAt: now, updatedAt: now};
  }

  const {viewer: allowed, before, after, dateField} = transitions[action];
  if (viewer !== allowed) fail('FORBIDDEN');
  if (order[dateField]) return null;
  if (order.status !== before) fail('INVALID_STATE');
  return {status: after, [dateField]: now, updatedAt: now};
}

function makeHandler(store, now = () => new Date()) {
  async function create(event, actor) {
    const {pickupPoint, dropoffPoint, requestId} = event;
    if (!pickupPoints.has(pickupPoint) || !dropoffPoints.has(dropoffPoint) ||
        typeof requestId !== 'string' || !/^[a-zA-Z0-9_-]{8,80}$/.test(requestId)) {
      fail('INVALID_INPUT');
    }
    const deadlineAt = readDeadline(event.deadlineAt);
    const id = createHash('sha256').update(JSON.stringify([actor, requestId])).digest('hex').slice(0, 32);
    const at = now();
    let order = await store.get(id);
    if (!order) {
      if (deadlineAt - at > 604800000) fail('INVALID_INPUT');
      if (deadlineAt <= at) fail('EXPIRED');
      order = await store.insertOnce({
        _id: id, ownerId: actor, assigneeId: null, requestId, pickupPoint, dropoffPoint,
        deadlineAt, status: 'PENDING', createdAt: at, updatedAt: at,
      });
    }
    if (order.ownerId !== actor || order.requestId !== requestId ||
        order.pickupPoint !== pickupPoint || order.dropoffPoint !== dropoffPoint ||
        order.deadlineAt.getTime() !== deadlineAt.getTime()) fail('REQUEST_CONFLICT');
    return view(order, actor, at, true);
  }

  async function dispatch(event, actor) {
    if (!actor) fail('UNAUTHENTICATED');
    if (!event || typeof event !== 'object' || Array.isArray(event)) fail('INVALID_INPUT');
    const {action, orderId} = event;
    if (action === 'health') return {ready: true};
    if (action === 'create') return create(event, actor);
    if (action === 'list') {
      const {scope, cursor, limit = 20} = event;
      if (!['open', 'mine'].includes(scope) || (cursor !== undefined && !validId(cursor)) ||
          !Number.isInteger(limit) || limit < 1 || limit > 40) fail('INVALID_INPUT');
      const at = now();
      const rows = await store.list({scope, actor, cursor, limit: limit + 1, now: at});
      const items = rows.slice(0, limit).map(order => view(order, actor, at));
      return {items, nextCursor: rows.length > limit ? items[items.length - 1].orderId : null};
    }
    if (action === 'locate' && validId(orderId)) {
      return store.mutate(orderId, order => {
        if (!order || order.assigneeId !== actor) fail('FORBIDDEN');
        if (order.status !== 'PICKED_UP') fail('INVALID_STATE');
        const at = now();
        let position = null;
        if (event.stop !== true) {
          const {latitude,longitude} = event;
          if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
              Math.abs(latitude)>90 || Math.abs(longitude)>180) fail('INVALID_INPUT');
          position = {latitude:+latitude.toFixed(3),longitude:+longitude.toFixed(3),at:+at};
        }
        return {patch:{position},data:{shared:!!position}};
      });
    }
    if ((action !== 'get' && action !== 'accept' && !Object.hasOwn(transitions, action)) || !validId(orderId)) {
      fail('INVALID_INPUT');
    }
    if (action === 'get') {
      const order = await store.get(orderId);
      if (!order) fail('NOT_FOUND');
      const at = now();
      if (role(order, actor) === 'visitor' && !isOpen(order, at)) return {orderId, status:order.status, viewerRole:'visitor', summary:true};
      const detail = view(order, actor, at, true);
      if (detail.status === 'PICKED_UP' && store.history) {
        try {
          detail.eta = require('./eta')(order.pickedUpAt, await store.history(order));
        } catch (_) { detail.eta = null; }
      }
      return detail;
    }
    const result = await store.mutate(orderId, order => {
      if (!order) fail('NOT_FOUND');
      const at = now();
      const patch = change(order, action, actor, at);
      if (patch && action === 'complete') patch.position = null;
      // Return a value from the transaction only after the adapter has committed.
      return {patch, data: view({...order, ...patch}, actor, at, true)};
    });
    return result;
  }

  return async (event, actor) => {
    try {
      return {ok: true, data: await dispatch(event, actor)};
    } catch (error) {
      const code = error instanceof OrderError ? error.code : 'INTERNAL_ERROR';
      return {ok: false, code, message: messages[code]};
    }
  };
}

module.exports = {makeHandler};
