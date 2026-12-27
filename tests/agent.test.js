const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../config');
const {resolveDraft} = require('../services/draft');

test('本地订单可独立联调云草稿，缺项追问，保留已填字段，不调用发单', async () => {
  config.MOCK_DRAFT = false;
  config.USE_MOCK = true;
  const calls = [];
  global.wx = {cloud:{async callFunction({name,data}) {
    calls.push([name,data.action]);
    return {result:{ok:true,data:{draft:{...data.draft,dropoffPoint:'dorm_3',ownerId:'bad'}}}};
  }}};
  const r = await resolveDraft({text:'送到3栋',draft:{pickupPoint:'east_gate_rack'}});
  assert.deepEqual(r.data.draft,{pickupPoint:'east_gate_rack',dropoffPoint:'dorm_3',deadlineAt:null});
  assert.deepEqual(r.data.missing,['deadlineAt']);
  assert.match(r.data.question,/时间/);
  assert.deepEqual(calls,[['agent','resolveDraft']]);
});
