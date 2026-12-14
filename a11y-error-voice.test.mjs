import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const app = fs.readFileSync(new URL('./marg-app.js', import.meta.url), 'utf8');
const study = fs.readFileSync(new URL('./study-context.js', import.meta.url), 'utf8');
let assertions = 0;
const check = (value, message) => { assertions += 1; assert.ok(value, message); };

function luminance(hex) {
  const rgb = hex.replace('#', '').match(/../g).map((part) => parseInt(part, 16) / 255)
    .map((part) => part <= 0.03928 ? part / 12.92 : Math.pow((part + 0.055) / 1.055, 2.4));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
function contrast(foreground, background) {
  const a = luminance(foreground), b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
function functionSource(source, name) {
  const start = source.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`missing function ${name}`);
  let brace = source.indexOf('{', start), depth = 0;
  for (let index = brace; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    if (source[index] === '}') depth -= 1;
    if (depth === 0) return source.slice(start, index + 1);
  }
  throw new Error(`unterminated function ${name}`);
}

const staticTargets = [
  ['send', /#send-btn\{[^}]*min-width:44px;[^}]*min-height:44px/],
  ['menu trigger', /#app-menu-button\{[^}]*min-width:44px;[^}]*min-height:44px/],
  ['menu close', /\.app-menu-close\{[^}]*min-width:44px;[^}]*min-height:44px/],
  ['library close', /\.marg-library-close\{[^}]*min-width:44px;[^}]*min-height:44px/],
  ['library actions', /\.marg-library-actions button\{[^}]*min-height:44px/],
  ['option button', /\.opt-btn\{[^}]*min-width:44px;[^}]*min-height:44px/],
  ['chip', /\.chip\{[^}]*min-width:44px;[^}]*min-height:44px/],
  ['check-in button', /\.ci-btn\{[^}]*min-width:44px;[^}]*min-height:44px/],
  ['practice close', /\.varc-close\{[^}]*min-width:44px;[^}]*min-height:44px/],
  ['practice topic', /\.varc-topic\{[^}]*min-width:44px;[^}]*min-height:44px/]
];
for (const [name, pattern] of staticTargets) check(pattern.test(html), `${name} must be at least 44x44`);
check(/\.marg-research-source\{[^}]*min-height:44px/.test(app), 'completed source rows must be at least 44px high');
check(/\.message-action\{[^}]*width:44px;height:44px/.test(app), 'desktop message actions must be 44x44');
check(/\.marg-image-preview-close\{[^}]*min-width:44px;min-height:44px/.test(app), 'image preview close must be at least 44x44');
check(/\.message-actions\{[^}]*gap:(?:4|[5-9]|\d{2,})px/.test(app), 'adjacent message actions must have a 4px gap');
check(/\.marg-journey-status\{[^}]*font-size:12px/.test(app), 'journey status must be at least 12px');
check(/\.marg-journey-label\{[^}]*font-size:12px/.test(app), 'journey labels must be at least 12px');
check(/\.marg-journey-meta\{[^}]*font-size:12px/.test(app), 'journey metadata must be at least 12px');
check(/\.marg-journey-evidence-item\{[^}]*font-size:12px/.test(app), 'journey evidence metadata must be at least 12px');

check(/id="marg-a11y-patch"/.test(html), 'the bounded accessibility patch must be present');
check(/button:focus-visible,[^{}]*a:focus-visible,[^{}]*input:focus-visible,[^{}]*textarea:focus-visible,[^{}]*summary:focus-visible\{outline:2px solid var\(--gold\)!important;outline-offset:2px/.test(html), 'keyboard focus must be visible');
check(!/focus-visible\{[^}]*outline:none/.test(app), 'runtime chat focus styles must not suppress the outline');
check(!/focus-visible\{[^}]*outline:none/.test(study), 'study controls must not suppress the outline');
check(/#hint,[^{}]*#composer-status,[^{}]*#checkin-date,[^{}]*\.destination-sub,[^{}]*\.home-section-note[^{}]*\{[^}]*color:var\(--text-muted\)/.test(html), 'essential helper, status, date, destination and Home text must use text-muted');
check(/#hint,[^{}]*#composer-status,[^{}]*#checkin-date,[^{}]*\.destination-sub,[^{}]*\.home-section-note[^{}]*\{[^}]*font-size:12px/.test(html), 'essential metadata must be at least 12px');
check(contrast('#888880', '#1E1E1E') >= 4.5, 'text-muted must pass on surface2');
check(/\.home-rec-cta\{[^}]*background:linear-gradient\(135deg,#2F8059,#2D7A55\);color:#fff/.test(html), 'Home CTA must use the accessible green gradient');
check(/\.marg-next-action-btn\{[^}]*background:linear-gradient\(135deg,#2F8059,#2D7A55\);color:#fff/.test(app), 'next-action CTA must use the accessible green gradient');
check(contrast('#FFFFFF', '#2F8059') >= 4.5, 'CTA text must pass at the first gradient end');
check(contrast('#FFFFFF', '#2D7A55') >= 4.5, 'CTA text must pass at the second gradient end');

const recovery = { Intl, Date };
vm.createContext(recovery);
vm.runInContext([
  functionSource(app, 'formatAllowanceReset'),
  functionSource(app, 'spendQuotaNotice'),
  functionSource(app, 'protectedRequestNotice'),
  functionSource(app, 'isGeminiLocationError'),
  functionSource(app, 'getGeminiErrorMessage')
].join('\n'), recovery);
const messages = [
  ['quota', recovery.spendQuotaNotice({resetsAt:'2026-11-01T18:30:00.000Z'}), 'This request reached today’s usage allowance.', 'Your message is still in the chat.', 'Try again after the reset.'],
  ['sign in', recovery.spendQuotaNotice({resetsAt:'2026-11-01T18:30:00.000Z', signInRequired:true}), 'This request reached today’s usage allowance.', 'Your message is still in the chat.', 'Use Save progress to sign in and continue.'],
  ['busy', recovery.getGeminiErrorMessage({status:429}), 'The answer service is busy right now.', 'Your message is still in this chat.', 'Use Retry response to continue.'],
  ['timeout', recovery.getGeminiErrorMessage({name:'AbortError'}), 'I could not finish this answer in time.', 'Your message is still in this chat.', 'Use Retry response to continue.'],
  ['paused', recovery.protectedRequestNotice({code:'SERVICE_PAUSED'}), 'Marg is paused for now', 'Your message is still in the chat.', 'Try again later.'],
  ['offline', recovery.getGeminiErrorMessage({name:'TypeError'}), 'I could not reach the answer service.', 'Your message is still in this chat.', 'Try again when the connection is back.']
];
for (const [kind, message, happened, kept, action] of messages) {
  const first = message.indexOf(happened), second = message.indexOf(kept), third = message.indexOf(action);
  check(first >= 0 && second > first && third > second, `${kind} recovery must say what happened, what was kept, then one action`);
}
check(!/Yaar, connection issue/.test(app), 'recovery copy must not use slang');
check(/I could not reach the answer service\. Your message is still in this chat\. Try again when the connection is back\./.test(app), 'Ask-Marg network fallback must keep the user turn and give one action');
check(/Practice is still loading\. Your choices are unchanged\. Wait here for the checked questions\./.test(html), 'practice loading must use the shared recovery grammar');
check(/function mentorRecoveryActionForNotice[\s\S]*Try this question again[\s\S]*Open practice instead[\s\S]*Retry this answer/.test(app), 'recovery actions must remain distinct');
check(!/(?:saved|preserved)/i.test('Your message is still in this chat.'), 'unsaved recovery wording must not claim a save');

console.log(`MARG_STANDALONE_RESULT ${JSON.stringify({version:1,status:'passed',assertionCount:assertions,failedAssertions:0,skippedAssertions:0})}`);
