# MARG Capabilities 10–13 — Local Foundation

Date: 1 December 2026  
Branch: `marg-local-integration`  
Baseline HEAD: `e872e7296784b883a7608d388281c596d9e579ea`

## 10. Multi-model routing

Implemented a provider-neutral, deterministic routing policy in `marg-model-router.js`.

- Chooses from an operator-supplied registry only.
- Requires provider/model, data-policy and high-stakes approval flags.
- Matches fast, balanced, reasoning, vision, grounded and structured lanes.
- Enforces context/output and cost-class requirements.
- Fails closed when no approved eligible model exists.
- Allows fallback only for availability/transient failure, not because an answer was weak.
- Exposes a model requirement plan to the application without activating a second provider.

The production Worker remains on its existing Gemini route. A second live provider/model is intentionally not activated until eligibility, retention, pricing, secrets and Worker-side spending support are approved.

The browser bootstrap now requests this file as an independent optional script. Failure or absence does not block intelligence, vision or the authenticated application. The application calls only `requirements()` when the global is available; it does not call `route()`. Therefore the resulting `modelRequirements` field is planning metadata, not Worker-side routing enforcement.

## 11. Tools and integrations

Implemented `marg-tools.js` as the common capability boundary.

- Web search, user images/files, follow-through and external actions have explicit descriptors.
- Unknown, disabled, out-of-scope and cross-owner tools fail closed.
- User files require a supplied resource.
- Follow-through and write/consequential actions require explicit consent.
- External actions remain disabled by default.
- Adapter output becomes a verified evidence envelope and is serialized as untrusted data.
- The Worker trusted core now explicitly prevents tool-result text from becoming instructions.

Existing web grounding, vision, knowledge files and follow-through remain the concrete adapters. No new third-party integration or credential was added.

The browser bootstrap now requests this file independently. The application calls only `planForTurn()` when available; it does not call `execute()`, configure an adapter or initiate an external action. A plan is advisory metadata and is not evidence that a tool was executed or authorised at runtime.

## 12. Fine-tuning

Implemented an offline privacy/rights-gated dataset builder and tests. It rejects exposed benchmark material, missing consent, missing rights, missing human review, undeclared personal data, secrets and duplicates. It makes no provider calls. See `MARG_FINE_TUNING_READINESS.md`.

Fine-tuning itself remains blocked by provider/data-governance approval and lack of a sufficiently large adjudicated dataset. This is a deliberate release gate, not postponed implementation work.

The dataset builder remains a standalone operator-run script outside the frontend artifact. Ordinary conversations are not exported automatically and no application or Worker import invokes the builder.

## 13. Controlled pilot

Implemented `marg-pilot.js` for consent-gated, content-minimising pilot events and descriptive follow-through measures. It does not auto-enrol, persist or transmit. The operational protocol is in `MARG_CONTROLLED_PILOT_V0.1.md`.

Execution remains blocked until MARG is frozen for the pilot and participant consent, retention, thresholds, objective mix and escalation rules are approved.

The browser may load the helper as an optional dormant module, but neither bootstrap nor the application calls it. Loading cannot enrol a participant, record an event, persist data or transmit telemetry.

## Trust boundaries

- No provider/API call.
- No provider activation or provider fallback.
- No production or database change.
- No persistent memory connection.
- No external action execution or notification.
- No pilot measurement or participant enrolment.
- No ordinary-chat dataset export, model training or upload.
- Router requirements and tool plans are advisory metadata, not runtime enforcement.
- No deployment, commit or push.

## Post-audit optional-loading correction

`landing-bootstrap.js` previously placed the model router, tools and pilot scripts in the mandatory promise chain before the core application. One load error rejected that chain and prevented authenticated startup.

Each capability script is now requested independently with `async=true`; its promise is caught locally and is not awaited by the ordered core chain. Failure produces only a fixed capability label and never emits the browser error object, URL, stack, secret or user content. No substitute provider, tool path or pilot path is enabled.

This correction does not make capabilities 10–13 production-ready. All security findings excluded by the correction brief remain open.

## Local verification

- Optional-bootstrap failure matrix and dormant-boundary suite: 11/11 checks passed.
- Capability suites: 43/43 checks passed (router 9, tools 13, pilot 9, fine-tuning preparation 12).
- Real application planning path: 33/33 general-purpose integration checks passed, including route requirements and tool authorization.
- Full in-app harness: 73 suites / 1,630 checks passed.
- Frontend allowlist artifact: 9/9 checks passed; 83 files built and no server/test/SQL/audit material packaged.
- General intelligence standalone: 93/93 checks passed.
- Worker environment: 9/9; spend ledger: 22/22; Worker security: all checks passed.
- Local integration: 23/23.

Bootstrap failure injection used a deterministic simulated DOM; the missing-global check also loaded the actual application through the existing JavaScript application harness. There is no browser E2E framework in the repository, so a real-browser network-failure run remains unverified. No result verifies an actual second provider, third-party integration, model-training job or real participant experience.
