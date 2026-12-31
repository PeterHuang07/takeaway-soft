function locate(success, fail) {
  const request = () => wx.getLocation({type:'gcj02', success, fail});
  if (wx.requirePrivacyAuthorize) wx.requirePrivacyAuthorize({success:request,fail});
  else request();
}
function explain(error) {
  const msg = String(error && error.errMsg || '未返回具体原因');
  const denied = /auth deny|auth denied|user deny|user denied/i.test(msg);
  let advice = '检查手机定位服务以及微信的位置权限。';
  if (/privacy/i.test(msg)) advice = '检查小程序隐私保护指引是否声明位置用途，并确认隐私授权。';
  else if (/no permission|not authorized|api permission/i.test(msg)) advice = '请管理员检查小程序后台 getLocation 接口权限。';
  else if (denied) advice = '请在小程序设置中允许使用位置，再重新测试。';
  wx.showModal({title:'无法获取位置',content:advice+'\n'+msg.slice(0,160),
    showCancel:denied,confirmText:denied?'去设置':'知道了',
    success:r=>{if(denied && r.confirm) wx.openSetting({});}});
}
module.exports={locate,explain};
