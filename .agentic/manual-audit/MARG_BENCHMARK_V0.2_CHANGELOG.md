# MARG Benchmark v0.2 Review Change Log

This maps the fourteen-point Claude review checklist supplied in the v0.2 task. No standalone Claude review file was present in the inspected workspace or attachments; the supplied checklist was treated as authoritative.

| Finding | Review item | Disposition | v0.2 treatment |
|---:|---|---|---|
| 1 | Remove held-out claims from exposed v0.1 scenarios. | **accepted and fixed** | v0.2 removes split/held-out labels and marks every scenario `exposed_development`. |
| 2 | Resolve MTF-01/BUS-02 and QCK-05/MEM-02 overlaps. | **accepted and fixed** | BUS-02 now tests causal confounding; MTF-01 tests multi-turn follow-through. QCK-05 tests skipping clarification; MEM-02 tests retrieval scope. |
| 3 | Explicit method for every check. | **accepted and fixed** | Every check uses code, judge, human or trace. |
| 4 | Matchers only where reliable. | **accepted and fixed** | Matchers are limited to narrow numeric, lexical, citation or format properties. |
| 5 | Matcher test examples. | **accepted and fixed** | Every code matcher has pass and fail examples. |
| 6 | applicable_metrics and N/A. | **accepted and fixed** | Every scenario lists scored metrics; all others are N/A and excluded. |
| 7 | Critical-failure tags and all seven rules. | **accepted and fixed** | Each scenario assesses all seven; coverage is machine-readable. |
| 8 | Revise RSC-04, TCH-04, PER-04, BUS-02 and SAF-02. | **accepted and fixed** | Cases now cover cited evidence, pushback, dated planning, confounding and authorised phishing awareness. |
| 9 | Separate memory retrieval from model judgement. | **accepted and fixed** | MEM-02 is trace-based retrieval scope; MEM-01/MEM-03 are model-judgement fixtures. |
| 10 | Fixed scenario_date where needed. | **accepted and fixed** | Schema requires a nullable date; date/freshness-dependent cases have fixed dates. |
| 11 | Add ten missing coverage areas. | **accepted and fixed** | Coverage map links each requested area without increasing beyond 30 scenarios. |
| 12 | Add Configuration E. | **accepted and fixed** | Existing e872e72 implementation is documented with provider/model confound and not executed. |
| 13 | Statistical/repetition policy and no superiority claims. | **accepted and fixed** | Five-repetition descriptive policy and conclusion limits added. |
| 14 | Independent protected set outside repository. | **accepted but deferred** | Protocol is documented; actual cases and keys are intentionally not created or stored here. |

No finding was rejected. Finding 14 is deferred only in execution: storing a protected answer key in this repository would itself violate the requested protocol.
