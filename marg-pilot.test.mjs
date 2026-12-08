import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pilot = require('./marg-pilot.js');
const results = pilot.runMargPilotTests();
assert.equal(results.filter(item => !item.passed).length, 0);
assert.equal(results.length, 8);
assert.equal(pilot.event({ type:'unknown', at:'2026-12-01T10:00:00Z' }, { id:'p', adultConfirmed:true, consent:true, consentedAt:'2026-12-01T09:00:00Z' }).ok, false);
console.log('9/9 pilot-readiness checks passed');
