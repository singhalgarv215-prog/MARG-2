/* Dormant model gateway (blueprint phase 7). It executes a plan produced by
 * MargModelRouter.route() through caller-supplied adapters. It is loaded by no
 * page and by no Worker, holds no provider keys and makes no network calls
 * itself. It falls back only for availability or transient failures. */
(function(root){
  'use strict';
  var TRANSIENT=['provider_unavailable','timeout_before_response','rate_limited','transient_provider_error'];
  function key(model){return String(model.provider)+':'+String(model.id);}
  async function execute(input){
    input=input||{};var route=input.route,adapters=input.adapters||{};
    if(!route||route.ok!==true||!route.primary)return{ok:false,reason:'no_route',trace:[]};
    var attempts=0,maxAttempts=Math.max(1,Math.min(3,Number(input.maxAttempts)||2)),chain=[route.primary].concat(Array.isArray(route.fallback)?route.fallback:[]),trace=[],lastReason='attempts_exhausted';
    for(var i=0;i<chain.length&&attempts<maxAttempts;i++){
      var model=chain[i],adapter=adapters[key(model)];
      if(typeof adapter!=='function'){trace.push({id:model.id,provider:model.provider,outcome:'adapter_missing'});if(i===0&&chain.length===1)return{ok:false,reason:'adapter_missing',trace:trace};lastReason='adapter_missing';continue;}
      try{
        attempts++;var timer=null,controller=typeof AbortController==='function'?new AbortController():{signal:null,abort:function(){}},limit=Math.max(1,Number(input.timeoutMs)||Number(input.defaultTimeoutMs)||30000),pending=Promise.resolve().then(function(){return adapter(input.request||{},{signal:controller.signal});}),result=limit>0?await Promise.race([pending,new Promise(function(resolve,reject){timer=setTimeout(function(){controller.abort();var e=new Error('timeout');e.reason='timeout_before_response';reject(e);},limit);})]).finally(function(){clearTimeout(timer);}):await pending;
        if(result==null||(typeof result==='object'&&!Object.keys(result).length)){trace.push({id:model.id,provider:model.provider,outcome:'empty_response'});return{ok:false,reason:'empty_response',trace:trace};}
        trace.push({id:model.id,provider:model.provider,outcome:'ok'});
        return{ok:true,result:result,model:{id:model.id,provider:model.provider},fallbackUsed:i>0,trace:trace};
      }catch(error){
        var reason=String(error&&error.reason||'unknown_error');
        trace.push({id:model.id,provider:model.provider,outcome:reason});
        if(TRANSIENT.indexOf(reason)===-1)return{ok:false,reason:reason,trace:trace};
        lastReason=reason;
      }
    }
    return{ok:false,reason:attempts>=maxAttempts?'attempts_exhausted':lastReason,trace:trace};
  }
  var api={execute:execute};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  root.MargModelGateway=api;
})(typeof window!=='undefined'?window:globalThis);
