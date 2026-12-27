const cloud = require('wx-server-sdk');
const {makeHandler} = require('./handler');
const {makeCloudStore} = require('./store');

cloud.init({env: cloud.DYNAMIC_CURRENT_ENV});
const handle = makeHandler(makeCloudStore(cloud.database()));

exports.main = async event => {
  const {OPENID, APPID} = cloud.getWXContext();
  const expected = process.env.ORDER_APP_ID;
  const actor = APPID && (!expected || expected === APPID) ? OPENID : null;
  const result = await handle(event, actor);
  if (!result.ok) {
    const orderId = event && typeof event.orderId === 'string' &&
      /^[0-9a-f]{32}$/.test(event.orderId) ? event.orderId : undefined;
    console.warn(JSON.stringify({code: result.code, orderId}));
  }
  return result;
};
