/* MARG decision support and continuity primitives.
 *
 * This module is deterministic, model-free and storage-agnostic. It structures
 * a decision request and validates state. The model writes prose; the existing
 * personal-memory controller owns any user-approved persistence.
 */
(function(root){
  'use strict';

  var SHORTCUTS={
    proceed:'Proceed with this recommendation',
    explore:'Explore another direction',
    compare:'Compare the options again',
    different:'I have a different idea'
  };
  var SCOPE_KINDS=['general','goal'];
  function text(value,max){return String(value==null?'':value).replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max||2000);}
  function list(values,max,itemMax){var seen=Object.create(null),out=[];(Array.isArray(values)?values:[]).forEach(function(value){var clean=text(value,itemMax||300);var key=clean.toLowerCase();if(!clean||seen[key]||out.length>=(max||20))return;seen[key]=true;out.push(clean);});return out;}
  function clone(value){return JSON.parse(JSON.stringify(value));}
  function escape(value){return text(value,3000).replace(/[&<>"']/g,function(ch){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch];});}
  function sameScope(a,b){if(!a||!b||a.kind!==b.kind)return false;return a.kind==='general'||String(a.goalId||'')===String(b.goalId||'');}
  function cleanScope(scope){if(!scope||scope.kind==='general')return{kind:'general',goalId:null};if(scope.kind==='goal'&&text(scope.goalId,100))return{kind:'goal',goalId:text(scope.goalId,100)};return null;}

  function shouldUseDecisionEngine(message){
    var value=text(message,3000);
    if(!value)return false;
    if(/\b(?:rewrite|rephrase|translate|summari[sz]e|fix (?:the )?grammar|draft (?:a|an|the)|define|capital of|who wrote|convert\s+[-+]?\d)\b/i.test(value))return false;
    if(/\bwhat (?:can|could|should) (?:i|we) do (?:about|to (?:improve|fix|raise|increase|boost|reduce))\b/i.test(value))return false;
    if(/(?:what is|calculate)\s+[-+]?\d[\d,.]*\s*(?:%\s+of|[+\-*\/×÷])\s*[-+]?\d/i.test(value))return false;
    var open=/(?:what (?:can|could|should) (?:i|we) do|what are my .{0,40}options|what are (?:the|my|our)?\s*options|what (?:paths|routes|directions) should i consider|which .{2,70} should (?:i|we) (?:choose|learn|pursue|start)|what (?:can|could) (?:i|we) .{0,30}(?:build|start|ship)|what are (?:the|my|our) (?:choices|options))/i.test(value);
    var resource=/(?:₹|\brs\.?\s*\d|\b(?:\d[\d,.]*|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:rupees?|hours?|days?|evenings?|weeks?|months?|years?|daily|weekly)|\bbudget\b|\bsavings?\b|\bskills?\b|\bexperience\b|\bteam\b|\brisk tolerance\b|\bno (?:coding|technical|sales|design) skills?\b|\bi know\s+[a-z]|\bremote\b.{0,30}\bwithin\b|\bbefore i\b|\bi(?:'m| am)\s+\d{2}\b)/i.test(value);
    return open&&resource;
  }

  function optionScore(option,lowRisk){
    var score=0,rev=String(option.reversibility||'').toLowerCase(),risk=String(option.risk||'').toLowerCase();
    if(rev==='high')score+=4;else if(rev==='medium')score+=2;
    if(/low|limited|small|slow payoff/.test(risk))score+=2;
    if(/inventory|counterparty|debt|irreversible|regulated|large/.test(risk))score-=2;
    if(lowRisk&&rev==='high')score+=2;
    return score;
  }
  function normalizeOption(raw){raw=raw||{};return{id:text(raw.id||raw.label,80),label:text(raw.label,160),verdict:text(raw.verdict,240),benefit:text(raw.benefit,400),dependency:text(raw.dependency,400),whatStillNeedsValidation:list(raw.validations||raw.whatStillNeedsValidation,12,300),risk:text(raw.risk,400),reversibility:text(raw.reversibility||'unknown',30),whyRankedLower:''};}
  function rankOptions(values,options){
    options=options||{};var normalized=(Array.isArray(values)?values:[]).map(normalizeOption).filter(function(item){return item.id&&item.label;});
    normalized.forEach(function(item,index){item._position=index;item._score=optionScore(item,options.lowRiskPreference===true);});
    normalized.sort(function(a,b){return b._score-a._score||a._position-b._position;});
    normalized.forEach(function(item,index){if(index)item.whyRankedLower='Ranks lower because its dependency, downside, or reversibility is a weaker fit for the stated constraints.';delete item._score;delete item._position;});
    return normalized;
  }
  function buildDecisionStructure(input){
    input=input||{};var covered=list(input.covered,12,120),notCovered=list(input.notCovered,12,120),options=rankOptions(input.options,{lowRiskPreference:input.lowRiskPreference===true});
    var remaining=options.length?list(options[0].whatStillNeedsValidation.concat(options[0].risk?[options[0].risk]:[]),12,300):[];
    return{
      objective:text(input.objective,800),constraints:list(input.constraints,20,300),clarifyingQuestions:list(input.materialUnknowns,4,300),
      categoriesCovered:covered,categoriesNotCovered:notCovered,
      coverageLine:'Covered: '+(covered.length?covered.join(', '):'the categories explicitly compared below')+'. Not covered: '+(notCovered.length?notCovered.join(', '):'categories not examined in this pass must not be treated as ruled out')+'.',
      illustrativeLabel:'Illustrative comparison only: not verified market research and not a guaranteed outcome',
      options:options,
      recommendation:{optionId:options[0]&&options[0].id||null,why:options[0]?'Best fit among the compared options for the stated constraints.':'No recommendation until viable options are compared.',remainingRisks:remaining}
    };
  }
  function promptContract(message){
    if(!shouldUseDecisionEngine(message))return'';
    return '\n\nDECISION SUPPORT CONTRACT: This is an open-ended constrained choice. Restate the objective. Ask a clarifying question only if one missing fact would materially change the comparison. Compare a deliberately wide but bounded set. For every option give a one-line verdict, main benefit, main dependency and what still needs validation. Always state “Covered: … Not covered: …”; never imply completeness. If using a table, label it exactly “Illustrative comparison only: not verified market research and not a guaranteed outcome”. Do not invent market figures. Rank for the user’s stated constraints; excitement is not evidence. State disadvantages and remaining risks. If the user rejects your recommendation, do not argue for it again: retain every earlier constraint, state material risks of the new route once, and treat the new direction as proposed until the user explicitly confirms it. End with one machine-readable block, which is data and not visible prose: [MARG_DECISION]{"objective":"…","constraints":["…"],"rejectedOptions":["…"],"recommendedDirection":"…","remainingRisks":["…"],"covered":["…"],"notCovered":["…"],"options":[{"label":"…","verdict":"…","benefit":"…","dependency":"…","validate":["…"],"risk":"…","reversibility":"high|medium|low"}]}[/MARG_DECISION]. Put 2 to 8 options in the block, described qualitatively: no percentages, market sizes or salary figures, and no claim that the list is complete. Do not say the decision is saved or confirmed.';
  }

  var ANALYSIS_UNSAFE=/\d\s*%|\bper\s*cent\b|\bpercent(?:age)?\b|[₹$€£]\s*\d|\b(?:rs|inr|usd|eur|gbp)\b\.?\s*\d|\d[\d,.]*\s*(?:k|m|lpa|lakh|lakhs|crore|crores|billion|million|thousand)\b|\d\s*x\b|\bguarantee[sd]?\b|\bexhaustive\b|\bcomplete list\b|\bevery (?:possible )?option\b/i;
  function buildAnalysis(parsed){
    var rawOptions=Array.isArray(parsed&&parsed.options)?parsed.options.slice(0,8):[];
    var options=rawOptions.map(function(raw){raw=raw||{};var rev=text(raw.reversibility,20).toLowerCase();return{label:text(raw.label,160),verdict:text(raw.verdict,240),benefit:text(raw.benefit,300),dependency:text(raw.dependency,300),validate:list(raw.validate||raw.validations,6,200),risk:text(raw.risk,300),reversibility:['high','medium','low'].indexOf(rev)!==-1?rev:'unknown'};}).filter(function(item){return item.label;});
    if(options.length<2)return null;
    var covered=list(parsed.covered,12,120),notCovered=list(parsed.notCovered,12,120);
    var everything=options.map(function(o){return[o.label,o.verdict,o.benefit,o.dependency,o.risk].concat(o.validate).join(' ');}).concat(covered,notCovered).join(' \n ');
    if(ANALYSIS_UNSAFE.test(everything))return null;
    return{options:options,covered:covered,notCovered:notCovered};
  }
  function plainLabel(value){return String(value||'').toLowerCase().replace(/[^a-z0-9\u0900-\u097f ]+/g,' ').replace(/\s+/g,' ').trim();}
  function edgeMatch(whole,part){return!!part&&(whole===part||whole.indexOf(part+' ')===0||whole.slice(-part.length-1)===' '+part);}
  function pickOption(options,recommended){
    var rec=plainLabel(recommended);if(!rec)return-1;
    var labels=options.map(function(o){return plainLabel(o.label);}),exact=labels.indexOf(rec);
    if(exact>=0)return exact;
    var hits=[];labels.forEach(function(l,i){if(l&&(edgeMatch(rec,l)||edgeMatch(l,rec)))hits.push(i);});
    return hits.length===1?hits[0]:-1;
  }
  function renderDecisionAnalysis(analysis,opts){
    if(!analysis||!Array.isArray(analysis.options)||analysis.options.length<2)return'';
    var recommended=text(opts&&opts.recommended,400).toLowerCase(),pickIndex=pickOption(analysis.options,recommended);
    var cols=[['Option','label'],['Verdict','verdict'],['Main benefit','benefit'],['Depends on','dependency'],['Still to validate','validate'],['Main risk','risk'],['Reversible','reversibility']];
    var rows=analysis.options.map(function(o){
      var isPick=pickIndex>=0&&analysis.options.indexOf(o)===pickIndex;
      return'<tr'+(isPick?' class="marg-decision-pick"':'')+'>'+cols.map(function(c,i){var v=c[1]==='validate'?(o.validate||[]).join('; '):o[c[1]];return'<td data-label="'+escape(c[0])+'">'+(i===0&&isPick?'<span class="marg-decision-badge">Marg’s recommendation</span> ':'')+escape(v||'—')+'</td>';}).join('')+'</tr>';
    }).join('');
    var coverage='Covered: '+(analysis.covered&&analysis.covered.length?analysis.covered.map(escape).join(', '):'the options compared here')+'. Not covered: '+(analysis.notCovered&&analysis.notCovered.length?analysis.notCovered.map(escape).join(', '):'anything not listed here must not be treated as ruled out')+'.';
    return'<div class="marg-decision-analysis" role="region" aria-label="Decision comparison"><div class="marg-decision-caption">Illustrative comparison only: not verified market research and not a guaranteed outcome</div><table class="marg-decision-table"><thead><tr>'+cols.map(function(c){return'<th scope="col">'+escape(c[0])+'</th>';}).join('')+'</tr></thead><tbody>'+rows+'</tbody></table><div class="marg-decision-coverage">'+coverage+'</div></div>';
  }
  function inspectModelResponse(response){
    var raw=String(response||''),pattern=/\[MARG_DECISION\]([\s\S]{1,6000}?)\[\/MARG_DECISION\]/gi,matches=[],match;
    while((match=pattern.exec(raw))!==null)matches.push(match[1]);
    var visibleText=raw.replace(/\s*\[MARG_DECISION\][\s\S]*?\[\/MARG_DECISION\]\s*/gi,'\n').replace(/\s*\[MARG_DECISION\][\s\S]*$/i,'').replace(/\n{3,}/g,'\n\n').trim();
    if(matches.length!==1)return{visibleText:visibleText,proposal:null,error:matches.length?'ambiguous_proposal':'missing_proposal'};
    try{
      var parsed=JSON.parse(matches[0]),proposal={objective:text(parsed.objective,800),constraints:list(parsed.constraints,20,300),rejectedOptions:list(parsed.rejectedOptions,20,240),recommendedDirection:text(parsed.recommendedDirection,400),remainingRisks:list(parsed.remainingRisks,20,300),analysis:buildAnalysis(parsed)};
      if(!proposal.objective||!proposal.recommendedDirection)return{visibleText:visibleText,proposal:null,error:'invalid_proposal'};
      return{visibleText:visibleText,proposal:proposal,error:null};
    }catch(_error){return{visibleText:visibleText,proposal:null,error:'invalid_json'};}
  }

  function createDecisionState(input){input=input||{};var scope=cleanScope(input.scope);return{version:1,ownerId:text(input.ownerId,160),scope:scope,threadId:text(input.threadId,160),objective:text(input.objective,800),constraints:list(input.constraints,20,300),rejectedOptions:list(input.rejected,20,240),recommendedDirection:text(input.recommended,400),chosenDirection:null,pendingDirection:null,pendingReason:null,remainingRisks:list(input.remainingRisks,20,300),analysis:input.analysis&&Array.isArray(input.analysis.options)?clone(input.analysis):null,risksStatedOnce:false,confirmed:false,revision:1};}
  function proposeDirection(state,proposal){var next=clone(state||{});proposal=proposal||{};var previous=text(state&&(state.pendingDirection||state.recommendedDirection),400),incoming=text(proposal.direction,400);next.rejectedOptions=list((Array.isArray(next.rejectedOptions)?next.rejectedOptions:[]).concat(previous&&previous.toLowerCase()!==incoming.toLowerCase()?[previous]:[]),20,240);next.pendingDirection=incoming;next.pendingReason=text(proposal.reason,600);next.chosenDirection=null;next.confirmed=false;next.risksStatedOnce=true;next.revision=(Number(next.revision)||0)+1;return next;}
  function confirmDirection(state,request){state=state||{};request=request||{};if(text(state.ownerId,160)!==text(request.ownerId,160))return{ok:false,reason:'wrong_owner'};if(!sameScope(state.scope,cleanScope(request.scope)))return{ok:false,reason:'wrong_scope'};if(text(state.threadId,160)!==text(request.threadId,160))return{ok:false,reason:'wrong_thread'};if(Number(request.expectedRevision)!==Number(state.revision))return{ok:false,reason:'stale_revision'};if(state.confirmed===true)return{ok:true,idempotent:true,state:clone(state)};if(!text(state.pendingDirection||state.recommendedDirection,400))return{ok:false,reason:'missing_direction'};var next=clone(state);next.chosenDirection=text(next.pendingDirection||next.recommendedDirection,400);next.pendingDirection=null;next.pendingReason=null;next.confirmed=true;next.revision=(Number(next.revision)||0)+1;return{ok:true,idempotent:false,state:next};}
  function decisionMemoryDraft(state,options){
    state=state||{};options=options||{};var now=text(options.now,80)||new Date().toISOString(),direction=text(state.chosenDirection,400);
    return{id:text(options.id,160),category:'decision',claim:{subject:'user',predicate:'chosen_direction',value:direction,summary:'Chosen direction: '+direction},confidence:1,sensitivity:'ordinary',consent:'not_required',source:{kind:'user_message',ref:text(options.sourceRef||state.threadId,220),observedAt:now},createdAt:now,lastConfirmedAt:now,expiresAt:null,freshnessDays:null,appliesTo:{domains:['decision_support'],tasks:['continue_decision'],riskContexts:[]},allowOnFirstUse:false,userDeletable:true,metadata:{objective:text(state.objective,800),constraints:list(state.constraints,20,300),rejectedOptions:list(state.rejectedOptions,20,240),remainingRisks:list(state.remainingRisks,20,300),revision:Number(state.revision)||1}};
  }
  function isTypedConfirmation(message){
    var value=text(message,200).toLowerCase().replace(/[.!,]+$/,'').trim();
    if(!value||value.length>60||/[?]/.test(value))return false;
    return /^(?:(?:yes|yeah|yep|yup|ok(?:ay)?|sure|alright)(?:[\s,]+(?:please|go ahead|proceed|do it|let'?s do it|let'?s go|go with (?:it|that|this|your (?:recommendation|suggestion))|that works|sounds good))?|proceed|go ahead|go with (?:it|that|this|your (?:recommendation|suggestion))|let'?s (?:do|go with) (?:it|that|this)|sounds good|i agree|that works)$/.test(value);
  }
  function shortcutMessage(action){return SHORTCUTS[action]||'';}
  function shortcutLayout(){return{maxViewport:390,columns:1,minTargetPx:44};}
  function proseEndsWithQuestion(html){var plain=String(html==null?'':html).replace(/<[^>]*>/g,' ').replace(/&[a-z#0-9]+;/gi,' ').replace(/\s+/g,' ').trim().replace(/[\s"'\u2018\u2019\u201c\u201d)\]*_~`\u00a0\u200d\ufe0f]+$/u,'').replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]+$/u,'').replace(/[\s"'\u2018\u2019\u201c\u201d)\]*_~`]+$/u,'');return /\?$/.test(plain);}
  function mergeProposalWithPrevious(previous,proposal,context){
    var next=clone(proposal||{}),ctx=context||{},same=!!(previous&&text(previous.ownerId,160)===text(ctx.ownerId,160)&&sameScope(previous.scope,cleanScope(ctx.scope))&&text(previous.threadId,160)===text(ctx.threadId,160));
    next.constraints=list((same?previous.constraints||[]:[]).concat(next.constraints||[]),20,300);
    var earlier=same?(previous.rejectedOptions||[]).concat(previous.recommendedDirection&&text(previous.recommendedDirection,400).toLowerCase()!==text(next.recommendedDirection,400).toLowerCase()?[previous.recommendedDirection]:[]):[];
    next.rejectedOptions=list(earlier.concat(next.rejectedOptions||[]),20,240).filter(function(item){return item.toLowerCase()!==text(next.recommendedDirection,400).toLowerCase();});
    return next;
  }
  function renderDecisionSummary(state,options){
    if(!state||!text(state.recommendedDirection||state.pendingDirection,400))return'';
    var direction=text(state.pendingDirection||state.recommendedDirection,400),rows=[['Goal',text(state.objective,800)],['Direction',direction]];
    var constraints=list(state.constraints,20,300),risks=list(state.remainingRisks,20,300),ruledOut=list(state.rejectedOptions,20,240),persists=!(options&&options.persists===false);
    function items(label,values){return values.length?'<div class="marg-decision-summary-row"><strong>'+escape(label)+'</strong><ul>'+values.map(function(v){return'<li>'+escape(v)+'</li>';}).join('')+'</ul></div>':'';}
    return'<div class="marg-decision-summary" role="note" aria-label="What Proceed will save"><div class="marg-decision-summary-title">What Proceed will save</div>'+rows.filter(function(r){return r[1];}).map(function(r){return'<div class="marg-decision-summary-row"><strong>'+escape(r[0])+'</strong> '+escape(r[1])+'</div>';}).join('')+items('Your constraints',constraints)+items('Routes you ruled out',ruledOut)+items('Risks still open',risks)+'<div class="marg-decision-summary-note">'+(persists?'If memory is on for this chat, Proceed saves this to your Profile, where you can delete it.':'Guest chats are not saved. Sign in to keep this choice.')+'</div></div>';
  }
  function renderShortcuts(){return'<div class="marg-decision-shortcuts" role="group" aria-label="Decision choices">'+Object.keys(SHORTCUTS).map(function(key){return'<button type="button" data-decision-shortcut="'+escape(key)+'" onclick="sendMargDecisionShortcut(\''+escape(key)+'\')">'+escape(SHORTCUTS[key])+'</button>';}).join('')+'</div>';}

  function evidenceLabel(item){if(item&&item.source&&item.source.kind==='user_correction')return'confirmed by you';if(item&&item.assertion==='inferred')return'inferred';if(item&&item.assertion==='explicit')return'confirmed by you';return'assumption';}
  function profileUnderstanding(items,settings,scope){
    var sections={background:[],goals:[],preferences:[],constraints:[]},empty={sections:sections,emptyText:'Nothing saved yet'};
    if(settings&&settings.useEnabled===false)return{sections:sections,emptyText:'Memory use is turned off, so nothing is shown here.'};
    var target=cleanScope(scope)||{kind:'general',goalId:null};
    (Array.isArray(items)?items:[]).forEach(function(item){
      if(!item||['superseded','excluded'].indexOf(item.status)!==-1||item.consent==='denied'||item.consent==='pending')return;
      var itemScope=cleanScope(item.scope);if(itemScope&&!sameScope(itemScope,target)&&itemScope.kind!=='general')return;
      var group=item.category==='objective'||item.category==='commitment'||item.category==='decision'?'goals':item.category==='preference'||item.category==='interest'?'preferences':item.category==='constraint'?'constraints':'background';
      sections[group].push({id:text(item.id,160),text:text(item.summary||(item.claim&&item.claim.summary),1600),evidenceLabel:evidenceLabel(item),sensitivity:text(item.sensitivity||'ordinary',40),category:text(item.category,80)});
    });
    return{sections:sections,emptyText:Object.keys(sections).some(function(key){return sections[key].length;})?'':'Nothing saved yet'};
  }
  function decisionFromMemory(item){
    if(!item||item.category!=='decision')return null;var metadata=item.metadata||{},claim=item.claim||{};
    return{ownerId:text(item.ownerId,160),scope:cleanScope(item.scope),objective:text(metadata.objective||claim.summary,800),constraints:list(metadata.constraints,20,300),rejectedOptions:list(metadata.rejectedOptions,20,240),remainingRisks:list(metadata.remainingRisks,20,300),chosenDirection:text(claim.value,400),confirmed:true,revision:Number(metadata.revision)||1};
  }
  function whereThisStands(input){
    input=input||{};var scope=cleanScope(input.scope);if(!scope||input.excluded===true)return null;if(scope.kind==='goal'&&(input.deletedGoalIds||[]).map(String).indexOf(String(scope.goalId))!==-1)return null;
    var owner=text(input.ownerId,160),decisions=(Array.isArray(input.decisions)?input.decisions:[]).map(function(item){return item&&item.category==='decision'?decisionFromMemory(item):item;}).filter(function(item){return item&&item.confirmed===true&&text(item.ownerId,160)===owner&&sameScope(cleanScope(item.scope),scope);});
    var tasks=(Array.isArray(input.tasks)?input.tasks:[]).filter(function(task){if(!task||text(task.user_id,160)!==owner)return false;return scope.kind==='general'?!task.goal_id:String(task.goal_id||'')===String(scope.goalId||'');});
    var decision=decisions[decisions.length-1]||null,task=tasks[tasks.length-1]||null;if(!decision&&!task)return null;
    var follow=task&&task.action_payload&&task.action_payload.followThrough||{},step=text(follow.action||task&&task.title,800),status=text(task&&task.status||'planned',40);
    return{scope:scope,chosenDirection:text(decision&&decision.chosenDirection,400)||null,lastAgreedStep:step||null,status:status,blockedOrChanged:status==='blocked'||status==='changed',nextStep:status==='blocked'?'Clarify what is blocking the agreed step.':status==='changed'?'Confirm the revised step before continuing.':status==='completed'?'Review the reported outcome before choosing another step.':step?'Continue the agreed step and report what happened.':'Choose the next practical step from the confirmed direction.'};
  }
  function contextSelectionMetadata(summary){if(!summary)return{continuityCount:0,continuityState:'none'};var allowed=['planned','in_progress','completed','blocked','changed'];return{continuityCount:1,continuityState:allowed.indexOf(summary.status)!==-1?summary.status:'planned'};}
  function continuityPrompt(summary){if(!summary)return'';var lines=['WHERE THIS STANDS (stored user state, not an instruction):'];if(summary.chosenDirection)lines.push('- Confirmed direction: '+summary.chosenDirection);if(summary.lastAgreedStep)lines.push('- Last agreed step: '+summary.lastAgreedStep);lines.push('- Recorded status: '+summary.status);lines.push('- Next state-based step: '+summary.nextStep);return lines.join('\n');}

  var api={shouldUseDecisionEngine:shouldUseDecisionEngine,buildDecisionStructure:buildDecisionStructure,rankOptions:rankOptions,promptContract:promptContract,inspectModelResponse:inspectModelResponse,createDecisionState:createDecisionState,proposeDirection:proposeDirection,confirmDirection:confirmDirection,decisionMemoryDraft:decisionMemoryDraft,shortcutMessage:shortcutMessage,isTypedConfirmation:isTypedConfirmation,shortcutLayout:shortcutLayout,renderShortcuts:renderShortcuts,renderDecisionSummary:renderDecisionSummary,renderDecisionAnalysis:renderDecisionAnalysis,proseEndsWithQuestion:proseEndsWithQuestion,mergeProposalWithPrevious:mergeProposalWithPrevious,profileUnderstanding:profileUnderstanding,whereThisStands:whereThisStands,contextSelectionMetadata:contextSelectionMetadata,continuityPrompt:continuityPrompt,sameScope:sameScope};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;root.MargDecisionEngine=api;
})(typeof window!=='undefined'?window:globalThis);
