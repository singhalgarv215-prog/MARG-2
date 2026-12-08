/* Dormant, deterministic model-routing policy. The live application currently
 * consumes requirements() as advisory metadata only; the Worker does not
 * consume route() and this file cannot activate, call or fall back to a
 * provider. It chooses only from an explicitly supplied approved registry. */
(function(root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) {
    root.MargModelRouter = api;
    root.runMargModelRouterTests = api.runMargModelRouterTests;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';

  var LANES = ['fast', 'balanced', 'reasoning', 'vision', 'grounded', 'structured'];

  function text(value, max) { return String(value == null ? '' : value).trim().slice(0, max || 200); }
  function number(value, fallback) { value = Number(value); return Number.isFinite(value) ? value : fallback; }
  function bool(value) { return value === true; }
  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function unique(values) {
    var seen = {};
    return (values || []).filter(function(value) {
      var key = String(value || '');
      if (!key || seen[key]) return false;
      seen[key] = true;
      return true;
    });
  }

  function requirements(plan, request) {
    plan = plan || {};
    request = request || {};
    var tools = unique((plan.toolTypes || []).concat(request.toolTypes || []));
    var lane = 'balanced';
    if (request.structured === true) lane = 'structured';
    else if (plan.hasImage === true || tools.indexOf('vision') !== -1) lane = 'vision';
    else if (plan.requiresCurrentInformation === true || tools.indexOf('web') !== -1) lane = 'grounded';
    else if (plan.assistanceLevel === 'Quick') lane = 'fast';
    else if (plan.assistanceLevel === 'Mentor' || plan.stakesLevel === 'high' || plan.stakesLevel === 'critical') lane = 'reasoning';
    return {
      lane:lane,
      vision:lane === 'vision',
      grounding:lane === 'grounded',
      structured:lane === 'structured',
      tools:tools,
      highStakes:plan.stakesLevel === 'high' || plan.stakesLevel === 'critical' || !!plan.safety,
      minContextTokens:Math.max(0, number(request.minContextTokens, 0)),
      minOutputTokens:Math.max(0, number(request.minOutputTokens, 0))
    };
  }

  function normalizeModel(value) {
    value = value || {};
    var capabilities = value.capabilities || {};
    return {
      id:text(value.id, 120), provider:text(value.provider, 80),
      enabled:bool(value.enabled), approved:bool(value.approved),
      dataPolicyApproved:bool(value.dataPolicyApproved), highStakesApproved:bool(value.highStakesApproved),
      lanes:unique(value.lanes || []),
      capabilities:{
        vision:bool(capabilities.vision), grounding:bool(capabilities.grounding),
        structured:bool(capabilities.structured), tools:unique(capabilities.tools || [])
      },
      contextTokens:Math.max(0, number(value.contextTokens, 0)),
      outputTokens:Math.max(0, number(value.outputTokens, 0)),
      costClass:Math.max(1, Math.min(5, number(value.costClass, 5))),
      latencyClass:Math.max(1, Math.min(5, number(value.latencyClass, 5))),
      operatorNote:text(value.operatorNote, 300)
    };
  }

  function eligibility(model, needed, options) {
    var reasons = [];
    options = options || {};
    if (!model.id || !model.provider) reasons.push('identity_missing');
    if (!model.enabled) reasons.push('disabled');
    if (!model.approved || !model.dataPolicyApproved) reasons.push('provider_not_approved');
    if (needed.highStakes && !model.highStakesApproved) reasons.push('high_stakes_not_approved');
    if (needed.vision && !model.capabilities.vision) reasons.push('vision_unavailable');
    if (needed.grounding && !model.capabilities.grounding) reasons.push('grounding_unavailable');
    if (needed.structured && !model.capabilities.structured) reasons.push('structured_unavailable');
    if (needed.minContextTokens && model.contextTokens < needed.minContextTokens) reasons.push('context_too_small');
    if (needed.minOutputTokens && model.outputTokens < needed.minOutputTokens) reasons.push('output_too_small');
    if (number(options.maxCostClass, 5) < model.costClass) reasons.push('cost_class_exceeded');
    needed.tools.forEach(function(tool) {
      if (['vision', 'web', 'file', 'action'].indexOf(tool) === -1 && model.capabilities.tools.indexOf(tool) === -1) reasons.push('tool_unavailable:' + tool);
    });
    return { eligible:reasons.length === 0, reasons:reasons };
  }

  function score(model, needed) {
    var laneMatch = model.lanes.indexOf(needed.lane) !== -1 ? 100 : model.lanes.indexOf('balanced') !== -1 ? 40 : 0;
    var qualityBias = needed.lane === 'reasoning' ? (6 - model.costClass) * 2 : (6 - model.latencyClass) * 3;
    return laneMatch + qualityBias - model.costClass;
  }

  function route(input) {
    input = input || {};
    var needed = requirements(input.plan, input.request);
    var models = (input.registry || []).map(normalizeModel);
    var evaluated = models.map(function(model) {
      var check = eligibility(model, needed, input.options);
      return { model:model, eligible:check.eligible, reasons:check.reasons, score:check.eligible ? score(model, needed) : -Infinity };
    });
    var eligible = evaluated.filter(function(item) { return item.eligible; }).sort(function(left, right) {
      if (right.score !== left.score) return right.score - left.score;
      return left.model.id.localeCompare(right.model.id);
    });
    if (!eligible.length) {
      return { ok:false, status:'blocked', reason:'no_approved_eligible_model', requirements:needed,
        considered:evaluated.map(function(item) { return { id:item.model.id, provider:item.model.provider, reasons:item.reasons }; }) };
    }
    var primary = eligible[0].model;
    var fallback = eligible.slice(1).filter(function(item) {
      return item.model.provider !== primary.provider || item.model.id !== primary.id;
    }).map(function(item) { return { id:item.model.id, provider:item.model.provider }; });
    return {
      ok:true, status:'routed', lane:needed.lane,
      primary:{ id:primary.id, provider:primary.provider }, fallback:fallback,
      fallbackPolicy:'availability_or_transient_failure_only',
      requirements:needed,
      audit:{ reason:'approved capability and policy match', registrySize:models.length }
    };
  }

  function validateFallback(reason) {
    return ['provider_unavailable', 'timeout_before_response', 'rate_limited', 'transient_provider_error'].indexOf(String(reason || '')) !== -1;
  }

  function runMargModelRouterTests() {
    var results = [];
    function check(name, passed) { results.push({ name:name, passed:!!passed }); }
    var registry = [
      { id:'fast-1', provider:'approved-a', enabled:true, approved:true, dataPolicyApproved:true, highStakesApproved:false, lanes:['fast','balanced'], capabilities:{ structured:true }, contextTokens:20000, outputTokens:4000, costClass:1, latencyClass:1 },
      { id:'reason-1', provider:'approved-b', enabled:true, approved:true, dataPolicyApproved:true, highStakesApproved:true, lanes:['reasoning','balanced'], capabilities:{ vision:true, grounding:true, structured:true }, contextTokens:100000, outputTokens:16000, costClass:3, latencyClass:3 },
      { id:'unapproved', provider:'unknown', enabled:true, approved:false, dataPolicyApproved:false, highStakesApproved:false, lanes:['fast'], capabilities:{}, contextTokens:100000, outputTokens:16000, costClass:1, latencyClass:1 }
    ];
    var quick = route({ plan:{ assistanceLevel:'Quick' }, registry:registry });
    check('Quick work selects approved fast model', quick.ok && quick.primary.id === 'fast-1');
    var mentor = route({ plan:{ assistanceLevel:'Mentor', stakesLevel:'high' }, registry:registry });
    check('high-stakes Mentor work selects only high-stakes approved model', mentor.ok && mentor.primary.id === 'reason-1');
    var blocked = route({ plan:{ hasImage:true }, registry:[registry[0], registry[2]] });
    check('missing approved capability fails closed', !blocked.ok && blocked.reason === 'no_approved_eligible_model');
    check('content quality is never an allowed fallback reason', validateFallback('answer_was_weak') === false);
    check('transient unavailability is an allowed fallback reason', validateFallback('provider_unavailable') === true);
    check('input registry is not mutated', registry[0].lanes.length === 2 && clone(registry)[0].id === 'fast-1');
    return results;
  }

  return { LANES:LANES, requirements:requirements, normalizeModel:normalizeModel, route:route,
    validateFallback:validateFallback, runMargModelRouterTests:runMargModelRouterTests };
});
