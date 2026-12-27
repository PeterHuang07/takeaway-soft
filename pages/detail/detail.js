const CONFIG = require('../../config/index');
const F = require('../../utils/format');
const orders = require('../../services/orders');

const ORDER_STEPS = ['PENDING', 'ACCEPTED', 'PICKED_UP', 'COMPLETED'];
const STEP_LABELS = { PENDING: '已发布', ACCEPTED: '已接单', PICKED_UP: '已取餐', COMPLETED: '已完成' };

function hintOf(o, role, expired) {
  if (o.status === 'PENDING') {
    if (expired) return '已超过最晚送达时间，订单不可再接';
    return role === 'owner' ? '等待同学接单，可随时取消' : '确认顺路后再接单';
  }
  if (o.status === 'ACCEPTED') {
    return role === 'owner' ? '接单人正在取件，请留意送达' : '请到取餐点取件，取到后点「标记已取餐」';
  }
  if (o.status === 'PICKED_UP') {
    return role === 'owner' ? '物品已取到，收到后请点「确认收餐」' : '已取件，送到交付点后等待发单人确认';
  }
  if (o.status === 'COMPLETED') return '订单已完成，感谢互助';
  if (o.status === 'CANCELLED') return '订单已取消';
  return '';
}

Page({
  data: {
    orderId: '',
    loading: true,
    locked: false,
    loadError: '',
    order: null,
    isPublic: true,
    pickupLabel: '',
    dropoffLabel: '',
    statusText: '',
    statusClass: '',
    roleText: '',
    hint: '',
    deadlineText: '',
    remain: '',
    expired: false,
    createdText: '',
    steps: [],
    cancelledText: '',
    canAccept: false,
    canPickup: false,
    canComplete: false,
    canCancel: false,
    acting: false
  },

  onLoad: function (options) {
    this.setData({ orderId: (options && options.orderId) || '' });
  },

  onShow: function () {
    this.load();
  },

  load: function () {
    const that = this;
    if (!this.data.order) this.setData({ loading: true });
    orders.get(this.data.orderId).then(function (res) {
      if (res.ok) {
        const order = res.data.order;
        if (order.summary) {
          that.setData({loading:false, locked:true, order:null, statusText:order.status==='PENDING'?'已过期':CONFIG.STATUS_TEXT[order.status]});
          return;
        }
        that.decorate(order);
      } else if (res.code === 'FORBIDDEN') {
        // 第三人看已接详情：拒绝并给出说明
        that.setData({ loading: false, locked: true, loadError: '', order: null });
      } else {
        that.setData({ loading: false, locked: false, loadError: res.message || '加载失败', order: null });
      }
    });
  },

  decorate: function (o) {
    const role = o.viewerRole;
    const expired = o.status === 'PENDING' && F.isExpired(o.deadlineAt);
    const idx = ORDER_STEPS.indexOf(o.status);
    const timeOf = {
      PENDING: o.createdAt,
      ACCEPTED: o.acceptedAt,
      PICKED_UP: o.pickedUpAt,
      COMPLETED: o.completedAt
    };
    const steps = ORDER_STEPS.map(function (s, i) {
      let state;
      if (o.status === 'CANCELLED') state = s === 'PENDING' ? 'done' : 'todo';
      else if (i < idx) state = 'done';
      else if (i === idx) state = o.status === 'COMPLETED' ? 'done' : 'active';
      else state = 'todo';
      return { label: STEP_LABELS[s], time: F.formatTime(timeOf[s]), state: state };
    });
    this.setData({
      loading: false,
      locked: false,
      loadError: '',
      order: o,
      isPublic: role === 'visitor',
      pickupLabel: F.pointLabel(CONFIG.PICKUP_POINTS, o.pickupPoint),
      dropoffLabel: F.pointLabel(CONFIG.DROPOFF_POINTS, o.dropoffPoint),
      statusText: expired ? '已过期' : CONFIG.STATUS_TEXT[o.status] || o.status,
      statusClass: expired ? 'tag-expired' : F.statusClass(o.status),
      roleText: role === 'owner' ? '我是发单人' : role === 'assignee' ? '我是接单人' : '我是访客',
      hint: hintOf(o, role, expired),
      deadlineText: F.formatDeadline(o.deadlineAt),
      remain: F.remainText(o.deadlineAt),
      expired: expired,
      createdText: F.formatTime(o.createdAt),
      steps: steps,
      cancelledText: F.formatTime(o.cancelledAt),
      canAccept: role === 'visitor' && o.status === 'PENDING' && !expired,
      canPickup: role === 'assignee' && o.status === 'ACCEPTED',
      canComplete: role === 'owner' && o.status === 'PICKED_UP',
      canCancel: role === 'owner' && o.status === 'PENDING'
    });
  },

  /** 统一操作：提交中禁用；成功重新拉取详情；状态类错误刷新视图 */
  act: function (fn, successText) {
    if (this.data.acting) return;
    this.setData({ acting: true });
    const that = this;
    fn(this.data.orderId).then(function (res) {
      that.setData({ acting: false });
      if (res.ok) {
        wx.showToast({ title: successText, icon: 'success' });
        that.load();
      } else {
        wx.showToast({ title: res.message || CONFIG.ERROR_TEXT[res.code] || '操作失败', icon: 'none' });
        if (['ORDER_TAKEN', 'EXPIRED', 'INVALID_STATE', 'FORBIDDEN'].indexOf(res.code) >= 0) {
          that.load();
        }
      }
    });
  },

  onAccept: function () { this.act(orders.accept, '接单成功'); },
  onPickup: function () { this.act(orders.pickup, '已标记取餐'); },
  onComplete: function () { this.act(orders.complete, '已确认收餐'); },

  onCancel: function () {
    const that = this;
    wx.showModal({
      title: '取消订单',
      content: '确定取消该订单？取消后不可恢复。',
      confirmText: '取消订单',
      cancelText: '再想想',
      success: function (r) {
        if (r.confirm) that.act(orders.cancel, '订单已取消');
      }
    });
  },

  goBack: function () {
    wx.navigateBack({
      fail: function () { wx.switchTab({ url: '/pages/orders/orders' }); }
    });
  },

  retry: function () {
    this.load();
  }
});