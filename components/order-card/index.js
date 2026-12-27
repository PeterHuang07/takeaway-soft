const CONFIG = require('../../config/index');
const F = require('../../utils/format');

/**
 * 订单卡片：可接列表（mode=open，带接单按钮）与我的订单（mode=mine）复用。
 * 事件：open（点卡片看详情）、accept（点接单，仅 open 模式）。
 */
Component({
  options: { styleIsolation: 'apply-shared' },

  properties: {
    order: { type: Object, value: {} },
    mode: { type: String, value: 'mine' },
    accepting: { type: Boolean, value: false }
  },

  data: {
    _pickup: '',
    _dropoff: '',
    _deadline: '',
    _remain: '',
    _statusText: '',
    _statusClass: '',
    _expired: false
  },

  observers: {
    order: function (o) {
      if (!o || !o._id) return;
      const expired = o.status === 'PENDING' && F.isExpired(o.deadlineAt);
      this.setData({
        _pickup: F.pointLabel(CONFIG.PICKUP_POINTS, o.pickupPoint),
        _dropoff: F.pointLabel(CONFIG.DROPOFF_POINTS, o.dropoffPoint),
        _deadline: F.formatDeadline(o.deadlineAt),
        _remain: F.remainText(o.deadlineAt),
        _statusText: expired ? '已过期' : CONFIG.STATUS_TEXT[o.status] || o.status,
        _statusClass: expired ? 'tag-expired' : F.statusClass(o.status),
        _expired: expired
      });
    }
  },

  methods: {
    onTap: function () {
      this.triggerEvent('open', { orderId: this.data.order._id });
    },
    onAccept: function () {
      if (this.data.accepting || this.data._expired) return;
      this.triggerEvent('accept', { orderId: this.data.order._id });
    }
  }
});