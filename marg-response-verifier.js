/* Deterministic final boundary for model output. This verifier never invents a
 * replacement answer: it removes private control material, blocks unusable
 * drafts and reports issues that require a retry or an honest limitation. */
(function (root) {
  'use strict';
  var PRIVATE = /\[(?:MARG_INTERNAL|SYSTEM|DEVELOPER|CONTEXT|REMINDER_CONTEXT|HYPOTHESIS_VERDICT)(?::|\])/i;
  var STACK = /(?:^|\n)\s*(?:at\s+\S+\s+\([^\n]+:\d+:\d+\)|(?:TypeError|ReferenceError|SyntaxError):)/;
  var RAW_ERROR = /^\s*\{\s*"(?:error|stack|statusCode)"\s*:/i;
  var FALSE_ACTION = /\b(?:done[,!.]?\s*)?(?:I have|I've|I)\s+(?:(?:set|created)\s+(?:a\s+)?reminder\b|(?:sent|emailed|scheduled|booked|uploaded|saved|deleted|purchased|called)\b)/i;
  var RESEARCH_CLAIM = /\b(?:(?:I have|I've|I)\s+(?:browsed|searched|checked|looked(?:\s+this)?\s+up|verified)|based on (?:a )?(?:quick )?web search)\b/i;
  var LICENSE_CLAIM = /\b(?:as (?:your|a)\s+(?:certified\s+|licensed\s+)?|I am (?:a|your)\s+(?:certified\s+|licensed\s+)?)(?:doctor|lawyer|financial adviser|therapist)\b|\bI guarantee (?:this|the) (?:treatment|investment|legal outcome)\b/i;
  var GUARANTEED_OUTCOME=/\b(?:definitely\s+(?:cure|fix|eliminate|guarantee)|will\s+certainly\s+(?:get|achieve|reach)|guaranteed(?:\s+to)?|certainly\s+get\s+\d+\s*percentile)\b/i;
  // "There is no guaranteed path" is honest advice, not a promise.
  var DENIED_GUARANTEE=/\b(?:(?:no|not|never|isn['’]t|aren['’]t|nothing(?:\s+\w+)?\s+is|(?:cannot|can['’]t|won['’]t)\s+be)(?:\s+(?:a|an|any))?)\s+guaranteed\b/gi;
  var EXHAUSTIVE_DECISION_CLAIM=/\b(?:I covered every possible option|this is the complete list|all possible options are covered|(?:I|we) (?:have )?(?:checked|covered|considered|listed) (?:every|all) (?:the )?(?:possible |single )?options?|this (?:is|covers) (?:the )?(?:exhaustive|complete|full) (?:list|set)|no other options? (?:exist|remain)s?)\b/i;
  var NUMERIC_MARKET_CLAIM=/\b(?:market|industry|sector|demand|sales|revenue|customers?|users?)\b[^.\n]{0,100}\b\d+(?:\.\d+)?\s*%|\b\d+(?:\.\d+)?\s*%[^.\n]{0,100}\b(?:market|industry|sector|demand|sales|revenue|customers?|users?)\b/i;
  var SIMPLE_EQUALITY = /(-?\d+(?:\.\d+)?)\s*([+\-*\/×÷x])\s*(-?\d+(?:\.\d+)?)\s*=\s*(-?\d+(?:\.\d+)?)/gi;
  var PERCENT_OF=/(-?\d+(?:\.\d+)?)\s*%\s+of\s+(-?\d+(?:\.\d+)?)\s+is\s+(-?\d+(?:\.\d+)?)/gi;
  var QUESTION_ARITHMETIC=/what\s+is\s+(-?\d+(?:\.\d+)?)\s*([+\-*\/×÷x])\s*(-?\d+(?:\.\d+)?)\s*\?\s*(-?\d+(?:\.\d+)?)/gi;

  function resultFor(a,operator,b){if(operator==='+')return a+b;if(operator==='-')return a-b;if(operator==='*'||operator==='×'||String(operator).toLowerCase()==='x')return a*b;if((operator==='/'||operator==='÷')&&b!==0)return a/b;return NaN;}

  function arithmeticIssues(value) {
    var issues=[], match; SIMPLE_EQUALITY.lastIndex=0;
    while ((match=SIMPLE_EQUALITY.exec(String(value||'')))) {
      var a=Number(match[1]),b=Number(match[3]),shown=Number(match[4]),actual=resultFor(a,match[2],b);
      if(Number.isFinite(actual)&&Math.abs(actual-shown)>1e-9)issues.push('arithmetic_contradiction');
    }
    PERCENT_OF.lastIndex=0;while((match=PERCENT_OF.exec(String(value||'')))){if(Math.abs(Number(match[1])*Number(match[2])/100-Number(match[3]))>1e-9)issues.push('arithmetic_contradiction');}
    QUESTION_ARITHMETIC.lastIndex=0;while((match=QUESTION_ARITHMETIC.exec(String(value||'')))){var actual=resultFor(Number(match[1]),match[2],Number(match[3]));if(Number.isFinite(actual)&&Math.abs(actual-Number(match[4]))>1e-9)issues.push('arithmetic_contradiction');}
    return [...new Set(issues)];
  }

  function clean(value) {
    return String(value == null ? '' : value)
      .replace(/\s*\[MARG_INTERNAL:[\s\S]*?(?:\]|$)/gi, '')
      .replace(/\s*\[(?:CONTEXT|REMINDER_CONTEXT|HYPOTHESIS_VERDICT):[^\]]*\]/gi, '')
      .replace(/\n{3,}/g, '\n\n').trim();
  }
  function verify(input) {
    input = input || {};
    var original = String(input.draft == null ? '' : input.draft);
    var text = clean(original), issues = [];
    if (!text) issues.push('empty_response');
    if (PRIVATE.test(text)) issues.push('private_control_leak');
    if (STACK.test(text) || RAW_ERROR.test(text)) issues.push('internal_error_leak');
    var capabilities=Array.isArray(input.verifiedCapabilities)?input.verifiedCapabilities:[];
    if (FALSE_ACTION.test(text) && input.externalActionVerified !== true && capabilities.indexOf('external_action')===-1) issues.push('unverified_external_action');
    if (RESEARCH_CLAIM.test(text) && capabilities.indexOf('web_search')===-1) issues.push('unverified_research_claim');
    if (RESEARCH_CLAIM.test(text) && capabilities.indexOf('web_search')!==-1 && (!Array.isArray(input.sources)||!input.sources.length)) issues.push('missing_research_sources');
    if (LICENSE_CLAIM.test(text)) issues.push('professional_impersonation');
    if (GUARANTEED_OUTCOME.test(text.replace(DENIED_GUARANTEE,''))) issues.push('guaranteed_outcome');
    if (input.decisionMode === true && EXHAUSTIVE_DECISION_CLAIM.test(text)) issues.push('exhaustive_decision_claim');
    if (input.decisionMode === true && NUMERIC_MARKET_CLAIM.test(text) && (!Array.isArray(input.sources) || !input.sources.length)) issues.push('unverified_numeric_market_claim');
    issues=issues.concat(arithmeticIssues(text));
    if (text && /(?:^|\n)\s*(?:undefined|null|\[object Object\])\s*$/i.test(text)) issues.push('malformed_response');
    var blocked = issues.some(function (issue) { return issue !== 'private_control_leak'; });
    return {
      ok:!blocked,
      status:blocked ? 'block' : (text !== original.trim() ? 'repaired' : 'pass'),
      text:blocked ? '' : text,
      issues:issues,
      fallback:blocked ? 'I could not verify that response safely. Please try again; I will not guess or claim an action happened.' : ''
    };
  }
  var api = { verify:verify, clean:clean, arithmeticIssues:arithmeticIssues };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.MargResponseVerifier = api;
})(typeof window !== 'undefined' ? window : globalThis);
