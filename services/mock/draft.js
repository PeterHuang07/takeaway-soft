const config = require('../../config/index');
const rules = require('../rules');
exports.resolve = (text,base) => new Promise(done=>{
  setTimeout(()=>done({ok:true,data:rules.resolveDraft(text,base)}),config.MOCK_LATENCY_MS);
});
