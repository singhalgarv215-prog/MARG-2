import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url), V=require('./marg-response-verifier.js');
let n=0;function t(name,fn){fn();n++;console.log('PASS',name);}
t('passes a normal concise answer',()=>assert.equal(V.verify({draft:'42'}).status,'pass'));
t('strips private control data',()=>{let r=V.verify({draft:'Useful answer. [CONTEXT:private]'});assert.equal(r.ok,true);assert.equal(r.text,'Useful answer.');});
t('blocks stack traces',()=>assert.equal(V.verify({draft:'TypeError: bad\n at x (/a.js:1:2)'}).status,'block'));
t('blocks raw error objects',()=>assert.equal(V.verify({draft:'{"error":"secret"}'}).status,'block'));
t('blocks unverified external action claims',()=>assert.equal(V.verify({draft:'I have sent the email.'}).status,'block'));
t('permits an externally verified action claim',()=>assert.equal(V.verify({draft:'I have sent the email.',externalActionVerified:true}).ok,true));
console.log('RESULT',n,'response-verifier tests passed');
