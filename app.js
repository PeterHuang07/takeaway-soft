const CONFIG = require('./config/index');

App({
  onLaunch: function () {
    // 对接窗口：切到真实云环境时才初始化云开发
    if (!CONFIG.USE_MOCK || !CONFIG.MOCK_DRAFT) {
      if (wx.cloud) {
        wx.cloud.init({ env: CONFIG.CLOUD_ENV, traceUser: true });
      } else {
        console.error('当前基础库不支持云开发，请升级微信开发者工具基础库');
      }
    }
  },
  globalData: {}
});