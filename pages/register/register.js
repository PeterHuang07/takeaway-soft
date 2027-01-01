const profile=require('../../services/profile');
Page({
  data:{editing:false,info:{}},
  onLoad(options) {
    const saved=profile.read();
    if(saved && !options.edit) return this.home();
    if(saved) this.setData({editing:true,info:saved});
  },
  home(){wx.reLaunch({url:'/pages/index/index'});},
  checkLocation:profile.testLocation,
  save(e){
    const v=e.detail.value;
    const p={name:v.name.trim(),number:v.number.trim(),group:v.group.trim()};
    if(!profile.valid(p)) return wx.showToast({title:'请填全信息，学号使用字母、数字、横线或下划线',icon:'none'});
    try { wx.setStorageSync(profile.key,p); }
    catch (_) {return wx.showToast({title:'保存失败，请检查存储空间',icon:'none'});}
    this.home();
  },
  clearInfo(){
    wx.showModal({title:'清除本机登记信息？',content:'下次使用需要重新填写。',success:r=>{
      if(r.confirm){wx.removeStorageSync(profile.key);wx.reLaunch({url:'/pages/register/register'});}
    }});
  }
});
