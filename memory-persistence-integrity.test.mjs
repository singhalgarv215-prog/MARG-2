import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const migration = fs.readFileSync('supabase/migrations/20261130000100_general_personal_memory.sql', 'utf8');
const rollback = fs.readFileSync('supabase/migrations/20261130000100_general_personal_memory.rollback.sql', 'utf8');
const adapter = fs.readFileSync('marg-memory-supabase.js', 'utf8');
const app = fs.readFileSync('marg-app.js', 'utf8');

test('correction locks rows before a separate aggregate and rejects concurrent drift', () => {
  assert.match(migration, /perform id from public\.personal_memories[\s\S]*order by id for update;[\s\S]*select array_agg\(id order by id\)/);
  assert.doesNotMatch(migration, /select array_agg\([^;]+for update;/i);
  assert.match(migration, /pg_advisory_xact_lock\(hashtextextended\(k,0\)\)/);
  assert.match(migration, /if changed<>cardinality\(expected\) then raise exception 'correction changed concurrently'/);
});

test('ordinary clients have read-only table grants and mutations are authenticated RPCs', () => {
  assert.match(migration, /grant select on public\.personal_memory_settings,public\.personal_memories,public\.personal_memory_sources,public\.personal_memory_grants,public\.personal_memory_tombstones to authenticated/);
  assert.doesNotMatch(migration, /grant[^;]*insert[^;]*public\.personal_memories[^;]*to authenticated/i);
  assert.doesNotMatch(migration, /grant[^;]*update[^;]*public\.personal_memories[^;]*to authenticated/i);
  assert.doesNotMatch(migration, /grant[^;]*delete[^;]*public\.personal_memories[^;]*to authenticated/i);
  ['remember_personal_memory','correct_personal_memory','forget_personal_memory','configure_personal_memory','set_personal_memory_consent','set_personal_memory_grant'].forEach(name => {
    assert.match(migration, new RegExp(`create or replace function public\\.${name}`));
    assert.match(migration, new RegExp(`grant execute on function[\\s\\S]*public\\.${name}`));
  });
});

test('capture and retrieval account stage require trusted server evidence and fail first-use closed', () => {
  assert.match(migration, /create table public\.personal_memory_account_stages/);
  assert.match(migration, /evidence_kind in \('trusted_onboarding','trusted_backfill'\)/);
  assert.match(migration, /from public\.personal_memory_account_stages/);
  assert.doesNotMatch(migration, /event_type='onboarding_completed'/);
  assert.match(migration, /revoke all on public\.personal_memory_settings[\s\S]*public\.personal_memory_account_stages from anon,authenticated/);
  assert.doesNotMatch(migration, /grant[^;]*personal_memory_account_stages[^;]*to authenticated/i);
  assert.match(migration, /memory capture unavailable during first use/);
  assert.match(adapter, /get_personal_memory_account_stage/);
  assert.doesNotMatch(app, /accountStage:'established'/);
});

test('database rejects not-required consent for sensitive and model-inferred rows', () => {
  assert.match(migration, /constraint personal_memory_consent_type check/);
  assert.match(migration, /sensitivity<>'ordinary' or source_kind='model_inference'/);
  assert.match(migration, /consent_status='not_required'/);
  assert.match(migration, /target\.sensitivity='ordinary' and target\.source_kind<>'model_inference'/);
});

test('correction lifecycle uses authoritative database time and preserves reported time only as metadata', () => {
  assert.match(migration, /correction_time:=greatest\(clock_timestamp\(\),target\.last_confirmed_at\)/);
  assert.match(migration, /reportedCorrectionObservedAt/);
  assert.doesNotMatch(migration, /if \(p_item->>'createdAt'\)::timestamptz<target\.last_confirmed_at/);
});

test('forgetting deletes the entire semantic correction chain and tombstones every version', () => {
  assert.match(migration, /select conflict_key into k[\s\S]*where id=p_memory_id and user_id=u/);
  assert.match(migration, /select id,u,now\(\),now\(\)\+interval '90 days' from public\.personal_memories where user_id=u and conflict_key=k/);
  assert.match(migration, /delete from public\.personal_memories where user_id=u and conflict_key=k/);
});

test('account cascades do not run a tombstone recreation trigger', () => {
  assert.doesNotMatch(migration, /create trigger personal_memories_tombstone/i);
  assert.doesNotMatch(migration, /tombstone_personal_memory\(\)/i);
  assert.match(migration, /user_id uuid not null references auth\.users\(id\) on delete cascade/);
});

test('owner tombstone cleanup is auditable and rollback covers every new contract', () => {
  assert.match(migration, /purge_expired_personal_memory_tombstones/);
  assert.match(migration, /expires_at<=now\(\)/);
  assert.match(adapter, /purgeExpiredTombstones/);
  ['purge_expired_personal_memory_tombstones','set_personal_memory_grant','set_personal_memory_consent','configure_personal_memory','get_personal_memory_account_stage'].forEach(name => {
    assert.match(rollback, new RegExp(`drop function if exists (?:public|private)\\.${name}`));
  });
  assert.match(rollback, /DESTRUCTIVE DATA-LOSS ROLLBACK/);
  assert.match(rollback, /verified export/);
  assert.match(rollback, /approved recovery plan/);
});

test('prompt construction neutralises forged personal-memory boundaries', () => {
  assert.match(app, /margEscapeUntrustedMemoryContent/);
  assert.match(app, /marker\.replace\(\/_\/g, '\\\\u005f'\)/);
  assert.match(app, /margWrapUntrustedPersonalMemoryPrompt\(prepared\.prompt\)/);
});
