'use strict';
const fs=require('node:fs');const path=require('node:path');
const root=path.resolve(__dirname,'..');
const names=['20261205000100_blueprint_v11_completion'];
let failed=0;
for(const name of names){
  const up=path.join(root,'supabase/migrations',name+'.sql'),down=path.join(root,'supabase/migrations',name+'.rollback.sql');
  if(!fs.existsSync(up)||!fs.existsSync(down)){console.error('MISSING '+name);failed++;continue;}
  const source=fs.readFileSync(up,'utf8'),rollback=fs.readFileSync(down,'utf8');
  if(!/security definer set search_path=''/i.test(source)||!/auth\.uid\(\)/i.test(source)){console.error('UNSAFE RPC '+name);failed++;}
  if(!/adult_self_confirmations/.test(source)||!/personal_memory_settings/.test(source)){console.error('INCOMPLETE '+name);failed++;}
  if(!/drop function if exists/.test(rollback)||!/drop table if exists/.test(rollback)){console.error('ROLLBACK INCOMPLETE '+name);failed++;}
  console.log('DRY-RUN STATIC VALIDATION '+name+' (not executed against PostgreSQL)');
}
if(failed)process.exit(1);console.log('RESULT '+names.length+' migration pairs passed static dry-run validation; database behavior remains unverified.');
