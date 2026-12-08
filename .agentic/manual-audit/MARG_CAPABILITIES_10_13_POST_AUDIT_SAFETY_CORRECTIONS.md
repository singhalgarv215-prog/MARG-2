# MARG Capabilities 10–13 — Post-Audit Safety Corrections

Date: 1 December 2026  
Branch: `marg-local-integration`  
Baseline HEAD: `e872e7296784b883a7608d388281c596d9e579ea`

## Result

F10 is locally corrected. Capabilities 10–13 remain dormant and are **not production-ready**.

## Root cause

`loadAuthenticatedApp()` loaded `marg-model-router.js`, `marg-tools.js` and `marg-pilot.js` in the same mandatory promise chain as general intelligence, vision and `marg-app.js`. Any one optional script error rejected the shared chain, restored the landing page and prevented authenticated application initialization.

The application did not need those modules to start: it already guarded the only two live references (`requirements()` and `planForTurn()`), and had no live reference to `MargPilot`.

## Correction

- Each optional script is requested independently with a dynamic asynchronous script element.
- The ordered core chain no longer awaits any of the three optional promises.
- Each optional failure is caught at its own boundary.
- The only diagnostic is a fixed label: `model-router`, `tools` or `pilot`.
- The diagnostic never includes an error object, URL, stack, secret or user data.
- A failure leaves that capability global absent. It does not enable a substitute provider, adapter, execution path, pilot path or training path.
- The application continues to guard `MargModelRouter` and `MargTools`; no unconditional `MargPilot` reference exists.

## Dormant boundaries

### Model routing

The application may attach `modelRequirements` metadata when the optional module is present. It never calls `MargModelRouter.route()`, and the Worker does not import or consume this module. No model/provider is selected, activated or called by it.

### Tools

The application may attach a `toolPlan` when the optional module is present. It never calls `MargTools.execute()` and supplies no runtime adapters. External actions remain disabled in the default registry. Planning metadata is not execution or runtime enforcement.

### Fine-tuning

The fine-tuning builder remains an explicit offline script outside the frontend artifact. No application path exports ordinary conversations or invokes training. No dataset, provider job or upload was created.

### Pilot

Neither bootstrap nor the application calls `MargPilot`. Loading the helper cannot enrol a user, record a measure, persist an event or transmit data. Pilot execution remains separately gated by approved consent, retention, thresholds and operating procedures.

## Files changed

- `landing-bootstrap.js` — optional independent loading and bounded diagnostics.
- `marg-app.js` — comments accurately identify optional plans as advisory, not execution.
- `marg-model-router.js` — explicit dormant/non-enforcement boundary.
- `marg-tools.js` — explicit dormant/no-adapter/no-auto-execution boundary.
- `marg-pilot.js` — explicit dormant/no-enrolment/no-transmission boundary.
- `optional-capability-bootstrap.test.mjs` — bootstrap failure matrix, actual app missing-global startup and dormant-path assertions.
- `.agentic/manual-audit/MARG_CAPABILITIES_10_13_IMPLEMENTATION.md` — corrected operational status and verification evidence.
- This report.

## Verification

All execution was local and offline.

| Verification | Result | Evidence type |
|---|---:|---|
| Optional capability failure matrix and dormant boundaries | 11/11 | Simulated DOM bootstrap plus actual JavaScript app harness |
| Router module | 9/9 | Deterministic module tests |
| Tool boundary | 13/13 | Deterministic module tests |
| Pilot helper | 9/9 | Deterministic module tests |
| Fine-tuning preparation | 12/12 | Offline file/policy tests using temporary data |
| Local application integration | 23/23 | Static and application integration checks |
| General intelligence | 93/93 | Deterministic application tests |
| Frontend artifact boundary | 9/9 | Scratch packaging check; no tracked `dist/` change |
| Full in-app harness | 73 suites / 1,630 checks | Existing local VM application harness |

The repository has no Playwright, Puppeteer, Cypress, WebDriver or Selenium harness. Consequently the browser loader was exercised through a simulated DOM with controlled independent network outcomes, not a real browser. The actual `marg-app.js` was additionally loaded through the existing application harness with all three optional globals absent, and its 19/19 conversation-ending suite passed.

## Remaining security blockers

The correction brief explicitly excludes Claude findings F1–F4, F6–F9 and F11–F13. They remain open and must be addressed in separate security-focused work before capabilities 10–13 can be considered production-ready. The full numbered Claude audit is not stored in this workspace, so this report intentionally does not invent or relabel the descriptions of those findings.

In operational terms, live multi-provider eligibility and spending enforcement, external-action execution security, training-data governance/provider approval, and real pilot consent/persistence/retention controls remain unverified or inactive.

## Safety confirmation

- Production and staging were not accessed or changed.
- The original dirty checkout was not modified.
- No provider or fallback was activated.
- No external action was executed.
- No user conversation was exported for training.
- No training job or upload was started.
- No pilot participant was enrolled and no pilot event was recorded.
- No deployment, migration, commit or push occurred.
- `dist/` was produced only by the required scratch packaging test and remains untracked/unchanged in Git status.
