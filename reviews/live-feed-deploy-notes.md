# MARG live feed — manual deployment notes

This branch adds an **opt-in** SSE path. Ordinary requests remain JSON/non-streaming. The browser asks for the SSE path only for web-grounded mentor requests and retries once through the existing JSON path if the stream does not produce a valid `final` event.

## What was verified locally

- The Worker still performs environment validation, origin checks, authentication, both distributed rate limits, request validation, the adult gate, pause checks, pricing checks and the `MARG_USAGE_LEDGER` reservation **before** opening an upstream stream.
- Successful streaming uses provider usage metadata and the same `billAttempts`/ledger settlement path as JSON responses.
- The stream's background promise is registered with Cloudflare's `ctx.waitUntil`, so settlement, completion logging and idempotency storage are allowed to finish after a browser disconnect. The Node-test fallback keeps the promise handled when no execution context exists.
- An upstream error or client cancellation after the provider call starts is conservatively settled; it is not released as unused.
- Only grounding queries and HTTPS sites present in Gemini `groundingMetadata` become live status events.
- The final SSE event contains the ordinary Gemini JSON shape used by the existing response guards, citations and chat persistence.
- The existing JSON path remains the default and was not replaced.

All provider, authentication, limiter and ledger dependencies in the new tests are fakes. No live Gemini call and no real browser/network deployment was tested.

If an invocation ever ends before settlement despite that protection, the reservation remains held until recovery. `cloudflare-worker.js:2115-2133` checks open reservations against their TTL and moves an expired hold to spent at its full reserved token/micro estimate before deleting it. `worker-cost-protection.md:74` documents the same recovery rule; the configured default is three minutes (`MARG_RESERVATION_TTL_MS=180000`, documented at `worker-cost-protection.md:159`). Recovery runs on the next ledger operation, so an abandoned reservation is not made free.

## Current Gemini contract checked

Google's current Gemini API documentation describes `streamGenerateContent` with `alt=sse` as a stream of `GenerateContentResponse` objects. The grounding schema documents `webSearchQueries`, `groundingChunks[].web` and `groundingSupports` inside `groundingMetadata`.

The documentation does **not** promise that grounding metadata arrives before final answer text. The implementation therefore emits a live card only when a received chunk actually contains grounding metadata. If no early metadata arrives, the student sees only the existing stage checklist; the app never fabricates a query or site.

## Founder-run deployment command

From the repository root, after reviewing the diff and confirming the intended Cloudflare account, Worker name, secrets, bindings, migration state, environment variables, pause controls and origins:

```bash
npx wrangler deploy --config wrangler.live.jsonc --keep-vars
```

Do not run that command from this task automatically. `--keep-vars` is required because production secrets and dashboard-managed variables are intentionally not stored in this repository.

## Pre-deployment checks

1. Confirm `wrangler.live.jsonc` points to the production Worker intentionally and that `MARG_USAGE_LEDGER`, `MARG_RATE_LIMITER` and `MARG_IP_LIMITER` resolve to the existing production resources.
2. Confirm the `UsageLedger` Durable Object migration tag already matches production; do not create a second class migration for this feature.
3. Confirm all required pricing, grounding-price, Supabase, signing, pause and Gemini variables/secrets remain present in the dashboard.
4. Run all three local gates from the task brief and retain their output.
5. Use `wrangler deploy --dry-run --config wrangler.live.jsonc --outdir /tmp/marg-worker-live-feed-dry-run` if the installed Wrangler version supports it, then inspect the generated bundle without publishing.
6. Deploy during a monitored window and test with one controlled adult account before enabling normal use.

## Risks to monitor

- **Provider ordering:** Gemini may send grounding metadata only near the end, so some valid searches will show no live query/site before the answer.
- **Proxy buffering:** a browser, Cloudflare edge or intermediary may buffer SSE chunks. The final answer still works through the same final event or JSON fallback, but the progress card may not update live.
- **Fallback cost:** when a stream starts upstream and then fails, the ledger conservatively charges that attempt. The browser's JSON fallback is a new request and can also be billed. This protects spend accounting but may cost two attempts for one visible answer.
- **Disconnect semantics:** cancellation is tested with Web Streams fakes. Production edge behavior on a tab close must be observed; the Worker is designed to abort upstream and conservatively settle.
- **Usage headers:** token/cost response headers cannot be updated after SSE headers are sent. Authoritative billing remains in the Worker ledger/log completion record, not the early response headers.
- **Local telemetry under-counting:** streamed replies do not carry the final `X-Marg-Input-Tokens`, `X-Marg-Output-Tokens` or `X-Marg-Estimated-Cost-Micros` headers, so browser-local telemetry under-counts streamed usage; Worker ledger and completion logs remain authoritative.
- **No live-provider proof:** local fixtures prove parsing and control flow, not Gemini's precise chunk boundaries in production.

## Rollback

Use Cloudflare's deployment history to roll back to the immediately preceding known-good Worker version. With Wrangler, after identifying that version explicitly:

```bash
npx wrangler rollback --config wrangler.live.jsonc
```

Do not guess a deployment/version identifier. The frontend is fail-safe while rollback is in progress: a non-SSE or failed streaming attempt falls back to the unchanged JSON request path.
