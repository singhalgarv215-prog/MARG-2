/* User-facing memory control helpers. This layer renders only controller-owned
 * data and never accepts a caller-supplied owner id for a mutation. */
(function(root){
  'use strict';
  var Decision=root.MargDecisionEngine;
  if(!Decision&&typeof require==='function')try{Decision=require('./marg-decision-engine.js');}catch(_error){}
  function text(value,max){return String(value==null?'':value).trim().slice(0,max||1600);}
  function escape(value){return text(value,3000).replace(/[&<>"']/g,function(ch){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch];});}
  function contextAllowed(settings,scope,conversationId){
    settings=settings||{};scope=scope||{kind:'general'};
    if(settings.useEnabled===false)return false;
    if((settings.excludedConversationIds||[]).indexOf(String(conversationId||''))!==-1)return false;
    if(scope.kind==='goal'&&(settings.excludedGoalIds||[]).indexOf(String(scope.goalId||''))!==-1)return false;
    return true;
  }
  function memoryModel(sections){
    sections=sections||{};var rows=[];
    ['current','stale','conflicted'].forEach(function(group){(sections[group]||[]).forEach(function(row){
      var source=row.source||{},scope=row.scope||{kind:'general'};
      rows.push({id:text(row.id,120),summary:text(row.summary,1600),category:text(row.category,80),sensitivity:text(row.sensitivity||'ordinary',40),status:row.conflict?'conflicted':group,
        provenance:text(source.kind||'unknown',80),observedAt:text(source.observedAt||row.lastConfirmedAt||row.createdAt,80),
        scopeLabel:scope.kind==='goal'?'Goal '+text(scope.goalId,80):'General',freshness:text(row.freshness||group,40),
        assertion:text(row.assertion||'',40),source:source,scope:scope,consent:text(row.consent||'not_required',40),supersedesId:text(row.supersedesId||'',120),
        why:row.conflict?'Marg will not use this as settled information until you correct it.':group==='stale'?'This is kept for your review but is not treated as current.':'Marg may use this only when it is relevant to your request and allowed in this scope.'});
    });});
    var understanding=Decision&&Decision.profileUnderstanding?Decision.profileUnderstanding(rows.map(function(row){return{id:row.id,category:row.category,summary:row.summary,assertion:row.assertion,source:row.source,sensitivity:row.sensitivity,status:row.status,scope:row.scope,consent:row.consent,supersedesId:row.supersedesId};}),{useEnabled:true},{kind:'general'}):null;
    return{rows:rows,understanding:understanding};
  }
  function exportJson(payload){return JSON.stringify(payload||{},null,2);}
  function render(model,settings){
    model=model||{rows:[]};settings=settings||{};
    function rowHtml(row,evidence){return '<article class="memory-control-row" data-memory-id="'+escape(row.id)+'" data-memory-sensitivity="'+escape(row.sensitivity)+'"><div class="memory-control-head"><strong>'+escape(row.summary)+'</strong><span>'+escape(evidence||row.status)+'</span></div><div class="memory-control-meta">'+escape(row.category)+' · '+escape(row.scopeLabel)+' · '+escape(row.provenance)+(row.observedAt?' · '+escape(row.observedAt):'')+'</div><p>'+escape(row.why)+'</p><div class="memory-control-actions"><button type="button" data-memory-action="why">Why used?</button><button type="button" data-memory-action="correct">Correct</button><button type="button" data-memory-action="scope">Scope</button><button type="button" data-memory-action="delete">Delete</button></div></article>';}
    var byId=Object.create(null);(model.rows||[]).forEach(function(row){byId[row.id]=row;});
    var headings={background:'Background',goals:'Goals',preferences:'Preferences',constraints:'Constraints'},understanding=model.understanding,rows='';
    if(understanding&&understanding.sections){Object.keys(headings).forEach(function(group){var entries=understanding.sections[group]||[];if(!entries.length)return;rows+='<section class="memory-understanding-section" data-understanding-section="'+group+'"><h3>'+headings[group]+'</h3>'+entries.map(function(entry){return byId[entry.id]?rowHtml(byId[entry.id],entry.evidenceLabel):'';}).join('')+'</section>';});}
    if(!rows)rows=(model.rows||[]).map(function(row){return rowHtml(row,'');}).join('');
    return '<div class="memory-control-toolbar"><label><input id="memory-use-toggle" data-memory-action="toggle-use" type="checkbox" '+(settings.useEnabled===false?'':'checked')+'> Allow relevant memory in replies</label><button type="button" data-memory-action="exclude-chat">Exclude/include this chat</button><button type="button" data-memory-action="exclude-goal">Exclude/include this goal</button><button type="button" data-memory-action="export">Export JSON</button><button type="button" class="danger" data-memory-action="delete-all">Delete all memory</button></div>'+(rows||'<div class="memory-control-empty">Nothing saved yet</div>');
  }
  async function snapshot(controller){
    if(!controller)return{state:'unavailable'};
    var view=typeof controller.viewAll==='function'?await controller.viewAll():await controller.view();
    if(!view||view.state!=='ok')return view||{state:'unavailable'};
    var settings=typeof controller.settings==='function'?await controller.settings():{state:'ok',settings:{useEnabled:true,captureMode:'explicit_only'}};
    return{state:'ok',model:memoryModel(view.sections),settings:settings&&settings.settings||{useEnabled:true,captureMode:'explicit_only'},raw:view};
  }
  var api={contextAllowed:contextAllowed,memoryModel:memoryModel,exportJson:exportJson,render:render,snapshot:snapshot,escape:escape};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;root.MargUserControls=api;
})(typeof window!=='undefined'?window:globalThis);
