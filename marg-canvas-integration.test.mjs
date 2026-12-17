import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const Library=require('./marg-library.js');
const root=new URL('./',import.meta.url);
const html=fs.readFileSync(new URL('./index.html',root),'utf8');
const app=fs.readFileSync(new URL('./marg-app.js',root),'utf8');
const manifest=JSON.parse(fs.readFileSync(new URL('./frontend-artifact.json',root),'utf8'));
let assertions=0;
function check(value,message){assertions+=1;assert.ok(value,message);}

check(/<script defer src="\/marg-canvas\.js/.test(html),'Canvas runtime must load before the app bootstrap');
check(manifest.files.includes('marg-canvas.js'),'Canvas must be in the frontend allowlist');
check(manifest.requiredRuntimeAssets.includes('marg-canvas.js'),'Canvas must be a required runtime asset');
check(/id="marg-canvas-panel"/.test(html),'Canvas panel markup must exist');
check(/id="marg-canvas-preview"/.test(html),'Canvas preview must exist');
check(/id="marg-canvas-edit"/.test(html),'Canvas editor must exist');
check(/id="marg-canvas-versions"/.test(html),'Canvas versions view must exist');
check(/@media\(max-width:600px\)[\s\S]*#marg-canvas-panel/.test(html),'Canvas must become a full-height mobile sheet');
check(/\.marg-canvas-(?:action|close|back|tab)[^{]*\{[^}]*min-height:44px/.test(html),'Canvas controls need 44px targets');
check(/MargCanvas\.prepareResponse/.test(app),'real assistant rendering path must parse Canvas blocks');
check(/MargCanvas\.bind\(wrap\)/.test(app),'real chat path must bind Canvas cards');
check(/MargCanvas\.promptContract\(message,\{conversationId:/.test(app),'turn prompt must add the file contract with active-thread isolation');
check(/getMargLibraryClient/.test(app)&&/saveCreatedArtifact/.test(app),'signed-in Canvas saves must use the existing library client');
check(/Created by MARG/.test(app),'Files UI must distinguish created artifacts');
check(/Shared with MARG/.test(app),'Files UI must preserve uploaded files as a separate group');

const calls=[];
const bytes=new Uint8Array([1,2,3]);
const client=Library.createClient({
  baseUrl:'https://project.supabase.co',getUserId:()=> 'owner-a',newId:()=> 'version-a',
  request:async(path,init={})=>{calls.push({path,init});if(path.startsWith('/rest/v1/knowledge_files'))return[{id:'upload-a',display_name:'notes.txt',mime_type:'text/plain',byte_size:3,processing_status:'ready',created_at:'2026-12-01T00:00:00Z'}];if(path.startsWith('/rest/v1/marg_artifacts?select='))return[{id:'artifact-a',title:'Plan',current_format:'docx',current_filename:'plan.docx',current_byte_size:3,current_version_id:'version-old',updated_at:'2026-12-02T00:00:00Z'}];return[];}
});
const files=await client.listFiles();
assert.deepEqual(files.map((f)=>f.source),['created','shared']); assertions+=1;
const saved=await client.saveCreatedArtifact({id:'artifact-a',type:'document',title:'Plan',sourceConversationId:'chat-a',sourceMessageId:'msg-a',version:{id:'version-a',versionNumber:2,format:'docx',filename:'plan.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',byteSize:3,bytes,content:{kind:'document',blocks:[{type:'paragraph',text:'Text'}]},verification:[]}});
assert.equal(saved.ok,true); assertions+=1;
const upload=calls.find((c)=>c.path.startsWith('/storage/v1/object/marg-created-files/'));
check(upload&&upload.init.method==='POST','bytes must be uploaded to the private created-files bucket');
check(/owner-a\/artifact-a\/version-a\/plan\.docx$/.test(upload.path),'storage path must be owner/artifact/version scoped');
const versionWrite=calls.find((c)=>c.path==='/rest/v1/marg_artifact_versions');
const versionRow=JSON.parse(versionWrite.init.body);
assert.equal(versionRow.user_id,'owner-a'); assertions+=1;
assert.equal(versionRow.artifact_id,'artifact-a'); assertions+=1;
assert.equal(versionRow.structured_content.kind,'document'); assertions+=1;
check(calls.some((c)=>c.path==='/rest/v1/rpc/marg_set_current_artifact_version'),'current pointer must be updated through an owner-checked RPC');
check(calls.some((c)=>/marg_artifact_versions\?.*owner-a.*offset=20/.test(c.path)),'persistence must inspect versions beyond the newest 20 for storage-first cleanup');

const denied=Library.createClient({baseUrl:'',getUserId:()=>'',request:async()=>{throw new Error('must not call');}});
assert.deepEqual(await denied.saveCreatedArtifact({id:'x'}),{ok:false,reason:'not_allowed'}); assertions+=1;

const sql=fs.readFileSync(new URL('./supabase/migrations/20261214000100_marg_canvas.sql',root),'utf8');
check(/create table if not exists public\.marg_artifacts/i.test(sql),'migration must define artifacts');
check(/create table if not exists public\.marg_artifact_versions/i.test(sql),'migration must define versions');
check(/enable row level security/i.test(sql),'migration must enable RLS');
check(/storage\.objects/i.test(sql)&&/marg-created-files/.test(sql),'migration must protect private storage');
check(!/public\s*=\s*true/i.test(sql),'created-files bucket must not be public');

// ---- the saved-file database rules must allow every file Marg can save (static check; not run against PostgreSQL) ----
{
  const Canvas=require('./marg-canvas.js');
  const base=fs.readFileSync(new URL('./supabase/migrations/20261214000100_marg_canvas.sql',root),'utf8');
  const wide=fs.readFileSync(new URL('./supabase/migrations/20261218000100_marg_canvas_file_types.sql',root),'utf8');
  const back=fs.readFileSync(new URL('./supabase/migrations/20261218000100_marg_canvas_file_types.rollback.sql',root),'utf8');
  const list=(sql,name)=>{const m=new RegExp("(?<![a-z_])"+name+"\\s+in\\s*\\(([^)]*)\\)","i").exec(sql);return m?m[1].split(',').map((x)=>x.trim().replace(/'/g,'')).filter(Boolean):[];};
  const savedTypes=Object.keys(Canvas.TYPES).filter((t)=>t!=='app');
  const savedFormats=[...new Set(savedTypes.flatMap((t)=>Canvas.TYPES[t].formats))];
  check(savedTypes.length>=8&&savedFormats.includes('pptx'),'the canvas has the types and the pptx format this migration must allow');
  const typeList=list(wide,'artifact_type'),curList=list(wide,'current_format'),fmtList=list(wide,'format');
  check(savedTypes.every((t)=>typeList.includes(t)),'every saved type is allowed: '+savedTypes.filter((t)=>!typeList.includes(t)).join(','));
  check(typeList.every((t)=>savedTypes.includes(t)),'no type is allowed that the canvas never saves');
  check(!typeList.includes('app'),'web pages stay local-only and are not allowed in the library');
  check(savedFormats.every((x)=>curList.includes(x)&&fmtList.includes(x)),'every saved format is allowed on the artifact and on each version');
  const bucket=/allowed_mime_types\s*=\s*array\[([\s\S]*?)\]/i.exec(wide);
  const mimes=bucket?bucket[1].split(',').map((x)=>x.trim().replace(/'/g,'')).filter(Boolean):[];
  check(savedFormats.every((x)=>mimes.includes(Canvas.MIME[x].split(';')[0])),'the storage bucket allows the file type of every saved format: '+savedFormats.filter((x)=>!mimes.includes(Canvas.MIME[x].split(';')[0])).join(','));
  check(/id\s*=\s*'marg-created-files'/.test(wide)&&!/public\s*=\s*true/i.test(wide),'only the private created-files bucket is touched and it stays private');
  check(!/\bdelete\s+from\b|\btruncate\b|\bdrop\s+(?:table|policy|function|schema)\b|\bdrop\s+column\b/i.test(wide),'the migration deletes no data and drops no table, policy or column');
  check(/create policy|enable row level security/i.test(base)&&!/create policy|disable row level security/i.test(wide),'the migration does not change who can read or write files');
  check(/not valid/i.test(back)&&!/\bdelete\s+from\b|\btruncate\b/i.test(back)&&!/'deck'/.test(back),'the rollback keeps existing rows and restores only the original types');
}

console.log(`MARG_STANDALONE_RESULT ${JSON.stringify({version:1,status:'passed',assertionCount:assertions,failedAssertions:0,skippedAssertions:0})}`);
