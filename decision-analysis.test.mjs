import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Decision = require('./marg-decision-engine.js');
let passed = 0;
function check(name, fn) { fn(); passed += 1; console.log('PASS ' + name); }

const option = (label, extra = {}) => Object.assign({ label, verdict: 'Fits the budget', benefit: 'Low start-up cost', dependency: 'A few free evenings', validate: ['Ask five people if they would pay'], risk: 'Demand is unproven', reversibility: 'high' }, extra);
const block = (extra = {}) => '[MARG_DECISION]' + JSON.stringify(Object.assign({ objective: 'Use 25000 rupees', constraints: ['budget 25000'], rejectedOptions: [], recommendedDirection: 'Local tutoring service', remainingRisks: ['Demand is unproven'], covered: ['services', 'resale'], notCovered: ['franchises', 'regulated businesses'], options: [option('Local tutoring service'), option('Resale of used books', { reversibility: 'medium' })] }, extra)) + '[/MARG_DECISION]';

check('the prompt contract asks for options, coverage and keeps the honesty label', () => {
  const prompt = Decision.promptContract('I have ₹25,000. What can I do with it? I have two free evenings.');
  assert.match(prompt, /"options"/);
  assert.match(prompt, /"covered"/);
  assert.match(prompt, /"notCovered"/);
  assert.match(prompt, /Illustrative comparison only/);
});

check('a block with options yields an analysis with coverage and bounded, cleaned options', () => {
  const result = Decision.inspectModelResponse('Here is my view.\n' + block());
  assert.equal(result.error, null);
  assert.equal(result.proposal.analysis.options.length, 2);
  assert.deepEqual(result.proposal.analysis.covered, ['services', 'resale']);
  assert.deepEqual(result.proposal.analysis.notCovered, ['franchises', 'regulated businesses']);
  assert.equal(result.proposal.analysis.options[0].reversibility, 'high');
  const many = Decision.inspectModelResponse(block({ options: Array.from({ length: 14 }, (_, i) => option('Option ' + i)) }));
  assert.equal(many.proposal.analysis.options.length, 8);
});

check('a block without options still works and has no analysis', () => {
  const result = Decision.inspectModelResponse('x ' + block({ options: undefined, covered: undefined, notCovered: undefined }));
  assert.equal(result.error, null);
  assert.equal(result.proposal.analysis, null);
});

check('options with market figures, guarantees or completeness claims are dropped, not shown', () => {
  [option('A', { benefit: 'The market is growing 40% a year' }), option('A', { verdict: 'A guaranteed win' }), option('A', { risk: 'This is the complete list of risks' }), option('A', { benefit: 'Salaries reach 12 lakh per year in this field' })]
    .forEach((bad) => {
      const result = Decision.inspectModelResponse(block({ options: [bad, option('B')] }));
      assert.equal(result.proposal.analysis, null, JSON.stringify(bad));
      assert.equal(result.error, null);
    });
});

check('fewer than two options never render a comparison', () => {
  const result = Decision.inspectModelResponse(block({ options: [option('Only one')] }));
  assert.equal(Decision.renderDecisionAnalysis(result.proposal.analysis, { recommended: 'Only one' }), '');
});

check('the analysis view is labelled illustrative, states coverage, marks the recommendation and escapes everything', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const result = Decision.inspectModelResponse(block({ options: [option('Local tutoring service'), option(evil, { benefit: evil }), option('Resale', { dependency: evil })], covered: [evil], notCovered: [evil] }));
  const html = Decision.renderDecisionAnalysis(result.proposal.analysis, { recommended: 'Local tutoring service' });
  assert.match(html, /Illustrative comparison only: not verified market research and not a guaranteed outcome/);
  assert.match(html, /Covered:/);
  assert.match(html, /Not covered:/);
  assert.match(html, /Marg.s recommendation/);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img/);
  assert.match(html, /data-label="Main risk"/);
});

check('the analysis is carried in the decision state and survives a merge with the previous proposal', () => {
  const ctx = { ownerId: 'u1', scope: { kind: 'general' }, threadId: 't1' };
  const result = Decision.inspectModelResponse(block());
  const merged = Decision.mergeProposalWithPrevious(null, result.proposal, ctx);
  const state = Decision.createDecisionState(Object.assign({ objective: merged.objective, constraints: merged.constraints, recommended: merged.recommendedDirection, analysis: merged.analysis }, ctx));
  assert.equal(state.analysis.options.length, 2);
  assert.equal(Decision.createDecisionState(ctx).analysis, null);
});

check('the page ships mobile card styles for the analysis table and wires the renderer', () => {
  const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
  assert.match(html, /\.marg-decision-table/);
  assert.match(html, /attr\(data-label\)/);
  const app = fs.readFileSync(new URL('./marg-app.js', import.meta.url), 'utf8');
  assert.match(app, /renderDecisionAnalysis\(/);
});

check('options carrying invented money, rate or multiplier figures are dropped, not shown as illustrative', () => {
  const bad = ['Earn ₹40,000 per month', '20 per cent of students convert', 'pays 50k monthly', '$5,000 a month is typical', 'growing 3x yearly', 'Rs. 30000 a month', 'about 12 lakh a year', 'twenty five percent more'];
  bad.forEach((text) => {
    const result = Decision.inspectModelResponse('View.\n' + block({ options: [option('Local tutoring service', { benefit: text }), option('Resale of used books')] }));
    assert.equal(result.error, null, text);
    assert.equal(result.proposal.analysis, null, 'should drop: ' + text);
  });
  const fine = Decision.inspectModelResponse('View.\n' + block({ options: [option('Local tutoring service', { benefit: 'Two evenings a week, uses skills you already have' }), option('Resale of used books')] }));
  assert.ok(fine.proposal.analysis, 'ordinary qualitative text with small counts is kept');
});

check('the recommendation badge goes on one row only, and on none when the match is ambiguous', () => {
  const rows = (html) => (html.match(/marg-decision-badge/g) || []).length;
  const a = { options: [option('Tutoring'), option('Freelance writing')], covered: [], notCovered: [] };
  assert.equal(rows(Decision.renderDecisionAnalysis(a, { recommended: 'Start with tutoring and keep freelance writing as backup' })), 0);
  assert.equal(rows(Decision.renderDecisionAnalysis(a, { recommended: 'Tutoring' })), 1);
  assert.equal(rows(Decision.renderDecisionAnalysis(a, { recommended: 'Start with tutoring' })), 1);
  assert.equal(rows(Decision.renderDecisionAnalysis(a, { recommended: 'Tutoring and freelance writing' })), 0);
  const sales = { options: [option('Sales'), option('Support')], covered: [], notCovered: [] };
  assert.equal(rows(Decision.renderDecisionAnalysis(sales, { recommended: 'Freelance sales outreach' })), 0);
  const html = Decision.renderDecisionAnalysis(a, { recommended: 'Tutoring' });
  assert.match(html, /marg-decision-pick[^>]*>[\s\S]*Tutoring/);
});

console.log(`RESULT ${passed} decision analysis checks passed`);
