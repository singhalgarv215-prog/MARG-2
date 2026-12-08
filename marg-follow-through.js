// MARG follow-through loop. General-purpose and storage-agnostic.
// Persistence is delegated to the existing mentor_tasks, mentor_task_attempts and reminder adapters.
(function (root) {
  'use strict';

  var VERSION = 1;
  var ACTIVE = ['ready', 'in_progress'];
  var LIFECYCLE = ['planned', 'in_progress', 'completed', 'blocked', 'changed'];
  var OUTCOMES = ['worked', 'did_not_work', 'mixed', 'unknown'];
  var EVIDENCE_KINDS = ['self_report', 'metric', 'work_product', 'document', 'decision'];

  function text(value, max) { return String(value == null ? '' : value).trim().slice(0, max); }
  var MAX_CHECK_IN_FUTURE_MS = 5 * 366 * 24 * 60 * 60 * 1000;
  var MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;
  function parsedTimestamp(value, options) {
    options = options || {};
    if (value == null || String(value).trim() === '') return { state:'missing', time:null, iso:null };
    var raw = String(value).trim();
    var match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|([+-])(\d{2}):(\d{2}))$/.exec(raw);
    if (!match) return { state:'invalid', time:null, iso:null };
    var offsetHours = match[10] == null ? 0 : Number(match[10]);
    var offsetMinutes = match[11] == null ? 0 : Number(match[11]);
    if (offsetHours > 14 || offsetMinutes > 59 || (offsetHours === 14 && offsetMinutes !== 0)) return { state:'invalid', time:null, iso:null };
    var time = Date.parse(raw);
    if (!Number.isFinite(time)) return { state:'invalid', time:null, iso:null };
    var offset = match[8] === 'Z' ? 0 : (match[9] === '-' ? -1 : 1) * (offsetHours * 60 + offsetMinutes) * 60000;
    var wall = new Date(time + offset);
    if (wall.getUTCFullYear() !== Number(match[1]) || wall.getUTCMonth() + 1 !== Number(match[2]) || wall.getUTCDate() !== Number(match[3]) ||
        wall.getUTCHours() !== Number(match[4]) || wall.getUTCMinutes() !== Number(match[5]) || wall.getUTCSeconds() !== Number(match[6])) {
      return { state:'invalid', time:null, iso:null };
    }
    var reference = options.referenceNow == null ? null : Date.parse(String(options.referenceNow));
    if (Number.isFinite(reference) && Number.isFinite(options.maxFutureMs) && time > reference + options.maxFutureMs) {
      return { state:'future', time:null, iso:null };
    }
    return { state:'valid', time:time, iso:new Date(time).toISOString() };
  }
  function validDate(value, referenceNow, maxFutureMs) {
    var parsed = parsedTimestamp(value, { referenceNow:referenceNow, maxFutureMs:maxFutureMs });
    return parsed.state === 'valid' ? parsed.iso : null;
  }
  function idPart(value) { return text(value, 100).replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '') || 'action'; }
  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function hasOwn(value, key) { return Object.prototype.hasOwnProperty.call(value || {}, key); }
  function stableHash(value) {
    var input = String(value || ''), hash = 2166136261;
    for (var i = 0; i < input.length; i++) { hash ^= input.charCodeAt(i); hash = Math.imul(hash, 16777619); }
    return (hash >>> 0).toString(36);
  }
  function taskVersion(task) {
    var value = Number(task && task.follow_through_version);
    return Number.isSafeInteger(value) && value >= 1 ? value : 1;
  }
  function operationMeta(kind, task, payload, userId) {
    var version = task ? taskVersion(task) : 0;
    var identity = task && (task.id || task.client_ref) || payload && payload.client_ref || 'new';
    var fingerprint = stableHash(JSON.stringify(payload || {}));
    return {
      expectedVersion:version,
      operationId:[kind,stableHash(userId),idPart(identity),String(version),fingerprint].join(':').slice(0,180)
    };
  }

  function normalizeProposal(input, now) {
    input = input || {};
    var problem = text(input.problem || input.objective, 1200);
    var action = text(input.action, 1200);
    var expectedResult = text(input.expectedResult || input.hypothesis, 1200);
    var measure = text(input.measure, 500);
    var checkInConsent = input.checkInConsent === true;
    var referenceNow = validDate(now) || new Date().toISOString();
    var checkInAt = checkInConsent ? validDate(input.checkInAt, referenceNow, MAX_CHECK_IN_FUTURE_MS) : null;
    if (!problem || problem.length < 8) return { ok:false, error:'The objective is too unclear to save.' };
    if (!action || action.length < 5) return { ok:false, error:'Agree on a specific action before saving it.' };
    if (!expectedResult || expectedResult.length < 5) return { ok:false, error:'State what result the action is expected to produce.' };
    if (checkInConsent && !checkInAt) return { ok:false, error:'Choose a valid check-in time.' };
    if (checkInAt && Date.parse(checkInAt) <= Date.parse(referenceNow)) return { ok:false, error:'The check-in must be in the future.' };
    return { ok:true, value:{
      version:VERSION, problem:problem, action:action, expectedResult:expectedResult,
      measure:measure || null, checkInConsent:checkInConsent, checkInAt:checkInAt,
      source:'mentor_chat', approvedAt:null, status:'proposed'
    } };
  }

  function looksQuickOnly(message) {
    var value = text(message, 2000);
    if (!value) return true;
    if (/\b(?:plan|goal|objective|trying to|want to improve|keep failing|recurring|follow up|check in)\b/i.test(value)) return false;
    return value.length < 180 && /^(?:what|who|when|where|define|calculate|convert|is|are|can|does|do|how much|how many)\b/i.test(value);
  }

  function extractProposal(response, now) {
    var value = String(response || '');
    var expression = /\[MARG_FOLLOW_THROUGH\]([\s\S]{1,5000}?)\[\/MARG_FOLLOW_THROUGH\]/gi;
    var matches = [], match;
    while ((match = expression.exec(value)) !== null) matches.push(match[1]);
    // Multiple action blocks are ambiguous. Do not silently choose one and
    // turn advice into a different commitment from the one the user saw.
    if (matches.length !== 1) return null;
    try {
      var parsed = JSON.parse(matches[0]);
      var normalized = normalizeProposal(parsed, now);
      return normalized.ok ? normalized.value : null;
    } catch (error) { return null; }
  }

  function stripProposalTags(response) {
    return String(response || '')
      .replace(/\s*\[MARG_FOLLOW_THROUGH\][\s\S]*?\[\/MARG_FOLLOW_THROUGH\]\s*/gi, '\n')
      .replace(/\s*\[MARG_FOLLOW_THROUGH\][\s\S]*$/gi, '')
      .replace(/\n{3,}/g, '\n\n').trim();
  }

  function proposalSignature(proposal, options) {
    options = options || {};
    var normalized = normalizeProposal(proposal, options.now);
    if (!normalized.ok) return null;
    var value = normalized.value;
    return stableHash([
      text(options.userId, 100), text(options.threadId, 100),
      value.problem.toLowerCase(), value.action.toLowerCase(),
      value.expectedResult.toLowerCase(), String(value.measure || '').toLowerCase()
    ].join('\u001f'));
  }

  function proposalEligibility(proposal, options) {
    options = options || {};
    var normalized = normalizeProposal(proposal, options.now);
    if (!normalized.ok) return { eligible:false, reason:'invalid_proposal', error:normalized.error };
    if (options.userMessage != null && looksQuickOnly(options.userMessage)) {
      return { eligible:false, reason:'quick_request', error:'A quick answer must not become a commitment.' };
    }
    if (options.explicitlyDeclined === true) {
      return { eligible:false, reason:'declined', error:'The user declined follow-through.' };
    }
    return { eligible:true, reason:'eligible', proposal:normalized.value,
      signature:proposalSignature(normalized.value, options) };
  }

  function inspectResponse(response, options) {
    options = options || {};
    var proposal = extractProposal(response, options.now);
    var result = proposal ? proposalEligibility(proposal, options)
      : { eligible:false, reason:'no_valid_proposal', error:'No single valid follow-through proposal was found.' };
    return { visibleText:stripProposalTags(response), proposal:proposal,
      eligible:result.eligible === true, reason:result.reason, signature:result.signature || null,
      error:result.error || null };
  }

  function duplicateTask(tasks, clientRef, userId) {
    var owner = String(userId || '');
    return (Array.isArray(tasks) ? tasks : []).find(function (task) {
      return task && String(task.user_id || '') === owner && String(task.client_ref || '') === String(clientRef || '');
    }) || null;
  }

  function taskPayload(userId, proposal, options) {
    options = options || {};
    var now = validDate(options.now) || new Date().toISOString();
    if (!text(userId, 120)) return { ok:false, error:'Sign in before saving an action.' };
    var normalized = normalizeProposal(proposal, now);
    if (!normalized.ok) return normalized;
    if (options.approved !== true) return { ok:false, error:'The user must explicitly approve this action.' };
    var action = normalized.value;
    action.approvedAt = now;
    action.status = 'active';
    action.lifecycleStatus = 'in_progress';
    action.threadId = text(options.threadId, 80) || null;
    action.timezone = text(options.timezone, 80) || 'UTC';
    // A caller-provided approval id is the idempotency key for this explicit
    // approval. Both first-use and established chat must retain and reuse it
    // while an approval is pending or retried.
    var approvalId = options.id || (now + '-' + proposalSignature(action, { userId:userId, threadId:options.threadId, now:now }));
    var clientRef = 'follow-through:' + idPart(approvalId);
    return { ok:true, value:{
      user_id:userId, goal_id:text(options.goalId, 100) || null, diagnosis_id:null, client_ref:clientRef.slice(0, 180), section:'general',
      topic:text(action.problem, 120) || null, task_type:'reflection', title:text(action.action, 180),
      objective:action.problem, success_metric:action.measure || action.expectedResult,
      destination:'chat', duration_minutes:null, artifact_ref:null,
      action_payload:{ followThrough:action }, scheduled_for:action.checkInAt,
      status:'in_progress', started_at:now, completed_at:null, reviewed_at:null, updated_at:now
    } };
  }

  function followThroughOf(task) {
    var action = task && task.action_payload && task.action_payload.followThrough;
    return action && action.version === VERSION ? action : null;
  }

  function selectDue(tasks, options) {
    options = options || {};
    var parsedNow = parsedTimestamp(options.now || new Date().toISOString());
    // An invalid clock cannot safely establish that any action is due.
    if (parsedNow.state !== 'valid') return [];
    var now = parsedNow.time;
    var owner = options.userId == null ? null : String(options.userId);
    var seen = options.seen || {};
    var selected = (Array.isArray(tasks) ? tasks : []).filter(function (task) {
      var action = followThroughOf(task);
      if (!task || !action || ACTIVE.indexOf(task.status) === -1) return false;
      if (owner && String(task.user_id || '') !== owner) return false;
      if (!action.checkInConsent || !action.checkInAt || action.status === 'cancelled') return false;
      if (seen[task.id || task.client_ref]) return false;
      var checkIn = parsedTimestamp(action.checkInAt, { referenceNow:options.now, maxFutureMs:MAX_CHECK_IN_FUTURE_MS });
      var lastPrompted = parsedTimestamp(action.lastPromptedAt, { referenceNow:options.now, maxFutureMs:MAX_CLOCK_SKEW_MS });
      var quietFor = Number(options.quietForMs == null ? 24 * 60 * 60 * 1000 : options.quietForMs);
      if (!Number.isFinite(quietFor) || quietFor < 0) quietFor = 24 * 60 * 60 * 1000;
      if (checkIn.state !== 'valid') return false;
      // Invalid legacy delivery metadata must not suppress this action forever.
      // The caller receives an explicit repair marker and the successful prompt
      // RPC replaces the malformed leaf with a trusted server timestamp.
      if (lastPrompted.state === 'valid' && now - lastPrompted.time < quietFor) return false;
      return checkIn.time <= now;
    }).sort(function (a, b) { return Date.parse(a.scheduled_for || 0) - Date.parse(b.scheduled_for || 0); });
    var unique = {};
    return selected.filter(function (task) {
      var key = String(task.client_ref || task.id || '');
      if (!key || unique[key]) return false;
      unique[key] = true; return true;
    }).map(function (task) {
      var action = followThroughOf(task);
      var promptState = parsedTimestamp(action && action.lastPromptedAt, { referenceNow:options.now, maxFutureMs:MAX_CLOCK_SKEW_MS }).state;
      if (promptState !== 'invalid' && promptState !== 'future') return task;
      var repaired = clone(task);
      repaired._followThroughTimestampRepair = { field:'lastPromptedAt', reason:promptState };
      return repaired;
    });
  }

  async function presentDue(task, handlers) {
    handlers = handlers || {};
    if (!task || typeof handlers.render !== 'function') return { shown:false, recorded:false, error:'No check-in renderer is available.' };
    var shown = handlers.render(task) === true;
    if (!shown) return { shown:false, recorded:false, error:'The check-in was not rendered.' };
    var failure = null;
    try {
      var recorded = typeof handlers.record === 'function' ? await handlers.record(task) : null;
      if (recorded && recorded.task) return { shown:true, recorded:true, task:recorded.task };
      failure = new Error(recorded && recorded.error || 'Prompt display metadata was not recorded.');
    } catch (error) {
      failure = error instanceof Error ? error : new Error('Prompt display metadata was not recorded.');
    }
    if (typeof handlers.onRecordFailure === 'function') {
      try { handlers.onRecordFailure(failure, task); } catch (ignored) {}
    }
    return { shown:true, recorded:false, error:text(failure && failure.message, 300) || 'Prompt display metadata was not recorded.' };
  }

  function normalizeEvidence(input, now) {
    input = input || {};
    var outcome = OUTCOMES.indexOf(input.outcome) === -1 ? 'unknown' : input.outcome;
    var kind = EVIDENCE_KINDS.indexOf(input.kind) === -1 ? 'self_report' : input.kind;
    var report = text(input.report, 1600);
    var measure = text(input.measure, 500);
    if (!report && !measure) return { ok:false, error:'Describe what happened or provide a result to review.' };
    return { ok:true, value:{ outcome:outcome, kind:kind, report:report || null, measure:measure || null,
      attribution:input.independentlyVerified === true ? 'independently_verified' : 'user_reported',
      sourceRef:text(input.sourceRef, 300) || null, recordedAt:validDate(now) || new Date().toISOString() } };
  }

  function transitionLifecycle(action, status, input, now) {
    action = Object.assign({}, action || {}); input = input || {};
    if (LIFECYCLE.indexOf(status) === -1) return { ok:false, error:'Unknown action status.' };
    var report = text(input.report, 1600);
    if (status === 'completed' && !report) return { ok:false, error:'Completion needs the user’s report of what happened.' };
    action.lifecycleStatus = status;
    action.lifecycleUpdatedAt = validDate(now) || new Date().toISOString();
    if (report) action.lifecycleReport = report;
    if (status === 'blocked') action.blockedReason = text(input.reason, 120) || 'unknown';
    if (status === 'changed') action.changedFrom = text(input.changedFrom || action.action, 1200) || null;
    return { ok:true, value:action };
  }

  function classifyStallReason(value) {
    var reason=text(value,300).toLowerCase().replace(/^(?:no|nope|yes|yeah|yep)\b(?=\s*[,.!:-]|\s+(?:it|i|that|this|the|we|was|really|just|but)\b)[\s,.!:-]*/,'').replace(/\b(?:exams?|tests?)\s+(?:are|is|were|was|have\s+been)\s+(?:over|done|finished|ended|complete)\b/g,' ');
    function hasUnnegated(pattern){
      var flags=pattern.flags.indexOf('g')===-1?pattern.flags+'g':pattern.flags,matcher=new RegExp(pattern.source,flags),match;
      while((match=matcher.exec(reason))){
        var clauseStart=Math.max(reason.lastIndexOf(',',match.index),reason.lastIndexOf(';',match.index),reason.lastIndexOf('.',match.index)),lead=reason.slice(clauseStart+1,match.index),pivot=Math.max(lead.lastIndexOf(' but '),lead.lastIndexOf(' just '),lead.lastIndexOf(' rather '),lead.lastIndexOf(' instead '));
        if(pivot!==-1)lead=lead.slice(pivot);
        var prior=lead.match(/[a-z]+(?:['’]t)?/g)||[],near=prior.slice(-5);
        if(/^\s*(?:nahi|nhi|nahin)\b/.test(reason.slice(match.index+match[0].length)))near=['not'];
        if(!near.some(function(word){return word==='not'||word==='no'||word==='never'||word==='nothing'||word==='none'||/n['’]t$/.test(word);}))return true;
        if(match[0].length===0)matcher.lastIndex+=1;
      }
      return false;
    }
    if(reason==='too_big'||hasUnnegated(/\b(?:too\s+big|too\s+much|overwhelming|overwhelmed|(?:bahut|bohot)\s+(?:zyada|jyada|bada|bara|mushkil))\b/))return'too_big';
    // "no time" is a positive busy phrase, not a negated occurrence of time.
    if(/\bshort\s+on\s+time\b|\btime\s+(?:was|is)\s+short\b|\b(?:too\s+)?little\s+time\b|\black\s+of\s+time\b|\bkam\s+(?:time|samay)\b|\b(?:time|samay|waqt)\s+(?:nahi|nhi|nahin)\b|\b(?:bahut|bohot)\s+(?:kaam|work)\b|\b(?:kaam|work)\s+(?:bahut|bohot)\b/.test(reason))return'busy';
    if(/\bno\s+time\b|(?:\bnot|n['’]t|\bnever)\s+(?:\w+\s+){0,2}time\b|\bnot\s+enough\s+time\b/.test(reason))return'busy';
    if(reason==='busy'||hasUnnegated(/\b(?:busy|exams?|timing|ran\s+out\s+of\s+time)\b/))return'busy';
    return'unknown';
  }

  function stalledStep(input) {
    input = input || {}; var prompts = Math.max(0, Number(input.promptCount) || 0), reason = String(input.reason || '');
    if (prompts <= 0) return { kind:'ask_reason', promptCount:1, message:'What got in the way: was the action too big, did time disappear, or is the reason still unclear?' };
    if (prompts >= 3) return { kind:'pause', promptCount:prompts, message:'I’ll leave this open without another reminder. You can resume or change it when useful.' };
    if (reason === 'too_big') return { kind:'smaller_action', promptCount:prompts, message:'Let’s reduce this to one smaller action you can complete without rebuilding the whole plan.' };
    if (reason === 'busy') return { kind:'reschedule', promptCount:prompts, message:'We can choose a more realistic time. The open action is not treated as a failure.' };
    if (prompts < 2) return { kind:'ask_once', promptCount:2, message:'What is the smallest useful next step you could still do?' };
    return { kind:'pause', promptCount:prompts, message:'I’ll leave this open without another reminder. You can resume or change it when useful.' };
  }


  function article(word) { return /^[aeiou]/i.test(word) ? 'an' : 'a'; }
  var SLOT_NAMES = ['morning', 'afternoon', 'evening', 'night'];
  function slotOf(iso, offsetMinutes) {
    var ms = Date.parse(iso); if (!isFinite(ms)) return '';
    var hour = new Date(ms + (isFinite(Number(offsetMinutes)) && offsetMinutes !== null && offsetMinutes !== '' ? Number(offsetMinutes) : 330) * 60000).getUTCHours();
    return hour >= 5 && hour <= 11 ? 'morning' : hour >= 12 && hour <= 16 ? 'afternoon' : hour >= 17 && hour <= 21 ? 'evening' : 'night';
  }
  // Learns only from this person's own recorded steps. It states counts and
  // calls the result a hint; it never claims a trait or a cause.
  function personalPattern(tasks, ownerId, excludeId, offsetMinutes) {
    var pattern = { total:0, byReason:{ too_big:0, busy:0, unknown:0 }, slots:{} };
    SLOT_NAMES.forEach(function (slot) { pattern.slots[slot] = { done:0, stalled:0 }; });
    (Array.isArray(tasks) ? tasks : []).forEach(function (task) {
      if (!task || String(task.user_id || '') !== String(ownerId || '') || (excludeId && task.id === excludeId)) return;
      var action = followThroughOf(task); if (!action || task.status === 'cancelled' || action.status === 'cancelled') return;
      var outcome = task.status === 'completed' ? 'done' : (action.stalledReason ? 'stalled' : '');
      if (!outcome) return;
      pattern.total++;
      if (outcome === 'stalled') { var key = pattern.byReason[action.stalledReason] != null ? action.stalledReason : 'unknown'; pattern.byReason[key]++; }
      var slot = slotOf(action.checkInAt, offsetMinutes);
      if (slot) pattern.slots[slot][outcome]++;
    });
    return pattern;
  }
  function personalStalledStep(input) {
    input = input || {};
    var base = stalledStep({ promptCount:input.promptCount, reason:input.reason });
    var result = Object.assign({}, base, { personal:null, suggestedSlot:null });
    if (base.kind !== 'reschedule' && base.kind !== 'smaller_action') return result;
    var pattern = personalPattern(input.tasks, input.ownerId, input.currentTaskId, input.offsetMinutes);
    if (base.kind === 'smaller_action') {
      var earlier = pattern.byReason.too_big;
      if (earlier >= 2) result.personal = { evidenceLevel:'hint', basis:{ earlierTooBig:earlier },
        text:earlier + ' earlier steps also felt too big, so a smaller version may not be enough on its own. Try a five-minute starter, or split the goal itself. This is a hint from your own history, not proof.' };
      return result;
    }
    var rated = SLOT_NAMES.map(function (slot) { var s = pattern.slots[slot], n = s.done + s.stalled; return { slot:slot, done:s.done, n:n, rate:n ? s.done / n : 0 }; }).filter(function (row) { return row.n >= 2; });
    if (!rated.length) return result;
    var best = rated.slice().sort(function (a, b) { return b.rate - a.rate || b.n - a.n; })[0];
    var worst = rated.slice().sort(function (a, b) { return a.rate - b.rate || b.n - a.n; })[0];
    var parts = [];
    if (best.rate >= 0.5 && (rated.length > 1 ? best.rate > worst.rate : true)) { result.suggestedSlot = best.slot; parts.push('Of your earlier steps with ' + article(best.slot) + ' ' + best.slot + ' check-in, ' + best.done + ' of ' + best.n + ' were completed'); }
    if (worst.rate === 0 && worst.slot !== best.slot) parts.push((parts.length ? 'and ' : 'Your earlier steps with ' + article(worst.slot) + ' ') + worst.slot + ' check-in: 0 of ' + worst.n + ' completed');
    if (!parts.length) return result;
    result.personal = { evidenceLevel:'hint', basis:{ slots:rated }, text:parts.join(', ') + '. That is a hint from your own history, not proof' + (result.suggestedSlot ? ', so ' + result.suggestedSlot + ' is worth trying.' : '.') };
    return result;
  }

  function adapt(task, evidence) {
    var action = followThroughOf(task);
    if (!action) return { ok:false, error:'This is not a follow-through action.' };
    var normalized = normalizeEvidence(evidence);
    if (!normalized.ok) return normalized;
    var item = normalized.value;
    var verdict = item.outcome === 'worked' ? 'supported' : item.outcome === 'did_not_work' ? 'rejected' : 'inconclusive';
    var basis = item.attribution === 'independently_verified' ? 'the supplied verified evidence' : 'your report';
    var summary, next;
    if (verdict === 'supported') {
      summary = 'This result supports the expected outcome for this attempt, based on ' + basis + '. It does not prove causality or mastery from one result.';
      next = 'Repeat the action once under comparable conditions and compare the same measure before treating it as a reliable pattern.';
    } else if (verdict === 'rejected') {
      summary = 'This attempt did not support the expected outcome, based on ' + basis + '. That is evidence to revise the approach, not a personal failure.';
      next = 'Change one part of the action, keep the intended measure stable, and run a smaller next test.';
    } else {
      summary = 'There is not enough evidence yet to decide whether the action produced the expected result.';
      next = 'Clarify the result or collect the agreed measure before changing the hypothesis.';
    }
    return { ok:true, value:{ verdict:verdict, evidence:item, summary:summary, nextRecommendation:next,
      hypothesisStatus:verdict === 'supported' ? 'gained_support' : verdict === 'rejected' ? 'lost_support' : 'unchanged' } };
  }

  function amendedTask(task, changes, now) {
    var action = followThroughOf(task);
    if (!action) return { ok:false, error:'This is not a follow-through action.' };
    if (ACTIVE.indexOf(String(task.status || '')) === -1 || ['cancelled','reviewed'].indexOf(action.status) !== -1) {
      return { ok:false, error:'Only an active follow-through action can be changed.' };
    }
    var next = Object.assign({}, action);
    changes = changes || {};
    ['problem','action','expectedResult','measure'].forEach(function (key) { if (changes[key] != null) next[key] = text(changes[key], key === 'measure' ? 500 : 1200); });
    if (changes.lifecycleStatus && LIFECYCLE.indexOf(changes.lifecycleStatus)!==-1) next.lifecycleStatus=changes.lifecycleStatus;
    if (changes.stalledReason != null) next.stalledReason=text(changes.stalledReason,120);
    if (changes.stalledPromptCount != null) next.stalledPromptCount=Math.max(0,Math.min(3,Number(changes.stalledPromptCount)||0));
    if (changes.checkInConsent != null) next.checkInConsent = changes.checkInConsent === true;
    if (hasOwn(changes, 'checkInAt')) next.checkInAt = next.checkInConsent ? validDate(changes.checkInAt) : null;
    if (changes.cancel === true) { next.status = 'cancelled'; next.cancelledAt = validDate(now) || new Date().toISOString(); next.checkInConsent = false; next.checkInAt = null; }
    // A due check-in may remain unchanged while the user edits the action.
    // Validate an existing schedule against its original approval, but require
    // every newly supplied/re-enabled schedule to be in the future.
    var scheduleChanged = hasOwn(changes, 'checkInAt') || (changes.checkInConsent === true && !action.checkInConsent);
    // An already-due check-in is historical state, not a new scheduling
    // request. Editing the action text must not be blocked just because that
    // unchanged check-in is now in the past. Validate all proposal fields,
    // but omit temporal validation unless the schedule itself changed.
    var validationCandidate = next;
    if (!scheduleChanged) validationCandidate = Object.assign({}, next, { checkInConsent:false, checkInAt:null });
    var normalized = normalizeProposal(validationCandidate, now);
    if (!normalized.ok && changes.cancel !== true) return normalized;
    return { ok:true, value:{ action:next, patch:{
      title:text(next.action, 180), objective:next.problem, success_metric:next.measure || next.expectedResult,
      scheduled_for:next.checkInAt, status:changes.cancel === true ? 'cancelled' : task.status,
      action_payload:Object.assign({}, task.action_payload, { followThrough:next }), updated_at:validDate(now) || new Date().toISOString()
    } } };
  }

  function createClient(deps) {
    deps = deps || {};
    var approvalsInFlight = {};
    function owner() { return String(deps.getUserId && deps.getUserId() || ''); }
    function atomicReminderResult(reminder, requested) {
      if (!requested) return { state:'not_requested', error:'' };
      if (!reminder) return { state:'error', error:'The reminder write was not confirmed.' };
      var status = String(reminder.status || '');
      if (status === 'pending') return { state:'ok', error:'' };
      if (status === 'sending' || status === 'sent') return { state:'unchanged', error:'' };
      if (status === 'failed' || status === 'cancelled') return { state:'error', error:'The existing reminder is ' + status + ' and was not reactivated.' };
      return { state:'error', error:'The reminder returned an unknown delivery state.' };
    }
    async function tryReminder(operation, task, action) {
      if (typeof operation !== 'function') return { state:'not_configured' };
      try {
        var result = await operation(task, action);
        return { state:result === false ? 'error' : 'ok' };
      } catch (error) {
        return { state:'error', error:text(error && error.message, 300) || 'Reminder operation failed.' };
      }
    }
    async function approveOnce(proposal, options) {
      var uid = owner(); if (!uid) return { state:'signed_out' };
      var payload = taskPayload(uid, proposal, options || {});
      if (!payload.ok) return { state:'invalid', error:payload.error };
      var existing = null;
      if (typeof deps.findTaskByClientRef === 'function') {
        existing = await deps.findTaskByClientRef(payload.value.client_ref, uid);
      } else if (typeof deps.listTasks === 'function') {
        existing = duplicateTask(await deps.listTasks(uid), payload.value.client_ref, uid);
      }
      if (existing) return { state:'ok', task:existing, duplicate:true, reminderState:'unchanged', reminderError:'' };
      if (typeof deps.approveAtomic === 'function') {
        var approvalMeta = operationMeta('approve', null, { client_ref:payload.value.client_ref }, uid);
        var atomicApproval = await deps.approveAtomic(payload.value, payload.value.action_payload.followThrough, approvalMeta);
        if (atomicApproval && atomicApproval.conflict) return { state:'conflict', error:atomicApproval.error || 'This action changed elsewhere. Reload it before retrying.' };
        if (atomicApproval && atomicApproval.error) return { state:'error', error:atomicApproval.error };
        if (!atomicApproval || !atomicApproval.task) return { state:'error' };
        var approvalReminder = atomicReminderResult(atomicApproval.reminder, !!payload.value.scheduled_for);
        return { state:'ok', task:atomicApproval.task, reminderState:approvalReminder.state, reminderError:approvalReminder.error };
      }
      var saved = await deps.insertTask(payload.value);
      if (!saved) return { state:'error' };
      var action = followThroughOf(saved) || payload.value.action_payload.followThrough;
      var reminder = action.checkInConsent && action.checkInAt
        ? await tryReminder(deps.enqueueReminder, saved, action)
        : { state:'not_requested' };
      return { state:'ok', task:saved, reminderState:reminder.state, reminderError:reminder.error || '' };
    }
    async function approve(proposal, options) {
      var uid = owner(); if (!uid) return { state:'signed_out' };
      var payload = taskPayload(uid, proposal, options || {});
      if (!payload.ok) return { state:'invalid', error:payload.error };
      var key = payload.value.client_ref;
      if (approvalsInFlight[key]) return approvalsInFlight[key];
      approvalsInFlight[key] = approveOnce(proposal, options);
      try { return await approvalsInFlight[key]; }
      finally { delete approvalsInFlight[key]; }
    }
    async function change(task, changes, now) {
      if (!task || String(task.user_id || '') !== owner()) return { state:'forbidden' };
      if (ACTIVE.indexOf(String(task.status || '')) === -1) return { state:'inactive' };
      var amended = amendedTask(task, changes, now);
      if (!amended.ok) return { state:'invalid', error:amended.error };
      if (typeof deps.changeAtomic === 'function') {
        // Use the user's logical change, not generated timestamps in the
        // persistence patch. A response-lost retry must reproduce this ID.
        var changeMeta = operationMeta('change', task, changes, owner());
        var atomicChange = await deps.changeAtomic(task, amended.value.patch, amended.value.action, changeMeta);
        if (atomicChange && atomicChange.conflict) return { state:'conflict', error:atomicChange.error || 'This action changed elsewhere. Reload it before retrying.' };
        if (atomicChange && atomicChange.error) return { state:'error', error:atomicChange.error };
        if (!atomicChange || !atomicChange.task) return { state:'error' };
        var changeReminder = atomicReminderResult(atomicChange.reminder, amended.value.action.checkInConsent && amended.value.action.status !== 'cancelled');
        return { state:'ok', task:atomicChange.task, reminderState:changeReminder.state, reminderError:changeReminder.error };
      }
      var saved = await deps.updateTask(task.id, amended.value.patch);
      if (!saved) return { state:'error' };
      // The action is the source of truth. Reminder cleanup is best-effort and
      // must never make the UI claim the action was not changed after it was.
      var cancelled = await tryReminder(deps.cancelReminder, task);
      var action = followThroughOf(saved) || amended.value.action;
      var scheduled = action.checkInConsent && action.checkInAt && action.status !== 'cancelled'
        ? await tryReminder(deps.enqueueReminder, saved, action)
        : { state:'not_requested' };
      var reminderState = cancelled.state === 'error' || scheduled.state === 'error' ? 'error'
        : scheduled.state === 'ok' ? 'ok' : cancelled.state;
      return { state:'ok', task:saved, reminderState:reminderState,
        reminderError:cancelled.error || scheduled.error || '' };
    }
    async function recordOutcome(task, input, now) {
      if (!task || String(task.user_id || '') !== owner()) return { state:'forbidden' };
      if (['cancelled','reviewed'].indexOf(task.status) !== -1) return { state:'inactive' };
      if (!text(input && input.report, 1600)) return { state:'invalid', error:'Describe what happened before marking this action complete.' };
      var result = adapt(task, input); if (!result.ok) return { state:'invalid', error:result.error };
      var at = validDate(now) || new Date().toISOString();
      var attemptPayload = {
        // A follow-through action has one active review. A stable reference
        // makes a retry merge the same review instead of creating duplicates.
        user_id:owner(), task_id:task.id, client_ref:(task.client_ref + ':outcome').slice(0, 200),
        correct:null, wrong:null, skipped:null, marks:null, max_marks:null, time_spent_seconds:null,
        behaviour_data:{ followThroughEvidence:result.value.evidence, adaptation:{ verdict:result.value.verdict, hypothesisStatus:result.value.hypothesisStatus, nextRecommendation:result.value.nextRecommendation } },
        evidence_summary:text(result.value.summary, 1600), verdict:result.value.verdict,
        started_at:task.started_at || null, completed_at:at, reviewed_at:at, updated_at:at
      };
      var action = Object.assign({}, followThroughOf(task), { status:'reviewed', lifecycleStatus:'completed', lifecycleReport:result.value.evidence.report||result.value.evidence.measure, reviewedAt:at, lastOutcome:result.value.evidence, adaptation:result.value });
      var taskPatch = { status:'reviewed', completed_at:at, reviewed_at:at, updated_at:at,
        action_payload:Object.assign({}, task.action_payload, { followThrough:action }) };
      if (typeof deps.recordOutcomeAtomic === 'function') {
        var reviewEvidence = clone(attemptPayload.behaviour_data || {});
        if (reviewEvidence.followThroughEvidence) delete reviewEvidence.followThroughEvidence.recordedAt;
        var reviewMeta = operationMeta('review', task, {
          client_ref:attemptPayload.client_ref,
          behaviour_data:reviewEvidence,
          evidence_summary:attemptPayload.evidence_summary,
          verdict:attemptPayload.verdict
        }, owner());
        var atomicReview = await deps.recordOutcomeAtomic(task, attemptPayload, taskPatch, reviewMeta);
        if (atomicReview && atomicReview.conflict) return { state:'conflict', error:atomicReview.error || 'This action changed elsewhere. Reload it before retrying.' };
        if (atomicReview && atomicReview.error) return { state:'error', error:atomicReview.error };
        if (!atomicReview || !atomicReview.task || !atomicReview.attempt) return { state:'error' };
        return { state:'ok', task:atomicReview.task, attempt:atomicReview.attempt, adaptation:result.value, reminderState:'cancelled', reminderError:'' };
      }
      var attempt = await deps.insertAttempt(attemptPayload);
      if (!attempt) return { state:'error' };
      var saved = await deps.updateTask(task.id, taskPatch);
      if (!saved) return { state:'partial', task:task, attempt:attempt, adaptation:result.value,
        error:'The evidence was saved, but the action review state could not be updated. Retry the review.' };
      var reminder = await tryReminder(deps.cancelReminder, task);
      return { state:'ok', task:saved, attempt:attempt, adaptation:result.value,
        reminderState:reminder.state, reminderError:reminder.error || '' };
    }
    return { approve:approve, change:change, recordOutcome:recordOutcome };
  }

  var api = { VERSION:VERSION, LIFECYCLE:LIFECYCLE.slice(), normalizeProposal:normalizeProposal, looksQuickOnly:looksQuickOnly,
    extractProposal:extractProposal, stripProposalTags:stripProposalTags,
    proposalSignature:proposalSignature, proposalEligibility:proposalEligibility, inspectResponse:inspectResponse,
    duplicateTask:duplicateTask, taskPayload:taskPayload, parsedTimestamp:parsedTimestamp,
    followThroughOf:followThroughOf, selectDue:selectDue, presentDue:presentDue, normalizeEvidence:normalizeEvidence,
    adapt:adapt, transitionLifecycle:transitionLifecycle, classifyStallReason:classifyStallReason, stalledStep:stalledStep, personalStalledStep:personalStalledStep, personalPattern:personalPattern,
    amendedTask:amendedTask, taskVersion:taskVersion, operationMeta:operationMeta, createClient:createClient };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.MargFollowThrough = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
