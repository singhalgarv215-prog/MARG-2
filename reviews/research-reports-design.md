# MARG Research Reports — Grounding Audit and Design

Status vocabulary in this document:

- **VERIFIED** means verified from the current local source at `codex/research-reports` / `e79fa70`.
- **READ-ONLY** means inferred from code or test fixtures without a live Gemini request or real-browser rendering.

No live model, Worker, SQL, database, deployment, or external search was used for this audit.

## 1. Existing evidence flow

### Grounding activation and request paths

| Path | Current behaviour | Evidence survival | Status |
| --- | --- | --- | --- |
| Normal authenticated chat | `isResearchWorthyQuestion` decides whether to set `margWebGrounding`; `enableWebGrounding` adds the request flag; the returned Gemini JSON is passed to `appendGroundingSources`. | The first response retains queries, up to eight HTTPS sources, and sentence-to-source supports until `appendGroundingSources` runs. The saved marker retains only queries and links. | **VERIFIED** — `marg-app.js:9104-9114`, `9125-9128`, `33337-33358`, `33373-33389`; `marg-sources.js:19-50`, `88-103`. |
| Conversational/first-use chat | Uses the same grounding decision and calls `appendGroundingSources` after response guards. | Same first-response survival and same support loss in the saved marker. | **VERIFIED** — `marg-app.js:29472-29512`. |
| Ask MARG | Builds its own request and calls `appendGroundingSources` on the full payload. | Same first-response survival. | **VERIFIED** — `marg-app.js:23179-23202`. |
| Non-stream response | The Worker response is one JSON payload; `MargSources.parse` reads `candidates[0].groundingMetadata`. | Sentence ties are available in `groundingSupports` before the saved marker is produced. | **VERIFIED** — `marg-sources.js:19-50`; `marg-app.js:9150-9159`. |
| Opt-in stream response | The SSE reader reports status events, then returns the JSON from the final event to the existing app path. It does not manufacture sites. | The final JSON can carry the same grounding payload used by the non-stream path. | **VERIFIED** from local source and fake-stream tests — `marg-live-feed.js:46-70`, `76-88`. **READ-ONLY** for live Gemini timing/content. |
| Continuation rounds | `resolveStudyReply` fetches later payloads and stitches only their text into the first answer. | Grounding metadata from continuation payloads is discarded. Only the original payload reaches `appendGroundingSources`, so later supported sentences cannot be tied. | **VERIFIED defect** — `marg-app.js:32901-32915`, `32931-32952`, then callers at `23190-23198`, `29483-29501`, `33358-33377`. |
| Regenerate | Regeneration deliberately disables web grounding and copies an existing `[MARG_SOURCES:...]` marker into the new reply. | Queries and source links survive; exact sentence supports do not because the marker does not store them. A new claim cannot be safely promoted to source-backed. | **VERIFIED defect** — `marg-app.js:22465-22485`; `marg-sources.js:88-103`. |
| Saved/reloaded chat | The marker is saved inside the assistant reply and decoded for the sources box. | Queries and HTTPS links survive. Exact supports currently do not. | **VERIFIED** — `marg-app.js:9162-9174`; `marg-sources.js:88-103`. |

### Existing citation guarantees

- `MargSources.parse` accepts only returned HTTPS chunks, de-duplicates links, caps sources at eight and maps support chunk indices to displayed source numbers. **VERIFIED** — `marg-sources.js:19-50`.
- `annotate` adds citations only where a returned support segment occurs in the model response and skips fenced code. **VERIFIED** — `marg-sources.js:52-85`.
- Rendered citations and the existing research box use only the decoded returned-source list and `noopener noreferrer`. **VERIFIED** — `marg-sources.js:116-142`.
- The app presently has no structured report claim layer, no claim downgrade record, and no report export. **VERIFIED**.

## 2. Integration design

### Single evidence system

Research reports will reuse `MargSources.parse`, its eight-source HTTPS allowlist, its saved marker, and the existing sources box. There will be no second search or citation system and no extra Worker request.

The app-side order will be:

1. Parse returned grounding metadata.
2. Protect the structured report block from inline citation rewriting.
3. Normalise and enforce the report claim labels using exact returned support ties.
4. Replace the model report block with a validated `MARG_FILE` report artifact for Canvas.
5. Annotate any ordinary visible prose outside the report block.
6. Append the existing `MARG_SOURCES` marker.

This point is important: Canvas never trusts a model-written `SOURCE-BACKED` label. The report block is accepted only after application enforcement.

### Evidence lifecycle repairs

- **Continuation:** merge grounding metadata from every continuation payload into the original response before the report is finalised. Chunk indices must be offset while merging so support-to-source relationships remain valid. No additional search is run.
- **Regeneration/saved replies:** extend the existing marker, compatibly, with bounded support records (exact support text plus source numbers). Older markers without supports remain readable. Regeneration still does not search; it can reuse only the evidence already returned. New unsupported wording is downgraded.
- **Stream and non-stream:** both terminate in the same final JSON and therefore use the same finaliser.
- **Zero sources:** a report may still be useful as a reasoned brief, but no claim can be `SOURCE-BACKED`, the verification card says zero returned sources, and the report must not present itself as researched.

## 3. Structured report shape

The model emits structured JSON, never HTML, inside a bounded `MARG_REPORT` block:

```json
{
  "title": "Short report title",
  "question": "The question as understood",
  "bottomLine": [
    {"text": "One bounded conclusion.", "label": "INFERENCE", "sourceNumbers": []}
  ],
  "findings": [
    {"text": "One atomic claim.", "label": "SOURCE-BACKED", "sourceNumbers": [1]}
  ],
  "comparison": {
    "columns": ["Option", "Evidence"],
    "rows": [[
      {"text": "Option A", "label": "FROM YOU", "sourceNumbers": []},
      {"text": "Returned-source claim", "label": "SOURCE-BACKED", "sourceNumbers": [1]}
    ]]
  },
  "conflicts": [],
  "unknown": [],
  "assumptions": [],
  "nextStep": "One concrete, non-urgent next step"
}
```

The application adds, and the model cannot override:

- the final labels and valid source numbers;
- returned source list (number, title, site and HTTPS link);
- searches run;
- `searchedOn` from the app clock;
- exact verification totals and downgrade count;
- the disclosure that links are listed, not live-checked, and source-backed means according to returned search data, not established truth.

All text, list and table limits remain within existing Canvas limits. Source titles and report text are treated as data, escaped for HTML/XML, and never executed.

## 4. Label and downgrade contract

The visible label set is exactly:

- `SOURCE-BACKED`
- `FROM YOU`
- `INFERENCE`
- `CONFLICTING`
- `UNKNOWN`

Exact enforcement rule:

1. A claim is `SOURCE-BACKED` only when its normalised full text exactly matches a returned grounding-support segment and the mapped source numbers are still present in the application's returned-source allowlist.
2. A model-written `SOURCE-BACKED` claim without that tie becomes `INFERENCE`, with `downgraded: true`; the report shows the downgrade and counts it.
3. `CONFLICTING` is allowed only when the claim is tied to at least two distinct returned sources. Both source numbers are shown. Otherwise it becomes `INFERENCE` and is marked downgraded.
4. Other model labels are restricted to the allowlist. Unknown or instruction-like label values become `INFERENCE`.
5. Source numbers written by the model are never authoritative. The app replaces them with numbers derived from returned supports.
6. A URL is linkable only when it is an HTTPS URL in the returned source list. Any other model-written URL is removed and visibly flagged as not returned by search.

`FROM YOU` remains a model classification of user-provided context, not independent proof. It is displayed as a clue/source-of-input and never promoted to source-backed.

## 5. Canvas and export design

`report` becomes a Canvas registry type, reusing the existing store, versions, panel, verification cards, download flow and byte-integrity checks.

- **Panel:** a report-specific preview inside the same Canvas panel; text badges always spell the label; source numbers are text; comparison tables are horizontally scrollable within the panel; mobile styles remain full-screen at 390 px.
- **PDF/DOCX:** convert the same normalised report into document blocks. Every claim carries a plain-text prefix such as `[Source-backed 1,3]`, `[Inference]`, `[Conflicting 1,2]`, or `[Unknown]`.
- **MD/TXT:** deterministic plain-text report with the same labels and source list.
- **JSON:** the app-normalised structured report, including final labels, downgrade flags, searches, searched date, source allowlist and verification summary.
- **Export selection:** report artifacts expose PDF, DOCX, MD, TXT and JSON through the existing Canvas panel; generation remains local and bounded.

Verification cards include only checks that actually ran:

- `N of M claims tied to a returned source`;
- `claims downgraded: K`;
- `links listed, not live-checked`;
- `searched on YYYY-MM-DD`;
- `searches run: N`;
- a zero-source disclosure when applicable.

The phrase “verified claim” is forbidden in the report UI and exports.

## 6. Prompt scope and follow-through

The report prompt contract is appended only when `isResearchWorthyQuestion` is true or the user explicitly requests a report, brief, evidence table or comparison. Ordinary chat and ordinary file requests keep their current behavior. It tells the model to produce atomic claim text, never invent a source/date/number/quote/author, treat user facts as `FROM YOU`, surface uncertainty and disagreement, and end with exactly one useful next step without urgency.

Prompt-injection text found in a returned page cannot change application labels, links, date, counts or instructions: it can only remain escaped claim/source text subject to the same allowlists.

## 7. Verification plan

Automated tests will use fake Gemini-shaped grounding payloads; no live search result is implied. They will cover exact support ties, downgrade visibility, conflicts, zero sources, unreturned and non-HTTPS URLs, source caps, Unicode, export text/XML/PDF extraction, regenerate/continuation evidence retention, exact counts, 390 px CSS/VM behavior, and malformed/injection-like content. Mutation tests will remove each major guard and must be killed.

External Canvas validation will generate local sample PDF/DOCX bytes, inspect their own contents and render the sample PDF page when the already-available tool exists. Real Microsoft Word/LibreOffice fidelity, live Gemini grounding behavior, production persistence, and a real-browser 390 px visual check remain **READ-ONLY** unless separately executed.
