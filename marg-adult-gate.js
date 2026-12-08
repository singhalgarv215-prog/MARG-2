/* Adult self-confirmation policy. It is a product eligibility statement, not
 * age verification. Until confirmed, model, memory and knowledge calls remain blocked. */
(function(root){
  'use strict';
  function create(deps){
    deps=deps||{};if(typeof deps.load!=='function'||typeof deps.save!=='function')throw new Error('adult gate persistence required');
    var cached;
    async function read(){if(cached!==undefined)return cached;try{cached=await deps.load();}catch(_){cached=null;}return cached;}
    async function ensure(){var row=await read();return row&&row.confirmed===true&&!row.withdrawnAt?{state:'confirmed',confirmedAt:row.confirmedAt}:{state:'required'};}
    async function confirm(){var at=typeof deps.now==='function'?deps.now():new Date().toISOString();var row={confirmed:true,confirmedAt:new Date(at).toISOString(),withdrawnAt:null,wordingVersion:'adult-self-confirmation-v1'};var saved=await deps.save(row);cached=saved||row;return{state:'confirmed',record:cached};}
    async function withdraw(){var prior=await read(),at=typeof deps.now==='function'?deps.now():new Date().toISOString();var row={confirmed:false,confirmedAt:prior&&prior.confirmedAt||null,withdrawnAt:new Date(at).toISOString(),wordingVersion:'adult-self-confirmation-v1'};var saved=await deps.save(row);cached=saved||row;return{state:'required',record:cached};}
    function invalidate(){cached=undefined;}
    return{ensure:ensure,confirm:confirm,withdraw:withdraw,invalidate:invalidate};
  }
  var api={create:create};if(typeof module!=='undefined'&&module.exports)module.exports=api;root.MargAdultGate=api;
})(typeof window!=='undefined'?window:globalThis);
