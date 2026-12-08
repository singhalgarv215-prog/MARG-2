import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const tools = require('./marg-tools.js');
const results = tools.runMargToolBoundaryTests();
assert.equal(results.filter(item => !item.passed).length, 0);
assert.equal(results.length, 9);

const denied = await tools.execute('follow_through', {}, { scopeKind:'general' }, { follow_through:async () => ({}) });
assert.equal(denied.status, 'blocked');
const complete = await tools.execute('follow_through', {}, { scopeKind:'general', explicitConsent:true, ownerId:'u', requestOwnerId:'u' }, { follow_through:async () => ({ id:'a1' }) });
assert.equal(complete.ok, true);
assert.equal(complete.verified, true);
assert.match(tools.serializeResult(complete), /BEGIN_UNTRUSTED_TOOL_RESULT/);
console.log('13/13 tool-boundary checks passed');
