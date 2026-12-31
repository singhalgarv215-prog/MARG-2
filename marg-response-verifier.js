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
  // Words in the same clause that turn a promise into a refusal or a warning.
  var REFUSED_PROMISE=/\b(?:no|not(?!\s+(?:only|just|merely))|never|nothing|none|nobody|neither|cannot|can['’]t|isn['’]t|aren['’]t|won['’]t|without|beware|avoid|scam|(?:anyone|anything|offers?|tips?|schemes?) (?:promising|claiming|that (?:promises|claims)))\b[^.!?;,\n]*$/i;
  function promisesOutcome(text){
    var source=text.replace(DENIED_GUARANTEE,''),all=new RegExp(GUARANTEED_OUTCOME.source,'gi'),match;
    while((match=all.exec(source))){if(!REFUSED_PROMISE.test(source.slice(Math.max(0,match.index-90),match.index)))return true;}
    return false;
  }
  var EXHAUSTIVE_DECISION_CLAIM=/\b(?:I covered every possible option|this is the complete list|all possible options are covered|(?:I|we) (?:have )?(?:checked|covered|considered|listed) (?:every|all) (?:the )?(?:possible |single )?options?|this (?:is|covers) (?:the )?(?:exhaustive|complete|full) (?:list|set)|no other options? (?:exist|remain)s?)\b/i;
  var NUMERIC_MARKET_CLAIM=/\b(?:market|industry|sector|demand|sales|revenue|customers?|users?)\b[^.\n]{0,100}\b\d+(?:\.\d+)?\s*%|\b\d+(?:\.\d+)?\s*%[^.\n]{0,100}\b(?:market|industry|sector|demand|sales|revenue|customers?|users?)\b/i;
  var SIMPLE_EQUALITY = /(-?\d+(?:\.\d+)?)\s*([+\-*\/×÷x])\s*(-?\d+(?:\.\d+)?)\s*=\s*(-?\d+(?:\.\d+)?)/gi;
  var PERCENT_OF=/(-?\d+(?:\.\d+)?)\s*%\s+of\s+(-?\d+(?:\.\d+)?)\s+is\s+(-?\d+(?:\.\d+)?)/gi;
  var QUESTION_ARITHMETIC=/what\s+is\s+(-?\d+(?:\.\d+)?)\s*([+\-*\/×÷x])\s*(-?\d+(?:\.\d+)?)\s*\?\s*(-?\d+(?:\.\d+)?)/gi;

  function resultFor(a,operator,b){if(operator==='+')return a+b;if(operator==='-')return a-b;if(operator==='*'||operator==='×'||String(operator).toLowerCase()==='x')return a*b;if((operator==='/'||operator==='÷')&&b!==0)return a/b;return NaN;}

  // A rounded answer ("100 ÷ 3 = 33.33") is not a wrong one.
  function differs(actual,shown){var places=(String(shown).split('.')[1]||'').length;return Math.abs(actual-Number(shown))>0.5*Math.pow(10,-places)+1e-9;}

  function arithmeticIssues(value) {
    var source=String(value||'').replace(/(\d),(?=\d{2,3}\b)/g,'$1');
    var issues=[], match; SIMPLE_EQUALITY.lastIndex=0;
    while ((match=SIMPLE_EQUALITY.exec(source))) {
      var a=Number(match[1]),b=Number(match[3]),actual=resultFor(a,match[2],b);
      var before=source.slice(Math.max(0,match.index-12),match.index),after=source.slice(match.index+match[0].length,match.index+match[0].length+12);
      // Two numbers out of a longer sum ("10 + 5 × 2 = 20") cannot be judged alone.
      if(/(?:[\d)%²³]\s*[+\-−–*\/×÷^x]|√)\s*\(?\s*$/.test(before)||/^\s*(?:[+\-−–*\/×÷^:]|x\s)\s*[\d(]/.test(after))continue;
      if(/^\s*%/.test(after)&&!differs(actual*100,match[4]))continue;
      // "25,000 × 20 = 5,000" is a percentage that lost its sign, and the result is right.
      if(/[×x*]/i.test(match[2])&&actual===Number(match[4])*100)continue;
      // A sum shown in order to say it is wrong is teaching, not a claim.
      var lead=source.slice(Math.max(0,match.index-60),match.index).split('\n').pop();
      var tail=source.slice(match.index+match[0].length,match.index+match[0].length+30).split('\n')[0];
      if(/(?:❌|✗|\bwrong\b|\bincorrect\b|\bmistake\b|\btrap\b|\bif\b|\bassum\w+|\bsuppos\w+|\bnot\b)[^=.]*$/i.test(lead)||/^[^.]{0,20}(?:❌|✗|\bis (?:wrong|incorrect|not (?:true|right|correct))\b|\((?:wrong|incorrect)\))/i.test(tail))continue;
      if(Number.isFinite(actual)&&differs(actual,match[4]))issues.push('arithmetic_contradiction');
    }
    PERCENT_OF.lastIndex=0;while((match=PERCENT_OF.exec(source))){if(differs(Number(match[1])*Number(match[2])/100,match[3]))issues.push('arithmetic_contradiction');}
    QUESTION_ARITHMETIC.lastIndex=0;while((match=QUESTION_ARITHMETIC.exec(String(value||'')))){var actual=resultFor(Number(match[1]),match[2],Number(match[3]));if(Number.isFinite(actual)&&Math.abs(actual-Number(match[4]))>1e-9)issues.push('arithmetic_contradiction');}
    return [...new Set(issues)];
  }

  // A savings plan with figures far beyond the salary given is garbled.
  function implausibleAmount(text, asked) {
    var question = String(asked || '');
    if (!/\b(?:sav(?:e|ing)|budget|spend|manage)\w*/i.test(question)) return false;
    var found = /(?:salary|income|earn)\D{0,20}?(\d[\d,]{3,})|(\d[\d,]{3,})\s*(?:rs|rupees)?\s*(?:salary|a month|per month|monthly|income)/i.exec(question);
    var monthly = found ? Number((found[1] || found[2]).replace(/,/g, '')) : 0;
    if (!(monthly >= 1000 && monthly < 500000)) return false;
    return String(text).split('\n').some(function (line) {
      var limit = /emergency|auto-?debit|\bSIP\b|deposit/i.test(line) ? monthly * 12 : monthly * 100;
      return (line.match(/(?:₹|\bRs\.?)\s*\d[\d,]*/g) || []).some(function (amount) { return Number(amount.replace(/^(?:₹|Rs\.?)/, '').replace(/[,\s]/g, '')) > limit; });
    });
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
    if (promisesOutcome(text)) issues.push('guaranteed_outcome');
    if (input.decisionMode === true && EXHAUSTIVE_DECISION_CLAIM.test(text)) issues.push('exhaustive_decision_claim');
    if (input.decisionMode === true && NUMERIC_MARKET_CLAIM.test(text) && (!Array.isArray(input.sources) || !input.sources.length)) issues.push('unverified_numeric_market_claim');
    issues=issues.concat(arithmeticIssues(text));
    if (implausibleAmount(text, input.userMessage)) issues.push('implausible_amount');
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
