const CONFIG = require('../../config/index');
const F = require('../../utils/format');
const idUtil = require('../../utils/id');
const orders = require('../../services/orders');
const draftSvc = require('../../services/draft');

const GREETING = '你好，我可以把一句话变成订单草稿。试试：「外卖到了东门，今天 18:40 前送到 3 栋楼下」。';

Page({
  onShow(){if (!require('../../services/profile').guard()) return;},
  data: {
    mockMode: CONFIG.MOCK_DRAFT,
    mode: 'manual', // manual | draft（draft = 队友 B 的一句话入口）
    pickupLabels: CONFIG.PICKUP_POINTS.map(function (p) { return p.label; }),
    dropoffLabels: CONFIG.DROPOFF_POINTS.map(function (p) { return p.label; }),
    pickupIndex: -1,
    dropoffIndex: -1,
    pickupValue: '',
    dropoffValue: '',
    pickupLabel: '',
    dropoffLabel: '',
    dateVal: '',
    timeVal: '',
    dateStart: '',
    dateEnd: '',
    deadlineText: '',
    remainPreview: '',
    errors: { pickup: '', dropoff: '', deadline: '' },
    formError: '',
    submitting: false,
    draftFilled: { pickupPoint: false, dropoffPoint: false, deadlineAt: false },
    chat: [{ role: 'agent', text: GREETING }],
    chatInput: '',
    resolving: false,
    requestId: ''
  },

  onLoad: function () {
    // 默认最晚送达：1 小时后，向上取整到 10 分钟
    const ts = Math.ceil((Date.now() + 3600 * 1000) / 600000) * 600000;
    const parts = F.splitISO(F.toISO8(new Date(ts)));
    this.setData({
      dateVal: parts.date,
      timeVal: parts.time,
      dateStart: F.dateStr8(0),
      dateEnd: F.dateStr8(7),
      requestId: idUtil.genRequestId()
    });
    this.refreshDeadline();
  },

  switchMode: function (e) {
    this.setData({ mode: e.currentTarget.dataset.mode });
  },

  onPickupChange: function (e) {
    const i = Number(e.detail.value);
    const p = CONFIG.PICKUP_POINTS[i];
    this.setData({
      pickupIndex: i,
      pickupValue: p.value,
      pickupLabel: p.label,
      'errors.pickup': '',
      'draftFilled.pickupPoint': false,
      formError: ''
    });
  },

  onDropoffChange: function (e) {
    const i = Number(e.detail.value);
    const p = CONFIG.DROPOFF_POINTS[i];
    this.setData({
      dropoffIndex: i,
      dropoffValue: p.value,
      dropoffLabel: p.label,
      'errors.dropoff': '',
      'draftFilled.dropoffPoint': false,
      formError: ''
    });
  },

  onDateChange: function (e) {
    this.setData({ dateVal: e.detail.value, 'errors.deadline': '', 'draftFilled.deadlineAt': false, formError: '' });
    this.refreshDeadline();
  },

  onTimeChange: function (e) {
    this.timeChosen=true;
    this.setData({ timeVal: e.detail.value, 'errors.deadline': '', 'draftFilled.deadlineAt': false, formError: '' });
    this.refreshDeadline();
  },

  currentDeadlineISO: function () {
    if (!this.data.timeVal) return null;
    return F.toISO8(F.buildDeadline(this.data.dateVal, this.data.timeVal));
  },

  refreshDeadline: function () {
    const iso = this.currentDeadlineISO();
    if (!iso) return;
    this.setData({ deadlineText: F.formatDeadline(iso), remainPreview: F.remainText(iso) });
  },

  validate: function () {
    const errors = { pickup: '', dropoff: '', deadline: '' };
    if (!this.data.pickupValue) errors.pickup = '请选择取餐点';
    if (!this.data.dropoffValue) errors.dropoff = '请选择交付点';
    const ts = Date.parse(this.currentDeadlineISO());
    if (isNaN(ts) || ts <= Date.now()) errors.deadline = '最晚送达时间需晚于当前时间';
    if (ts > Date.now()+604800000) errors.deadline='请选择未来七天内的时间';
    if (this.needsTime && !this.timeChosen) errors.deadline='请先选择送达时间';
    this.setData({ errors: errors });
    return !errors.pickup && !errors.dropoff && !errors.deadline;
  },

  onSubmit: function () {
    // 提交中禁用 + requestId 去重，双保险保证重复点击只生成一单
    if (this.data.submitting || this.data.resolving) return;
    if (!this.validate()) return;
    const key = 'pendingOrder:' + JSON.stringify([CONFIG.USE_MOCK,this.data.pickupValue,this.data.dropoffValue,this.currentDeadlineISO()]);
    const requestId = wx.getStorageSync(key) || idUtil.genRequestId();
    wx.setStorageSync(key,requestId);
    this.setData({ submitting: true, formError: '' });
    const that = this;
    orders
      .create({
        pickupPoint: this.data.pickupValue,
        dropoffPoint: this.data.dropoffValue,
        deadlineAt: this.currentDeadlineISO(),
        requestId
      })
      .then(function (res) {
        if (res.ok) {
          wx.removeStorageSync(key);
          wx.showToast({ title: '发布成功', icon: 'success' });
          const id = res.data.order._id;
          // 成功后进入详情，由详情页重新拉取订单
          setTimeout(function () {
            wx.redirectTo({ url: '/pages/detail/detail?orderId=' + id });
          }, 500);
        } else {
          // 失败保留表单与 requestId，重试由服务端去重
          that.setData({
            submitting: false,
            formError: res.message || CONFIG.ERROR_TEXT[res.code] || '发布失败，请重试'
          });
        }
      });
  },

  onChatInput: function (e) {
    this.setData({ chatInput: e.detail.value });
  },

  /** 当前表单值 → 草稿（传给 resolveDraft 做合并，缺项为 null） */
  formDraft: function () {
    const iso = this.currentDeadlineISO();
    const valid = Date.parse(iso) > Date.now();
    return {
      pickupPoint: this.data.pickupValue || null,
      dropoffPoint: this.data.dropoffValue || null,
      deadlineAt: valid && this.timeChosen ? iso : null
    };
  },

  onSendDraft: function () {
    const text = this.data.chatInput.trim();
    if (this.data.resolving || !text) return;
    const chat = this.data.chat.concat([{ role: 'user', text: text }]);
    this.setData({ chat: chat, chatInput: '', resolving: true });
    const that = this;
    draftSvc.resolveDraft({ text: text, draft: this.formDraft() }).then(function (res) {
      const chat2 = that.data.chat.slice();
      if (res.ok) {
        // 草稿只回填表单，绝不自动发单
        that.mergeDraft(res.data.draft);
        chat2.push({
          role: 'agent',
          text: res.data.question || '已为你填好草稿，请核对下方表单，确认无误后点「确认发布」。'
        });
      } else {
        chat2.push({
          role: 'agent',
          text: '暂时无法自动填写（' + (res.message || '服务异常') + '）。已保留你填好的内容，可稍后重试或手动填写。'
        });
      }
      that.setData({ chat: chat2, resolving: false });
    });
  },

  /** 把草稿合并进同一套表单，并标记“自动填写”供用户核对 */
  mergeDraft: function (d) {
    const patch = {};
    this.needsTime = !d.deadlineAt;
    this.timeChosen = !!d.deadlineAt;
    if (!d.deadlineAt) Object.assign(patch,{timeVal:'',deadlineText:'',remainPreview:'','draftFilled.deadlineAt':false});
    for (const key of ['pickup','dropoff']) {
      if (!d[key+'Point']) {
        patch[key+'Index']=-1;
        patch[key+'Value']='';
        patch[key+'Label']='';
        patch['draftFilled.'+key+'Point']=false;
      }
    }
    if (d.pickupPoint) {
      const i = CONFIG.PICKUP_POINTS.findIndex(function (p) { return p.value === d.pickupPoint; });
      if (i >= 0) {
        patch.pickupIndex = i;
        patch.pickupValue = d.pickupPoint;
        patch.pickupLabel = CONFIG.PICKUP_POINTS[i].label;
        patch['draftFilled.pickupPoint'] = true;
        patch['errors.pickup'] = '';
      }
    }
    if (d.dropoffPoint) {
      const i = CONFIG.DROPOFF_POINTS.findIndex(function (p) { return p.value === d.dropoffPoint; });
      if (i >= 0) {
        patch.dropoffIndex = i;
        patch.dropoffValue = d.dropoffPoint;
        patch.dropoffLabel = CONFIG.DROPOFF_POINTS[i].label;
        patch['draftFilled.dropoffPoint'] = true;
        patch['errors.dropoff'] = '';
      }
    }
    if (d.deadlineAt) {
      const parts = F.splitISO(d.deadlineAt);
      patch.dateVal = parts.date;
      patch.timeVal = parts.time;
      patch['draftFilled.deadlineAt'] = true;
      patch['errors.deadline'] = '';
    }
    this.setData(patch);
    this.refreshDeadline();
  }
});