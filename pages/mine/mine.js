const locationService = require('../../services/location');
const CONFIG = require('../../config/index');
const orders = require('../../services/orders');
const mockStore = require('../../services/mock/store');

Page({
  editProfile(){wx.navigateTo({url:'/pages/register/register?edit=1'});},

  checkLocation() {
    locationService.locate(p=>wx.showModal({title:'设备定位成功',showCancel:false,
      content:'本次仅检查定位，未向订单后台上传坐标。配送共享还需要云端连接。'}),locationService.explain);
  },
  data: {
    tab: 'posted', // posted 我发布的 | accepted 我接的
    loading: true,
    error: '',
    posted: [],
    accepted: [],
    mockMode: CONFIG.USE_MOCK,
    mockUsers: mockStore.USERS,
    currentUserId: ''
  },

  onShow: function () {
    if (!require('../../services/profile').guard()) return;
    if (CONFIG.USE_MOCK) this.setData({ currentUserId: mockStore.getCurrentUser() });
    // 退出重进后由“云端”（模拟为本地缓存）恢复列表
    this.load();
  },

  load: function () {
    const that = this;
    if (!this.data.posted.length && !this.data.accepted.length) this.setData({ loading: true });
    this.setData({ error: '' });
    orders.list('mine').then(function (res) {
      if (res.ok) {
        const posted = [];
        const accepted = [];
        res.data.orders.forEach(function (o) {
          if (o.viewerRole === 'owner') posted.push(o);
          else if (o.viewerRole === 'assignee') accepted.push(o);
        });
        that.setData({ loading: false, posted: posted, accepted: accepted });
      } else {
        that.setData({ loading: false, error: res.message || '加载失败' });
      }
    });
  },

  switchTab: function (e) {
    this.setData({ tab: e.currentTarget.dataset.tab });
  },

  onOpen: function (e) {
    wx.navigateTo({ url: '/pages/detail/detail?orderId=' + e.detail.orderId });
  },

  goPublish: function () {
    wx.navigateTo({ url: '/pages/publish/publish' });
  },

  goOrders: function () {
    wx.switchTab({ url: '/pages/orders/orders' });
  },

  /** 以下仅模拟模式：切换三个演示身份 / 重置演示数据 */
  switchUser: function (e) {
    const id = e.currentTarget.dataset.id;
    mockStore.setCurrentUser(id);
    this.setData({ currentUserId: id });
    wx.showToast({ title: '已切换身份', icon: 'none' });
    this.load();
  },

  resetDemo: function () {
    mockStore.resetDemo();
    wx.showToast({ title: '已重置演示数据', icon: 'none' });
    this.load();
  }
});