# MARG Frontend Deployment Artifact Boundary

**Date:** 27 November 2026  
**Workspace:** `/Users/garvsinghal/Documents/Codex/2026-08-02/co/marg2-clean-main`  
**Branch / baseline:** `marg-local-integration` / `e872e7296784b883a7608d388281c596d9e579ea`  
**Scope:** Local implementation and verification only. Nothing was deployed or changed in Vercel, Cloudflare or Supabase.

## Outcome

Vercel is now configured to build and publish only the generated `dist/` directory. That directory is created from a deny-by-default, machine-readable allowlist. The repository root is no longer the frontend output directory.

The local artifact contains **73 files / 7,936,572 bytes** and excludes the Cloudflare Worker, Wrangler configuration, tests, test runners, scripts, SQL, Supabase migrations, audits, internal documentation, local configuration and unfinished personal-memory modules.

The production CSP now applies to every path instead of being omitted on the approved production hosts.

## Files changed by this task

| File | Change |
|---|---|
| `.gitignore` | Ignores generated `dist/`. |
| `frontend-artifact.json` | New authoritative frontend allowlist and required-runtime-asset list. |
| `scripts/build-frontend.cjs` | New dependency-free artifact builder and package validator. |
| `frontend-artifact.test.mjs` | New automated packaging/CSP regression suite. |
| `vercel.json` | Adds schema, build command, `dist` output boundary, and production CSP/security headers. |
| `index.html` | Uses local logo assets instead of GitHub-hosted logo files. Existing feature wiring is preserved. |
| `privacy.html` | Uses local logo assets. |
| `cat-percentile-predictor.html` | Uses local logo assets. |
| `marg-app.js` | Uses local `/logo-icon.png`. No application behavior was otherwise changed by this task. |
| `env-fail-closed.test.mjs` | Updates the existing environment regression assertions for the unconditional production CSP and `dist` boundary. |
| `.agentic/manual-audit/MARG_FRONTEND_ARTIFACT_BOUNDARY_REPORT.md` | This report. |

Several of these files already contained unrelated local modifications. Those modifications were preserved; this task changed only the artifact/CSP and logo-origin lines described above.

## Authoritative frontend allowlist

The complete machine-readable allowlist is `frontend-artifact.json`. The builder accepts only the following explicit files and restricted public trees.

### Explicit root/application files

```text
Logo-full.png
logo-icon.png
logo-text.png
index.html
privacy.html
cat-percentile-predictor.html
marg-community-landing.html
mock-analysis.html
daily-rc.html
daily-dilr.html
daily-qa.html
manifest.webmanifest
pilot-ui.css
cat-bank-verification.js
chat-topics.js
dilr-engine.js
landing-bootstrap.js
marg-app.js
marg-env.js
marg-follow-through.js
marg-goals.js
marg-goals-write.js
marg-goals-home.js
marg-goals-share.js
marg-goals-life.js
marg-intelligence.js
marg-session.js
marg-training.js
marg-vision.js
qa-engine.js
question-library.js
slash-tools.js
study-context.js
sw.js
time-mock-blueprints.js
data/cat-pyq/manifest.json
```

### Restricted public trees

| Tree | Permitted file types | Purpose |
|---|---|---|
| `blog/` | `.html`, `.css`, `.xml`, `.png`, `.webp` | Public blog pages, sitemap and imagery. |
| `daily-dilr/` | `.html` | Public daily DILR route. |
| `daily-qa/` | `.html` | Public daily QA redirect route. |
| `daily-rc/` | `.html` | Public daily RC redirect route. |
| `join/` | `.html` | Public join redirect route. |
| `data/cat-pyq/papers/` | `.json` | Question-bank paper assets named by the public bank manifest. |

The builder rejects symlinks, unsafe paths, an unexpected extension inside a public tree, missing required runtime assets, any output difference from the expanded allowlist, and known server-credential material.

## Explicit exclusions

The build and its tests block:

- `cloudflare-worker.js` and every Wrangler file;
- Worker cost/ledger implementation and documentation;
- `*.test.js`, `*.test.mjs`, `*.test.cjs`, test directories and test runners;
- `scripts/` from the published output, including the builder itself;
- `supabase/`, migrations, production drafts and every `.sql` file;
- `.agentic/`, audit reports, `docs/`, `.cursor/` and Markdown documentation;
- `staging-config.local.js` and other local configuration;
- `marg-memory.js` and `marg-memory-client.js`, which remain intentionally disconnected;
- the CAT-bank internal README, answer-key manifest and verification-status data;
- unused/non-runtime repository material.

Files are not deleted from the repository. They are simply outside `dist/` and therefore outside Vercel's configured output directory.

## Vercel boundary

`vercel.json` now declares:

```json
{
  "buildCommand": "node scripts/build-frontend.cjs",
  "outputDirectory": "dist"
}
```

Vercel documents that only the contents of the configured output directory are served as static output. The configuration uses the supported `buildCommand` and `outputDirectory` properties; see [Vercel project configuration](https://vercel.com/docs/project-configuration/vercel-json) and [Vercel build output configuration](https://vercel.com/docs/builds/configure-a-build).

The Vercel CLI was not installed in this workspace, so no `vercel build` or account-side preview was run. The same build command was executed directly with the bundled Node runtime.

## Production CSP

The first Vercel route matches `/(.*)`, sets the headers and continues to the existing filesystem/route rules. It has no `has` or `missing` host exception, so it covers `trymarg.com`, `www.trymarg.com`, `marg-five.vercel.app` and any deployment served from this configuration.

### Directives

- `default-src 'self'`
- `base-uri 'self'`
- `object-src 'none'`
- `frame-ancestors 'none'`
- `form-action 'self'` plus the production Supabase origin
- `script-src 'self' 'unsafe-inline'` plus Google Tag Manager and the existing Facebook Pixel script
- `style-src 'self' 'unsafe-inline'` plus Google Fonts CSS
- `font-src 'self'` plus Google Fonts files
- `img-src 'self' data: blob:` plus production Supabase, Google profile images, Facebook Pixel and Google Analytics images
- `connect-src 'self'` plus production Supabase HTTP/WebSocket, the MARG Worker, RSS2JSON, Google Analytics/Tag Manager and Facebook Pixel
- `worker-src 'self'`
- `manifest-src 'self'`
- `media-src 'self' blob: data:`
- `upgrade-insecure-requests`

### Required external origins

| Origin | Requirement |
|---|---|
| `https://kduqtrumhveteyjkyltf.supabase.co` | Auth, REST, Storage and Edge Functions. |
| `wss://kduqtrumhveteyjkyltf.supabase.co` | Supabase WebSocket/realtime compatibility. |
| `https://marg.singhalgarv215.workers.dev` | Model gateway and daily-content Worker calls. |
| `https://fonts.googleapis.com` | Existing font stylesheets. |
| `https://fonts.gstatic.com` | Existing font files. |
| `https://www.googletagmanager.com` | Existing Google Analytics loader. |
| Google Analytics collection origins | Existing analytics collection. |
| `https://connect.facebook.net` / `https://www.facebook.com` | Existing community-page Facebook Pixel. |
| `https://api.rss2json.com` | Existing daily-article feed fallback. |
| `https://lh3.googleusercontent.com` | Existing Google-auth profile images. |

The previous staging Supabase origin and `raw.githubusercontent.com` are not allowed. Logo files now load from the same Vercel artifact.

`'unsafe-inline'` remains necessary because the current frontend uses substantial inline styles, inline scripts and inline event handlers. Removing it requires a separate nonce/hash and event-handler refactor; it was not weakened beyond what the current application requires.

The route also adds `Referrer-Policy: strict-origin-when-cross-origin` and `X-Content-Type-Options: nosniff`.

## Automated enforcement

The artifact test fails when:

- the build does not complete;
- Vercel does not point at `dist`;
- Worker/Wrangler/test/script/SQL/migration/audit/doc/local-memory/local-config files enter the output;
- a required runtime or feature asset is missing;
- a declarative HTML/CSS/manifest asset reference is unresolved;
- a CAT bank asset named by the public manifest is missing;
- the CSP is absent, conditional on host, missing required production origins or contains wildcard default/script/connect access;
- the staging Supabase origin enters the production CSP;
- approved production-host classification changes unexpectedly;
- known server credential material enters the artifact.

The build script repeats the path, output equality, required-asset and credential checks, so a Vercel build fails even if the standalone test is skipped.

## Verification results

| Verification | Result |
|---|---:|
| Frontend artifact build | 73 files, 7,936,572 bytes; passed |
| Frontend artifact/CSP checks | 9 passed, 0 failed |
| Environment fail-closed suite | 153 passed, 0 failed |
| Staging/network guard suite | 35 passed, 0 failed |
| Local application integration | 8 passed, 0 failed |
| General intelligence | 40 passed, 0 failed |
| Follow-through lifecycle | 23 passed, 0 failed |
| Full application harness | 62 suites, 1,455 assertions; all selected suites passed |

All tests were local and mock-based. No provider, production database, Worker or notification call was made.

## Preserved frontend features

The artifact includes and validates:

- main application and landing bootstrap;
- general intelligence integration;
- follow-through lifecycle integration;
- Goals/Journey browser modules;
- vision/image-question support;
- practice, question library and CAT engines;
- daily RC, DILR and QA routes;
- CAT paper bank manifest and every referenced paper;
- service worker, manifest and notification icon;
- community landing page, percentile predictor, privacy page and blog;
- all existing static Vercel route destinations.

Personal memory remains absent from the browser artifact, matching the production-readiness boundary.

## Remaining deployment blockers

This task closes only the frontend artifact-boundary/CSP remediation locally. Deployment remains blocked by the wider production audit:

1. Production Supabase still lacks the reviewed Goals/Journey schema, columns and RPCs required by the current frontend.
2. Production Cloudflare still lacks the local Worker's required Supabase environment pair and `MARG_USAGE_LEDGER` binding/migration.
3. The deployed Worker still has the older CORS/header behavior; it rejects `marg-five.vercel.app` and permits localhost.
4. Production backup/PITR and rollback readiness remain unverified.
5. Existing users and enabled push subscriptions mean notification testing must use controlled identities/devices.
6. The CSP has not been observed on a real Vercel response because deployment was explicitly prohibited.
7. Inline script/style removal is a future hardening task, not a blocker created by this change.

No deployment should begin until the remaining Critical blockers in `MARG_PRODUCTION_READINESS_AUDIT.md` are resolved in the coordinated database → paused Worker → frontend order.
> Historical artifact report — superseded for current local-working-tree status by `MARG_STATUS_2026-12-04.md`. Memory assets and their local integration have changed since this report.
