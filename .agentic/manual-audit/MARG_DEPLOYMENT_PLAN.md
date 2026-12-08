# MARG deployment plan — local completion pass

This is a human-operated plan. It does not authorise deployment.

## Hard prerequisites

1. Create and verify a fresh production backup and isolated restore rehearsal.
2. Review `20261205000100_blueprint_v11_completion.sql` and its rollback with the existing memory migration order.
3. Run `node scripts/validate-blueprint-migrations.cjs`; treat it as static validation only.
4. Execute repository SQL tests only against an explicitly authorised disposable PostgreSQL database.
5. Confirm provider, privacy and adults-only launch decisions in writing.
6. Build the frontend artifact from the allowlist in a scratch directory and verify no server, test, SQL or audit source enters it.
7. Run the aggregate local harness and a real-browser desktop/390px rehearsal.

## Safest order

1. Pause model spend at the existing Worker control.
2. Record deployed Vercel/Worker/database versions and rollback identifiers.
3. Apply database migrations in timestamp order; verify RLS and RPC ownership with two controlled accounts.
4. Deploy the fail-closed Worker only if its local and deployed bindings match.
5. Deploy the allowlisted frontend artifact.
6. Test adult confirmation, General chat, memory off/exclusions/export/delete, one goal, one follow-through check-in, knowledge retrieval and CAT lazy-loading using controlled adult accounts.
7. Re-enable model spend with the existing caps and monitor bounded error/usage events.

## Rollback

Disable model traffic first. Roll back the frontend to the recorded deployment, then Worker if changed. Database rollback is last and only after confirming no newer data depends on added columns/table; otherwise keep the additive schema and disable the feature. Never run the rollback blindly.

## Stop conditions

Stop for any ownership leak, inability to withdraw adult confirmation, memory remaining after confirmed delete, reminder duplicate, unsupported action claim, missing spend control, migration mismatch or absent restore path.
