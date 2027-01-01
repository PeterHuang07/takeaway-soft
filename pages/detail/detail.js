const locationService = require('../../services/location');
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
    if (!require('../../services/profile').guard()) return;
    this.visible = true;
    this.load();
    clearInterval(this.timer);
    this.timer = setInterval(() => {
      const o = this.data.order;
      if (o && ['ACCEPTED','PICKED_UP'].includes(o.status)) {
        this.load();
        if (this.data.sharing) this.sendPosition();
      }
    }, 20000);
  },

  onHide() {
    this.visible = false;
    clearInterval(this.timer);
    clearTimeout(this.expiry);
    this.seq = (this.seq || 0)+1;
    this.stopSharing();
    this.setData({position:null});
  },
  onUnload() { this.onHide(); },
  stopSharing() {
    if (!this.data.sharing) return;
    this.session = null;
    this.setData({sharing:false});
    orders.locate(this.data.orderId,{stop:true});
  },
  toggleSharing() {
    if (this.data.sharing) return this.stopSharing();
    wx.showModal({title:'共享大致位置？',content:'每20秒向本单发单人更新约百米范围的位置。离开页面即停止，断网后旧位置最多展示45秒。后台仅保存最后一点，正常停止或完成时清空。',
      success:r=>{
        if (!r.confirm || !this.visible || !this.data.order || this.data.order.status!=='PICKED_UP') return;
        this.session = {};
        this.setData({sharing:true});
        this.sendPosition();
      }});
  },
  sendPosition() {
    const session = this.session;
    if (!session || session.busy) return;
    session.busy = true;
    const fail = error => {
      if (session !== this.session) return;
      this.stopSharing();
      if (error && error.errMsg) return locationService.explain(error);
      wx.showModal({title:'定位成功，共享失败',content:'请检查订单云函数部署和网络。错误码 '+(error && error.code || '未知'),showCancel:false});
    };
    locationService.locate(async p=>{
      if (session !== this.session) return;
      const result = await orders.locate(this.data.orderId,{
        latitude:+p.latitude.toFixed(3),longitude:+p.longitude.toFixed(3)});
      session.busy = false;
      if (session !== this.session) {
        if (!this.session) orders.locate(this.data.orderId,{stop:true});
      } else if (!result.ok) fail(result);
    },fail);
  },
  load: function () {
    const seq = this.seq = (this.seq || 0)+1;
    const that = this;
    if (!this.data.order) this.setData({ loading: true });
    orders.get(this.data.orderId).then(function (res) {
      if (seq !== that.seq || !that.visible) return;
      if (!res.ok || res.data.order.status !== 'PICKED_UP') that.stopSharing();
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
    const position = o.position || null;
    clearTimeout(this.expiry);
    if (position) this.expiry = setTimeout(()=>this.setData({position:null}),Math.max(0,position.at+45000-Date.now()));
    const demo = CONFIG.USE_MOCK;
    const eta = demo ? new Date(Date.parse(o.pickedUpAt)+600000).getTime() : Date.parse(o.eta);
    this.setData({demo,position,circles:position ? [{latitude:position.latitude,longitude:position.longitude,radius:100,color:'#087C77',fillColor:'#10B69945',strokeWidth:2}] : [],
      lastFix:position ? F.formatTime(new Date(position.at).toISOString()) : '',
      etaTitle:demo ? '模拟预计送达 · 示例用时 10 分钟' : 'AI 预计送达 · 同路线历史估算',
      etaText:!eta ? '历史数据不足，暂无法预测' : eta<=Date.now() ? '已过预计时间，等待收餐确认' : F.formatTime(new Date(eta).toISOString())+' 左右',
      late:eta>Date.parse(o.deadlineAt)
    });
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