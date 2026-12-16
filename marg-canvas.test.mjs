import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Canvas = require('./marg-canvas.js');
let assertions = 0;
const check = (value, message) => { assertions += 1; assert.ok(value, message); };

const documentContent = {
  kind:'document',
  blocks:[
    {type:'heading',level:1,text:'Launch plan'},
    {type:'paragraph',text:'Ship the smallest useful release.'},
    {type:'bullet',text:'Measure activation'},
    {type:'table',rows:[['Owner','Work'],['Mira','Review']]}
  ],
  assumptions:['The launch date is provisional.']
};
const sheetContent = {
  kind:'sheet',
  sheets:[{name:'Budget',rows:[
    ['Item','Amount'],
    ['Design',100],
    ['Build',200],
    ['Total',{formula:'SUM(B2:B3)',value:300}]
  ]}],
  assumptions:[]
};

for (const [format, content] of [
  ['txt',documentContent],['md',documentContent],['json',documentContent],['pdf',documentContent],['docx',documentContent],
  ['csv',sheetContent],['xlsx',sheetContent]
]) {
  const made = Canvas.generate({format,title:'Launch plan',filename:'../launch<script>.wrong',content});
  check(made.ok, `${format} generation should succeed`);
  check(made.bytes instanceof Uint8Array && made.bytes.length > 20, `${format} must produce real bytes`);
  assert.equal(made.filename.endsWith('.' + format), true); assertions += 1;
  const reopened = Canvas.reopen(format, made.bytes);
  check(reopened.ok, `${format} own bytes must reopen`);
  check(Canvas.equivalent(format, reopened.content, content), `${format} must round-trip its canonical content`);
  check(made.verification.some((row) => row.id === 'reopen' && row.status === 'pass'), `${format} must report its actual reopen check`);
  if(format==='pdf')assert.equal(made.verification.some((row)=>row.id==='package'),false); assertions+=format==='pdf'?1:0;
  if(format==='docx')assert.equal(made.verification.some((row)=>row.id==='layout'),false); assertions+=format==='docx'?1:0;
}

assert.equal(Canvas.neutralizeCell('=2+2'), "'=2+2"); assertions += 1;
assert.equal(Canvas.neutralizeCell('+SUM(A1:A2)'), "'+SUM(A1:A2)"); assertions += 1;
assert.equal(Canvas.neutralizeCell('-1'), '-1'); assertions += 1;
assert.equal(Canvas.neutralizeCell('@cmd'), "'@cmd"); assertions += 1;
assert.equal(Canvas.neutralizeCell('\tcmd'), "'\tcmd"); assertions += 1;
assert.equal(Canvas.neutralizeCell('\rcmd'), "'\rcmd"); assertions += 1;
assert.equal(Canvas.neutralizeCell('safe'), 'safe'); assertions += 1;
assert.equal(Canvas.sanitizeFilename('../../CON<script>.pdf','docx'), 'CON-script-.docx'); assertions += 1;
check(Canvas.sanitizeFilename('x'.repeat(300), 'txt').length <= 124, 'filename must be capped including extension');

const malicious = Canvas.previewText({kind:'document',blocks:[{type:'paragraph',text:'<img src=x onerror=alert(1)>'}]});
assert.match(malicious, /<img src=x/); assertions += 1;
assert.doesNotMatch(Canvas.previewHtml({kind:'document',blocks:[{type:'paragraph',text:'<img src=x onerror=alert(1)>'}]}), /<img\s/i); assertions += 1;

const tooMany = {kind:'sheet',sheets:[{name:'Too much',rows:Array.from({length:2001},(_,i)=>[i])}]};
const over = Canvas.generate({format:'xlsx',title:'Too much',filename:'too-much.xlsx',content:tooMany});
assert.equal(over.ok, false); assertions += 1;
assert.equal(over.code, 'row_limit'); assertions += 1;
assert.match(over.message, /Your message is still here/i); assertions += 1;
const huge=Canvas.generate({format:'txt',title:'Huge',filename:'huge.txt',content:{kind:'document',blocks:[{type:'paragraph',text:'x'.repeat(250001)}]}});
assert.equal(huge.ok,false); assertions+=1;
assert.equal(huge.code,'source_limit'); assertions+=1;
const tooLongPdf=Canvas.generate({format:'pdf',title:'Long',filename:'long.pdf',content:{kind:'document',blocks:[{type:'paragraph',text:'x'.repeat(180000)}]}});
assert.equal(tooLongPdf.ok,false); assertions+=1;
assert.equal(tooLongPdf.code,'page_limit'); assertions+=1;
assert.match(tooLongPdf.message,/Your message is still here/); assertions+=1;

const unicodePdf = Canvas.generate({format:'pdf',title:'योजना',filename:'yojana.pdf',content:{kind:'document',blocks:[{type:'paragraph',text:'नमस्ते'}]}});
assert.equal(unicodePdf.ok, false); assertions += 1;
assert.equal(unicodePdf.code, 'pdf_unicode_unsupported'); assertions += 1;
assert.match(unicodePdf.message, /DOCX/); assertions += 1;

const validTag='Before\n[[MARG_FILE]]'+JSON.stringify({format:'docx',title:'Plan',filename:'plan.docx',content:documentContent})+'[[/MARG_FILE]]\nAfter';
const parsed=Canvas.parseResponse(validTag);
assert.equal(parsed.files.length,1); assertions += 1;
assert.equal(parsed.visibleText,'Before\n\nAfter'); assertions += 1;
assert.doesNotMatch(parsed.visibleText,/MARG_FILE/); assertions += 1;
const two=Canvas.parseResponse(validTag+'\n'+validTag);
assert.equal(two.files.length,2); assertions += 1;
const malformed=Canvas.parseResponse('Hello [[MARG_FILE]]not json[[/MARG_FILE]] world');
assert.equal(malformed.files.length,0); assertions += 1;
assert.doesNotMatch(malformed.visibleText,/not json|MARG_FILE/); assertions += 1;
assert.equal(malformed.errors[0].code,'invalid_file_block'); assertions += 1;
const unfinished=Canvas.parseResponse('Start [[MARG_FILE]]{"format":"docx"');
assert.equal(unfinished.incomplete,true); assertions += 1;
assert.equal(unfinished.files.length,0); assertions += 1;
assert.doesNotMatch(unfinished.visibleText,/MARG_FILE/); assertions += 1;
assert.match(unfinished.visibleText,/This reply was cut short/); assertions += 1;
assert.match(unfinished.visibleText,/\[OPTIONS: Continue\]\[CONTEXT: cut_short_reply\]/); assertions += 1;

const wrongTotal={kind:'sheet',sheets:[{name:'Budget',rows:[['Item','Amount'],['A',10],['B',20],['Total',{formula:'SUM(B2:B3)',value:99}]]}]};
const wrongMade=Canvas.generate({format:'xlsx',title:'Budget',filename:'budget.xlsx',content:wrongTotal});
check(wrongMade.ok,'a mismatched cached total should still produce an inspectable file');
check(wrongMade.verification.some((row)=>row.id==='formulas'&&row.status==='fail'&&/computed 30/i.test(row.detail)),'wrong total must be caught, corrected, and shown');
assert.equal(wrongMade.verification.some((row)=>row.id==='live_links'),false); assertions += 1;

let now=0;
const store=Canvas.createStore({now:()=>new Date(++now).toISOString(),newId:(()=>{let i=0;return()=>`id-${++i}`;})()});
const artifact=store.create({ownerId:'owner-a',sourceConversationId:'chat-a',sourceMessageId:'msg-a',format:'txt',title:'Plan',filename:'plan.txt',content:documentContent});
assert.equal(artifact.versions.length,1); assertions += 1;
store.addVersion(artifact.id,{ownerId:'owner-a',format:'txt',title:'Plan 2',filename:'plan-2.txt',content:documentContent});
assert.equal(store.get(artifact.id,'owner-a').versions.length,2); assertions += 1;
assert.equal(store.get(artifact.id,'owner-b'),null); assertions += 1;
const restored=store.restore(artifact.id,artifact.versions[0].id,'owner-a');
assert.equal(restored.ok,true); assertions += 1;
assert.equal(restored.version.restoredFromVersionId,artifact.versions[0].id); assertions += 1;
for(let i=0;i<25;i++)store.addVersion(artifact.id,{ownerId:'owner-a',format:'txt',title:'V'+i,filename:'v.txt',content:documentContent});
assert.equal(store.get(artifact.id,'owner-a').versions.length,20); assertions += 1;
assert.equal(store.delete(artifact.id,'owner-b').reason,'not_allowed'); assertions += 1;
assert.equal(store.delete(artifact.id,'owner-a').ok,true); assertions += 1;

let saved=0;
const guest=await Canvas.persist({artifact:{id:'guest-a'},isGuest:true,save:async()=>{saved+=1;}});
assert.deepEqual(guest,{ok:false,reason:'guest_download_only'}); assertions += 1;
assert.equal(saved,0); assertions += 1;
const signed=await Canvas.persist({artifact:{id:'signed-a'},isGuest:false,save:async()=>{saved+=1;return{ok:true};}});
assert.equal(signed.ok,true); assertions += 1;
assert.equal(saved,1); assertions += 1;

assert.equal(Canvas.shouldOfferContract('Explain compound interest.'),false); assertions += 1;
assert.equal(Canvas.shouldOfferContract('Export this as a PDF I can download.'),true); assertions += 1;
assert.match(Canvas.promptContract('Create a spreadsheet budget for me.'),/\[\[MARG_FILE\]\]/); assertions += 1;
assert.equal(Canvas.promptContract('What is 2+2?'),''); assertions += 1;

Canvas.configure({getOwnerId:()=> 'owner-runtime'});
const firstRuntime=Canvas.prepareResponse('[[MARG_FILE]]'+JSON.stringify({format:'txt',title:'Draft',filename:'draft.txt',content:documentContent})+'[[/MARG_FILE]]',{conversationId:'thread-canvas'});
const runtimeId=/data-marg-artifact-id="([^"]+)"/.exec(firstRuntime.cards[0])[1];
const replayRuntime=Canvas.prepareResponse('[[MARG_FILE]]'+JSON.stringify({format:'txt',title:'Draft',filename:'draft.txt',content:documentContent})+'[[/MARG_FILE]]',{conversationId:'thread-canvas'});
assert.equal(/data-marg-artifact-id="([^"]+)"/.exec(replayRuntime.cards[0])[1],runtimeId); assertions+=1;
const otherThread=Canvas.prepareResponse('[[MARG_FILE]]'+JSON.stringify({format:'txt',title:'Draft',filename:'draft.txt',content:documentContent})+'[[/MARG_FILE]]',{conversationId:'thread-other'});
const otherRuntimeId=/data-marg-artifact-id="([^"]+)"/.exec(otherThread.cards[0])[1];
assert.notEqual(otherRuntimeId,runtimeId); assertions+=1;
assert.match(Canvas.promptContract('Make it shorter.',{conversationId:'thread-canvas'}),new RegExp(runtimeId)); assertions+=1;
Canvas.prepareResponse('[[MARG_FILE]]'+JSON.stringify({artifactId:runtimeId,format:'txt',title:'Short draft',filename:'short.txt',content:{kind:'document',blocks:[{type:'paragraph',text:'Short.'}],assumptions:[]}})+'[[/MARG_FILE]]',{conversationId:'thread-canvas'});
assert.equal(Canvas.getArtifact(runtimeId).versions.length,2); assertions+=1;
assert.equal(Canvas.promptContract('Make it shorter.',{conversationId:'unrelated-thread'}),''); assertions+=1;

const dom=Canvas.createPanelController({
  panel:{hidden:true,setAttribute(){},removeAttribute(){},querySelectorAll(){return[];}},
  preview:{textContent:'',innerHTML:''},
  document:{activeElement:{focus(){dom.returned=true;}},addEventListener(){},removeEventListener(){}},
  opener:{focus(){dom.returned=true;}}
});
dom.open({title:'<b>Plan</b>',content:documentContent});
assert.equal(dom.preview.textContent.includes('<b>'),false); assertions += 1;
assert.equal(dom.preview.innerHTML,''); assertions += 1;
dom.keydown({key:'Escape',preventDefault(){}});
assert.equal(dom.panel.hidden,true); assertions += 1;
assert.equal(dom.returned,true); assertions += 1;

console.log(`MARG_STANDALONE_RESULT ${JSON.stringify({version:1,status:'passed',assertionCount:assertions,failedAssertions:0,skippedAssertions:0})}`);
