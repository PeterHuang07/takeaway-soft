const places = require('./places');
const CONFIG = {
  // true = 本地模拟数据（可在模拟器完整演示）；false = 走微信云开发
  USE_MOCK: true,
  // 仅控制一句话草稿，队友部署 agent 后切换
  MOCK_DRAFT: true,

  // 队友 A 提供的测试云环境 ID（USE_MOCK=false 时必填）
  CLOUD_ENV: 'your-test-env-id',

  // 云函数名约定（见 docs/对接说明.md）
  ORDERS_FUNCTION: 'orders', // 队友 A：订单后台
  AGENT_FUNCTION: 'agent', // 队友 B 经 A 云端接入：resolveDraft

  // 一句话填写超时（毫秒）。超时保留表单、不自动发单
  DRAFT_TIMEOUT_MS: 12000,
  // 模拟模式下的假延迟，便于看到加载态
  MOCK_LATENCY_MS: 350,

  // 取餐点（外卖 + 快递），value 为团队约定地点值
  PICKUP_POINTS: places.PICKUP_POINTS,
  DROPOFF_POINTS: places.DROPOFF_POINTS,
  STATUS_TEXT: {
    PENDING: '待接单',
    ACCEPTED: '已接单',
    PICKED_UP: '已取餐',
    COMPLETED: '已完成',
    CANCELLED: '已取消'
  },

  // 错误码 → 用户提示（与 A 的云函数错误约定一致）
  ERROR_TEXT: {
    ORDER_TAKEN: '已被接单',
    EXPIRED: '订单已过期',
    FORBIDDEN: '无权查看或操作该订单',
    INVALID_STATE: '订单状态已变化，请刷新',
    INVALID_INPUT: '请检查填写内容',
    NETWORK: '网络异常，请稍后重试',
    TIMEOUT: '请求超时，请稍后重试',
    BAD_RESPONSE: '返回数据异常，请稍后重试',
    NOT_IMPLEMENTED: '云端接口尚未部署（联调中）'
  }
};

module.exports = CONFIG;