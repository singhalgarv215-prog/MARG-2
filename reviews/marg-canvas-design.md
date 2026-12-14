# MARG Canvas design audit

Date: 2026-12-14  
Branch base: `codex/yes-no-buttons` at `25e44159480411e829e895516c1eb4ae989e8e3c`  
Scope: audit and design only. No product code changed in this commit.

Every material claim below is labelled **VERIFIED** when it was established from the current checkout or a cited primary/advisory source. **READ-ONLY** means the design has not yet been exercised in a real browser, Office application, Supabase project, or deployed environment.

## 1. Current reply, render, and save path

- **VERIFIED — scripts and entry point.** `index.html:22-47` loads the existing UMD-style browser modules, then `landing-bootstrap.js`; there is no package manager or bundler in the runtime path. `frontend-artifact.json:4-59` is the explicit frontend file allowlist and `frontend-artifact.json:78-137` is the required-runtime list. `scripts/build-frontend.cjs:12-28` explicitly rejects tests, SQL, migrations, scripts, audit documents, and Worker source from the public artifact.
- **VERIFIED — control-tag rendering.** `marg-app.js:1417-1451` extracts `[[MARG_VISUAL]]`, `[[MARG_RESULT]]`, `[[MARG_CARDS]]`, `[[MARG_ASK]]`, `[[MARG_MORE]]`, and `[[MARG_NEXT]]`, renders trusted structures, and strips malformed/unclosed presentation blocks. `marg-app.js:22669-22689` sanitises final chat HTML before insertion.
- **VERIFIED — visible messages.** `marg-app.js:23027` creates message DOM; `marg-app.js:22542-22587` adds accessible per-message actions. `marg-app.js:2044-2047` routes ordinary assistant text through the structured renderer and source renderer.
- **VERIFIED — persistence.** `marg-app.js:21852` is the current owner-authenticated chat-message write. The main send path adds the user message, updates conversation history, and persists it at `marg-app.js:33155-33169`; assistant replies are likewise rendered, appended to history, and saved in the same send flow around `marg-app.js:33370-33400`.
- **VERIFIED — current download surface.** `marg-app.js:2136` creates the only generic Blob download currently present: the user's JSON memory export. There is no artifact/file creator.
- **VERIFIED — existing library.** `marg-library.js:1-7` defines the existing owner-scoped Files/Photos module. Files are listed from `knowledge_files` at `marg-library.js:33-40` and deleted storage-first, row-last at `marg-library.js:42-55`. `marg-app.js:2418-2545` renders that library with `textContent`-based elements; `index.html:454-473` and `index.html:1584-1589` provide its modal UI.
- **VERIFIED — current storage contract.** `supabase/migrations/20261130000300_user_knowledge.sql:1-37` creates the private `user-knowledge` bucket, owner-scoped `knowledge_files`/`knowledge_chunks`, RLS, and owner-folder Storage policies. Its current MIME allowlist omits DOCX and XLSX, and its schema represents uploaded knowledge, not versioned generated artifacts.
- **READ-ONLY — deployed parity.** This audit does not establish that the unexecuted repository migration or current frontend source matches production.

## 2. Format implementation decision

### Decision: no new third-party runtime library in v1

The v1 implementation uses browser primitives (`Blob`, `TextEncoder`, `Uint8Array`) plus a bounded first-party ZIP-store/OOXML/PDF encoder in one audited UMD module. It does not parse arbitrary uploaded DOCX/XLSX/PDF files; it only reopens the constrained bytes it generated itself. Reopen verification parses `word/document.xml`, workbook and worksheet XML, and visible PDF page content streams directly.

**Post-audit decision — no hidden source copy in downloads.** Generated DOCX/XLSX packages no longer contain `marg/content.json`, and PDFs no longer contain a `%MARG_CONTENT` payload. Those copies duplicated private content, were invisible to the student, and allowed the old verifier to “prove” a file using a second copy rather than the document a reader actually opens. Version restoration continues to use the separately owner-scoped structured content already stored in artifact-version metadata; downloaded files contain only their real document representation.

| Format | v1 encoder / parser | Incremental third-party size | Licence | Character support | Security/advisory decision |
|---|---|---:|---|---|---|
| TXT | UTF-8 text | 0 | repository code | Full Unicode | **VERIFIED:** no third-party dependency or network call. |
| MD | UTF-8 text | 0 | repository code | Full Unicode | **VERIFIED:** preview remains text; Markdown is not converted to trusted HTML. |
| JSON | UTF-8 `JSON.stringify` / `JSON.parse` | 0 | platform | Full Unicode | **VERIFIED:** structured data only; own-byte parse is deterministic. |
| CSV | RFC-4180-style UTF-8 writer/parser | 0 | repository code | Full Unicode | **VERIFIED:** formula-leading cells are neutralised before serialisation. |
| DOCX | constrained OOXML package using the bounded ZIP-store encoder | 0 third-party; implementation size measured after build | repository code | Unicode XML, including Devanagari; glyph display depends on the reader's installed fonts | **VERIFIED:** no third-party package is loaded. **READ-ONLY:** actual Word/LibreOffice rendering until opened manually. |
| XLSX | constrained OOXML package with inline strings and a small supported formula subset | 0 third-party; implementation size measured after build | repository code | Unicode inline strings | **VERIFIED:** avoids arbitrary-workbook parsing and the npm `xlsx` supply/advisory problem. **READ-ONLY:** Excel/LibreOffice rendering until opened manually. |
| PDF | bounded PDF 1.4 writer using standard Helvetica and measured text layout | 0 third-party; implementation size measured after build | repository code | WinAnsi/Latin text only in v1 | **VERIFIED:** no dependency or external font. **READ-ONLY:** rendering until opened in a PDF viewer. |

The npm `xlsx` package was deliberately rejected. GitHub's reviewed advisory [GHSA-4r6h-8v6p-xvw6](https://github.com/advisories/GHSA-4r6h-8v6p-xvw6) marks npm versions through 0.19.2 vulnerable to prototype pollution and notes that a patched npm version is unavailable; the separate ReDoS fix is outside the npm release line. This branch does not import SheetJS or parse arbitrary spreadsheets.

The current `docx` browser package is MIT-licensed according to its [npm package record](https://www.npmjs.com/package/docx), and `pdf-lib` 1.17.1 is MIT-licensed according to its [npm package record](https://www.npmjs.com/package/pdf-lib). Neither is selected: adding their browser bundles plus ZIP/font dependencies would enlarge the no-bundler allowlist and still would not, by itself, provide honest offline Devanagari shaping and clipping verification. Because they are not shipped, no security claim about those packages is used as a release claim.

### Devanagari and Hinglish limits

- **VERIFIED:** TXT, MD, JSON, CSV, DOCX, and XLSX preserve UTF-8/Unicode Devanagari text in the generated bytes.
- **VERIFIED:** DOCX/XLSX delegate glyph shaping to the user's Office-compatible reader. MARG can prove that the XML contains the text; it cannot prove that an unavailable external reader has the required font.
- **VERIFIED:** Roman-script Hinglish works in every format.
- **VERIFIED:** v1 PDF standard fonts cannot encode or shape Devanagari. A PDF request containing unsupported characters must fail with one clear message and offer DOCX instead. It must never replace characters with boxes or claim success.
- **READ-ONLY:** a future vendored, pinned OpenType font plus shaping engine could add Devanagari PDF support; that is outside this branch.

## 3. Control-tag contract

The model-visible block is:

```text
[[MARG_FILE]]{"format":"docx","title":"Launch plan","filename":"launch-plan.docx","content":{"kind":"document","blocks":[{"type":"heading","level":1,"text":"Launch plan"},{"type":"paragraph","text":"..."}],"assumptions":["..."]}}[[/MARG_FILE]]
```

- **VERIFIED design rule:** accepted formats are `pdf`, `docx`, `xlsx`, `csv`, `txt`, `md`, and `json`; the extension is derived from the accepted format, never trusted from `filename`.
- **VERIFIED design rule:** document blocks are `heading`, `paragraph`, `bullet`, and `table`; sheet content is `{kind:"sheet", sheets:[{name, rows}]}`; arbitrary HTML is rejected.
- **VERIFIED design rule:** one reply may contain two complete file blocks. Each is parsed independently; raw tags never enter visible chat.
- **VERIFIED design rule:** malformed JSON is removed from display and produces an honest one-line generation failure. An opened but unclosed block is treated as a cut-off reply and retains the existing Continue action; no bytes are generated.
- **VERIFIED design rule:** the system contract is included only for an explicit create-file/export/download/save-as request. The model must not emit a file block merely because a normal answer could be placed in a document.
- **VERIFIED design rule:** files are generated from the structured object; no raw model HTML, formula, filename, URL, or script is executed.

## 4. Artifact data model

### Logical object

```text
artifact
  id                 stable UUID
  type               registry key: document | sheet | text | data
  title              user-visible title
  ownerId            authenticated user UUID; absent for guest session only
  sourceConversationId
  sourceMessageId
  status             active (physical deletion; no public/deleted pseudo-state)
  currentVersionId
  versions[]         newest 20 retained

version
  id, artifactId, ownerId, versionNumber
  format, filename, mimeType
  structuredContent  exact validated source object
  verification       checks that actually ran, each pass/fail/evidence
  storagePath, byteSize, sha256
  createdAt, restoredFromVersionId
```

- **VERIFIED design rule:** restoring an old version creates a new version copied from that structured source. It never rewrites history or silently moves a pointer.
- **VERIFIED design rule:** rename changes metadata through a new version; direct editor Save creates a new version. A failed save leaves the previous current version unchanged.
- **VERIFIED design rule:** only the newest 20 versions remain. The client and future persistence contract both enforce the limit; inability to remove the oldest stored object is reported rather than hidden.
- **VERIFIED design rule:** guest artifacts live only in the current browser session and may be downloaded. No guest database/storage write is attempted.

### Type registry

```js
registerType({
  type: 'document',
  formats: ['docx', 'pdf', 'txt', 'md'],
  validate(content),
  preview(content, textOnlyDom),
  editable: true,
  generate(format, content),
  reopen(format, bytes),
  verify(format, bytes, content)
});
```

The panel consumes registry capabilities rather than format-specific conditionals. A later `website` or `slides` type can register its preview/generator/verifier without replacing the panel or persistence model.

## 5. Panel and card layout

### Desktop

```text
chat (remaining width)       canvas (min 380px, max 560px)
┌────────────────────────┐  ┌────────────────────────────┐
│ assistant reply        │  │ Back  Title        Close  │
│ ┌ file card ─────────┐ │  │ Preview Edit Versions     │
│ │ Launch plan · DOCX │ │  │                            │
│ │ 3 checks ran       │ │  │ text-only structured view │
│ │ Open  Download     │ │  │                            │
│ └────────────────────┘ │  │ Download Copy Rename      │
└────────────────────────┘  │ Delete                     │
                            └────────────────────────────┘
```

The panel is a right-hand sibling/overlay over the current chat shell, not a second application. It traps focus while modal semantics are active, `Escape` closes, and focus returns to the opening card. Every control has an accessible name and at least a 44×44 CSS-pixel target.

### 390px phone

The panel becomes a fixed full-height sheet (`inset:0`, safe-area padding, no horizontal overflow). The first control is **Back**; tab controls wrap or horizontally scroll with visible labels. The preview uses `overflow:auto`, `white-space:pre-wrap`, and `overflow-wrap:anywhere`. Edit is available for document/text/markdown types. Sheets state “Edit this sheet by asking MARG for a revision” and remain read-only in v1.

- **READ-ONLY:** exact 390px clipping, focus order, and physical tap target behaviour until a real browser render is run.

## 6. Storage plan

- **VERIFIED design:** do not overload uploaded `knowledge_files` with version state. Add an unexecuted, additive SQL migration defining private `marg-created-files` Storage, `marg_artifacts`, and `marg_artifact_versions`, composite owner constraints, RLS, owner-folder policies, count/size constraints, and indexes.
- **VERIFIED design:** extend `MargLibrary.listFiles()` to merge uploaded knowledge rows and created artifacts into one Files list. Created rows carry `source:"created"` and render under **Created by MARG**; existing uploads remain under **Shared with MARG**.
- **VERIFIED design:** storage paths begin with the authenticated user UUID and artifact UUID. Browser code never receives a service-role key. There are no public URLs in v1.
- **VERIFIED design:** upload bytes first, insert version metadata second, then update the artifact pointer. If metadata fails, delete the new object. If cleanup fails, report the partial save; never present the version as safely stored.
- **READ-ONLY:** SQL compatibility and RLS behaviour until the founder reviews/applies the migration in an authorised environment. This branch will not run SQL.

## 7. Verification contract

Only checks that execute appear in the card:

1. Reopen generated bytes with the corresponding constrained parser and compare canonical visible content. DOCX reads `word/document.xml`; XLSX reads `xl/workbook.xml` and every worksheet; PDF reads each page content stream. An embedded metadata copy is never accepted as evidence.
2. Confirm title and required document blocks/sheets are present.
3. For sheets, allow only `SUM`, `AVERAGE`, `MIN`, `MAX`, and `COUNT` over A1 references/ranges plus bounded arithmetic over references/numbers. Recompute every allowed formula. Unsafe/unsupported formulas become static values and are disclosed; mismatched cached values are replaced by computed values and disclosed.
4. For PDF, use the writer's measured line layout and parsed page objects to report page count and out-of-bounds lines. For DOCX, verify package/XML structure and required content, but do **not** claim visual no-clipping without a layout engine.
5. Extract and list links from the structured source. Label them “listed”; never “live checked.”
6. Display model-stated assumptions from the validated `assumptions` field.

The card says **Created by MARG**, not “verified,” and shows individual `Pass`/`Fail` rows. CSV bytes never receive a Created-by-MARG row or comment.

## 8. Limits and safety

Planned v1 hard limits, all rejected before generation with a one-line message (no truncation):

- 2 file blocks per assistant reply.
- 100 document blocks; 250,000 source characters; 200 table rows.
- 5 sheets; 2,000 rows per sheet; 50 columns per row; 20,000 cells total.
- 10 MiB generated byte size, matching the current private-file ceiling.
- 180-character title; 120-character sanitised base filename; forced registered extension.
- 20 versions per artifact; 200 created artifacts returned by the library list.

Safety invariants:

- CSV/XLSX strings beginning with `=`, `@`, tab, or a line break are prefixed with a literal apostrophe. Strings beginning with `+` or `-` are prefixed unless the whole string is a plain number; actual numeric values always remain numeric. Model formula objects are accepted only through the bounded allowlist parser.
- Filename path separators, control characters, reserved path names, and trailing dots/spaces are removed; format determines extension.
- Preview uses DOM `textContent` only. Structured Markdown is displayed as source text, not executed HTML.
- No file content enters analytics or diagnostics. Diagnostics contain IDs, format, byte count, and bounded error codes only.
- Error copy follows: what happened → “your message is still here” → one next action.
- File generation performs no third-party network call.

## 9. Principal risks

| Risk | Status and mitigation |
|---|---|
| Office/PDF layout differs by reader | **READ-ONLY.** Reopen bytes locally; make no external-render claim. Manual Office/PDF smoke test remains required. |
| Devanagari PDF | **VERIFIED limitation.** Reject and offer DOCX; do not emit corrupt glyphs. |
| Browser memory pressure | **READ-ONLY.** Enforce source/row/byte caps before serialisation and revoke Blob URLs immediately. |
| Storage + PostgREST is not one transaction | **VERIFIED architectural risk.** Compensating object deletion and explicit partial-save error; no fake success. |
| Concurrent edits/version cap | **READ-ONLY.** Version uniqueness and owner constraints in SQL; client retries conflicts and never overwrites. |
| Model emits unsupported structure | **VERIFIED design.** Strict validator, no raw-tag display, normal chat text remains saved. |
| XSS/formula injection | **VERIFIED design.** Text-only DOM and pre-serialisation neutralisation, backed by mutation tests. |
| No real browser in Node harness | **VERIFIED from `scripts/run-all-local-tests.cjs:109-110`.** VM tests are simulations and will be labelled as such. |
