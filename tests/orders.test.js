const test = require('node:test');
const assert = require('node:assert/strict');
const {makeHandler} = require('../cloudfunctions/orders/handler');

function fixture() {
  const orders = new Map();
  let clock = new Date('2027-01-08T10:00:00Z');
  let transactions = Promise.resolve();
  const handler = makeHandler({
    async get(id) { return orders.get(id); },
    async insertOnce(order) {
      if (!orders.has(order._id)) orders.set(order._id, order);
      return orders.get(order._id);
    },
    async list({scope, actor, cursor, limit, now}) {
      return [...orders.values()]
        .filter(row => !cursor || row._id > cursor)
        .filter(row => scope === 'open'
          ? row.status === 'PENDING' && row.deadlineAt > now
          : row.ownerId === actor || row.assigneeId === actor)
        .sort((a, b) => a._id.localeCompare(b._id)).slice(0, limit);
    },
    mutate(id, decide) {
      const result = transactions.then(() => {
        const row = orders.get(id);
        const {patch, data} = decide(row);
        if (patch) orders.set(id, {...row, ...patch});
        return data;
      });
      transactions = result.catch(() => {});
      return result;
    },
  }, () => clock);
  const payload = {
    action: 'create', pickupPoint: 'east_gate_rack', dropoffPoint: 'dorm_3',
    deadlineAt: '2027-01-08T18:40:00+08:00', requestId: 'test_0001',
  };
  const create = (overrides = {}, actor = 'alice') => handler({...payload, ...overrides}, actor);
  const action = (name, orderId, actor) => handler({action: name, orderId}, actor);
  return {create, handler, action, orders, later(date) { clock = new Date(date); }};
}

test('create is idempotent per user and validates time and locations', async () => {
  const {create, orders} = fixture();
  const [first, retry] = await Promise.all([create(), create()]);
  assert.equal(first.data.orderId, retry.data.orderId);
  assert.equal(orders.size, 1);
  assert.equal((await create({deadlineAt: '2027-01-08T19:00:00+08:00'})).code, 'REQUEST_CONFLICT');
  assert.equal((await create({deadlineAt: '2027-02-30T19:00:00+08:00'})).code, 'INVALID_INPUT');
  assert.equal((await create({dropoffPoint: '未知地点'})).code, 'INVALID_INPUT');
  assert.notEqual((await create({}, 'bob')).data.orderId, first.data.orderId);
});

test('double claim, ownership, status order and write retries', async () => {
  const {create, action} = fixture();
  const {data: {orderId}} = await create();
  assert.equal((await action('accept', orderId, 'alice')).code, 'FORBIDDEN');
  const [a, b] = await Promise.all([action('accept', orderId, 'bob'), action('accept', orderId, 'charlie')]);
  assert.equal(a.ok, true);
  assert.equal(b.code, 'ORDER_TAKEN');
  assert.equal((await action('accept', orderId, 'bob')).ok, true);
  assert.deepEqual((await action('get', orderId, 'charlie')).data,{orderId,viewerRole:'visitor',summary:true,status:'ACCEPTED'});
  assert.equal((await action('pickup', orderId, 'charlie')).code, 'FORBIDDEN');
  assert.equal((await action('complete', orderId, 'alice')).code, 'INVALID_STATE');
  assert.equal((await action('pickup', orderId, 'bob')).data.status, 'PICKED_UP');
  assert.equal((await action('complete', orderId, 'bob')).code, 'FORBIDDEN');
  assert.equal((await action('complete', orderId, 'alice')).data.status, 'COMPLETED');
  assert.equal((await action('complete', orderId, 'alice')).data.status, 'COMPLETED');
  assert.equal((await action('pickup', orderId, 'bob')).data.status, 'COMPLETED');
});

test('public cards, personal list, pagination and expired orders', async () => {
  const {create, handler, action, later} = fixture();
  const {data: {orderId}} = await create();
  await create({requestId: 'test_0002'});
  const page = await handler({action: 'list', scope: 'open', limit: 1}, 'bob');
  assert.equal(page.data.items.length, 1);
  assert.deepEqual(Object.keys(page.data.items[0]).sort(),
    ['orderId', 'pickupPoint', 'dropoffPoint', 'deadlineAt', 'status', 'viewerRole', 'canAccept', 'expired'].sort());
  assert.equal((await handler({action: 'list', scope: 'open', cursor: page.data.nextCursor}, 'bob')).data.items.length, 1);
  assert.equal((await handler({action: 'list', scope: 'mine'}, 'alice')).data.items.length, 2);
  assert.equal((await handler({action: 'list', scope: 'mine'}, 'bob')).data.items.length, 0);
  later('2027-01-08T10:40:00Z');
  assert.equal((await handler({action: 'list', scope: 'open'}, 'bob')).data.items.length, 0);
  assert.equal((await action('accept', orderId, 'bob')).code, 'EXPIRED');
  assert.equal((await action('get', orderId, 'alice')).data.expired, true);
});

test('cancel, unknown IDs, malformed requests and missing authenticated user', async () => {
  const {create, action, handler} = fixture();
  const {data: {orderId}} = await create();
  assert.equal((await action('cancel', orderId, 'bob')).code, 'FORBIDDEN');
  assert.equal((await action('cancel', orderId, 'alice')).data.status, 'CANCELLED');
  assert.equal((await action('cancel', orderId, 'alice')).data.status, 'CANCELLED');
  assert.equal((await action('accept', orderId, 'bob')).code, 'INVALID_STATE');
  assert.equal((await action('accept', '0'.repeat(32), 'bob')).code, 'NOT_FOUND');
  assert.equal((await action('get', '0'.repeat(32), 'bob')).code, 'NOT_FOUND');
  assert.equal((await handler({action: 'health', openid: 'alice'}, null)).code, 'UNAUTHENTICATED');
  assert.equal((await handler({action: '__proto__', orderId}, 'alice')).code, 'INVALID_INPUT');
});

test('小程序服务层调用订单后台，跨页、抢单、取餐、确认和取消', async () => {
  const {handler} = fixture();
  const config = require('../config');
  config.USE_MOCK = false;
  const api = require('../services/orders');
  let actor = 'alice';
  global.wx = {cloud:{async callFunction({name,data}) {
    assert.equal(name,'orders');
    return {result:await handler(data,actor)};
  }}};
  const input = {pickupPoint:'cainiao_station',dropoffPoint:'dorm_8',deadlineAt:'2027-01-08T18:40:00+08:00'};
  for (let i=0;i<41;i++) {
    assert.ok((await api.create({...input,requestId:'request_'+i})).ok);
  }
  assert.equal((await api.list('open')).data.orders.length,0);
  actor='bob';
  const rows=(await api.list('open')).data.orders;
  assert.equal(rows.length,41);
  const id=rows[0]._id;
  assert.ok(id);
  assert.equal((await api.get(id)).data.order._id,id);
  assert.equal((await api.accept(id)).data.order._id,id);
  assert.equal((await api.get(id)).data.order.viewerRole,'assignee');
  assert.ok((await api.accept(id)).ok);
  actor='carol';
  assert.equal((await api.accept(id)).code,'ORDER_TAKEN');
  actor='bob';
  assert.ok((await api.pickup(id)).ok);
  actor='alice';
  assert.equal((await api.complete(id)).data.order.status,'COMPLETED');
  assert.ok((await api.cancel(rows[1].orderId)).ok);
  assert.equal((await api.list('mine')).data.orders.length,41);
});
