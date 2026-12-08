# Worker spend protection

This is the beta design that the Worker now implements. Nothing here has been deployed. No production variable, binding, secret, or Wrangler file was changed.

The Durable Object ledger is the authority for model spend. Token ceilings still apply when prices are missing or turned off. Spending controls are Worker variables only. The browser never receives a limit, a price, or a remaining balance it could edit.

## Initial beta defaults

These are starting points, not a permanent policy. Each one is a Worker variable.

| Who | Requests / minute | Model calls / day | Tokens / day | Estimated spend / day |
| --- | --- | --- | --- | --- |
| Signed-in student | 30 | 100 | 750,000 | $1.50 |
| Guest | 10 | 5 | 40,000 | $0.10 |
| Everyone together | — | — | 5,000,000 | $10 |

The guest minute limit is per signed guest session. The shared-network ceiling is 120 requests a minute, and a network’s guest daily pool is 8 times one guest (40 calls, 320,000 tokens, $0.80) so a hostel is not treated as one person. A separate global guest pool defaults to 20% of the configured global token and spend ceilings, preserving the remaining 80% for signed-in traffic. A day changes at midnight in `Asia/Kolkata`; this boundary is fixed in server code and cannot be moved by a Worker variable.

A normal mentor turn asks for about 2,048 output tokens and fits a guest’s $0.10 hold. A guest turn whose worst-case hold exceeds $0.10 or 40,000 tokens is refused before Gemini. That includes a 16,384-token guest request. The refusal is a quota response, not a model error.

## Authentication

- A valid Supabase session is a signed-in student. The id comes from Supabase, never from the request body.
- No bearer token is a restricted guest.
- An invalid or expired bearer token is HTTP 401 `SESSION_INVALID`. Gemini is not called.
- If Supabase cannot be reached, the response is HTTP 503 `AUTH_UNAVAILABLE`. Gemini is not called.
- Invalid sessions are not turned into guests.
- `MARG_AUTH_STRICT` is no longer the switch for this. It is still written on the log line and does not change the decision.
- `MARG_GUEST_CAPABILITIES` stays at its current default, `log`. Do not set it to `enforce`. That would block guest images and JSON that the app still uses. Guests are never grounded, in `log` or `enforce`. A guest request that asks for web lookup gets HTTP 503 `GROUNDING_UNAVAILABLE` and is not sent to Gemini.

## Guest identity

The browser visitor id (`X-Marg-Client-Id`) is an abuse signal only. It is hashed into the ledger and is not the allowance key. Changing it does not reset the guest budget.

When `MARG_GUEST_SIGNING_KEY` is set, the Worker mints an HMAC guest token (`X-Marg-Guest-Token`, version `v1`, 30-day lifetime). The daily budget is stored on that session id. The app keeps the token in `localStorage` under `marg_guest_token` and sends it back. A bad or expired token is HTTP 401 `GUEST_SESSION_INVALID` and is not silently replaced on that request.

Without the signing key, guests fall back to one stricter budget per IP bucket. They are still capped. They are not unlimited.

The outer rate-limit binding still keys guests by IP. That is a network backstop. Personal daily limits and the 10-per-minute guest burst live in the ledger.

## Idempotency

Clients may send `X-Marg-Idempotency-Key`. The same body within 10 minutes reuses one key. The app does this for Worker calls that can reach Gemini.

| Situation | Result | Gemini |
| --- | --- | --- |
| Same key and same body while the first request is running | 409 `DUPLICATE_IN_PROGRESS` | Not called again |
| Same key and same body after a stored HTTP 200, and the response fit in the ledger | Stored JSON, header `X-Marg-Idempotent-Replay: 1` | Not called again |
| Same key and same body after a stored HTTP 200 that was too large to keep | 409 `ALREADY_COMPLETED`, `replayed: false` | Not called again. No invented answer |
| Same key and a different body, same student | 409 `IDEMPOTENCY_CONFLICT` | Not called again |
| Same key used by another student, a guest, or an invalid session | No replay, no block, and no conflict with the first student. An invalid session is 401 before the ledger | The second caller is handled on their own row |
| HTTP 503, 502, timeout, client disconnect, quota refusal, or a retryable per-minute 429 | The row is removed. The next send of the same key runs again and is reserved again | Called again on the next send |
| Client disconnect or timeout after the upstream call has started | The reservation is kept as spent. The closing response is not replayed | The same key can be sent again, and it is refused if the daily call was already spent |
| A `running` row whose reservation TTL has passed | The row is cleared. A crashed request cannot block its key | The next send is reserved normally |
| Gemini 429/503 retry or the 3.5 Flash location fallback | The extra attempt is reserved before it is sent. If it does not fit, it is not sent | Only attempts that were reserved |

A request that never reaches Gemini releases its hold. A request that does, and then loses its usage metadata, keeps the whole reservation. Each retry reserves another model call plus its maximum tokens and micro-dollars before it is sent. Input reservations use one token per UTF-8 byte rather than the usual bytes/4 estimate, so punctuation-heavy and multilingual input cannot under-reserve.

## Ledger

`UsageLedger` is one Durable Object, obtained with `idFromName('marg-usage-ledger')`. It does not store one `usage-state` blob. Each operation reads and writes only the keys it needs. The subject, the guest aggregate, and the network scope stored in those keys are not the raw id or address. Each is an HMAC-SHA-256 (or a plain SHA-256 when no salt is set), written as the first 32 hex characters. That is 128 bits. A collision is negligible at beta scale.

- `day` — that day’s global counters, the open-reservation ids, the idempotency list head, and `cleanupPending` when a previous day still has keys to delete
- `res:<id>` — one open reservation. The subject, aggregate, and network stored on it are the same 32-hex hashes
- `bal:<day>:<hash>` — one subject’s counters. A refused request does not create this key
- `min:<day>:<window>:<scope>` — one minute slot. The scope is `s:` plus the subject hash, or `ip:` plus the network hash. The previous window’s key is deleted when the next window is accepted. A refused request does not create one
- `idem:` plus the subject hash, a NUL byte, and the client key — one stored reply or in-progress row. Another subject cannot read it
- `iidx:<hash>` and `inode:<seq>` — the per-subject and oldest-first eviction indexes. The inode stores the subject hash, not the raw subject

`IDEMPOTENCY_PER_SUBJECT_CAP` (32) and `IDEMPOTENCY_TOTAL_CAP` (4096) are storage bounds, not student or guest allowances. The oldest completed row is dropped first. `IDEMPOTENCY_VALUE_CAP` (96 KiB) keeps one stored reply under Cloudflare’s 128 KiB key-value value limit. The memory double also refuses any single put whose JSON exceeds 2 MiB, which is Cloudflare’s documented limit for one SQLite-backed value. A put that throws rolls the transaction back and the Worker returns 503 `SPENDING_CONTROL_UNAVAILABLE`. Counters already committed are left as they were.

Reserve, extend, settle, release, and idempotency updates still happen in one storage transaction when the runtime exposes it. The Durable Object also serializes every operation through an instance queue, so the non-transaction compatibility path cannot interleave two reservations. Tests use an in-memory double, loaded only by the test files, with the same serialisation. A normal begin’s read and write count does not grow with the number of subjects. The Worker file does not contain that double.

Open reservations older than 3 minutes are settled at their estimate on the next ledger operation, so a crashed request cannot hold budget forever and cannot become free. A day change archives open reservations against the day on which they began. They are settled or released against that original day, while the new IST day starts with fresh counters. This prevents a 23:59:59 request from consuming the 00:00:00 budget. Idempotency rows are not day-prefixed, so they survive the roll. If the Durable Object is missing, a put fails, or the ledger replies with anything other than `mode: "owner"` and a reservation id, the Worker returns 503 `SPENDING_CONTROL_UNAVAILABLE` and does not call Gemini. There is no unlimited fallback.

The handler calls Gemini only after that owner reply. `{}`, `{ok:false}`, an unknown mode, `{ok:true}` with no reservation id, and a 200 that is not JSON all stop before Gemini.

One global object still serialises every model call. Personal counters are separate keys, but the object’s transaction queue is still a single line. Do not shard in this change. Scale later by sharding personal counters with `idFromName(subject)` and keeping one global object. Lock the subject first and the global object second.

Measured on the in-memory double, not on Cloudflare, after key hashing. 100,000 refused guest begins took 4.8 seconds and created no subject or minute key. 100,000 accepted guest sessions, each reserved and released, took 10.4 seconds. The largest session value in that run was 263 bytes, and 5,000 stored successes stayed at or under 276 bytes. One begin did 7 reads and 7 writes, and that count was the same after the number of subject keys grew from 100 to 5,000. Hashing is why this is slower than the earlier raw-key measurement. The hotspot is still the queue in front of this one object: every call waits for the previous transaction, even though one transaction no longer rewrites every subject. Do not shard until that queue is the measured limit in production.

## Prices

Integer micro-dollars. One dollar is 1,000,000 micros.

The Worker calls only these models. Rates below are the Gemini Developer API introductory prices checked on 31 Oct 2026. They run through 31 Dec 2026. On 1 Jan 2027, gemini-3.6-flash list price becomes input $1.50 / 1M and output $7.50 / 1M. That is still below gemini-3.5-flash. Change the variables then. Do not wait for a code deploy if the variables are set.

| Model | Role | Input / 1M | Output, including thinking / 1M | Cache / 1M |
| --- | --- | --- | --- | --- |
| gemini-3.6-flash | Primary | $0.75 | $3.75 | $0.075 |
| gemini-3.5-flash | Location fallback | $1.50 | $9.00 | $0.15 |

The first hold uses 3.5 Flash prices, because a location fallback must not cost more than the reservation. Settlement uses the model that actually ran. Uncached input is `prompt − cached`. Cached input uses the cache rate. `toolUsePromptTokenCount` uses the input rate. Visible output and thinking tokens are both charged at the output rate, because Google reports them separately and prices thinking as output. If `totalTokenCount` is larger than prompt + candidates + thoughts + tool-use, the unexplained remainder is charged at the output rate. If the usage object contains only `totalTokenCount`, all of it is charged at the output rate. The token cap uses `totalTokenCount` when Gemini sends it, so thinking is not counted twice there. Missing usage keeps the whole reservation.

Each image is estimated at 1,024 input tokens until usage arrives. Grounding with Google Search is not inside the token price. Gemini 3 reports the queries it executed in `candidates[0].groundingMetadata.webSearchQueries` (https://ai.google.dev/gemini-api/docs/google-search, checked 31 Oct 2026). Settlement charges the configured price times the number of unique non-empty queries, and at least one if the metadata is missing. A grounded attempt reserves `MARG_GROUNDING_MAX_QUERIES_PER_REQUEST` queries before Gemini. Both that verified maximum and `MARG_GROUNDING_MICROS_PER_REQUEST` must be configured; otherwise the request returns HTTP 503 `GROUNDING_UNAVAILABLE` before Gemini. This avoids admitting concurrent grounded requests on a one-query estimate when the provider can execute several searches.

## Guest pool inside the global ceiling

`MARG_GLOBAL_GUEST_TOKENS_PER_DAY` and `MARG_GLOBAL_GUEST_SPEND_MICROS_PER_DAY` optionally override the default guest pool. When both are unset, the Worker derives both at 20% of their global ceilings. The log field `guestPoolConfigured` is therefore always `true`. A zero or blank value is treated as unset and uses the derived default when both are absent. A malformed value is logged by name only and treated as unset.

When either variable is set, a guest session and a guest-ip subject draw from that guest pool and from the global ceiling at the same time. The reservation is refused with `guest_global_daily_tokens` or `guest_global_daily_spend` when the pool is spent, even if the global ceiling still has room. A signed-in student is checked only against that student’s own caps and the global ceiling. The guest pool never refuses a student. Guest holds are included in the global held total, so guest reservations and student reservations together cannot pass the global ceiling.

If only one of the two override variables is set, the log field `guestPoolPartial` is `true`, the supplied dimension is used, and the missing dimension keeps its 20% derived ceiling. Guest traffic is therefore still bounded, although operators should set both overrides together to make policy explicit. When neither is set, both derived dimensions apply and `guestPoolPartial` is `false`.

Arithmetic for one new hold of `T` tokens and `M` micros:

- Subject spent + subject held + the new hold must fit the personal caps.
- Global spent + global held + the new hold must fit the global ceiling.
- If the caller is a guest and the pool is configured, guest-pool spent + guest-pool held + the new hold must also fit the pool. The same hold is then added to both the guest-pool held counters and the global held counters.
- Settlement moves the hold to spent on the same counters the reservation was drawn from. A stale reservation is moved at its estimate. A day roll keeps an open reservation as a hold; it does not forget it and it does not spend it early.

Pricing cannot be disabled. `MARG_PRICING_ENABLED` must be `on` (or absent, which means `on`). `off`, an unknown value, an unknown model or a malformed/non-positive model price produces HTTP 503 `PRICING_UNAVAILABLE` before a provider call. Token and call caps remain additional controls, not a substitute for spend accounting.

## What the student sees

A limit is HTTP 429 `QUOTA_EXCEEDED`, with `quota`, `resetsAt`, `retryable`, and `signInRequired`. It is not `RATE_LIMITED` and it is not an answer from the model.

The composer keeps the student’s text, leaves the message in the chat, and says when the allowance resets in IST. Guests are pointed at Save progress. The Gemini retry cooldown is not started. A duplicate send says the message is already being answered. Daily Practice treats a 429 `QUOTA_EXCEEDED` with `retryable: false` as “today’s allowance is used”, shows the reset time when the body has one, and does not start a countdown. Other 429s stay on the short retry. A grounded request that cannot be priced says web lookup is unavailable and points the student at the official source. The local mentor recovery that replaces a grounded turn is not used for that refusal, because the protected-request notice handles it first and keeps the student’s message.

## Production configuration to apply later

Do this only after review. `wrangler.jsonc` now records the required local Durable Object binding and SQLite migration, but it has not been deployed and does not prove that the production account has applied the migration.

1. Add a Durable Object binding named `MARG_USAGE_LEDGER`, class `UsageLedger`, exported from `cloudflare-worker.js`. New Cloudflare classes are SQLite-backed. A binding of that shape looks like this and must be checked against the account’s Durable Object plan before it is relied on:

```toml
[[durable_objects.bindings]]
name = "MARG_USAGE_LEDGER"
class_name = "UsageLedger"

[[migrations]]
tag = "marg-usage-ledger"
new_sqlite_classes = ["UsageLedger"]
```

2. Create a Worker secret `MARG_GUEST_SIGNING_KEY`. Use a long random value. Do not commit it. Without it, guests share one IP budget.

3. The numeric defaults are already in the code. Set them as Worker variables only if you want to change them without deploying again:

```text
MARG_USER_REQUESTS_PER_MINUTE=30
MARG_USER_CALLS_PER_DAY=100
MARG_USER_TOKENS_PER_DAY=750000
MARG_USER_SPEND_MICROS_PER_DAY=1500000
MARG_GUEST_REQUESTS_PER_MINUTE=10
MARG_GUEST_CALLS_PER_DAY=5
MARG_GUEST_TOKENS_PER_DAY=40000
MARG_GUEST_SPEND_MICROS_PER_DAY=100000
MARG_GLOBAL_TOKENS_PER_DAY=5000000
MARG_GLOBAL_SPEND_MICROS_PER_DAY=10000000
MARG_GLOBAL_GUEST_TOKENS_PER_DAY=1000000
MARG_GLOBAL_GUEST_SPEND_MICROS_PER_DAY=2000000
MARG_LEDGER_HASH_SALT=
MARG_GEMINI_PAUSED=
MARG_GUESTS_PAUSED=
MARG_GUEST_IP_SHARE_FACTOR=8
MARG_IP_REQUESTS_PER_MINUTE=120
MARG_GUEST_TOKEN_TTL_SECONDS=2592000
MARG_RESERVATION_TTL_MS=180000
MARG_IDEMPOTENCY_TTL_MS=600000
MARG_IDEMPOTENCY_MAX_BYTES=524288
MARG_IMAGE_INPUT_TOKENS=1024
MARG_PRICING_ENABLED=on
MARG_PRICE_36_INPUT_PER_MILLION=750000
MARG_PRICE_36_OUTPUT_PER_MILLION=3750000
MARG_PRICE_36_CACHED_PER_MILLION=75000
MARG_PRICE_35_INPUT_PER_MILLION=1500000
MARG_PRICE_35_OUTPUT_PER_MILLION=9000000
MARG_PRICE_35_CACHED_PER_MILLION=150000
MARG_GROUNDING_MICROS_PER_REQUEST=14000
MARG_GROUNDING_MAX_QUERIES_PER_REQUEST=<provider-verified-hard-maximum>
```

`MARG_GROUNDING_MICROS_PER_REQUEST` and `MARG_GROUNDING_MAX_QUERIES_PER_REQUEST` have no built-in values. Leave either unset and web lookup returns `GROUNDING_UNAVAILABLE`. Set the price only after checking the provider contract, and set the maximum only to a hard limit that the provider actually enforces or documents.

`MARG_GLOBAL_GUEST_TOKENS_PER_DAY` and `MARG_GLOBAL_GUEST_SPEND_MICROS_PER_DAY` override the 20% derived defaults shown above for the current $10 / 5,000,000-token global ceilings. Set both together. If the global ceilings change and these overrides are omitted, the derived guest pool changes with them.

`MARG_LEDGER_HASH_SALT` has no built-in value. Set it to a long random secret so an IPv4 hash cannot be reversed. `MARG_GEMINI_PAUSED` and `MARG_GUESTS_PAUSED` have no built-in value. Omit them. Set one to `1` only to stop model calls.

4. `MARG_RATE_LIMITER` and `MARG_IP_LIMITER` are mandatory outer guards outside explicit local development. A missing binding, a thrown binding or a malformed binding result returns `RATE_LIMIT_CONTROL_UNAVAILABLE` before the model. The module-local `Map` is used only when `MARG_ENVIRONMENT=development` and `MARG_LOCAL_DEVELOPMENT=on`. The usage ledger remains the authoritative spending boundary and still enforces the table above when a distributed binding is looser. A binding that is stricter than the ledger answers with `RATE_LIMITED` before the quota message. Prefer an IP binding of 120 per minute. If `MARG_RATE_LIMITER` uses one limit for every key, set that limit to 120 as well so a shared network is not squeezed down to one student’s minute allowance. Personal limits stay in the ledger.

5. Leave `MARG_GUEST_CAPABILITIES` unset or `log`. Leave the Gemini API key where it already is, as a Worker secret. Do not put any of these variables in the frontend.

6. Complete the provider-console billing checklist below. Dashboard alerts do not stop a request that has already been sent. The Worker limits are what refuse the call first.

## Environment isolation and intentionally blocked staging values

The Worker has no Supabase fallback. Every runtime must provide both `MARG_SUPABASE_URL` and `MARG_SUPABASE_PUBLISHABLE_KEY`; missing, partial or invalid values return `WORKER_CONFIGURATION_UNAVAILABLE` before authentication or model execution.

`MARG_ENVIRONMENT` must be `production`, `staging` or `development`. Production is restricted to the approved `trymarg.com` origins declared in `wrangler.jsonc`. Staging requires an environment-specific `MARG_ALLOWED_ORIGINS` value containing one or more exact HTTPS origins; no staging hostname is present in the repository. Localhost is accepted only when `MARG_ENVIRONMENT=development` and `MARG_LOCAL_DEVELOPMENT=on`.

The `env.staging` Durable Object binding and migration deliberately target the environment-specific `marg-staging` Worker. Cloudflare therefore gives staging a separate `UsageLedger` object namespace rather than sharing production storage.

The Cloudflare account-specific positive-integer namespace IDs for `MARG_RATE_LIMITER` and `MARG_IP_LIMITER` are not present in this repository. `ratelimits` entries are therefore intentionally absent from `wrangler.jsonc`; inventing IDs could share or overwrite counters belonging to another Worker. Before any staging deploy, an authorized Cloudflare operator must provide two staging-only namespace IDs and add both bindings under `env.staging.ratelimits`. Production also needs two verified production namespace IDs at the top level. Until those IDs, the staging origin and the staging Supabase settings are configured, deployment remains blocked by design.

## Billing alerts: manual operator checklist

There is no secure billing-alert webhook or provider billing API integration in this repository, so no application-side alert is claimed as configured. An operator must complete and screenshot or otherwise record each dashboard setting:

1. In the Google Cloud billing account linked to the Gemini project, create a monthly budget matching the approved monthly envelope. With the initial $10 daily Worker cap, the candidate envelope is $300 for a 30-day month; finance/product approval is still required.
2. Add actual-spend alerts at 50%, 80% and 100%, plus a forecasted-spend alert at 100%.
3. Notify at least two monitored recipients (primary operator and backup/finance owner). Verify both receive a test notification or the provider's confirmation email.
4. In Google AI Studio / the Gemini project, configure the strongest available project spend cap or quota. Record whether it is a hard stop or only an alert.
5. In Cloudflare, enable Worker/Durable Object usage notifications for abnormal request or storage growth. These infrastructure costs are not included in the model micro-dollar ledger.
6. Manually verify that the Gemini project, billing account and alert recipients are the production ones, and record the date, owner and thresholds outside the repository. Never place recipient addresses or billing identifiers in source control.
7. Test `MARG_GEMINI_PAUSED=1` in a non-production environment and confirm all model-bound classes return `SERVICE_PAUSED` with zero provider calls before relying on the switch operationally.

## Day roll

`storage.list()` on a Durable Object returns a `Map` of key to value, not the Workers KV shape `{ keys: [{ name }] }`. The Worker accepts a `Map` first. It still accepts the old `{ keys: [{ name }] }` shape so an external test does not have to change, and an unexpected shape does not throw. List calls use `limit` 128 and `startAfter`, so a long prefix is not loaded in one call. 128 is Cloudflare’s documented maximum for one `get` or `delete` of many keys. It is not a student allowance.

The new day is written with fresh counters. Open reservations remain in `archive:<origin-day>` and keep their original `bal:`/`min:` keys until they settle, release or become stale. That preserves exact attribution on both sides of midnight while allowing the new day to start immediately. Once an archive has no open reservations, its old keys enter the paged cleanup queue. If a delete fails, later operations retry one page of `bal:` and one page of `min:` keys until the prefix is gone. Idempotency rows are kept. A stale archived reservation is charged at its estimate against its originating day.

## Hashed ledger keys

`MARG_LEDGER_HASH_SALT` is optional and has no built-in value. When it is set, storage keys use HMAC-SHA-256 of the subject with that salt. When it is unset, they use plain SHA-256 and the log line includes `ledgerSaltConfigured: false`. An unsalted hash of an IPv4 address, or of `guest-ip:` plus that address, can be reversed by hashing the 2^32 address space. Set a long random salt before a public beta. The salt is not written to a storage key and it is not logged. The existing log field `subjectHash` stays a separate 12-hex SHA-256 prefix for the log line only.

## Emergency stop

`MARG_GEMINI_PAUSED=1` makes every model-bound request return HTTP 503 `SERVICE_PAUSED` before the ledger and before Gemini, including when the ledger binding is absent. `MARG_GUESTS_PAUSED=1` does that for guests only. A signed-in student is still served. Any other value, including unset, leaves the switch off. `daily_article` is not paused. These are not budgets, and there is no monthly budget.

The app handles `SERVICE_PAUSED`, `SPENDING_CONTROL_UNAVAILABLE`, `PRICING_UNAVAILABLE` and `GROUNDING_UNAVAILABLE` as protected-request notices. A pause is explained as a temporary server-side service pause, preserves the user's message in the chat and does not start the normal Gemini retry cooldown.

## Storage API the tests follow

Taken from Cloudflare’s Durable Objects SQL storage API (https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/, read for this change):

- `list(options)` resolves to a `Map`. Options used here are `prefix`, `start` (inclusive), `startAfter` (exclusive, and not together with `start`), `end` (exclusive), `reverse`, and `limit`. Order is lexicographic by UTF-8 bytes. `reverse` does not change what `start` and `end` mean.
- `get(key)` resolves to the value, or `undefined` when the key is missing.
- `delete(key)` resolves to a boolean.
- A value above 2 MiB is refused. That is the documented SQLite value limit. The same page documents 128 KiB for a key-value backed value, and 128 keys for one bulk `get` or `delete`.
- `transaction(closure)` is the legacy method documented at https://developers.cloudflare.com/durable-objects/api/legacy-kv-storage-api/. The closure receives `get`, `put`, `delete`, and `list`. A throw rolls the writes back. Another request does not see the uncommitted overlay.

The in-memory double throws if it is asked for any list shape other than a `Map`. The ledger tests run in that strict mode.

## Not verified on a real Durable Object

No local Workers runtime was installed, and none was installed for this change. These points are still unread on a real object:

- That this account’s SQLite-backed class returns a `Map` from `list()` at runtime. The documentation says so. The code was not executed in workerd.
- Whether `storage.transaction()` still exists and rolls back on a SQLite-backed class. The SQL API says the transactional object is obsolete and `transactionSync` is synchronous. The Worker calls `storage.transaction` when it is present and otherwise runs the operation directly.
- How many storage rows one request reads and writes against the plan’s limits. The double counts 7 reads and 7 writes for an ordinary begin. Cleanup adds list pages of 128 keys only while `cleanupPending` is set.
- How many concurrent requests the single global object can accept. It still serialises every model call. Do not shard in this change.

## Smoke test after a non-production deploy

Do this on a Worker that is not serving students. Send one mentor request and confirm the response is not 503 `SPENDING_CONTROL_UNAVAILABLE`. Then force the ledger day to roll: in the Durable Object, set the stored `day` record’s `day` field to yesterday’s date in `Asia/Kolkata`, or wait until midnight IST. Send a second request. Confirm that one is not 503 `SPENDING_CONTROL_UNAVAILABLE` either. A 200 is a normal answer. A 429 `QUOTA_EXCEEDED` is a normal refusal. Repeat once with `MARG_GEMINI_PAUSED=1` and confirm 503 `SERVICE_PAUSED` and that Gemini was not called, then remove the variable.

## What is not in this change

No secret, dashboard edit, deploy, database migration execution, commit, push or merge was performed. The local `wrangler.jsonc` declares the required Durable Object migration, but production application of that migration and every billing-console setting remain manual and unverified.
