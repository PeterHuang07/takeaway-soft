const orders = require('../../services/orders');

Page({
  data: {
    loading: true,
    error: '',
    list: [],
    acceptingId: ''
  },

  onShow: function () {
    if (!require('../../services/profile').guard()) return;
    this.load();
  },

  onPullDownRefresh: function () {
    this.load(true);
  },

  load: function (fromPull) {
    const that = this;
    if (!this.data.list.length) this.setData({ loading: true });
    this.setData({ error: '' });
    orders.list('open').then(function (res) {
      if (fromPull) wx.stopPullDownRefresh();
      if (res.ok) {
        that.setData({ loading: false, list: res.data.orders });
      } else {
        that.setData({ loading: false, error: res.message || '加载失败' });
      }
    });
  },

  onRefresh: function () {
    this.load();
  },

  onOpen: function (e) {
    wx.navigateTo({ url: '/pages/detail/detail?orderId=' + e.detail.orderId });
  },

  onAccept: function (e) {
    const orderId = e.detail.orderId;
    if (this.data.acceptingId) return;
    this.setData({ acceptingId: orderId });
    const that = this;
    orders.accept(orderId).then(function (res) {
      that.setData({ acceptingId: '' });
      if (res.ok) {
        wx.showToast({ title: '接单成功', icon: 'success' });
        that.load(); // 刷新后该单从可接列表消失
        setTimeout(function () {
          wx.navigateTo({ url: '/pages/detail/detail?orderId=' + orderId });
        }, 400);
      } else if (res.code === 'ORDER_TAKEN') {
        wx.showToast({ title: '已被接单', icon: 'none' });
        that.load();
      } else if (res.code === 'EXPIRED') {
        wx.showToast({ title: '订单已过期', icon: 'none' });
        that.load();
      } else {
        wx.showToast({ title: res.message || '接单失败', icon: 'none' });
      }
    });
  },

  goPublish: function () {
    wx.navigateTo({ url: '/pages/publish/publish' });
  }
});