import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const router = require('./marg-model-router.js');
const results = router.runMargModelRouterTests();
assert.equal(results.filter(item => !item.passed).length, 0);
assert.equal(results.length, 6);

const registry = [{ id:'only', provider:'p', enabled:true, approved:true, dataPolicyApproved:true,
  highStakesApproved:false, lanes:['fast'], capabilities:{}, contextTokens:1000, outputTokens:500, costClass:1, latencyClass:1 }];
assert.equal(router.route({ plan:{ assistanceLevel:'Mentor', stakesLevel:'high' }, registry }).ok, false);
assert.equal(router.route({ plan:{ assistanceLevel:'Quick' }, registry, request:{ minContextTokens:2000 } }).ok, false);
assert.equal(router.requirements({ hasImage:true }, {}).lane, 'vision');
console.log('9/9 model-router checks passed');
