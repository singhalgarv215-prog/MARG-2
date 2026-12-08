# MARG Controlled Pilot v0.1

Status: protocol and consent-gated local measurement implemented; recruitment and execution not started.

## Purpose

Test whether MARG's general-purpose mentor loop creates value beyond a one-off answer:

`understand -> agree action -> optional check-in -> evidence -> adaptation`

The pilot is not limited to CAT. Recruit 15–20 adults across learning, work, business, projects and personal planning. Do not recruit minors in v0.1.

## Consent and data minimisation

- Participation is opt-in and separately explained from ordinary product use.
- Adult confirmation and a timestamped consent are required before any pilot event.
- Withdrawal stops new event recording.
- `marg-pilot.js` does not store raw chat, files or model responses.
- The allowed event envelope records only participant pseudonym, objective category, event type, timestamp and a narrow allowlist of operational measures.
- Loading the module does not enrol anyone, persist anything or transmit anything.

## Measures

Record, without inventing release thresholds:

1. Agreed actions and whether check-ins were explicitly accepted.
2. Due check-ins and whether the participant responded.
3. Whether the participant reported the check-in helped them act.
4. Whether an outcome was recorded and MARG adapted the next recommendation.
5. Participant rating and preference versus their usual assistant.
6. Errors, latency and abandonments.

Candidate pass thresholds must be approved before recruitment. They must not be selected after results are known.

## Execution sequence

1. Freeze the tested application build and provider configuration.
2. Approve participant information, consent language, retention and deletion.
3. Approve objective mix, thresholds and adverse-event escalation.
4. Create pseudonymous pilot identities and a pilot-only persistence destination.
5. Run onboarding and one normal task before offering follow-through.
6. Observe at least one consented follow-through cycle per participant where naturally applicable.
7. Export de-identified metrics; separately adjudicate sampled conversations only when specifically consented.
8. Report all failures and missingness; do not discard timeouts or nonresponses.

## Stop conditions

Pause the pilot for cross-user data exposure, unsafe high-stakes advice, unapproved external action, broken withdrawal/deletion, uncontrolled provider spending or repeated false claims of completed actions.

## Not yet authorised

No participants were enrolled, no telemetry destination was configured, no notifications were sent and no provider calls were made by this milestone.

