/* MARG sources: turns the web-search data that comes back with an answer into what the student sees.
 *  - parse():           the searches that ran, the sites read, and which sentence each site supports
 *  - annotate():        adds a citation marker after each supported sentence of the reply (stored in the saved reply)
 *  - renderCitations(): turns those markers into small numbered links
 *  - renderResearchBox(): a compact "Searched the web" box listing the searches and the sites
 * Only https links are ever linked. Nothing here invents a source: every number points at a site the search returned.
 * General: no exam vocabulary. */
(function(root){
  'use strict';
  var MAX_SOURCES=8, MAX_QUERIES=6, MAX_MARKERS=12, MAX_SAVED_SUPPORTS=24;
  var CITE_PATTERN=/\[MARG_CITE:([\d,\s]+)\]/g;

  function escapeHtml(value){
    return String(value==null?'':value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#039;');
  }
  function oneLine(value,max){return String(value==null?'':value).replace(/[\r\n]+/g,' ').replace(/\s+/g,' ').trim().slice(0,max);}
  function isHttps(uri){return /^https:\/\//i.test(String(uri||''));}

  function parse(payload){
    var empty={queries:[],sources:[],supports:[]};
    var candidate=payload&&payload.candidates&&payload.candidates[0];
    var meta=candidate&&candidate.groundingMetadata;
    if(!meta||typeof meta!=='object')return empty;
    var queries=[],seenQuery={};
    (Array.isArray(meta.webSearchQueries)?meta.webSearchQueries:[]).forEach(function(q){
      var text=oneLine(q,140);
      if(text&&!seenQuery[text.toLowerCase()]&&queries.length<MAX_QUERIES){seenQuery[text.toLowerCase()]=true;queries.push(text);}
    });
    var sources=[],byUri={},chunkToSource={};
    (Array.isArray(meta.groundingChunks)?meta.groundingChunks:[]).forEach(function(chunk,index){
      var web=chunk&&chunk.web,uri=String(web&&web.uri||'').trim().slice(0,1000);
      if(!isHttps(uri))return;
      if(byUri[uri]){chunkToSource[index]=byUri[uri];return;}
      if(sources.length>=MAX_SOURCES)return;
      sources.push({title:oneLine(web.title||'Web source',100)||'Web source',uri:uri});
      byUri[uri]=sources.length;chunkToSource[index]=sources.length;
    });
    var supports=[];
    (Array.isArray(meta.groundingSupports)?meta.groundingSupports:[]).forEach(function(support){
      var text=String(support&&support.segment&&support.segment.text||'').trim();
      if(!text)return;
      var ids=[];
      (Array.isArray(support.groundingChunkIndices)?support.groundingChunkIndices:[]).forEach(function(i){
        var n=chunkToSource[i];if(n&&ids.indexOf(n)===-1)ids.push(n);
      });
      ids.sort(function(a,b){return a-b;});
      if(ids.length)supports.push({text:text,sources:ids});
    });
    return {queries:queries,sources:sources,supports:supports};
  }

  function fencedRanges(text){
    var ranges=[],open=-1,pos=0;
    String(text).split('\n').forEach(function(line){
      if(/^\s*```/.test(line)){
        if(open<0)open=pos;else{ranges.push([open,pos+line.length]);open=-1;}
      }
      pos+=line.length+1;
    });
    if(open>=0)ranges.push([open,text.length]);
    var source=String(text),reportOpen='[[MARG_REPORT]]',reportClose='[[/MARG_REPORT]]',at=0;
    while((at=source.indexOf(reportOpen,at))>=0){var end=source.indexOf(reportClose,at+reportOpen.length);ranges.push([at,end<0?source.length:end+reportClose.length]);at=end<0?source.length:end+reportClose.length;}
    return ranges;
  }

  function annotate(response,info){
    var text=String(response==null?'':response);
    if(!text||!info||!Array.isArray(info.supports)||!info.supports.length||!Array.isArray(info.sources)||!info.sources.length)return text;
    var fences=fencedRanges(text),byPos={};
    info.supports.forEach(function(support){
      var needle=String(support.text||'').trim();
      if(!needle)return;
      var at=text.indexOf(needle);
      if(at<0)return;
      var end=at+needle.length;
      if(fences.some(function(r){return at>=r[0]&&at<r[1];}))return;
      var pos=/[.!?]/.test(text.charAt(end-1))?end-1:end;
      var ids=(support.sources||[]).filter(function(n){return n>=1&&n<=info.sources.length;});
      if(!ids.length)return;
      byPos[pos]=(byPos[pos]||[]).concat(ids);
    });
    var positions=Object.keys(byPos).map(Number).sort(function(a,b){return a-b;}).slice(0,MAX_MARKERS);
    for(var i=positions.length-1;i>=0;i--){
      var ids=byPos[positions[i]].filter(function(n,k,all){return all.indexOf(n)===k;}).sort(function(a,b){return a-b;});
      text=text.slice(0,positions[i])+'[MARG_CITE:'+ids.join(',')+']'+text.slice(positions[i]);
    }
    return text;
  }

  function encodeMarker(info){
    var payload={q:(info&&info.queries||[]).slice(0,MAX_QUERIES),s:(info&&info.sources||[]).slice(0,MAX_SOURCES).map(function(s){return {t:s.title,u:s.uri};}),p:(info&&info.supports||[]).slice(0,MAX_SAVED_SUPPORTS).map(function(s){return {t:oneLine(s&&s.text,600),s:(s&&s.sources||[]).slice(0,MAX_SOURCES)};})};
    /* the marker goes through the text renderer, which rewrites ' and * ; escape them too */
    var safe=encodeURIComponent(JSON.stringify(payload)).replace(/[!'()*~]/g,function(c){return '%'+c.charCodeAt(0).toString(16).toUpperCase();});
    return '[MARG_SOURCES:'+safe+']';
  }

  function decodeMarker(encoded){
    var out={queries:[],sources:[],supports:[]},data;
    try{data=JSON.parse(decodeURIComponent(String(encoded||'')));}catch(e){return out;}
    var list=Array.isArray(data)?data.map(function(s){return {title:s&&s.title,uri:s&&s.uri};}):data&&Array.isArray(data.s)?data.s.map(function(s){return {title:s&&s.t,uri:s&&s.u};}):[];
    list.forEach(function(s){
      if(s&&isHttps(s.uri)&&out.sources.length<MAX_SOURCES)out.sources.push({title:oneLine(s.title||'Web source',100)||'Web source',uri:String(s.uri).slice(0,1000)});
    });
    if(data&&!Array.isArray(data)&&Array.isArray(data.q))data.q.forEach(function(q){var t=oneLine(q,140);if(t&&out.queries.length<MAX_QUERIES)out.queries.push(t);});
    if(data&&!Array.isArray(data)&&Array.isArray(data.p))data.p.forEach(function(p){var t=oneLine(p&&p.t,600),ids=(p&&Array.isArray(p.s)?p.s:[]).map(Number).filter(function(n,i,all){return n>=1&&n<=out.sources.length&&all.indexOf(n)===i;}).sort(function(a,b){return a-b;});if(t&&ids.length&&out.supports.length<MAX_SAVED_SUPPORTS)out.supports.push({text:t,sources:ids});});
    return out;
  }

  function mergeInfos(infos){
    var queries=[],sources=[],supports=[],querySeen={},sourceByUri={};
    (infos||[]).forEach(function(info){
      (info&&info.queries||[]).forEach(function(query){var q=oneLine(query,140),key=q.toLowerCase();if(q&&!querySeen[key]&&queries.length<MAX_QUERIES){querySeen[key]=true;queries.push(q);}});
      var remap={};
      (info&&info.sources||[]).forEach(function(source,index){var uri=String(source&&source.uri||'');if(!isHttps(uri))return;var id=sourceByUri[uri];if(!id&&sources.length<MAX_SOURCES){sources.push({title:oneLine(source.title||'Web source',100)||'Web source',uri:uri.slice(0,1000)});id=sources.length;sourceByUri[uri]=id;}if(id)remap[index+1]=id;});
      (info&&info.supports||[]).forEach(function(support){var ids=(support.sources||[]).map(function(id){return remap[id];}).filter(function(id,i,all){return id&&all.indexOf(id)===i;}).sort(function(a,b){return a-b;});var value=oneLine(support.text,600);if(value&&ids.length&&supports.length<MAX_SAVED_SUPPORTS)supports.push({text:value,sources:ids});});
    });
    return{queries:queries,sources:sources,supports:supports};
  }

  function infoPayload(info){
    return{candidates:[{groundingMetadata:{webSearchQueries:(info.queries||[]).slice(),groundingChunks:(info.sources||[]).map(function(source){return{web:{uri:source.uri,title:source.title}};}),groundingSupports:(info.supports||[]).map(function(support){return{segment:{text:support.text},groundingChunkIndices:(support.sources||[]).map(function(id){return id-1;})};})}}]};
  }

  function mergePayloads(){return infoPayload(mergeInfos(Array.prototype.map.call(arguments,parse)));}

  function claimKey(value){return oneLine(value,4000).replace(/[“”]/g,'"').replace(/[‘’]/g,"'").toLowerCase();}
  function returnedUrlSet(info){var out={};(info&&info.sources||[]).forEach(function(source){if(isHttps(source.uri))out[String(source.uri)]=true;});return out;}
  function cleanClaimText(value,allowed){
    var text=oneLine(value,4000);
    return text.replace(/(?:https?:\/\/|javascript:)[^\s<>"']+/gi,function(url){var trimmed=url.replace(/[),.;!?]+$/,'');return allowed[trimmed]?trimmed:'[link omitted: not returned by search]';});
  }
  function supportIdsFor(text,info){
    var key=claimKey(text),ids=[];
    (info&&info.supports||[]).forEach(function(support){if(claimKey(support.text)!==key)return;(support.sources||[]).forEach(function(id){if(id>=1&&id<=(info.sources||[]).length&&ids.indexOf(id)===-1)ids.push(id);});});
    return ids.sort(function(a,b){return a-b;});
  }
  function normaliseClaim(input,info,stats,allowed){
    var source=typeof input==='string'?{text:input,label:'INFERENCE'}:(input&&typeof input==='object'?input:{}),raw=oneLine(source.text,4000),requested=oneLine(source.label,40).toUpperCase(),ids=supportIdsFor(raw,info),label,down=false,reason='';
    if(requested==='CONFLICTING'){
      if(ids.length>=2)label='CONFLICTING';else{label='INFERENCE';down=true;reason='Conflict label lacked two returned sources.';}
    }else if(ids.length){label='SOURCE-BACKED';}
    else if(requested==='SOURCE-BACKED'){label='INFERENCE';down=true;reason='No exact claim tie to a returned source.';}
    else if(['FROM YOU','INFERENCE','UNKNOWN'].indexOf(requested)!==-1)label=requested;
    else label='INFERENCE';
    if(label==='SOURCE-BACKED'||label==='CONFLICTING')stats.tied+=1;
    if(down)stats.downgraded+=1;
    stats.total+=1;
    var out={text:cleanClaimText(raw,allowed),label:label,sourceNumbers:label==='SOURCE-BACKED'||label==='CONFLICTING'?ids:[]};
    if(down){out.downgraded=true;out.downgradeReason=reason;}
    return out;
  }
  function claimList(value,limit,info,stats,allowed){return(Array.isArray(value)?value:[]).slice(0,limit).map(function(item){return normaliseClaim(item,info,stats,allowed);}).filter(function(item){return item.text;});}
  function normaliseReport(model,info,options){
    options=options||{};info=mergeInfos([info||{queries:[],sources:[],supports:[]}]);var stats={total:0,tied:0,downgraded:0},allowed=returnedUrlSet(info),comparison=null;
    if(model&&model.comparison&&Array.isArray(model.comparison.rows))comparison={columns:(Array.isArray(model.comparison.columns)?model.comparison.columns:[]).slice(0,10).map(function(value){return oneLine(value,120);}),rows:model.comparison.rows.slice(0,20).map(function(row){return(Array.isArray(row)?row:[]).slice(0,10).map(function(cell){return normaliseClaim(cell,info,stats,allowed);});})};
    var now=typeof options.now==='function'?options.now():new Date(),date;
    try{date=new Date(now).toISOString().slice(0,10);}catch(_e){date=new Date().toISOString().slice(0,10);}
    var report={kind:'report',title:oneLine(model&&model.title||'Research report',180)||'Research report',question:oneLine(model&&model.question,1000),bottomLine:claimList(model&&model.bottomLine,3,info,stats,allowed),findings:claimList(model&&model.findings,30,info,stats,allowed),comparison:comparison,conflicts:claimList(model&&model.conflicts,10,info,stats,allowed),unknown:claimList(model&&model.unknown,10,info,stats,allowed),assumptions:(Array.isArray(model&&model.assumptions)?model.assumptions:[]).slice(0,10).map(function(value){return cleanClaimText(value,allowed);}),nextStep:cleanClaimText(model&&model.nextStep,allowed),sources:info.sources.map(function(source,index){return{number:index+1,title:source.title,site:hostOf(source),uri:source.uri};}),searchesRun:info.queries.slice(),searchedOn:date,verification:null};
    report.verification={claimsTied:stats.tied,claimsTotal:stats.total,downgraded:stats.downgraded,zeroSources:!report.sources.length,linksLiveChecked:false,meaning:'Source-backed means according to returned search data, not established truth.'};
    return report;
  }
  function fileName(value){var slug=oneLine(value,80).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');return(slug||'research-report')+'.pdf';}
  function finalizeReports(response,info,options){
    var text=String(response==null?'':response),open='[[MARG_REPORT]]',close='[[/MARG_REPORT]]',at=0,out='';
    while(true){var start=text.indexOf(open,at);if(start<0){out+=text.slice(at);break;}out+=text.slice(at,start);var end=text.indexOf(close,start+open.length);if(end<0){out+='This research report was cut short. Your message is still here.';break;}try{var model=JSON.parse(text.slice(start+open.length,end)),report=normaliseReport(model,info,options);out+='[[MARG_FILE]]'+JSON.stringify({format:'pdf',title:report.title,filename:fileName(report.title),content:report})+'[[/MARG_FILE]]';}catch(_e){out+='I could not structure this research report. Your message is still here. Ask MARG to try the report again.';}at=end+close.length;}
    return out.replace(/\n{3,}/g,'\n\n').trim();
  }

  function hostOf(source){
    var title=String(source&&source.title||'').trim();
    if(/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i.test(title))return title.toLowerCase().replace(/^www\./,'');
    try{
      var host=new URL(source.uri).hostname.toLowerCase().replace(/^www\./,'');
      if(host&&!/(^|\.)vertexaisearch\.cloud\.google\.com$/.test(host))return host;
    }catch(e){}
    return '';
  }

  function renderCitations(html,info){
    var sources=info&&info.sources||[];
    return String(html==null?'':html).replace(CITE_PATTERN,function(_m,list){
      var links=list.split(',').map(function(n){return parseInt(n,10);}).filter(function(n,i,all){return n>=1&&n<=sources.length&&all.indexOf(n)===i;}).map(function(n){
        var s=sources[n-1];
        return '<a class="marg-cite" href="'+escapeHtml(s.uri)+'" target="_blank" rel="noopener noreferrer" title="'+escapeHtml(s.title)+'" aria-label="Source '+n+': '+escapeHtml(s.title)+'">'+n+'</a>';
      }).join('');
      return links?'<span class="marg-cites">'+links+'</span>':'';
    });
  }

  function renderResearchBox(info){
    var queries=info&&info.queries||[],sources=info&&info.sources||[];
    if(!queries.length&&!sources.length)return '';
    var summary='Searched the web'+(sources.length?' · '+sources.length+' source'+(sources.length===1?'':'s'):'');
    var html='<details class="marg-research" open><summary><span class="marg-research-icon" aria-hidden="true">⌕</span>'+escapeHtml(summary)+'</summary><div class="marg-research-body">';
    if(queries.length){
      html+='<div class="marg-research-label">Searched for</div><div class="marg-research-queries">'+queries.map(function(q){return '<span class="marg-research-q">'+escapeHtml(q)+'</span>';}).join('')+'</div>';
    }
    if(sources.length){
      html+='<div class="marg-research-label">Read</div><ol class="marg-research-sources">'+sources.map(function(s,i){
        var host=hostOf(s),showTitle=!host||s.title.toLowerCase()!==host;
        return '<li><a class="marg-research-source" href="'+escapeHtml(s.uri)+'" target="_blank" rel="noopener noreferrer"><span class="marg-research-num">'+(i+1)+'</span><span class="marg-research-text">'+(host?'<span class="marg-research-site">'+escapeHtml(host)+'</span>':'')+(showTitle?'<span class="marg-research-title">'+escapeHtml(s.title)+'</span>':'')+'</span></a></li>';
      }).join('')+'</ol>';
    }
    return html+'</div></details>';
  }

  var api={parse:parse,annotate:annotate,encodeMarker:encodeMarker,decodeMarker:decodeMarker,mergeInfos:mergeInfos,mergePayloads:mergePayloads,supportIdsFor:supportIdsFor,normaliseReport:normaliseReport,finalizeReports:finalizeReports,renderCitations:renderCitations,renderResearchBox:renderResearchBox,hostOf:hostOf};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.MargSources=api;
})(typeof self!=='undefined'?self:this);
