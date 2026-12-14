/* MARG live grounding feed. Reads the Worker's opt-in SSE response and exposes
 * only grounding queries/sites that the provider actually returned. */
(function(root){
  'use strict';

  function isHttps(value){try{return new URL(String(value||'')).protocol==='https:';}catch(_error){return false;}}
  function esc(value){return String(value==null?'':value).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function streamFailure(code,cause){var error=new Error(code);error.margStreamFailure=true;error.margStreamCode=code;if(cause)error.cause=cause;return error;}
  function hasWorkerHttpFailure(error){
    if(!error||typeof error!=='object')return false;
    if(error.name==='GeminiAPIError'||error.name==='MargEligibilityError')return true;
    if(Number.isFinite(Number(error.status))||Number.isFinite(Number(error.httpStatus))||Number.isFinite(Number(error.statusCode)))return true;
    return typeof error.code==='number'||(typeof error.code==='string'&&(/^(?:HTTP[_-]?)?\d{3}$/i.test(error.code)||/^(?:QUOTA|SERVICE|SESSION|AUTH|ORIGIN|ADULT|ELIGIBILITY|SPENDING|RATE_LIMIT)/i.test(error.code)));
  }
  function isNetworkFailure(error){return !!error&&!hasWorkerHttpFailure(error)&&(error.name==='TypeError'||error.name==='NetworkError');}
  function unique(values,cap){var out=[],seen={};(Array.isArray(values)?values:[]).forEach(function(value){var text=String(value||'').trim();if(!text||seen[text]||out.length>=cap)return;seen[text]=true;out.push(text);});return out;}
  function sanitizeStatus(input){
    input=input&&typeof input==='object'?input:{};
    var sites=[],seen={};
    (Array.isArray(input.sites)?input.sites:[]).forEach(function(site){
      var uri=String(site&&site.uri||'').trim(),title=String(site&&site.title||'').trim();
      if(!isHttps(uri)||seen[uri]||sites.length>=12)return;
      seen[uri]=true;sites.push({title:(title||new URL(uri).hostname).slice(0,240),uri:uri.slice(0,2048)});
    });
    return{queries:unique(input.queries,12),sites:sites};
  }
  function render(input){
    var status=sanitizeStatus(input),rows=[];
    status.queries.forEach(function(query){rows.push('<div class="marg-live-feed-row"><span>Searching:</span> '+esc(query)+'</div>');});
    status.sites.forEach(function(site){rows.push('<div class="marg-live-feed-row"><span>Reading:</span> <a href="'+esc(site.uri)+'" target="_blank" rel="noopener noreferrer">'+esc(site.title)+'</a></div>');});
    return rows.length?'<div class="marg-live-feed" aria-live="polite">'+rows.join('')+'</div>':'';
  }
  function parseBlock(block){
    var event='message',data=[];
    String(block||'').split(/\r?\n/).forEach(function(line){
      if(line.indexOf('event:')===0)event=line.slice(6).trim();
      else if(line.indexOf('data:')===0)data.push(line.slice(5).trimStart());
    });
    return{event:event,data:data.join('\n')};
  }
  async function read(response,options){
    options=options||{};
    if(!response||!response.body||typeof response.body.getReader!=='function')throw streamFailure('stream_unsupported');
    var type=String(response.headers&&response.headers.get&&response.headers.get('Content-Type')||'').toLowerCase();
    if(type.indexOf('text/event-stream')!==0)throw streamFailure('stream_response_required');
    var reader=response.body.getReader(),decoder=new TextDecoder(),buffer='',finalValue,ended=false;
    function handle(raw){
      var parsed=parseBlock(raw);if(!parsed.data)return;
      if(parsed.event==='status'){
        try{var status=sanitizeStatus(JSON.parse(parsed.data));if((status.queries.length||status.sites.length)&&typeof options.onStatus==='function')options.onStatus(status);}catch(_error){}
        return;
      }
      if(parsed.event==='error')throw streamFailure('stream_error');
      if(parsed.event==='final'){
        try{finalValue=JSON.parse(parsed.data);}catch(_error){throw streamFailure('invalid_final_event',_error);}
      }
    }
    try{
      while(true){
        var item=await reader.read();
        if(item.done){ended=true;break;}
        buffer+=decoder.decode(item.value,{stream:true});
        var boundary;
        while((boundary=buffer.search(/\r?\n\r?\n/))!==-1){var block=buffer.slice(0,boundary);var match=buffer.slice(boundary).match(/^\r?\n\r?\n/);buffer=buffer.slice(boundary+(match?match[0].length:2));handle(block);}
      }
      buffer+=decoder.decode();
      if(buffer.trim())handle(buffer);
    }catch(error){try{await reader.cancel();}catch(_cancel){}if(error&&error.margStreamFailure)throw error;throw streamFailure('stream_closed_without_final',error);}
    if(!ended||finalValue===undefined)throw streamFailure('stream_closed_without_final');
    return finalValue;
  }
  async function request(url,init,options){
    options=options||{};var fetcher=options.fetch||root.fetch;
    if(typeof fetcher!=='function')throw new Error('fetch_unavailable');
    var originalBody={};try{originalBody=JSON.parse(String(init&&init.body||'{}'));}catch(_error){throw new Error('invalid_request_body');}
    var streamInit=Object.assign({},init,{body:JSON.stringify(Object.assign({},originalBody,{margStream:true}))});
    try{
      var streamed=await fetcher(url,streamInit);
      if(!streamed.ok){var refusal=new Error('Worker refused the streaming request');refusal.status=streamed.status;refusal.code='HTTP_'+streamed.status;throw refusal;}
      return await read(streamed,{onStatus:options.onStatus});
    }catch(error){
      if(typeof options.onReset==='function')options.onReset();
      if(!(error&&error.margStreamFailure)&&!isNetworkFailure(error))throw error;
      var fallbackBody=Object.assign({},originalBody);delete fallbackBody.margStream;
      var fallback=await fetcher(url,Object.assign({},init,{body:JSON.stringify(fallbackBody)}));
      if(!fallback.ok)throw error;
      return fallback.json();
    }
  }
  function mount(container,status){if(!container)return false;var html=render(status),node=container.querySelector&&container.querySelector('.marg-live-feed');if(!html){if(node&&node.remove)node.remove();return false;}if(node){node.outerHTML=html;}else if(container.insertAdjacentHTML)container.insertAdjacentHTML('beforeend',html);return true;}

  var api={sanitizeStatus:sanitizeStatus,render:render,read:read,request:request,mount:mount};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  root.MargLiveFeed=api;
})(typeof window!=='undefined'?window:globalThis);
