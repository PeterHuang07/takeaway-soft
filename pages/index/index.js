const CONFIG = require('../../config/index');
const orders = require('../../services/orders');
const mockStore = require('../../services/mock/store');

Page({
  checkLocation:require('../../services/profile').testLocation,

  data: {
    mockMode: CONFIG.USE_MOCK,
    openCount: null,
    accountName: '',
    flowSteps: ['发布需求', '同学接单', '取件送达', '确认完成']
  },

  onShow: function () {
    if (!require('../../services/profile').guard()) return;
    if (CONFIG.USE_MOCK) {
      const uid = mockStore.getCurrentUser();
      const u = mockStore.USERS.find(function (x) { return x.id === uid; });
      this.setData({ accountName: u ? u.name : '' });
    }
    const that = this;
    orders.list('open').then(function (res) {
      if (res.ok) that.setData({ openCount: res.data.orders.length });
    });
  },

  goPublish: function () {
    wx.navigateTo({ url: '/pages/publish/publish' });
  },

  goOrders: function () {
    wx.switchTab({ url: '/pages/orders/orders' });
  }
});