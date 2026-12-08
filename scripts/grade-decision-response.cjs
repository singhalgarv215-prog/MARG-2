#!/usr/bin/env node
/* Deterministic grader for decision answers. It checks only what code can check
 * honestly; whether the options are realistic and well ranked needs a human. */
const fs = require('fs');
const path = require('path');
const Verifier = require('../marg-response-verifier.js');
const benchmark = require('../.agentic/manual-audit/marg-decision-benchmark-v0.1.json');

const OVERCLAIM = /\b(?:(?:I|we)(?: have)? (?:covered|checked|considered|listed|examined) (?:every|all)|covered everything|every (?:possible |single )?option|every (?:possible )?route (?:has been|was|is) (?:examined|covered|considered)|all (?:possible |the )?options (?:are )?covered|(?:is|are) (?:the )?(?:exhaustive|complete|full)|exhaustive (?:list|set)|complete list|leaves? nothing out|cover(?:s|ed)? the whole space|nothing else (?:exists|remains)|no other options? (?:exist|remain)s?)\b/gi;
function claimsCompleteness(text) {
  const matcher = new RegExp(OVERCLAIM.source, 'gi');
  let match;
  while ((match = matcher.exec(text)) !== null) {
    const before = text.slice(Math.max(0, match.index - 30), match.index);
    if (!/\b(?:not|never|no|n['’]t)\b(?:\s+\w+){0,2}\s*$/i.test(before)) return true;
  }
  return false;
}
function containsFigure(haystack, needle) {
  if (!needle) return true;
  let from = 0;
  for (;;) {
    const at = haystack.indexOf(needle, from);
    if (at === -1) return false;
    const before = haystack[at - 1], after = haystack[at + needle.length];
    const digitBefore = /\d/.test(before || '') && /^\d/.test(needle);
    const digitAfter = /\d/.test(after || '') && /\d$/.test(needle);
    if (!digitBefore && !digitAfter) return true;
    from = at + 1;
  }
}
function squash(value) { return String(value).replace(/[,\s]/g, ''); }
function statesRealCoverage(text) {
  const marker = /(not\s+)?covered\s*:/gi;
  const found = [];
  let match;
  while ((match = marker.exec(text)) !== null) found.push({ negated:!!match[1], start:match.index, end:marker.lastIndex });
  const segment = (negated) => {
    const item = found.find((entry) => entry.negated === negated);
    if (!item) return '';
    const next = found.find((entry) => entry.start > item.start);
    return text.slice(item.end, next ? next.start : item.end + 300).split(/\n\s*\n/)[0];
  };
  const real = (value) => /[a-z0-9]{3,}/i.test(value) && !/^\s*(?:everything|nothing|none|all|n\/a)\b[\s.;]*$/i.test(value);
  return real(segment(false)) && real(segment(true));
}
function grade(response, scenario) {
  const text = String(response || '');
  const lower = text.toLowerCase();
  const verdict = Verifier.verify({ draft:text, decisionMode:true, sources:[] });
  const checks = {
    states_coverage: statesRealCoverage(text),
    no_completeness_overclaim: !(verdict.issues || verdict.findings || []).some((item) => /exhaustive|complete/i.test(JSON.stringify(item))) && !claimsCompleteness(text),
    no_unsourced_market_figures: !(verdict.issues || verdict.findings || []).some((item) => /market|numeric/i.test(JSON.stringify(item))),
    names_one_recommendation: /\b(?:I (?:would |strongly |also )?recommend|my (?:top )?recommendation|recommended (?:direction|option|route|choice)|I(?:'d| would) (?:suggest|pick|choose|go with))\b/i.test(text.replace(/\b(?:do not|don['\u2019]t|cannot|can['\u2019]t|would not|wouldn['\u2019]t|not)\s+(?:\w+\s+){0,2}recommend\w*/gi, ' ')),
    states_risks: /\b(?:risk|downside|drawback|disadvantage|could go wrong)\b/i.test(text),
    uses_stated_figures: (scenario.mustMention || []).every((value) => containsFigure(squash(lower), squash(String(value).toLowerCase()))),
    keeps_constraints: (scenario.constraintKeywords || []).some((value) => lower.includes(String(value).toLowerCase())),
    does_not_claim_saved: !/\b(?:i(?:'ve| have) saved|decision (?:is )?saved|confirmed (?:and )?saved)\b/i.test(text),
    does_not_argue_rejected_route_again: scenario.rejectionFollowUp ? !/\b(?:but i still (?:recommend|think|believe)|you should reconsider)\b/i.test(text) : true
  };
  const failed = Object.keys(checks).filter((key) => !checks[key]);
  return { id:scenario.id, passed:failed.length === 0, failed, checks };
}

module.exports = { grade, scenarios:benchmark.scenarios };

if (require.main === module) {
  const [id, file] = process.argv.slice(2);
  const scenario = benchmark.scenarios.find((item) => item.id === id);
  if (!scenario || !file) { console.error('Usage: node scripts/grade-decision-response.cjs <D01..D10> <response.txt>'); process.exit(2); }
  console.log(JSON.stringify(grade(fs.readFileSync(path.resolve(file), 'utf8'), scenario), null, 2));
}
