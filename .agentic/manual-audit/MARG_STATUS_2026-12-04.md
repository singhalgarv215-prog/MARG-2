# MARG local status reconciliation

Date checked: 5 December 2026. Requested status filename retained for the 4 December completion gate.

## Authority and labels

This document describes the working tree on `marg-local-integration` at baseline HEAD `e872e7296784b883a7608d388281c596d9e579ea` plus uncommitted local work. It does not describe a deployed build.

- **Behavioural/local:** exercised through deterministic Node/VM tests or the application harness.
- **Static:** source, migration or packaging contract inspected but not executed in its real service.
- **Unverified:** needs an authorised disposable database, real browser, provider or production-side check.

## Reconciled capabilities

| Capability | Current local state | Evidence class | Remaining gate |
|---|---|---|---|
| Thread context and token-bounded context | Integrated into both chat paths with owner/thread/goal isolation | Behavioural/local | Real-browser and long-session observation |
| Persistent personal memory | Controller, Supabase adapter, bounded prompt packet and Profile/Memory controls are locally wired | Behavioural/local + static migration | Apply/rehearse approved migrations; cross-account RLS test in disposable PostgreSQL |
| Follow-through | Explicit approval, due check-in, evidence/adaptation, lifecycle and stalled-step behavior use the existing atomic contract | Behavioural/local + static SQL | Execute SQL tests and fake/real delivery-worker rehearsal |
| Response verification | Private/error leaks, unsupported execution/research claims, simple arithmetic contradictions and professional impersonation are deterministically blocked | Behavioural/local | Broader semantic/factual verification still needs approved tools and human evaluation |
| Knowledge/files | Text ingestion, owner/scope retrieval, citation metadata, stale/conflict warning and hostile-instruction boundary exist | Behavioural/local | PDF/DOCX extraction intentionally blocked; database migration and RLS unexecuted |
| Privacy observability | Content-minimising local event log, retention, deletion and summary script exist | Behavioural/local | No server-side aggregation or operational retention verification |
| Adult access | Default-on 18+ self-confirmation gate, timestamp, withdrawal and pre-model/pre-memory blocking are locally wired | Behavioural/local + static migration | Provider/all-age policy decision, migration execution and real-browser verification |
| CAT isolation | CAT implementation scripts are removed from eager HTML loading and loaded only by the optional CAT workspace loader | Static + simulated loading tests | Real browser navigation and a deployed artifact check |
| Fine-tuning | Security pipeline remains dormant; ordinary uses of “code” are negative fixtures | Behavioural/local | No training activation; independent consent/reviewer authorities remain required |

## Superseded wording

Older reports saying persistent memory is “disconnected” remain valid descriptions of their historical checkpoints, not the current local tree. The production-readiness report remains a historical production snapshot. Nothing in this reconciliation proves that newer local behavior is deployed.

## Open product/provider decisions

Provider eligibility for an adults-only launch, contractual retention, licensed high-stakes use, production age policy, memory migration approval, and any future PDF/DOCX extraction service remain open. Multi-model execution, runtime external tools and live research remain dormant/out of scope.
