const test=require('node:test');
const assert=require('node:assert/strict');
const {resolveDraft,applyModelDraft}=require('../services/rules');
const now=new Date('2027-01-08T10:00:00+08:00');
const parse=(text,base)=>resolveDraft(text,base,{now});
test('完整输入与分轮补答一致',()=>{
 const r=parse('外卖到了东门，今天 18:40 前送到 3 栋楼下');
 assert.deepEqual(r,{draft:{pickupPoint:'east_gate_rack',dropoffPoint:'dorm_3',deadlineAt:'2027-01-08T18:40:00+08:00'},missing:[],question:null});
 const q=parse('东门帮我代取，送到宿舍');
 assert.deepEqual(q.missing,['dropoffPoint','deadlineAt']);
 assert.deepEqual(parse('3栋楼下，18:40 前',q.draft),r);
});
test('校外覆盖旧值，箭头与口语时间',()=>{
 const r=parse('东门架子 → 3栋楼下 今晚八点');
 assert.equal(r.draft.deadlineAt,'2027-01-08T20:00:00+08:00');
 assert.deepEqual(parse('送到校外商场',r.draft).missing,['dropoffPoint']);
 assert.equal(parse('送到13栋').draft.dropoffPoint,null);
});
test('模型仅三字段，7天边界与过期',()=>{
 for(const deadlineAt of ['2027-01-08T09:00:00+08:00','2027-01-15T10:00:01+08:00']){
  const r=applyModelDraft({deadlineAt,token:'x',pickupPoint:'东门架子'},+now);
  assert.deepEqual(r.draft,{pickupPoint:'east_gate_rack',dropoffPoint:null,deadlineAt:null});
 }
 assert.ok(applyModelDraft({deadlineAt:'2027-01-15T10:00:00+08:00'},+now).draft.deadlineAt);
});
test('超时仅返回错误，不调用订单',async()=>{
 const c=require('../config');
 c.MOCK_DRAFT=false;
 c.DRAFT_TIMEOUT_MS=10;
 const names=[];
 global.wx={cloud:{callFunction({name}){names.push(name);return new Promise(()=>{});}}};
 assert.equal((await require('../services/draft').resolveDraft({text:'东门'})).code,'TIMEOUT');
 assert.deepEqual(names,['agent']);
});
