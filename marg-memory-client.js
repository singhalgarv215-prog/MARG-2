/* Application-side controller for MARG personal memory.
 *
 * It depends on an authenticated storage adapter that does not exist until the
 * migration is approved. The controller never accepts a caller-supplied owner
 * for an operation and never writes to localStorage. It can therefore be tested
 * now without creating a competing persistence path.
 */
(function (root) {
  'use strict';
  var Memory = root.MargMemory;
  if (!Memory && typeof require === 'function') Memory = require('./marg-memory.js');

  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function cleanError(error) {
    var code = error && typeof error.code === 'string' ? error.code : 'memory_unavailable';
    return { state:'unavailable', code:code, message:'Marg could not load or change memory right now. Nothing was changed.' };
  }
  function assertDependencies(deps) {
    if (!Memory) throw new Error('MargMemory is required');
    ['getUserId','getScope','loadItems'].forEach(function (name) {
      if (!deps || typeof deps[name] !== 'function') throw new Error(name + ' is required');
    });
  }

  function createController(deps) {
    assertDependencies(deps);

    function identity() {
      var ownerId = String(deps.getUserId() || '');
      var scope = deps.getScope();
      if (!ownerId) return { ok:false, state:'signed_out' };
      if (!scope || (scope.kind !== 'general' && scope.kind !== 'goal')) return { ok:false, state:'invalid_scope' };
      return { ok:true, ownerId:ownerId, scope:clone(scope) };
    }

    async function ownedItems() {
      var who = identity();
      if (!who.ok) return who;
      try {
        var rows = await deps.loadItems();
        if (!Array.isArray(rows)) throw Object.assign(new Error('invalid memory response'), { code:'invalid_shape' });
        var valid = [], invalid = [];
        rows.forEach(function (row) {
          var checked = Memory.validateMemoryItem(row, {
            now:typeof deps.now === 'function' ? deps.now : undefined,
            allowStoredWithheldConsent:true,
            // Rows returned by the authenticated adapter carry database-owned
            // timestamps. Never reject them merely because the device clock is
            // behind the database clock.
            trustServerTimestamps:true
          });
          if (!checked.ok) { invalid.push({ id:row && row.id || '', errors:checked.errors }); return; }
          // A compromised/misconfigured adapter must not leak a foreign row into
          // the UI even before server RLS is available.
          if (checked.item.ownerId !== who.ownerId) { invalid.push({ id:checked.item.id, errors:['wrong_owner'] }); return; }
          valid.push(checked.item);
        });
        return { ok:true, ownerId:who.ownerId, scope:who.scope, items:valid, invalid:invalid };
      } catch (error) { return cleanError(error); }
    }

    async function allOwnedItems() {
      var who=identity();if(!who.ok)return who;
      if(typeof deps.loadAllItems!=='function')return ownedItems();
      try{
        var rows=await deps.loadAllItems();if(!Array.isArray(rows))throw Object.assign(new Error('invalid memory response'),{code:'invalid_shape'});
        var valid=[],invalid=[];rows.forEach(function(row){var checked=Memory.validateMemoryItem(row,{now:typeof deps.now==='function'?deps.now:undefined,allowStoredWithheldConsent:true,trustServerTimestamps:true});if(!checked.ok||checked.item.ownerId!==who.ownerId){invalid.push({id:row&&row.id||'',errors:checked.errors||['wrong_owner']});return;}valid.push(checked.item);});
        return{ok:true,ownerId:who.ownerId,scope:who.scope,items:valid,invalid:invalid};
      }catch(error){return cleanError(error);}
    }

    async function view() {
      var loaded = await ownedItems();
      if (!loaded.ok) return loaded;
      var at = typeof deps.now === 'function' ? deps.now() : Date.now();
      var sections = { current:[], stale:[], conflicted:[] };
      loaded.items.forEach(function (item) {
        if (item.status === 'superseded') return;
        var state = Memory.freshness(item, new Date(at).toISOString()).state;
        var row = {
          id:item.id, category:item.category, summary:item.claim.summary,
          scope:clone(item.scope), assertion:item.assertion, confidence:item.confidence,
          sensitivity:item.sensitivity, source:clone(item.source),
          consent:item.consent,
          createdAt:item.createdAt, lastConfirmedAt:item.lastConfirmedAt,
          freshness:state, conflict:item.status === 'conflicted', userDeletable:item.userDeletable
        };
        if (row.conflict) sections.conflicted.push(row);
        else sections[state === 'stale' ? 'stale' : 'current'].push(row);
      });
      return { state:'ok', scope:loaded.scope, sections:sections, invalidCount:loaded.invalid.length };
    }

    async function viewAll(){
      var loaded=await allOwnedItems();if(!loaded.ok)return loaded;
      var at=typeof deps.now==='function'?deps.now():Date.now(),sections={current:[],stale:[],conflicted:[]};
      loaded.items.forEach(function(item){if(item.status==='superseded')return;var state=Memory.freshness(item,new Date(at).toISOString()).state;var row={id:item.id,category:item.category,summary:item.claim.summary,scope:clone(item.scope),assertion:item.assertion,confidence:item.confidence,sensitivity:item.sensitivity,source:clone(item.source),consent:item.consent,createdAt:item.createdAt,lastConfirmedAt:item.lastConfirmedAt,freshness:state,conflict:item.status==='conflicted',userDeletable:item.userDeletable};if(row.conflict)sections.conflicted.push(row);else sections[state==='stale'?'stale':'current'].push(row);});
      return{state:'ok',scope:loaded.scope,sections:sections,invalidCount:loaded.invalid.length,ownerId:loaded.ownerId};
    }

    async function settings(){
      var who=identity();if(!who.ok)return who;
      if(typeof deps.loadSettings!=='function')return{state:'ok',settings:{captureMode:'explicit_only',useEnabled:true,excludedConversationIds:[],excludedGoalIds:[]}};
      try{var value=await deps.loadSettings();return{state:'ok',settings:value||{captureMode:'explicit_only',useEnabled:true,excludedConversationIds:[],excludedGoalIds:[]}};}catch(error){return cleanError(error);}
    }

    async function prepareRequest(request) {
      var loaded = await ownedItems();
      if (!loaded.ok) return Object.assign({}, loaded, { prompt:'', selected:[], explanations:[] });
      if(typeof deps.loadSettings==='function'){
        try{var configured=await deps.loadSettings(),conversationId=typeof deps.getConversationId==='function'?String(deps.getConversationId()||''):'';if(configured&&configured.useEnabled===false)return{state:'ok',prompt:'',selected:[],explanations:[],excluded:'global_off'};if(configured&&Array.isArray(configured.excludedConversationIds)&&configured.excludedConversationIds.indexOf(conversationId)!==-1)return{state:'ok',prompt:'',selected:[],explanations:[],excluded:'conversation'};if(loaded.scope.kind==='goal'&&configured&&Array.isArray(configured.excludedGoalIds)&&configured.excludedGoalIds.indexOf(String(loaded.scope.goalId||''))!==-1)return{state:'ok',prompt:'',selected:[],explanations:[],excluded:'goal'};}catch(settingsError){return{state:'unavailable',code:'settings_unavailable',prompt:'',selected:[],explanations:[]};}
      }
      var accountStage = 'first_use';
      if (typeof deps.loadAccountStage === 'function') {
        try { accountStage = await deps.loadAccountStage() === 'established' ? 'established' : 'first_use'; }
        catch (error) { accountStage = 'first_use'; }
      }
      // The caller cannot promote itself to established. Account stage is
      // loaded from the authenticated persistence contract and fails closed.
      request = Object.assign({}, request || {}, { ownerId:loaded.ownerId, scope:loaded.scope, accountStage:accountStage, sharedGeneralMemoryIds:[] });
      if (loaded.scope.kind === 'goal' && typeof deps.loadShareGrants === 'function') {
        try {
          var grants = await deps.loadShareGrants(clone(loaded.scope));
          request.sharedGeneralMemoryIds = Array.isArray(grants) ? grants.filter(function (id) { return typeof id === 'string'; }) : [];
        } catch (error) {
          // Sharing fails closed. Goal-owned memory can still be used; General
          // memory cannot enter the goal without verified grants.
          request.sharedGeneralMemoryIds = [];
        }
      }
      var prepared = Memory.prepareRequestMemory(loaded.items, request, {
        now:typeof deps.now === 'function' ? deps.now : undefined,
        trustServerTimestamps:true
      });
      return Object.assign({ state:'ok' }, prepared);
    }

    async function correct(memoryId, draft) {
      var loaded = await ownedItems();
      if (!loaded.ok) return loaded;
      if (typeof deps.correctItem !== 'function') return { state:'unavailable', code:'storage_not_approved' };
      var prior = loaded.items.find(function (item) { return item.id === memoryId; });
      if (!prior) return { state:'not_found' };
      var source = draft && draft.source || {};
      var localNow = typeof deps.now === 'function' ? deps.now() : Date.now();
      var localTime = localNow instanceof Date ? localNow.getTime() : (typeof localNow === 'number' ? localNow : Date.parse(localNow));
      if (!isFinite(localTime)) localTime = Date.now();
      // This timestamp is only a validation placeholder. The database owns the
      // correction lifecycle timestamp and replaces it atomically. Taking the
      // maximum avoids rejecting a valid correction when the device clock is
      // behind the target row's server timestamp.
      var lifecycleAt = new Date(Math.max(localTime, Date.parse(prior.lastConfirmedAt))).toISOString();
      var metadata = clone(prior.metadata || {});
      if (source.observedAt && isFinite(Date.parse(source.observedAt))) {
        metadata.reportedCorrectionObservedAt = new Date(Date.parse(source.observedAt)).toISOString();
      }
      var correction = {
        id:String(draft && draft.id || ''), ownerId:loaded.ownerId, scope:clone(prior.scope),
        category:prior.category,
        claim:{
          subject:prior.claim.subject, predicate:prior.claim.predicate,
          value:draft && draft.value, summary:draft && draft.summary
        },
        assertion:'explicit', confidence:1,
        sensitivity:prior.sensitivity,
        consent:prior.sensitivity === 'ordinary' ? 'not_required' : (draft && draft.consent),
        status:'active',
        source:{ kind:'user_correction', ref:source.ref, observedAt:lifecycleAt },
        createdAt:lifecycleAt, lastConfirmedAt:lifecycleAt,
        expiresAt:prior.expiresAt,
        freshnessDays:prior.freshnessDays,
        appliesTo:clone(prior.appliesTo), allowOnFirstUse:prior.allowOnFirstUse,
        supersedesId:prior.id, userDeletable:prior.userDeletable,
        metadata:metadata
      };
      var checked = Memory.applyCorrection(loaded.items, correction, { now:lifecycleAt, trustServerTimestamps:true });
      if (!checked.ok) return { state:'invalid', errors:checked.errors };
      try {
        // Adapter contract: correctItem receives the complete semantic-slot set
        // to supersede. A future persistent adapter must authenticate the owner,
        // lock and revalidate every listed row, supersede them, insert the new
        // row and provenance, and commit all steps atomically or none of them.
        // The adapter receives no user id; server auth and RLS determine owner.
        var result = await deps.correctItem(checked.supersededIds.slice(), clone(checked.item));
        return result && result.ok ? { state:'ok', item:checked.item, supersededIds:checked.supersededIds } : { state:'unavailable', code:'write_failed' };
      } catch (error) { return cleanError(error); }
    }

    async function remember(draft) {
      var who = identity();
      if (!who.ok) return who;
      if (typeof deps.insertItem !== 'function') return { state:'unavailable', code:'storage_not_approved' };
      if(typeof deps.loadSettings==='function'){
        try{
          var configured=await deps.loadSettings(),conversationId=typeof deps.getConversationId==='function'?String(deps.getConversationId()||''):'';
          if(configured&&(configured.captureMode==='off'||configured.useEnabled===false))return{state:'excluded',reason:'global_off'};
          if(configured&&Array.isArray(configured.excludedConversationIds)&&configured.excludedConversationIds.indexOf(conversationId)!==-1)return{state:'excluded',reason:'conversation'};
          if(who.scope.kind==='goal'&&configured&&Array.isArray(configured.excludedGoalIds)&&configured.excludedGoalIds.indexOf(String(who.scope.goalId||''))!==-1)return{state:'excluded',reason:'goal'};
        }catch(settingsError){return{state:'unavailable',code:'settings_unavailable'};}
      }
      draft = Object.assign({}, draft || {}, { ownerId:who.ownerId, scope:clone(who.scope), assertion:'explicit', status:'active' });
      if (!draft.source || ['user_message','user_import'].indexOf(draft.source.kind) < 0) return { state:'invalid', errors:['explicit_user_source_required'] };
      var checked = Memory.validateMemoryItem(draft, { now:typeof deps.now === 'function' ? deps.now : undefined });
      if (!checked.ok) return { state:'invalid', errors:checked.errors };
      if (checked.item.sensitivity !== 'ordinary' && checked.item.consent !== 'granted') return { state:'invalid', errors:['sensitive_consent_required'] };
      try { var result = await deps.insertItem(clone(checked.item)); return result && result.ok ? { state:'ok', item:result.item || checked.item } : { state:'unavailable', code:'write_failed' }; }
      catch (error) { return cleanError(error); }
    }

    async function remove(memoryId) {
      var loaded = await ownedItems();
      if (!loaded.ok) return loaded;
      if (typeof deps.deleteItem !== 'function') return { state:'unavailable', code:'storage_not_approved' };
      var item = loaded.items.find(function (row) { return row.id === memoryId; });
      if (!item) return { state:'not_found' };
      if (!item.userDeletable) return { state:'denied' };
      try {
        var result = await deps.deleteItem(item.id);
        return result && result.ok ? { state:'ok', deletedId:item.id } : { state:'unavailable', code:'delete_failed' };
      } catch (error) { return cleanError(error); }
    }

    async function clear(scope) {
      var who = identity();
      if (!who.ok) return who;
      if (typeof deps.clearItems !== 'function') return { state:'unavailable', code:'storage_not_approved' };
      var chosen = scope || who.scope;
      if (!chosen || (chosen.kind !== 'general' && chosen.kind !== 'goal')) return { state:'invalid_scope' };
      try {
        var result = await deps.clearItems(clone(chosen));
        return result && result.ok ? { state:'ok', removedCount:Number(result.removedCount) || 0, scope:clone(chosen) } : { state:'unavailable', code:'clear_failed' };
      } catch (error) { return cleanError(error); }
    }

    async function clearAll(){
      var who=identity();if(!who.ok)return who;if(typeof deps.clearAllItems!=='function')return{state:'unavailable',code:'storage_not_approved'};
      try{var result=await deps.clearAllItems();return result&&result.ok?{state:'ok',removedCount:Number(result.removedCount)||0}:{state:'unavailable',code:'clear_failed'};}catch(error){return cleanError(error);}
    }

    async function configure(settings) {
      var who = identity();
      if (!who.ok) return who;
      if (typeof deps.configure !== 'function') return { state:'unavailable', code:'storage_not_approved' };
      var captureMode = settings && settings.captureMode;
      var useEnabled = settings && settings.useEnabled;
      if (['explicit_only','off'].indexOf(captureMode) < 0 || typeof useEnabled !== 'boolean') return { state:'invalid_settings' };
      var payload={captureMode:captureMode,useEnabled:useEnabled};
      if(Array.isArray(settings&&settings.excludedConversationIds))payload.excludedConversationIds=settings.excludedConversationIds.filter(function(id){return typeof id==='string'&&id.length<=100;});
      if(Array.isArray(settings&&settings.excludedGoalIds))payload.excludedGoalIds=settings.excludedGoalIds.filter(function(id){return typeof id==='string'&&id.length<=100;});
      try { var result = await deps.configure(payload); return result && result.ok ? { state:'ok', settings:result.settings } : { state:'unavailable', code:'write_failed' }; }
      catch (error) { return cleanError(error); }
    }

    async function setConsent(memoryId, consent) {
      var loaded = await ownedItems();
      if (!loaded.ok) return loaded;
      if (typeof deps.setConsent !== 'function') return { state:'unavailable', code:'storage_not_approved' };
      var item = loaded.items.find(function (row) { return row.id === memoryId; });
      if (!item) return { state:'not_found' };
      if (!Memory.consentRequirement(item).required || ['granted','denied'].indexOf(consent) < 0) return { state:'invalid_consent' };
      try { var result = await deps.setConsent(item.id, consent); return result && result.ok ? { state:'ok', item:result.item } : { state:'unavailable', code:'write_failed' }; }
      catch (error) { return cleanError(error); }
    }

    async function setGoalGrant(memoryId, goalId, enabled) {
      var loaded = await ownedItems();
      if (!loaded.ok) return loaded;
      if (typeof deps.setGrant !== 'function') return { state:'unavailable', code:'storage_not_approved' };
      var item = loaded.items.find(function (row) { return row.id === memoryId; });
      if (!item || item.scope.kind !== 'general') return { state:'not_found' };
      if (typeof goalId !== 'string' || !goalId || typeof enabled !== 'boolean') return { state:'invalid_grant' };
      try { var result = await deps.setGrant(item.id, goalId, enabled); return result && result.ok ? { state:'ok', enabled:enabled } : { state:'unavailable', code:'write_failed' }; }
      catch (error) { return cleanError(error); }
    }

    async function exportOwned() {
      var loaded = await allOwnedItems();
      if (!loaded.ok) return loaded;
      var payload = Memory.exportMemory(loaded.items, loaded.ownerId, {
        now:typeof deps.now === 'function' ? deps.now : undefined,
        allowStoredWithheldConsent:true,
        trustServerTimestamps:true
      });
      return { state:'ok', payload:payload, json:JSON.stringify(payload, null, 2) };
    }

    async function whyUsed(memoryId, request) {
      var prepared = await prepareRequest(request);
      if (prepared.state !== 'ok') return prepared;
      var explanation = prepared.explanations.find(function (row) { return row && row.id === memoryId; });
      return explanation ? { state:'ok', explanation:explanation } : { state:'not_used' };
    }

    return {
      view:view, viewAll:viewAll, settings:settings, prepareRequest:prepareRequest, remember:remember, correct:correct,
      remove:remove, clear:clear, clearAll:clearAll, configure:configure, setConsent:setConsent,
      setGoalGrant:setGoalGrant, exportOwned:exportOwned, whyUsed:whyUsed
    };
  }

  var api = { createController:createController };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.MargMemoryClient = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
