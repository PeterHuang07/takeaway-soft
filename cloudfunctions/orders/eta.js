// 同路线、取餐时刻最相近的 7 单。过滤异常值，避免少量延迟确认拉高预测。
module.exports = function predict(start, rows) {
  const minute = d => Math.floor(+d / 60000) % 1440;
  const samples = rows.map(r => {
    const delta = Math.abs(minute(start) - minute(r.pickedUpAt));
    return {distance: Math.min(delta,1440-delta), duration:(r.completedAt-r.pickedUpAt)/60000};
  }).filter(x => x.duration >= 1 && x.duration <= 60)
    .sort((a,b)=>a.distance-b.distance).slice(0,7);
  if (samples.length < 5) return null;
  const durations = samples.map(x=>x.duration).sort((a,b)=>a-b);
  return new Date(+start + Math.round(durations[Math.floor(durations.length/2)]*60000)).toISOString();
};
