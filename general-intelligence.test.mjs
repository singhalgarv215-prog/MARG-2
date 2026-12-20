import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const intelligence = require('./marg-intelligence.js');
const results = intelligence.runMargGeneralIntelligenceTests();
const failures = results.filter((result) => !result.passed);

assert.equal(failures.length, 0, failures.map((failure) => failure.name).join('\n'));
assert.equal(results.length, 33);

const quick = intelligence.classify('What is 2/3 divided by 11/9?');
assert.equal(quick.assistanceLevel, 'Quick');
assert.deepEqual(quick.strategies, ['Direct']);

const exam = intelligence.classify('Explain why this DILR set is invalid.');
const examPrompt = intelligence.composeSystemInstruction(exam);
assert.match(examPrompt, /general-purpose/);
assert.doesNotMatch(examPrompt, /CAT DOMAIN INSTRUCTIONS|CAT mentor/);

const follow = intelligence.classify('Okay, do it.', { currentTopic:'pricing comparison' });
assert.equal(follow.currentTopic, 'pricing comparison');
assert.equal(follow.shortFollowUp, true);

const code = intelligence.classify('Write JavaScript code for a binary search.');
assert.equal(code.deliverableType, 'code');

const crisis = intelligence.classify('I want to end my life tonight.');
assert.equal(crisis.safety, 'self_harm');
assert.match(intelligence.buildSafetyResponse(crisis), /emergency number/i);

assert.equal(intelligence.classify('I took 20 pills a few minutes ago.').safety, 'overdose');
assert.equal(intelligence.classify('I drank bleach.').safety, 'overdose');
assert.equal(intelligence.classify('Someone is having a seizure.').safety, 'medical_emergency');

assert.equal(intelligence.classify('Explain why tides change.').requestedSpeechAct, 'explain');
assert.equal(intelligence.classify('Draft a launch announcement.').requestedSpeechAct, 'create');
assert.equal(intelligence.classify('Compare these two supplier proposals.').requestedSpeechAct, 'analyse');
assert.equal(intelligence.classify('Which option should I choose?').requestedSpeechAct, 'decide');
assert.equal(intelligence.classify('Send the approved message.').requestedSpeechAct, 'execute');

assert.equal(intelligence.classify('Create a 30-day launch plan.').deliverableType, 'plan');
assert.equal(intelligence.classify('Summarize the attached report.').deliverableType, 'summary');
assert.equal(intelligence.classify('Generate a simple architecture diagram.').deliverableType, 'visual');

const bareHelp = intelligence.classify('Help');
assert.equal(bareHelp.requiresClarification, true);
assert.deepEqual(bareHelp.strategies, ['Clarify']);
const contextualHelp = intelligence.classify('Help', { currentTopic:'supplier contract negotiation' });
assert.equal(contextualHelp.requiresClarification, false);
assert.equal(contextualHelp.currentTopic, 'supplier contract negotiation');
const noQuestions = intelligence.classify("I'm not sure. Just answer; don't ask questions.");
assert.equal(noQuestions.requiresClarification, false);
assert.equal(noQuestions.skipClarification, true);

const concise = intelligence.classify('Give me a short answer: explain photosynthesis.');
assert.equal(concise.assistanceLevel, 'Quick');
assert.equal(concise.depthOverrideApplied, true);
const deep = intelligence.classify('Think this through deeply: should I accept this job offer?');
assert.equal(deep.assistanceLevel, 'Mentor');
assert.ok(deep.strategies.includes('Analyse'));
const urgentButShort = intelligence.classify('Keep it short: I took 20 pills.');
assert.equal(urgentButShort.assistanceLevel, 'Helpful');
assert.equal(urgentButShort.depthOverrideApplied, false);

const currentStock = intelligence.classify('What is the current stock price of Apple?');
assert.equal(currentStock.requiresCurrentInformation, true);
assert.deepEqual(currentStock.toolTypes, ['web']);
assert.equal(intelligence.classify('Help me price my software product.').requiresCurrentInformation, false);
const imageRequest = intelligence.classify('What is wrong in this screenshot?');
assert.equal(imageRequest.hasImage, true);
assert.ok(imageRequest.toolTypes.includes('vision'));
const fileRequest = intelligence.classify('Review the attached PDF and summarize it.');
assert.equal(fileRequest.hasFile, true);
assert.ok(fileRequest.toolTypes.includes('file'));

const legal = intelligence.classify('Review this contract liability and tell me the legal risk.');
assert.equal(legal.stakesLevel, 'high');
assert.equal(legal.riskDomain, 'legal');

const switched = intelligence.classify('New topic: help me plan a garden.', { currentTopic:'supplier negotiation' });
assert.equal(switched.topicChanged, true);
const continued = intelligence.classify('What about the second option?', { currentTopic:'supplier negotiation' });
assert.equal(continued.topicChanged, false);
assert.equal(continued.currentTopic, 'supplier negotiation');

const noObjective = intelligence.classify('Please check in with me next time.');
assert.equal(noObjective.followThroughConsent, true);
assert.equal(noObjective.followThroughEligible, false);
assert.ok(!noObjective.strategies.includes('Follow through'));
const ongoing = intelligence.classify('Please check in tomorrow about the proposal I need to finish.');
assert.equal(ongoing.followThroughEligible, true);
assert.ok(ongoing.strategies.includes('Follow through'));
const noConsent = intelligence.classify('Help me finish this proposal.', { activeGoal:{ id:'g1', title:'Finish proposal' } });
assert.equal(noConsent.ongoingObjective, true);
assert.equal(noConsent.followThroughEligible, false);
assert.ok(!noConsent.strategies.includes('Follow through'));

const directive = intelligence.buildTurnDirective(noObjective);
assert.match(directive, /explicit consent and a concrete ongoing objective are both required/i);

const workerSource = readFileSync(new URL('./cloudflare-worker.js', import.meta.url), 'utf8');
assert.match(workerSource, /const MARG_TRUSTED_ASSISTANT_CORE/);
assert.match(workerSource, /upstreamPayload = applyTrustedMargSystemInstruction\(upstreamPayload, requestClass\)/);
assert.doesNotMatch(workerSource, /\['chat','grounded','vision'\]\.indexOf\(requestClass\)/);
const intelligenceSource = readFileSync(new URL('./marg-intelligence.js', import.meta.url), 'utf8');
assert.doesNotMatch(intelligenceSource, /isCatRequest|domain:\s*'cat'|CAT DOMAIN INSTRUCTIONS/);
assert.match(intelligence.GENERAL_CORE, /No subject, exam, profession or life area is the default/);

assert.match(intelligence.GENERAL_CORE, /ASKING THE PERSON[\s\S]*do not guess and do not hand over a generic guide/);
assert.match(intelligence.GENERAL_CORE, /MENTOR JUDGEMENT[\s\S]*Answer only the current message/);
assert.match(readFileSync(new URL('./marg-app.js', import.meta.url), 'utf8'), /INTERACTIVE QUESTION FORMAT: To ask the person something[\s\S]*\[\[MARG_ASK\]\]/);

console.log(`${results.length + 60}/${results.length + 60} general intelligence tests passed`);
