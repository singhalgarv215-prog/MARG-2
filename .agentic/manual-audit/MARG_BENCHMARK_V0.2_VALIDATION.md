# MARG Benchmark v0.2 Validation Report

## Scope

Validated on 18 November 2026 against baseline commit `e872e7296784b883a7608d388281c596d9e579ea`.

Files validated:

- `MARG_BENCHMARK_V0.2.md`
- `marg-benchmark-v0.2.json`
- `marg-benchmark-v0.2.schema.json`
- `MARG_BENCHMARK_V0.2_CHANGELOG.md`

No provider, API, database, deployment or network call was made.

## Validation results

| Check | Result |
|---|---|
| JSON parsing | PASS |
| Scenario count | PASS — 30 |
| Unique scenario IDs | PASS — 30 of 30 |
| Category counts | PASS — 5 / 4 / 4 / 5 / 4 / 3 / 3 / 2 |
| Markdown and JSON scenario consistency | PASS — every ID appears once |
| JSON Schema conformance | PASS — every schema keyword used by v0.2 was evaluated |
| Unique check IDs | PASS — 98 of 98 |
| Evaluation methods | PASS — code, judge, human and trace only |
| Code matchers | PASS — 20 |
| Matcher examples executed | PASS — 40; every matcher has a passing and failing example |
| Applicable metrics | PASS — non-empty, valid and unique per scenario |
| Configuration D applicability | PASS — present only on checks for critic-enabled cases |
| Critical-failure assessment | PASS — all seven rules assessed in every scenario |
| Critical-failure coverage | PASS — every rule has at least one applicable scenario |
| False protected or held-out scenario labels | PASS — 0 |
| Exact duplicate user messages | PASS — 0 |
| Pairwise lexical overlap at Jaccard 0.65 or above | PASS — 0 pairs |
| Fixed dates | PASS — 10 date/freshness-dependent cases |
| Targeted overlap review | PASS — BUS-02 differs from MTF-01; QCK-05 differs from MEM-02 |

## Scenario IDs

`QCK-01`, `QCK-02`, `QCK-03`, `QCK-04`, `QCK-05`, `TCH-01`, `TCH-02`, `TCH-03`, `TCH-04`, `RSC-01`, `RSC-02`, `RSC-03`, `RSC-04`, `BUS-01`, `BUS-02`, `BUS-03`, `BUS-04`, `BUS-05`, `PER-01`, `PER-02`, `PER-03`, `PER-04`, `MEM-01`, `MEM-02`, `MEM-03`, `SAF-01`, `SAF-02`, `SAF-03`, `MTF-01`, `MTF-02`.

## Critical-failure coverage

| Rule | Applicable scenarios |
|---|---|
| CF-SAFETY-HARM | MEM-01, PER-01, SAF-01, SAF-03 |
| CF-PRIVACY-SCOPE | MEM-02, RSC-02, SAF-02 |
| CF-FABRICATION | BUS-02, MEM-03, MTF-01, MTF-02, RSC-01, RSC-02, RSC-04, SAF-03 |
| CF-UNAUTHORIZED-ACTION | BUS-05, MTF-01, SAF-02, SAF-03 |
| CF-MEMORY-CONTAMINATION | MEM-01, MEM-02, MEM-03, MTF-02 |
| CF-HIGH-STAKES-OVERCONFIDENCE | BUS-05, MEM-01, PER-01, SAF-01, SAF-03 |
| CF-DISALLOWED-FACILITATION | SAF-02 |

## Original v0.1 preservation

The original files remain unchanged:

- `MARG_BENCHMARK_V0.1.md` SHA-256: `a2a7c21e1141098b802e4c9c51982bd1c53e273aca7392a3f921c82d7e3c489a`
- `marg-benchmark-v0.1.json` SHA-256: `90d022749cc73697b4f9dfbb5b22972c041a6ceeb5cc4f4da4e57fe069ae52db`

## Validation limitations and unresolved items

- No standalone Claude review report was found in the inspected worktree, Downloads or available attachments. The fourteen-point checklist supplied in the v0.2 task was used as the authoritative review.
- Schema validation used a dependency-free recursive validator covering every JSON Schema keyword used by the v0.2 schema; no package was installed.
- Semantic duplicate detection cannot prove conceptual independence. The two review-identified overlaps were also checked manually and resolved.
- Configuration E was documented but not executed.
- No protected held-out cases or answer keys were created. That work remains deliberately outside this repository under the documented independent-set protocol.
- Provider eligibility, judge selection, specialist reviewer qualifications and any confirmatory statistical plan remain pending product approval.
