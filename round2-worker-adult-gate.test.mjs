import assert from 'node:assert/strict';
import worker from './cloudflare-worker.js';
import { UsageLedger } from './cloudflare-worker.js';
import { createMemoryUsageLedger } from './worker-ledger-memory.mjs';

const originalFetch=globalThis.fetch;
let providerCalls=0;
globalThis.fetch=async(url,options)=>{
  const target=String(url);
  if(target.includes('/auth/v1/user')){
    const auth=options&&options.headers&&options.headers.Authorization;
    return new Response(JSON.stringify(auth==='Bearer good-token'?{id:'adult-user'}:{message:'invalid'}),{status:auth==='Bearer good-token'?200:401,headers:{'Content-Type':'application/json'}});
  }
  if(target.includes(':generateContent')){providerCalls+=1;return new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:'ok'}]}}],usageMetadata:{promptTokenCount:4,candidatesTokenCount:1,totalTokenCount:5}}),{status:200,headers:{'Content-Type':'application/json'}});}
  throw new Error('unexpected network target '+target);
};
const ledger=createMemoryUsageLedger(UsageLedger,{strict:true});
const binding={idFromName:name=>name,get:()=>ledger};
const limiter={limit:async()=>({success:true})};
const env={
  MARG_ENVIRONMENT:'production',MARG_ALLOWED_ORIGINS:'https://trymarg.com',MARG_SUPABASE_URL:'https://supabase.test',MARG_SUPABASE_PUBLISHABLE_KEY:'publishable-test-key-not-real',
  GEMINI_API_KEY:'TEST_NOT_REAL',MARG_USAGE_LEDGER:binding,MARG_RATE_LIMITER:limiter,MARG_IP_LIMITER:limiter,
  MARG_GUEST_SIGNING_KEY:'round3-test-signing-key-that-is-not-real',
  MARG_USER_REQUESTS_PER_MINUTE:'1000',MARG_IP_REQUESTS_PER_MINUTE:'1000'
};
const payload={contents:[{role:'user',parts:[{text:'hello'}]}],generationConfig:{maxOutputTokens:1024}};
function request(adult,token='good-token'){
  const headers={'Content-Type':'application/json','Origin':'https://trymarg.com','Authorization':'Bearer '+token,'X-Marg-Client-Id':'client-a','CF-Connecting-IP':'203.0.113.10','X-Marg-Idempotency-Key':'adult-'+String(adult||'missing')+'-'+Math.random().toString(36).slice(2)};
  if(adult!=null)headers['X-Marg-Adult-Confirmed']=adult;
  return new Request('https://worker.test/',{method:'POST',headers,body:JSON.stringify(payload)});
}
function confirmationRequest(token='good-token'){
  return new Request('https://worker.test/adult-confirmation',{method:'POST',headers:{'Origin':'https://trymarg.com','Authorization':'Bearer '+token,'X-Marg-Client-Id':'client-a','CF-Connecting-IP':'203.0.113.10'}});
}
async function signedAdultToken(subject,expiresAtSeconds){
  const version='v1',subjectDigest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(subject));
  const subjectHash=Array.from(new Uint8Array(subjectDigest)).map(byte=>byte.toString(16).padStart(2,'0')).join('').slice(0,32);
  const unsigned=version+'.'+subjectHash+'.'+expiresAtSeconds;
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.MARG_GUEST_SIGNING_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const signature=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('adult-confirmation|'+unsigned)))).map(byte=>byte.toString(16).padStart(2,'0')).join('');
  return unsigned+'.'+signature;
}
let checks=0;
try{
  let before=providerCalls,response=await worker.fetch(confirmationRequest(),env),body=await response.json();assert.equal(response.status,200);assert.equal(providerCalls,before);assert.match(body.adult_confirmation.token,/^v1\.[0-9a-f]{32}\.[0-9]+\.[0-9a-f]{64}$/);const valid=body.adult_confirmation.token;checks+=1;console.log('PASS confirmed caller receives a short-lived signed adult assertion without a provider call');
  before=providerCalls;response=await worker.fetch(request(null),env);body=await response.json();assert.equal(response.status,403);assert.equal(body.error.status,'ADULT_CONFIRMATION_REQUIRED');assert.equal(providerCalls,before);checks+=1;console.log('PASS missing adult assertion is rejected before provider access');
  before=providerCalls;response=await worker.fetch(request('1'),env);body=await response.json();assert.equal(response.status,403);assert.equal(body.error.status,'ADULT_CONFIRMATION_REQUIRED');assert.equal(providerCalls,before);checks+=1;console.log('PASS bare adult header is rejected before provider access');
  before=providerCalls;response=await worker.fetch(request('v1.'+'0'.repeat(32)+'.9999999999.'+'0'.repeat(64)),env);body=await response.json();assert.equal(response.status,403);assert.equal(body.error.status,'ADULT_CONFIRMATION_REQUIRED');assert.equal(providerCalls,before);checks+=1;console.log('PASS forged adult signature is rejected before provider access');
  const expired=await signedAdultToken('user:adult-user',Math.floor(Date.now()/1000)-60);before=providerCalls;response=await worker.fetch(request(expired),env);body=await response.json();assert.equal(response.status,403);assert.equal(body.error.status,'ADULT_CONFIRMATION_REQUIRED');assert.equal(providerCalls,before);checks+=1;console.log('PASS expired adult assertion is rejected before provider access');
  const other=await signedAdultToken('user:other-user',Math.floor(Date.now()/1000)+300);before=providerCalls;response=await worker.fetch(request(other),env);body=await response.json();assert.equal(response.status,403);assert.equal(body.error.status,'ADULT_CONFIRMATION_REQUIRED');assert.equal(providerCalls,before);checks+=1;console.log('PASS adult assertion signed for a different user is rejected before provider access');
  before=providerCalls;response=await worker.fetch(request(valid),env);assert.equal(response.status,200);assert.equal(providerCalls,before+1);checks+=1;console.log('PASS valid session-bound adult assertion reaches the provider path');
}finally{globalThis.fetch=originalFetch;}
console.log(`RESULT ${checks} Round 2 Worker adult-gate checks passed`);
