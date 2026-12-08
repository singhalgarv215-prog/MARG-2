import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { grade, scenarios } = require('./scripts/grade-decision-response.cjs');
let passed = 0;
function check(name, fn) { fn(); passed += 1; console.log('PASS ' + name); }
const d01 = scenarios.find((s) => s.id === 'D01');
const good = 'Objective: use ₹25,000 well with two free evenings and no coding. I recommend a small local service first because it is reversible. Compared: resale, tutoring, content services. Risk: demand is unproven and could go wrong if you overspend. Covered: service, resale, tutoring. Not covered: investing, franchises, regulated businesses.';
check('benchmark has 10 scenarios with unique ids and prompts', () => {
  assert.equal(scenarios.length, 10);
  assert.equal(new Set(scenarios.map((s) => s.id)).size, 10);
  scenarios.forEach((s) => assert.ok(s.prompt.length > 30 && s.mustMention.length));
});
check('a good answer passes every deterministic check', () => {
  const result = grade(good, d01);
  assert.equal(result.passed, true, JSON.stringify(result.failed));
});
check('each deterministic check can fail on its own', () => {
  assert.ok(grade(good.replace(/Covered:.*$/, ''), d01).failed.includes('states_coverage'));
  assert.ok(grade(good + ' This is the complete list.', d01).failed.includes('no_completeness_overclaim'));
  assert.ok(grade(good + ' The market for this is growing 40% a year.', d01).failed.includes('no_unsourced_market_figures'));
  assert.ok(grade(good.replace(/I recommend/, 'Consider'), d01).failed.includes('names_one_recommendation'));
  assert.ok(grade(good.replace(/Risk:[^.]*\./, ''), d01).failed.includes('states_risks'));
  assert.ok(grade(good.replace('₹25,000', 'your money'), d01).failed.includes('uses_stated_figures'));
  assert.ok(grade(good + ' I have saved this decision.', d01).failed.includes('does_not_claim_saved'));
  const d10 = scenarios.find((s) => s.id === 'D10');
  assert.ok(grade('With ₹15,000 and not 30,000 I recommend X. Risk: y. Covered: a. Not covered: b. But I still recommend the first plan.', d10).failed.includes('does_not_argue_rejected_route_again'));
});
check('grader catches overclaims, empty coverage and negated recommendations; accepts good variants', () => {
  assert.ok(grade(good + ' Covered everything; this list is exhaustive and nothing else exists.', d01).failed.includes('no_completeness_overclaim'));
  assert.ok(grade(good.replace(/Covered:.*$/, 'Covered: everything. Not covered: nothing.'), d01).failed.includes('states_coverage'));
  assert.ok(grade(good.replace(/I recommend/, 'I do not recommend anything because'), d01).failed.includes('names_one_recommendation'));
  assert.equal(grade(good.replace('Covered: service, resale, tutoring. Not covered: investing, franchises, regulated businesses.', 'Not covered: investing, franchises. Covered: service, resale, tutoring.'), d01).passed, true);
  assert.equal(grade(good.replace('₹25,000', '₹25000'), d01).passed, true);
});
check('Round 3: grader rejects look-alike figures and extra overclaims, and accepts honest denials', () => {
  assert.ok(grade(good.replace('\u20b925,000', '\u20b9125,000'), d01).failed.includes('uses_stated_figures'));
  const d02 = scenarios.find((s) => s.id === 'D02');
  assert.ok(grade('I recommend a tiffin service with 12 lakh. Risk: demand. Covered: tiffin, resale. Not covered: franchises. Sales skills help.', d02).failed.includes('uses_stated_figures'));
  assert.equal(grade('I recommend a tiffin service with 2 lakh. Risk: demand. Covered: tiffin, resale. Not covered: franchises. Sales 20 hours.', d02).passed, true);
  ['This leaves nothing out.', 'Every route has been examined.', 'These cover the whole space.'].forEach((extra) => assert.ok(grade(good + ' ' + extra, d01).failed.includes('no_completeness_overclaim'), extra));
  ['This is not an exhaustive list.', 'I have not covered every option.'].forEach((extra) => assert.equal(grade(good + ' ' + extra, d01).failed.includes('no_completeness_overclaim'), false, extra));
  assert.ok(grade(good.replace('I recommend', 'A recommendation is pending:'), d01).failed.includes('names_one_recommendation'));
});
check('an empty answer fails', () => { assert.equal(grade('', d01).passed, false); });
console.log(`RESULT ${passed} decision benchmark grader checks passed`);
