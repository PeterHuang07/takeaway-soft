const key = 'campus.profile.v1';
function valid(p) {
  return !!p && ['name','number','group'].every(k=>typeof p[k]==='string' && p[k].trim()) &&
    /^[a-zA-Z0-9_-]{1,32}$/.test(p.number) && p.name.length<=40 && p.group.length<=60;
}
function read() {
  const p = wx.getStorageSync(key);
  return valid(p) ? p : null;
}
function guard() {
  if (read()) return true;
  wx.reLaunch({url:'/pages/register/register'});
  return false;
}
function testLocation() {
  const service=require('./location');
  service.locate(()=>wx.showModal({title:'设备定位成功',content:'本次测试不保存或上传坐标。',showCancel:false}),service.explain);
}
module.exports={key,valid,read,guard,testLocation};
