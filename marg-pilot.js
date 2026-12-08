/* Dormant, consent-first, content-minimising pilot helpers. The application
 * does not invoke this module: it cannot auto-enrol participants, measure
 * ordinary users, persist events or transmit data. A future approved caller
 * must provide an opted-in adult participant and its own persistence adapter. */
(function(root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) {
    root.MargPilot = api;
    root.runMargPilotTests = api.runMargPilotTests;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';

  var EVENTS = ['session_started','action_agreed','check_in_due','check_in_responded','outcome_recorded','recommendation_adapted','rating_recorded','participant_withdrew'];
  function text(value, max) { return String(value == null ? '' : value).trim().slice(0, max || 120); }
  function iso(value) { var time = Date.parse(value || ''); return Number.isFinite(time) ? new Date(time).toISOString() : null; }
  function participant(input) {
    input = input || {};
    if (!text(input.id, 100)) return { ok:false, error:'participant_id_required' };
    if (input.adultConfirmed !== true) return { ok:false, error:'adult_confirmation_required' };
    if (input.consent === true && !iso(input.consentedAt)) return { ok:false, error:'consent_timestamp_required' };
    return { ok:true, value:{ id:text(input.id, 100), consent:input.consent === true, adultConfirmed:true,
      consentedAt:input.consent === true ? iso(input.consentedAt) : null, withdrawnAt:iso(input.withdrawnAt),
      objectiveCategory:text(input.objectiveCategory || 'other', 80) } };
  }
  function event(input, person) {
    input = input || {};
    var checked = participant(person);
    if (!checked.ok) return checked;
    if (!checked.value.consent || checked.value.withdrawnAt) return { ok:false, error:'pilot_consent_inactive' };
    if (EVENTS.indexOf(input.type) === -1) return { ok:false, error:'event_type_invalid' };
    var at = iso(input.at);
    if (!at) return { ok:false, error:'event_timestamp_required' };
    var metadata = input.metadata && typeof input.metadata === 'object' ? input.metadata : {};
    var allowed = {};
    ['actionId','checkInId','outcome','rating','helpedAct','preferredToUsualAssistant','latencyMs','errorCode'].forEach(function(key) {
      if (metadata[key] != null) allowed[key] = metadata[key];
    });
    return { ok:true, value:{ participantId:checked.value.id, type:input.type, at:at,
      objectiveCategory:checked.value.objectiveCategory, metadata:allowed } };
  }
  function summarize(events) {
    var list = Array.isArray(events) ? events : [], participants = {}, totals = {};
    EVENTS.forEach(function(name) { totals[name] = 0; });
    list.forEach(function(item) {
      if (!item || EVENTS.indexOf(item.type) === -1 || !item.participantId) return;
      totals[item.type] += 1;
      participants[item.participantId] = participants[item.participantId] || {};
      participants[item.participantId][item.type] = (participants[item.participantId][item.type] || 0) + 1;
    });
    var ids = Object.keys(participants);
    return {
      participants:ids.length, totals:totals,
      checkInResponseRate:totals.check_in_due ? totals.check_in_responded / totals.check_in_due : null,
      adaptationAfterOutcomeRate:totals.outcome_recorded ? totals.recommendation_adapted / totals.outcome_recorded : null,
      descriptiveOnly:true
    };
  }
  function runMargPilotTests() {
    var results = [];
    function check(name, passed) { results.push({ name:name, passed:!!passed }); }
    var person = { id:'pilot-01', adultConfirmed:true, consent:true, consentedAt:'2026-12-01T10:00:00Z', objectiveCategory:'business' };
    check('non-consenting participant is not enrolled', participant({ id:'x', adultConfirmed:true, consent:false }).value.consent === false);
    check('minor or unconfirmed adult is rejected', participant({ id:'x', consent:true, consentedAt:'2026-12-01T10:00:00Z' }).ok === false);
    var recorded = event({ type:'action_agreed', at:'2026-12-01T10:10:00Z', metadata:{ actionId:'a1', rawChat:'private content' } }, person);
    check('consented event is recorded', recorded.ok && recorded.value.metadata.actionId === 'a1');
    check('raw chat content is not retained', recorded.ok && recorded.value.metadata.rawChat == null);
    check('withdrawn participant cannot produce telemetry', event({ type:'session_started', at:'2026-12-01T10:20:00Z' }, Object.assign({}, person, { withdrawnAt:'2026-12-01T10:15:00Z' })).ok === false);
    var summary = summarize([
      { participantId:'p1', type:'check_in_due' }, { participantId:'p1', type:'check_in_responded' },
      { participantId:'p1', type:'outcome_recorded' }, { participantId:'p1', type:'recommendation_adapted' }
    ]);
    check('pilot summary measures follow-through response', summary.checkInResponseRate === 1);
    check('pilot summary measures adaptation after evidence', summary.adaptationAfterOutcomeRate === 1);
    check('pilot results remain descriptive', summary.descriptiveOnly === true);
    return results;
  }
  return { EVENTS:EVENTS, participant:participant, event:event, summarize:summarize, runMargPilotTests:runMargPilotTests };
});
