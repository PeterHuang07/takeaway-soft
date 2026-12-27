/** 请求编号：发单去重用。同一表单重试沿用同一 requestId，成功后才换新 */
function genRequestId() {
  return 'req_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
}

module.exports = { genRequestId };