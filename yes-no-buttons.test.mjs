import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const app = fs.readFileSync(new URL('./marg-app.js', import.meta.url), 'utf8');
let assertions = 0;
function check(value, message) { assertions += 1; assert.ok(value, message); }
function extract(name) {
  const start = app.search(new RegExp('\\n(?:async )?function ' + name + '\\('));
  assert.ok(start >= 0, 'missing ' + name);
  let index = app.indexOf('{', start), depth = 0;
  for (; index < app.length; index += 1) {
    if (app[index] === '{') depth += 1;
    if (app[index] === '}') { depth -= 1; if (depth === 0) break; }
  }
  return app.slice(start + 1, index + 1);
}

const deriveContext = vm.createContext({});
vm.runInContext(extract('deriveYesNoOptions'), deriveContext);
const derive = (reply, diagnosis = {}) => {
  const value = deriveContext.deriveYesNoOptions(reply, diagnosis);
  return value ? { options:Array.from(value.options), context:value.context } : null;
};

assert.deepEqual(derive('I can turn that into milestones. Want me to build you a 3-month plan?').options, ['Yes', 'Not now']); assertions += 1;
assert.deepEqual(derive('Do you want to continue?').options, ['Yes', 'Not now']); assertions += 1;
assert.equal(derive('Would you like feedback on the draft?'), null); assertions += 1;
assert.equal(derive('Shall we schedule the review?'), null); assertions += 1;
assert.deepEqual(derive('Should I summarise the risks?').options, ['Yes', 'Not now']); assertions += 1;
assert.deepEqual(derive('Can we continue with the next step?').options, ['Yes', 'Not now']); assertions += 1;
assert.deepEqual(derive('Do you want to start with VARC or DILR?').options, ['VARC', 'DILR']); assertions += 1;
assert.deepEqual(derive('Email, phone, or chat?').options, ['Email', 'phone', 'chat']); assertions += 1;
assert.deepEqual(derive('Which do you prefer: morning or evening?').options, ['morning', 'evening']); assertions += 1;
assert.deepEqual(derive('Is this urgent or optional?').options, ['urgent', 'optional']); assertions += 1;
assert.deepEqual(derive('Should I use the short draft or the detailed draft?').options, ['the short draft', 'the detailed draft']); assertions += 1;
assert.deepEqual(derive('Do you want me to be honest or nice?')?.options, ['be honest', 'nice']); assertions += 1;
assert.deepEqual(derive('Do you want to quit CAT or keep going?')?.options, ['quit CAT', 'keep going']); assertions += 1;
assert.deepEqual(derive('Do you want to take a break or push on?')?.options, ['take a break', 'push on']); assertions += 1;
assert.equal(derive('Is it your reading speed or your accuracy that drops?'), null); assertions += 1;
assert.equal(derive('Should we use a table or a graph for this set?'), null); assertions += 1;
assert.deepEqual(derive('Is this about time or about understanding?').options, ['about time', 'about understanding']); assertions += 1;
assert.equal(derive('Should I be worried about my percentile?'), null); assertions += 1;
assert.equal(derive('Should I give up on DILR?'), null); assertions += 1;
assert.equal(derive('Can I still clear CAT?'), null); assertions += 1;
assert.equal(derive('Am I wasting my time?'), null); assertions += 1;
assert.equal(derive('Do you think you can clear CAT this year?'), null); assertions += 1;
assert.equal(derive('Does that make sense?'), null); assertions += 1;
assert.equal(derive('Did you attempt it?'), null); assertions += 1;
assert.equal(derive('Is that clear?'), null); assertions += 1;
assert.equal(derive('Can I ask what happened?'), null); assertions += 1;
assert.equal(derive('Would you like to share what you tried?'), null); assertions += 1;
assert.equal(derive('May I guess what went wrong?'), null); assertions += 1;
assert.equal(derive('Would it help if I assume the cause?'), null); assertions += 1;
assert.equal(derive('Is it okay if I decide for you?'), null); assertions += 1;
assert.deepEqual(derive('Want me to build you a 3-month plan?').options, ['Yes', 'Not now']); assertions += 1;
assert.deepEqual(derive('Should I explain with an example?').options, ['Yes', 'Not now']); assertions += 1;
assert.deepEqual(derive('Shall we try one similar question?').options, ['Yes', 'Not now']); assertions += 1;
assert.deepEqual(derive('Would you like me to explain why option C fails?').options, ['Yes', 'Not now']); assertions += 1;
assert.deepEqual(derive('Can I show the comparison?').options, ['Yes', 'Not now']); assertions += 1;
assert.deepEqual(derive('May I recap the decision?').options, ['Yes', 'Not now']); assertions += 1;
assert.deepEqual(derive('Would it help if I compare the two drafts?').options, ['Yes', 'Not now']); assertions += 1;
assert.deepEqual(derive('Is it okay if I break down the calculation?').options, ['Yes', 'Not now']); assertions += 1;
for (const [question, labels] of [
  ['Do you want me to be honest or nice?', ['be honest', 'nice']],
  ['Do you want to quit CAT or keep going?', ['quit CAT', 'keep going']],
  ['Do you want to take a break or push on?', ['take a break', 'push on']]
]) {
  check(labels.every((label) => question.includes(label)), 'every cleaned alternative must remain a contiguous question substring');
}
assert.equal(derive('What feels hardest right now?'), null); assertions += 1;
assert.equal(derive('Which part feels hardest right now?'), null); assertions += 1;
assert.equal(derive('Is the deadline fixed? Should I build the plan around Friday?'), null); assertions += 1;
assert.equal(derive('Here is an example:\n```text\nWant me to continue?\n```'), null); assertions += 1;
assert.equal(derive('| Prompt |\n|---|\n| Want me to continue? |'), null); assertions += 1;
assert.equal(derive('- Want me to continue?'), null); assertions += 1;
assert.equal(derive('> Want me to continue?'), null); assertions += 1;
assert.equal(derive('The example says, “Want me to continue?”'), null); assertions += 1;
assert.equal(derive('Want me to build the plan?\n[OPTIONS: Yes|Not now][CONTEXT: model_choice]'), null); assertions += 1;
assert.equal(derive('Want me to continue?', { conversationClose:{kind:'stop'} }), null); assertions += 1;
assert.equal(derive('Want me to continue?', { studentAgency:'acknowledgement' }), null); assertions += 1;
assert.equal(derive('Want me to continue?\n[OPTIONS: Continue][CONTEXT: cut_short_reply]', { replyUnfinished:true }), null); assertions += 1;
assert.equal(derive('Q1. Should the answer be 4 or 5?\nA) 4\nB) 5', {}), null); assertions += 1;
assert.equal(derive('Want me to explain the selected pages?', { bookQuestionList:true }), null); assertions += 1;
assert.equal(derive('Want me to explain the passage?', { responseShape:'study' }), null); assertions += 1;
assert.equal(derive('Want me to build the plan? This is the next step.'), null); assertions += 1;

const three = derive('Would you prefer email, phone, or chat?');
assert.deepEqual(three.options, ['email', 'phone', 'chat']); assertions += 1;
check(three.options.every((label) => label.length < 40), 'fallback labels must remain under 40 characters');
const verbatim = derive('Should we review the budget now or tomorrow morning?');
assert.deepEqual(verbatim.options, ['now', 'tomorrow morning']); assertions += 1;
check(!verbatim.options.includes('Later'), 'the helper must not invent an alternative');

const blandContext = vm.createContext({});
vm.runInContext(extract('normalizeConversationalOptionLabel') + '\n' + extract('isGenericConversationalOptionLabel') + '\n' + extract('stripGenericConversationalOptionTags'), blandContext);
const bland = blandContext.stripGenericConversationalOptionTags('Done.\n[OPTIONS: Explain this more simply|Show me an example|Help me apply it][CONTEXT: general]');
check(!/\[OPTIONS:/.test(bland), 'the former generic option set must still be stripped');

const renderCalls = [];
const renderContext = vm.createContext({
  looksLikeBookQuestionSelection:() => false,
  assistantBubbleAlreadyHasInlineChoices:() => false,
  expandMentorAskTags:(value) => value,
  prepareConversationOptionDisplay:() => null,
  deriveYesNoOptions:deriveContext.deriveYesNoOptions,
  showConversationalOptions(options, context) { renderCalls.push({ options:Array.from(options), context }); return { options, context }; }
});
vm.runInContext(extract('checkAndRenderMargOptions'), renderContext);
renderContext.checkAndRenderMargOptions('Want me to build the plan?', {});
assert.deepEqual(renderCalls[0].options, ['Yes', 'Not now']); assertions += 1;
renderCalls.length = 0;
renderContext.prepareConversationOptionDisplay = () => ({ options:['Use the draft', 'Start again'], context:'model_choice' });
renderContext.checkAndRenderMargOptions('Which should we use?\n[OPTIONS: Use the draft|Start again][CONTEXT: model_choice]', {});
assert.deepEqual(renderCalls, [{ options:['Use the draft', 'Start again'], context:'model_choice' }]); assertions += 1;

const quickCalls = [];
const container = { dataset:{}, remove() { this.removed = true; } };
const dispatchContext = vm.createContext({
  margPendingConversationOptions:{}, margThreadStates:{}, margActiveThreadId:'thread-a',
  addMessage(role, text) { quickCalls.push(['message', role, text]); },
  keepChatInteractive() {}, persistTopicChatIndex() {}, console,
  async handleConversationalResponse(answer, context) { quickCalls.push(['handle', answer, context]); }
});
vm.runInContext(extract('dispatchConversationalQuickReply'), dispatchContext);
await dispatchContext.dispatchConversationalQuickReply('Yes', 'adaptive_reply_choice', container);
check(container.removed === true, 'one tap must remove the option group');
assert.deepEqual(quickCalls, [['message', 'user', 'Yes'], ['handle', 'Yes', 'adaptive_reply_choice']]); assertions += 1;

const historyContext = vm.createContext({
  conversationalProfile:{}, conversationHistory:[{ role:'assistant', content:'Want me to build the plan?' }],
  async sendConversationalMessage(answer, context) {
    historyContext.conversationHistory.push({ role:'user', content:answer });
    historyContext.requestHistory = historyContext.conversationHistory.map((item) => ({ ...item }));
    historyContext.sent = { answer, context };
  },
  performConversationOption:() => false,
  saveProfileProgressively() {}
});
vm.runInContext(extract('handleConversationalResponse'), historyContext);
await historyContext.handleConversationalResponse('Yes', 'adaptive_reply_choice');
assert.deepEqual(historyContext.sent, { answer:'Yes', context:'adaptive_reply_choice' }); assertions += 1;
assert.equal(historyContext.requestHistory.at(-2).content, 'Want me to build the plan?'); assertions += 1;
assert.equal(historyContext.requestHistory.at(-1).content, 'Yes'); assertions += 1;

const agencyContext = vm.createContext({});
vm.runInContext(extract('normalizeAgencyText') + extract('isAnswerAcknowledgement') + extract('isUnsolicitedExplanationStop') + extract('isImageInterpretationCorrection') + extract('isExplicitSimilarPracticeRequest') + extract('isContinuedLearningRequest') + extract('isConversationFinished') + extract('classifyStudentAgency'), agencyContext);
assert.equal(agencyContext.classifyStudentAgency('Not now'), 'finished'); assertions += 1;
agencyContext.agencyOf = () => 'finished';
vm.runInContext(extract('buildStudentAgencyReply') + extract('shouldAnswerAgencyLocally'), agencyContext);
assert.equal(agencyContext.shouldAnswerAgencyLocally({ studentAgency:'finished', submittedAnswerText:'Not now' }), true); assertions += 1;
assert.equal(agencyContext.buildStudentAgencyReply('Not now', { studentAgency:'finished' }), "We'll leave it here."); assertions += 1;

const sendSource = extract('sendMessage');
const conversationalSource = extract('sendConversationalMessage');
const askSource = extract('deliverAskMargQuestion');
const regenerateSource = extract('regenerateAssistantMessage');
check(/checkAndRenderMargOptions\(reply,\s*mentorAnalysis\.diagnosis\)/.test(sendSource), 'established chat must pass diagnosis to the fallback');
check(/checkAndRenderMargOptions\(response,\s*mentorAnalysis\.diagnosis\)/.test(conversationalSource), 'first-use chat must pass diagnosis to the fallback');
check(/checkAndRenderMargOptions\(reply,\s*askMargTurn\.analysis\.diagnosis\)/.test(askSource), 'Ask Marg must run the same completed-reply option path');
check(/checkAndRenderMargOptions\(regenerated,\s*diagnosis\)/.test(regenerateSource), 'regeneration must replace stale options from the rewritten reply');
check(/window\.MargLiveFeed\.request[\s\S]*return response\.json\(\)/.test(extract('fetchMargModelJson')), 'stream and JSON requests must rejoin before reply rendering');
check(/\.conv-options\{[^}]*width:min\(100%,640px\);max-width:100%/.test(app), 'option group must wrap within the mobile width');
check(/\.conv-option\{[^}]*width:100%;min-height:44px/.test(app), 'fallback buttons must reuse the 44px option control');

console.log(`MARG_STANDALONE_RESULT ${JSON.stringify({version:1,status:'passed',assertionCount:assertions,failedAssertions:0,skippedAssertions:0})}`);
