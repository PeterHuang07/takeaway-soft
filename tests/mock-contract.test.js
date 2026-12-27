/**
 * 模拟后台契约自测（与队友 A 云函数同契约）
 * 运行：node tests/mock-contract.test.js
 * 覆盖手册 T01–T05 中可本地验证的逻辑；三微信号真机联调（M2）另按 docs/对接说明.md 执行。
 */
const assert = require('assert');

// 用内存存储 stub 掉 wx，使模拟后台可在 Node 中运行
const storage = {};
global.wx = {
  getStorageSync: function (k) { return k in storage ? storage[k] : ''; },
  setStorageSync: function (k, v) { storage[k] = JSON.parse(JSON.stringify(v)); },
  removeStorageSync: function (k) { delete storage[k]; }
};

const CONFIG = require('../config/index');
CONFIG.MOCK_LATENCY_MS = 0; // 测试时去掉假延迟

const orders = require('../services/orders');
const draftSvc = require('../services/draft');
const store = require('../services/mock/store');
const F = require('../utils/format');

let passed = 0;
function ok(name) { passed++; console.log('PASS  ' + name); }

async function main() {
  const u1 = 'mock_account_1';
  const u2 = 'mock_account_2';
  const u3 = 'mock_account_3';
  store.setCurrentUser(u1);

  // ── 发单 + requestId 去重 ──
  const deadline = F.toISO8(new Date(Date.now() + 2 * 3600 * 1000));
  const payload = { pickupPoint: 'east_gate_rack', dropoffPoint: 'dorm_3', deadlineAt: deadline, requestId: 'test_r1' };
  const c1 = await orders.create(payload);
  assert(c1.ok && c1.data.order._id, 'create 应成功');
  const c2 = await orders.create(payload);
  assert(c2.ok && c2.data.order._id === c1.data.order._id, '重复 requestId 应返回同一单');
  ok('发单成功 + requestId 去重（重复提交只生成一单）');
  const id = c1.data.order._id;

  const bad = await orders.create({ pickupPoint: 'east_gate_rack', dropoffPoint: 'dorm_3', deadlineAt: F.toISO8(new Date(Date.now() - 1000)), requestId: 'test_r2' });
  assert(!bad.ok && bad.code === 'INVALID_INPUT');
  ok('过去时间发单 → INVALID_INPUT');

  // ── 可接列表 ──
  const lo = await orders.list('open');
  assert(lo.ok);
  assert(!lo.data.orders.some(function (o) { return o._id === id; }), '自己的单不应出现在可接列表');
  assert(!lo.data.orders.some(function (o) { return o._id === 'o_demo_5'; }), '过期单不应出现在可接列表');
  assert(lo.data.orders.every(function (o) { return o.viewerRole === 'visitor' && o.ownerId === undefined && o.assigneeId === undefined; }), '公开卡片不应含身份字段');
  ok('可接列表：排除自己与过期单，仅公开字段');

  // ── T02 接单冲突与幂等 ──
  store.setCurrentUser(u2);
  const a1 = await orders.accept(id);
  assert(a1.ok && a1.data.order.status === 'ACCEPTED' && a1.data.order.viewerRole === 'assignee');
  const a1r = await orders.accept(id);
  assert(a1r.ok && a1r.data.order._id === id, '同一接单人重试应幂等成功');
  ok('T02 接单成功 + 同一人断网重试幂等');

  store.setCurrentUser(u3);
  const a2 = await orders.accept(id);
  assert(!a2.ok && a2.code === 'ORDER_TAKEN');
  ok('T02 第二人同时接单 → ORDER_TAKEN，无第二位接单人');

  // ── T03 第三人权限 ──
  const g3 = await orders.get(id);
  assert(g3.ok && g3.data.order.summary && !g3.data.order.pickupPoint);
  const p3 = await orders.pickup(id);
  assert(!p3.ok && p3.code === 'FORBIDDEN');
  ok('T03 第三人只见概要，操作被拒');

  // ── T04 跳步 ──
  store.setCurrentUser(u1);
  const early = await orders.complete(id);
  assert(!early.ok && early.code === 'INVALID_STATE');
  ok('T04 未取餐先确认收餐 → INVALID_STATE（提示下一步）');

  // ── T01 完整流程 ──
  store.setCurrentUser(u2);
  const pk = await orders.pickup(id);
  assert(pk.ok && pk.data.order.status === 'PICKED_UP');
  store.setCurrentUser(u1);
  const cp = await orders.complete(id);
  assert(cp.ok && cp.data.order.status === 'COMPLETED');
  store.setCurrentUser(u2);
  const g2 = await orders.get(id);
  assert(g2.ok && g2.data.order.status === 'COMPLETED' && g2.data.order.viewerRole === 'assignee');
  ok('T01 发布→接单→取餐→完成，双端状态一致');

  // ── 过期接单 ──
  store.setCurrentUser(u1);
  const ex = await orders.accept('o_demo_5');
  assert(!ex.ok && ex.code === 'EXPIRED');
  ok('T04 过期订单接单 → EXPIRED');

  // ── 取消 ──
  const cc = await orders.cancel('o_demo_3');
  assert(cc.ok && cc.data.order.status === 'CANCELLED');
  const cc2 = await orders.cancel('o_demo_3');
  assert(!cc2.ok && cc2.code === 'INVALID_STATE');
  ok('取消：仅待接单可取消，重复取消被拒');

  // ── 我的订单分组 ──
  store.setCurrentUser(u2);
  const mine = await orders.list('mine');
  assert(mine.ok);
  assert(mine.data.orders.some(function (o) { return o.viewerRole === 'owner'; }));
  assert(mine.data.orders.some(function (o) { return o.viewerRole === 'assignee'; }));
  ok('我的订单：我发布的 / 我接的 两组数据齐全（缓存恢复）');

  // ── T05 一句话草稿 ──
  const d1 = await draftSvc.resolveDraft({ text: '外卖到了东门，明天 18:40 前送到 3 栋楼下', draft: {} });
  assert(d1.ok && d1.data.missing.length === 0 && d1.data.question === null);
  assert(d1.data.draft.pickupPoint === 'east_gate_rack' && d1.data.draft.dropoffPoint === 'dorm_3');
  assert(/T18:40:00\+08:00$/.test(d1.data.draft.deadlineAt));
  ok('T05 草稿：三字段齐全，地点映射为选项，无追问');

  const d2 = await draftSvc.resolveDraft({ text: '东门帮我代取，送到宿舍', draft: {} });
  assert(d2.ok && d2.data.draft.pickupPoint === 'east_gate_rack');
  assert(d2.data.draft.dropoffPoint === null && d2.data.draft.deadlineAt === null);
  assert(d2.data.missing.indexOf('dropoffPoint') >= 0 && d2.data.missing.indexOf('deadlineAt') >= 0);
  assert(typeof d2.data.question === 'string' && d2.data.question.length > 0);
  ok('T05 草稿：缺项为 null 不编造，一句追问');

  const d3 = await draftSvc.resolveDraft({ text: '帮我送到校外商场，明天 18:40 前', draft: {} });
  assert(d3.ok && d3.data.draft.dropoffPoint === null);
  assert(/范围|校外/.test(d3.data.question));
  ok('T05 草稿：校外地点 → 提示超出范围');

  const d4 = await draftSvc.resolveDraft({ text: '东门取，送到 3 栋，今天 00:00 前', draft: {} });
  assert(d4.ok && d4.data.draft.deadlineAt === null && d4.data.question);
  ok('T05 草稿：过去时间 → 不回填并追问');

  const d5 = await draftSvc.resolveDraft({ text: '送到 3 栋', draft: { pickupPoint: 'hack_value', dropoffPoint: 'dorm_2', deadlineAt: null, extra: 'x' } });
  assert(d5.ok && d5.data.draft.pickupPoint === null && d5.data.draft.dropoffPoint === 'dorm_3');
  assert(!('extra' in d5.data.draft));
  ok('草稿安全：非法地点与多余字段被清除，已有草稿可合并');

  console.log('\n全部通过：' + passed + ' 项');
}

main().catch(function (e) {
  console.error('FAIL  ' + e.message);
  process.exit(1);
});