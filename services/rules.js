const places = require('../config/places');
const fields = ['pickupPoint','dropoffPoint','deadlineAt'];
const outside = /校外|商场|万达|地铁|写字楼|广场/;
const digits = '零一二三四五六七八九';
function normalize(text) {
  return text.replace(/\s/g,'').replace(/十([一二]?)(?=点)/g, (_,n)=>String(10 + digits.indexOf(n)))
    .replace(/[一二三四五六七八九](?=栋|点)/g,n=>digits.indexOf(n));
}
function point(list, raw) {
  if (typeof raw !== 'string') return null;
  const value = normalize(raw);
  const match = list.find(p=>p.value===value || p.label===value || (p.aliases||[]).includes(value) || p.label===value+'楼下');
  return match ? match.value : null;
}
function applyModelDraft(raw, now=Date.now(), text='') {
  const d = raw || {};
  const ts = Date.parse(d.deadlineAt);
  const valid = typeof d.deadlineAt==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+08:00$/.test(d.deadlineAt)
    && ts>now && ts<=now+604800000 && new Date(ts+28800000).toISOString().slice(0,19)===d.deadlineAt.slice(0,19);
  const scope = outside.test(text) || outside.test(d.dropoffPoint);
  const draft = {
    pickupPoint: point(places.PICKUP_POINTS,d.pickupPoint),
    dropoffPoint: scope ? null : point(places.DROPOFF_POINTS,d.dropoffPoint),
    deadlineAt: valid ? d.deadlineAt : null
  };
  const missing = fields.filter(k=>!draft[k]);
  const questions = {
    pickupPoint:'请补充取餐点（如东门外卖架）',
    dropoffPoint: (scope?'校外地点超出范围，':'')+'请选择交付点（1至8栋楼下）',
    deadlineAt:ts<=now?'时间已过去，是明天同一时间送达吗':'请补充未来7天内的最晚送达时间'
  };
  return {draft, missing, question:missing.length ? missing.map(k=>questions[k]).join('，')+'？':null};
}
function resolveDraft(text, base, options={}) {
  const now=options.now ? +options.now : Date.now();
  const d=Object.assign({},base);
  const s=normalize(text);
  const [from,to]=s.split(/送到|放到|送至|→|->/);
  const matches=places.PICKUP_POINTS.filter(p=>p.aliases.some(a=>from.includes(a)));
  if(matches.length || /取餐|取件/.test(from)) d.pickupPoint=matches.length===1?matches[0].value:null;
  const dorm=(to===undefined?from:to).match(/(\d+)栋/);
  if(dorm || to!==undefined || /宿舍|寝室/.test(s)) d.dropoffPoint=dorm?'dorm_'+dorm[1]:null;
  const clock=s.match(/(\d+)[:：点](\d+|半)?/);
  if(clock){
    let hour=Number(clock[1]);
    if(/今晚|明晚|晚上|下午|傍晚/.test(s)&&hour<12) hour+=12;
    const minute=clock[2]==='半'?30:Number(clock[2]||0);
    const days=s.match(/(\d+)天后/);
    const offset=days?Number(days[1]):/明天|明晚|明早/.test(s)?1:/后天/.test(s)?2:0;
    const date=new Date(now+28800000+Math.min(offset,8)*86400000).toISOString().slice(0,10);
    const pad=n=>String(n).padStart(2,'0');
    d.deadlineAt=date+'T'+pad(hour)+':'+pad(minute)+':00+08:00';
  }
  return applyModelDraft(d,now,s);
}
module.exports={resolveDraft,applyModelDraft};
