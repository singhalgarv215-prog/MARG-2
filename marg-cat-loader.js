/* Lazy loader for the optional CAT workspace. General chat, Home and Profile
 * never call ensure(); CAT assets remain inert until an explicit CAT surface opens. */
(function(root){
  'use strict';
  var ASSETS=['/chat-topics.js?v=20260928-question-context1','/study-context.js?v=20261012-tita3','/question-library.js?v=20261006-study1','/marg-training.js?v=20260928-training1','/slash-tools.js?v=20260928-practice-config1','/time-mock-blueprints.js?v=20260926-timebank1','/cat-bank-verification.js?v=20261012-bank1'];
  var pending=null,ready=false;
  function shouldLoad(scope){if(!scope||scope.kind!=='goal')return false;var domain=String(scope.domain||scope.goalDomain||'').toLowerCase(),kind=String(scope.goalKind||'').toLowerCase(),title=String(scope.goalTitle||'');return domain==='cat'||(kind==='exam'&&/\bcat\b/i.test(title));}
  function loadOne(src,doc){return new Promise(function(resolve,reject){var script=doc.createElement('script');script.defer=true;script.src=src;script.onload=function(){resolve(src);};script.onerror=function(){reject(new Error('Optional CAT capability could not load.'));};(doc.head||doc.body).appendChild(script);});}
  function ensure(options){options=options||{};if(ready)return Promise.resolve(true);if(pending)return pending;var doc=options.document||root.document;if(!doc)return Promise.reject(new Error('Document is unavailable.'));pending=ASSETS.reduce(function(chain,src){return chain.then(function(){return loadOne(src,doc);});},Promise.resolve()).then(function(){ready=true;return true;}).catch(function(error){pending=null;throw error;});return pending;}
  function status(){return{ready:ready,loading:!!pending};}
  var api={ASSETS:ASSETS.slice(),shouldLoad:shouldLoad,ensure:ensure,status:status};if(typeof module!=='undefined'&&module.exports)module.exports=api;root.MargCatLoader=api;
})(typeof window!=='undefined'?window:globalThis);
