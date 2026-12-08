/* Privacy-preserving local product telemetry. Event schemas accept only
 * enumerated values, booleans and bounded integers. Prompts, replies, files,
 * identifiers and arbitrary strings are never retained. */
(function(root){
  'use strict';
  var LATENCY=['lt_250ms','250_999ms','1_2s','3_9s','10_29s','30_59s','60s_plus'];
  var LEVELS=['Quick','Helpful','Mentor'];
  var MODEL_OUTCOMES=['ok','timeout','rate_limited','provider_error','blocked','paused'];
  var COMPLETION_OUTCOMES=['worked','did_not_work','mixed','unknown'];
  var SCOPES=['general','goal','conversation','account','none'];
  var CONTINUITY_STATES=['none','planned','in_progress','completed','blocked','changed'];
  var SURFACES=['app','chat','ask_marg','worker','memory','follow_through','knowledge','profile','home','goal','general'];
  var REASONS=['verification','unverified_external_action','unverified_research_claim','missing_research_sources','professional_impersonation','guaranteed_outcome','arithmetic_contradiction','internal_error_leak','malformed_response','empty_response','adult_required','user_request','unavailable','conflict','invalid','none'];
  var EVENT_SCHEMAS={
    adult_gate_required:{surface:SURFACES},adult_gate_confirmed:{surface:SURFACES},
    memory_opened:{scopeKind:SCOPES},memory_exported:{count:'integer'},memory_deleted:{count:'integer'},
    follow_through_due:{scopeKind:SCOPES},follow_through_reviewed:{outcome:COMPLETION_OUTCOMES},
    knowledge_retrieved:{count:'integer',scopeKind:SCOPES},response_blocked:{reason:REASONS},
    model_call:{outcome:MODEL_OUTCOMES,latencyBucket:LATENCY,inputTokens:'integer',outputTokens:'integer',estimatedCostMicros:'integer',responseLevel:LEVELS},
    context_selected:{memoryCount:'integer',knowledgeCount:'integer',continuityCount:'integer',continuityState:CONTINUITY_STATES,goalContext:'boolean',scopeKind:SCOPES},
    follow_through_completed:{outcome:COMPLETION_OUTCOMES}
  };
  var EVENTS=Object.keys(EVENT_SCHEMAS),FIELDS=Array.from(new Set([].concat.apply([],Object.keys(EVENT_SCHEMAS).map(function(event){return Object.keys(EVENT_SCHEMAS[event]);}))));
  function boundedInteger(value){var number=Number(value);if(!Number.isFinite(number))return null;return Math.max(0,Math.min(2147483647,Math.round(number)));}
  function timestampInteger(value){var number=Number(value);if(!Number.isFinite(number))return null;return Math.max(0,Math.min(Number.MAX_SAFE_INTEGER,Math.round(number)));}
  function sanitize(event,data){var schema=EVENT_SCHEMAS[event]||{},clean={};Object.keys(schema).forEach(function(field){var rule=schema[field],value=data&&data[field];if(rule==='integer'){var number=boundedInteger(value);if(number!=null)clean[field]=number;return;}if(rule==='boolean'){if(typeof value==='boolean')clean[field]=value;return;}if(Array.isArray(rule)&&rule.indexOf(value)!==-1)clean[field]=value;});return clean;}
  function latencyBucket(ms){var value=Math.max(0,Number(ms)||0);return value<250?'lt_250ms':value<1000?'250_999ms':value<3000?'1_2s':value<10000?'3_9s':value<30000?'10_29s':value<60000?'30_59s':'60s_plus';}
  function create(options){
    options=options||{};var storage=options.storage,key='marg_observability_v1_'+String(options.ownerId||'guest').replace(/[^a-z0-9_-]/gi,'').slice(0,80),retention=Math.max(1,Math.min(90,Number(options.retentionDays)||30)),cap=Math.max(20,Math.min(1000,Number(options.cap)||300));
    function now(){return Number(typeof options.now==='function'?options.now():Date.now());}
    function read(){try{var rows=JSON.parse(storage.getItem(key)||'[]');if(!Array.isArray(rows))return[];var cutoff=now()-retention*86400000;return rows.filter(function(row){return row&&Number(row.at)>=cutoff&&EVENTS.indexOf(row.event)!==-1;}).map(function(row){return{event:row.event,at:timestampInteger(row.at),data:sanitize(row.event,row.data)};}).slice(-cap);}catch(_){return[];}}
    function write(rows){storage.setItem(key,JSON.stringify(rows.slice(-cap)));}
    function record(event,data){if(EVENTS.indexOf(event)===-1)return false;var rows=read();rows.push({event:event,at:now(),data:sanitize(event,data)});write(rows);return true;}
    function summary(){var result={total:0,events:{}};read().forEach(function(row){result.total++;result.events[row.event]=(result.events[row.event]||0)+1;});return result;}
    function clear(){storage.removeItem(key);return true;}
    return{record:record,list:read,summary:summary,clear:clear,key:key};
  }
  var api={create:create,latencyBucket:latencyBucket,EVENTS:EVENTS.slice(),FIELDS:FIELDS.slice(),EVENT_SCHEMAS:EVENT_SCHEMAS};if(typeof module!=='undefined'&&module.exports)module.exports=api;root.MargObservability=api;
})(typeof window!=='undefined'?window:globalThis);
