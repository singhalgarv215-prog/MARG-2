# MARG feel and design audit — Phase 1

**Audit date:** 13 December 2026

**Branch:** `codex/feel-audit`

**Starting commit:** `357b5270652c610327040f3499d6fda6abd85e35`
**Scope:** audit only. No product code, tests, tokens, data, or infrastructure were changed.

## Founder input and decision boundary

- What feels off, in the founder's words: **not given**.
- One product it should feel like: **not given**.

Because neither input was supplied, this audit does not select a visual direction. It presents three genuinely different directions for the founder to choose between before Phase 2.

## Method and rendering status

This is a source-backed audit of the current working tree. I inspected the static application markup, the CSS token definitions and responsive rules, the runtime renderers for chat, goals, follow-through, progress, sources, and live search, and the student-facing recovery messages.

I could **not** produce honest screenshots. The repository has no installed Playwright, Puppeteer, jsdom, happy-dom, or linkedom runtime. A local HTTP render was denied by the execution sandbox, command-line Chrome did not produce an output image in this environment, and the available browser surface blocks `file://` pages by policy. I did not bypass that policy. Therefore:

- No files were created under `reviews/feel-shots/`.
- All viewport and visual-composition findings below are labelled **READ-ONLY** when they are inferred from markup and CSS rather than an observed browser frame.
- I do not claim that authenticated Home, Chat, Goals, Progress, or Profile was visually rendered.

Contrast ratios were computed from the actual hexadecimal tokens in `index.html:56` using the WCAG 2.x relative-luminance formula. Source counts of controls are markup counts, not claims that every conditional control is visible simultaneously.

## 1. Student-facing inventory

### Entry, public, and account-transition surfaces

| Surface or component | Markup / renderer | CSS / visual source |
|---|---|---|
| Shared dark token set, typography, public landing, initial chat shell | `index.html:56` | `index.html:56` (the main legacy stylesheet is a single minified line) |
| Shared decision comparison table and shortcuts | `index.html:48` | `index.html:48` |
| Shared challenge deep link: loading, expired, question, options, result | `index.html:177-196` | `index.html:57-73` |
| Three-slide product tour | `index.html:199-270` | Mostly inline styles in `index.html:199-270`; controller in `marg-app.js:25` |
| Feedback modal, reason choices, text, consent, submit/skip | `index.html:273-298` | `index.html:299-313` |
| Full-screen loading logo, progress bar, quote | `index.html:691-695` | `index.html:56` |
| Public landing nav, hero, prompt composer, intent cards, diagnostic preview, proof, statistics, testimonial, CTA, footer | `index.html:697-954` | `index.html:56`, `index.html:314-433`, responsive rules `index.html:538-689` |
| Privacy, terms, and about pages | `index.html:920-941` | `index.html:56` |
| Session-recovery landing state | Runtime renderer `marg-app.js:22118-22137` | Landing and shared state styles in `index.html:56` |

### Onboarding, identity, and check-in surfaces

| Surface or component | Markup / renderer | CSS / visual source |
|---|---|---|
| Account welcome/loading overlay | `index.html:957-965`; runtime `marg-app.js:22079` | `index.html:56` and inline styles |
| General-purpose welcome and “How Marg works” preview | `index.html:967-995`; runtime `marg-app.js:23266-23280` | `index.html:56` and inline styles |
| Legacy profile setup: category, academics, current mock, weakest section, reminder email | `index.html:997-1050`; runtime definitions at `marg-app.js:30040` and `marg-app.js:36470` | `index.html:56` |
| Four-step mock onboarding | `index.html:1051-1123`; runtime `marg-app.js:35974` | `index.html:56` |
| “IIM Risk Profile” diagnosis overlay | `index.html:1125-1142`; runtime `marg-app.js:36524` | `index.html:56` |
| Adult self-confirmation gate | `index.html:1558-1563`; runtime `marg-app.js:2564` | `index.html:475` |
| Daily study check-in overlay | `index.html:1152-1174`; runtime `marg-app.js:33527` | `index.html:56` |
| There is no standalone active Profile screen | Account/privacy is a route from `index.html:1191` and `index.html:1544`; profile collection is the overlay at `index.html:997-1050` | No standalone Profile layout exists in this tree |

### Application shell and universal destinations

| Surface or component | Markup / renderer | CSS / visual source |
|---|---|---|
| Desktop rail, recent chats, account controls | `index.html:1175-1196` | `index.html:479-495`, shared chat-list rules in `index.html:56` |
| Mobile drawer, recent chats, account controls | `index.html:1519-1550` | `index.html:434-453` |
| Mentor Home: daily framing, recommendation, fresh chat card | `index.html:1197-1225`; runtime `marg-app.js:37071-37187` | `index.html:496-519`, responsive `index.html:593-603` |
| My Goals destination shell | `index.html:1399-1405`; runtime `marg-app.js:41601-41664` | Destination styles `index.html:520-527`; goal modules use inline token-based styles |
| My Progress / Journey | `index.html:1430-1513`; runtime `marg-app.js:41191-41553` | Journey styles are injected at `marg-app.js:36636`; older progress styles are in `index.html:56` |
| Photos and Files library | `index.html:1565-1570`; runtime `marg-app.js:2451-2536` and `marg-library.js:25-104` | `index.html:454-473` |
| Account memory controls | `index.html:1552-1556`; renderer `marg-user-controls.js:30-37`; runtime `marg-app.js:2119-2143` | `index.html:475` |
| Question Library | `index.html:1571-1575`; runtime functions around `marg-app.js:27900-28390` | Question-list and reader styles `marg-app.js:1022-1035` plus overlay styles in `index.html:56` |

### Chat and response components

| Surface or component | Markup / renderer | CSS / visual source |
|---|---|---|
| Chat header, identity, guest quota banner, new-chat panel | `index.html:1226-1250` | `index.html:56`, mobile header rules `index.html:585-590` |
| Message stream and user/Marg bubbles | `index.html:1314`; runtime `marg-app.js:2044`, `marg-app.js:22362`, `marg-app.js:23022` | Base bubble rules `index.html:56`; active message experience `marg-app.js:22171-22184` |
| Composer, attachment preview, send button, slash menu, status and hint | `index.html:1315-1333` | Base composer rules `index.html:56`; attachment/slash styles also in `index.html:56` |
| Message actions: copy, edit, share, listen, rating, retry, sources, report | Renderer `marg-app.js:22187-22204`, attached from `marg-app.js:22537` | `marg-app.js:22175-22178` |
| Rich response headings, prose, lists, quotes, equations, tables, “more”, result cards, info cards, focused questions | Renderers `marg-app.js:952-1417` | Injected styles `marg-app.js:952-1040` |
| Conversational options and required choices | Runtime `marg-app.js:1330-1349`, `marg-app.js:28912`; bindings `marg-app.js:22803-23018` | `marg-app.js:22183` |
| Cut-short notice and Continue action | `marg-app.js:32780-32785` | Continue is rendered through the option-control styles at `marg-app.js:22183` |
| Reading mode, question list, interactive question and RC cards | Runtime `marg-app.js:31628`, `marg-app.js:34701-35167` | `marg-app.js:1022-1040`, `marg-app.js:22175` |
| Follow-through proposal, due check-in, postpone/change/cancel, outcome entry | Runtime `marg-app.js:11372-11479`; lifecycle logic `marg-follow-through.js:64-502` | Primarily trusted chat controls and inline component styles in the runtime renderer |
| Error, quota, pause, retry, and draft-preservation states | `marg-app.js:6855-6904`, `marg-app.js:8794-8823`, recovery control `marg-app.js:30439-30480` | Composer status styles in `index.html:56`; recovery button gets inline styles at `marg-app.js:30479` |

### Waiting, sources, and web-grounding components

| Surface or component | Markup / renderer | CSS / visual source |
|---|---|---|
| Work-progress checklist and elapsed time | State model `marg-work-progress.js:9-48`; DOM `marg-app.js:30327-30346` | Injected styles `marg-app.js:30240-30272` |
| Live “Searching” / “Reading” feed | Renderer `marg-live-feed.js:17-31`, mounted at `marg-app.js:30296-30310` | `marg-app.js:30270` |
| Inline citation chips and completed “Searched the web” box | Renderer `marg-sources.js:116-141`; connected at `marg-app.js:9130-9149` | `marg-app.js:968-987` |

### Goal, practice, and progress sub-surfaces

| Surface or component | Markup / renderer | CSS / visual source |
|---|---|---|
| Goal summary panel and ownership counts | `marg-goals.js:98-112` | Inline styles using existing variables |
| Home goal cards and goal picker | `marg-goals-home.js:110-152` | Inline styles; buttons explicitly use 44px minimum |
| Goal creation, save earlier work, and goal-thread actions | `marg-goals-write.js:159-187` | Inline fields/buttons at `marg-goals-write.js:161-162` |
| Goal archive, restore, deletion preview, and bring-in flow | `marg-goals-life.js:170-227` | Inline fields/buttons at `marg-goals-life.js:170-172` |
| Cross-goal sharing controls | `marg-goals-share.js:87-112` | Inline styles using existing variables |
| Daily Practice | `index.html:1407-1429`; runtime `marg-app.js:40738` | `index.html:56`, additional injected rules `marg-app.js:36636` |
| Mock Analysis | `index.html:1336-1363`; runtime `marg-app.js:37421-37582` | `index.html:520-530`, `marg-app.js:36636` |
| Sectional Tests | `index.html:1364-1398`; runtime starts at `marg-app.js:38150` | `index.html:531-537`, responsive `index.html:607` |
| Timed-test overlay and results | `index.html:1143-1151`; runtime `marg-app.js:39906-40275` | `index.html:56` |
| Progress statistics, journey, referral trail, mock history, cognitive profile, weekly card, empty state, toast | `index.html:1430-1517`; runtime `marg-app.js:41191-41780` | `index.html:56` and injected journey styles `marg-app.js:36636` |

## 2. Findings

### F1 — The active navigation does not express the promised mentor product — **HIGH** — READ-ONLY

**What a student sees:** the visible desktop and mobile navigation prioritises Home, Photos, Files, New chat, chat history, and account actions. Ask Marg, My Goals, and Journey exist in markup but are hidden. There is no standalone Profile destination.

**Why it feels inconsistent:** the product context describes Home, Ask Marg, My Goals, My Progress, and Profile as the universal structure. Hiding goals and journey while promoting file libraries makes Marg read as a file-enabled chatbot, not a mentor that follows through over time. It also makes the Home recommendation and New chat card the only visible mentor actions.

**Evidence:** `index.html:1178-1188` and `index.html:1532-1541` hide Ask Marg, My Goals, Journey, and Question Library while keeping Photos and Files visible. Account/privacy is a route at `index.html:1191` and `index.html:1544`, not a Profile screen. This was not browser-rendered.

### F2 — General-purpose welcome flows directly into legacy exam onboarding — **HIGH** — READ-ONLY

**What a student sees:** a calm universal promise—“questions, learning, decisions, creation and ongoing goals”—followed by a profile form asking category, academic percentages, mock percentile, weakest section, and reminder email; a separate four-step mock flow and “IIM Risk Profile” also remain.

**Why it feels scripted and cold:** the first universal promise says the user can start with anything, but the next layer assumes a specific exam identity and collects substantial context before the first useful moment. Multiple overlays also give the impression of a scripted funnel instead of a mentor responding to the user’s first need.

**Evidence:** universal welcome `index.html:967-995`; legacy profile `index.html:997-1050`; mock onboarding `index.html:1051-1123`; risk overlay `index.html:1125-1140`. Two separate `showProfileSetup` implementations remain at `marg-app.js:30040` and `marg-app.js:36470`. This was not browser-rendered.

### F3 — Several frequent mobile controls miss the 44px touch-target floor — **HIGH** — READ-ONLY

**What a student sees:** small circular and pill controls around the composer, menus, libraries, source citations, message actions, practice, and check-ins.

**Why it feels fiddly:** the student is expected to use Marg mostly at 390px. Targets below 44px are harder to hit reliably, especially near the bottom edge and among adjacent controls. The inconsistency is noticeable because newer goal and memory controls do meet 44px.

**Evidence:** send is 38×38 in `index.html:56`; mobile menu trigger is 36×36 and close is 34×34 at `index.html:434-444`; library close is 36×36 and library actions use `min-height:36px` at `index.html:459-468`; base `.opt-btn`, `.chip`, `.ci-btn`, `.varc-close`, and `.varc-topic` use padding-only sizing without a 44px minimum in `index.html:56`; completed-source rows use `min-height:40px` at `marg-app.js:982`; desktop message action buttons are 30×30 at `marg-app.js:22175` (the mobile override correctly raises them to 44px); image preview close uses `min-height:40px` at `marg-app.js:22183`. By contrast, goal buttons use 44px at `marg-goals-write.js:161-162`, and memory controls use 44px at `index.html:475`.

### F4 — Small text and `--text-dim` create measurable accessibility failures — **HIGH** — READ-ONLY

**What a student sees:** faint helper text, labels, dates, status text, secondary actions, and compact mobile landing copy, often at 8–12px.

**Why it feels cold and tiring:** extremely small, low-contrast labels communicate “system metadata” rather than calm mentoring. They also create a real readability barrier.

**Evidence and computed contrast:** token definitions are at `index.html:56`.

| Foreground / background | Ratio | WCAG AA normal text |
|---|---:|---|
| `--text` `#F0EDE6` / `--bg` `#000000` | 17.96:1 | Pass |
| `--text-muted` `#888880` / `--surface2` `#1E1E1E` | 4.67:1 | Pass, narrowly |
| `--text-dim` `#555550` / `--bg` `#000000` | 2.80:1 | **Fail** |
| `--text-dim` / `--surface` `#0E0E0E` | 2.58:1 | **Fail** |
| `--text-dim` / `--surface2` | 2.22:1 | **Fail** |
| `--gold` `#C9A84C` / `--surface2` | 7.29:1 | Pass |
| `--green` `#4CAF7D` / `--surface2` | 6.14:1 | Pass |
| white `#FFFFFF` / green `#4CAF7D` | 2.71:1 | **Fail** for normal text and non-large button labels |
| white / gradient dark end `#2D7A55` | 5.22:1 | Pass |

The green gradient therefore has a failing light end for white labels such as `.home-rec-cta` (`index.html:507`) and `.marg-next-action-btn` (`marg-app.js:22183`). The safer adult-gate button correctly uses dark text on green and reaches 7.03:1 (`index.html:475`). Examples of dim small text include Home notes at `index.html:510`, destination subtitles at `index.html:523`, and helper/status copy throughout `index.html:56`. At 390px, landing copy drops to 9–12.5px (`index.html:543-580`); at the short-phone breakpoint it reaches 6.5–10.5px (`index.html:614-677`).

### F5 — Responsive rules can hide overflow and compress content instead of simplifying it — **HIGH** — READ-ONLY

**What a student sees:** at phone widths, the same dense landing funnel is made smaller; prompt chips become a horizontal scroller; some controls fall to 40–42px; on short phones many descriptions disappear and type shrinks dramatically.

**Why it feels cluttered:** the mobile treatment preserves too many competing elements rather than selecting the one most useful next step. `overflow-x:hidden` prevents a page scrollbar but is not proof that no child is clipped.

**Evidence:** global mobile overflow suppression is at `index.html:538-540`; the 390-class layout uses 9.5px metadata and 40px options at `index.html:543-580`; prompt chips intentionally scroll horizontally at `index.html:554-556`; the `max-width:380px and max-height:600px` rules shrink controls and text as low as 6.5–10.5px and 34–39px at `index.html:614-677`. Rich response tables and code intentionally use contained horizontal scrolling at `marg-app.js:966`, `marg-app.js:999-1002`, which is preferable to clipping. Actual absence of horizontal clipping at 390px was not visually verified.

### F6 — Home presents two versions of the same action, while key continuity is elsewhere — **MODERATE** — READ-ONLY

**What a student sees:** “Marg recommends” with a “Start a chat” button, followed immediately by “Or start fresh” and a large “New chat” card, plus the menu control.

**Why it feels generic:** both primary blocks lead to conversation creation, so Home does not visibly earn its “what we should work on today” framing. The actual goal loop and journey can be valuable, but their navigation entries are hidden.

**Evidence:** `index.html:1201-1222` has three simultaneous buttons and two overlapping chat starts. Goal-aware Home cards do exist in `marg-goals-home.js:114-141`, but the top-level goal destination is hidden at `index.html:1182` and `index.html:1536`.

### F7 — High-choice surfaces read like configuration forms, not mentor dialogue — **MODERATE** — READ-ONLY

**What a student sees:** the public landing contains 26 button elements across its full source section; the feedback modal contains 12; the Today’s RC card contains 25; mock onboarding contains 13. Not all are simultaneously visible, but the RC card alone can expose mode, problem, difficulty, topic, refresh, and start choices together.

**Why it feels scripted:** asking the student to configure the mentor before receiving value shifts effort to the student. It also competes with normal chat, where the same need could be expressed naturally.

**Evidence:** landing markup `index.html:697-919`; feedback `index.html:273-298`; RC lab `index.html:1251-1312`; mock onboarding `index.html:1051-1123`. The RC card’s 25 source buttons include conditional panels, but its diagnose panel, difficulty row, reading-world row, start, and refresh are structurally co-located.

### F8 — Waiting can show too much process chrome — **MODERATE** — READ-ONLY

**What a student sees:** up to four stage rows (“Reading your message,” “Looking at your saved context and files,” “Writing your answer,” “Checking…”), an animated activity line, elapsed seconds, and—when grounded—live “Searching” and “Reading” rows inside the same card. The completed answer can then show an open sources box and up to eight message-action icons.

**Why it feels mechanical:** the stages are honest and tied to real work, which is good, but exposing every internal step can make a simple mentor reply feel like a workflow engine. The live feed is useful only when real source activity exists; the card should remain quiet for short answers.

**Evidence:** real stage labels at `marg-work-progress.js:9-17`; the card markup at `marg-app.js:30327-30346`; live feed rows at `marg-live-feed.js:27-31`; completed research box at `marg-sources.js:127-141`; eight action definitions at `marg-app.js:22187-22204`. This finding is about visual density, not the correctness of the live feed.

### F9 — Error and recovery states vary between system voice, “Marg,” and first person — **MODERATE** — READ-ONLY

**What a student sees:** “This request reached today’s usage allowance,” “Marg could not check…,” “I could not finish…,” “Marg is busy…,” and in one fallback, “Yaar, connection issue.” Some errors are composer statuses, some become assistant messages, and some add a recovery button.

**Why it feels inconsistent:** a calm mentor should have one recovery grammar: what happened, what was preserved, and the one next action. Switching voice makes failures feel assembled from separate subsystems.

**Evidence:** protected request notices `marg-app.js:6855-6875`; model failure messages `marg-app.js:8802-8823`; conversational fallback at `marg-app.js:23182`; recovery-action mapping and button `marg-app.js:30439-30480`; practice loading uses “Marg is generating…” at `index.html:1424-1427`.

### F10 — The interface is token-aware, but not one coherent implementation — **MODERATE** — READ-ONLY

**What a student sees:** broadly consistent black, charcoal, gold, green, and cream surfaces, but different radii, font sizes, button treatments, density, and hover/focus behavior between legacy static views and newer runtime modules.

**Why it feels inconsistent:** the design language is split across a minified root stylesheet, many later embedded blocks, extensive inline markup styles, and runtime-injected CSS. Components that look similar are not governed by one component contract, so small inconsistencies accumulate.

**Evidence:** tokens and legacy components are compressed into `index.html:56`; newer navigation/Home rules are at `index.html:479-537`; goal modules define their own inline `BTN`, `FIELD`, and `NOTE` strings (`marg-goals-write.js:161-162`, `marg-goals-life.js:170-172`); rich response styles are injected at `marg-app.js:952-1040`; message experience at `marg-app.js:22171-22184`; work card at `marg-app.js:30240-30272`; progress/journey at `marg-app.js:36636`.

There is no implemented light theme or `prefers-color-scheme` branch. Dark mode is therefore internally auditable; dark/light consistency is **not applicable as a mode comparison**. The absence of a declared alternate theme is not itself a defect, but Phase 2 should not accidentally create isolated light cards unless a real theme decision is made. The existing cream question-list card at `marg-app.js:1022-1034` is a deliberate reading surface, not a complete light mode.

### F11 — Core chat prose is better than the legacy shell, but peripheral metadata remains tiny — **MODERATE** — READ-ONLY

**What a student sees:** mentor prose uses a readable 15px desktop / 16px mobile scale and a 72-character measure, while status labels, visual-card annotations, journey metadata, and action statuses often use 9–11px.

**Why it feels uneven:** the answer itself can feel calm, but the surrounding “system” UI feels compressed and technical.

**Evidence:** `.mentor-rich` is capped at `72ch` and 15px in `marg-app.js:22175`, with 16px on mobile; the older bubble shell still allows 860px at `index.html:56` but the rich-text cap wins for normal rendered prose. Visual-card labels and notes use 9–10.5px at `marg-app.js:22175`; journey labels, meta, and evidence use 9–10.5px at `marg-app.js:36636`; message action status is 10px at `marg-app.js:22175`. The normal prose line length is therefore a current strength; the metadata hierarchy is not.

### F12 — Some important states are already calm and should be preserved — **MINOR / POSITIVE** — READ-ONLY

**What a student sees:** the cut-short state is a single honest sentence plus a Continue action; goal actions and memory controls use 44px targets; source links are escaped and the live feed does not invent sites; errors generally say that the message or work is preserved.

**Why it matters:** Phase 2 should simplify visual presentation without undoing these trust behaviors.

**Evidence:** concise cutoff at `marg-app.js:32780-32785`; 44px goal controls at `marg-goals-write.js:161-162` and memory controls at `index.html:475`; source rendering at `marg-sources.js:116-141`; live-feed escaping and HTTPS filtering at `marg-live-feed.js:6-31`; preserved-message notices at `marg-app.js:6855-6875`.

## 3. Required checks, consolidated

| Check | Result |
|---|---|
| Type scale | Core chat prose is reasonable (15px desktop, 16px mobile), but labels and metadata frequently fall to 9–11px; short-phone landing reaches 6.5px. **Needs work.** |
| Line length | Normal mentor prose is capped at 72ch; reader modes at 68–70ch. **Good.** Older bubble containers remain 860px, but rich content constrains normal prose. |
| Spacing rhythm | No single rhythm: 4–8px metadata, 10–16px controls, 18–30px cards, and inline module-specific spacing. **Needs consolidation.** |
| Contrast | Main text, muted text, gold, and green-on-dark pass. `--text-dim` fails (2.22–2.80:1); white on the light green gradient fails (2.71:1). **High-priority fix.** |
| Tap targets | Newer goal/memory/options components meet 44px. Composer send, menu/library close, library actions, base pills, citations, and some preview controls do not. **High-priority fix.** |
| 390px layout | Responsive source rules exist, but use overflow suppression, horizontal chip scrolling, compact type, and some sub-44px controls. **READ-ONLY: visual clipping was not rendered.** |
| Repeated boilerplate | Home repeats chat-start framing; waiting and error subsystems repeatedly name Marg and describe internal state. **Needs voice consolidation.** |
| Competing buttons | Home has 3 simultaneous controls; the RC lab and onboarding flows are choice-heavy; landing has 26 button nodes over the full page. **Needs progressive disclosure.** |
| Empty/loading/error | States exist and generally preserve work, but use inconsistent voice and visual grammar. **Functionally thoughtful; visually fragmented.** |
| Dark/light consistency | Only dark theme exists. Dark tokens are broadly consistent; cream reading cards are isolated task surfaces. **No light-mode comparison can be made.** |

## 4. Direction options for the founder

### Direction A — Quiet Mentor Desk

Make chat the emotional centre: one calm Home prompt, one current commitment or check-in when relevant, and a nearly invisible shell. Marg should feel like opening a focused conversation with someone who remembers the work—not like navigating a dashboard. Gold remains an accent for attention, green remains confirmation, and the current black/charcoal system stays intact.

Five concrete changes:

1. Reduce Home to one adaptive priority, one Continue/New chat action, and one compact recent-work row; remove duplicate chat starts.
2. Put My Goals, Journey, and Profile/Account in the universal navigation; move Photos/Files behind the composer or Profile.
3. Collapse the work-progress card to one human status line by default; expand stages only for long work, uploads, or web research.
4. Standardise errors into one three-part pattern: what happened, what was preserved, next action.
5. Raise all mobile targets to 44px, remove `--text-dim` from essential copy, and set a 12px minimum for metadata.

**Files touched:** primarily `index.html`, `marg-app.js`, `marg-work-progress.js`; limited alignment in `marg-goals-home.js`, `marg-user-controls.js`, and `marg-library.js`.

**Risk:** medium; navigation and conditional-state regressions are the main risk.

**Rough size:** medium, about 4–6 focused implementation commits.
**Would not change:** intelligence, response guards, goal data, follow-through semantics, citations, memory policy, or exam-specific tools inside their own workspace.

### Direction B — Evidence-First Mentor

Make the Daily Loop the centre: Home shows the objective, current hypothesis, agreed action, evidence status, and next review in a single linear story. Chat remains the place to think, but the product’s differentiation—observe, act, measure, adapt—is visible without turning Home into a metrics dashboard.

Five concrete changes:

1. Turn the Home recommendation into a compact “Today” sequence: objective → next action → expected result → check-in.
2. Surface one evidence/journey strip on Home, with a clear Unknown / Hypothesis / Tested state instead of generic “Marg recommends.”
3. Make My Goals and Journey first-class navigation; give Profile a real account/context destination.
4. Simplify Progress to the evidence trail first; place secondary statistics, referrals, and specialised history behind disclosure.
5. Use consistent status components and color semantics across follow-through, goals, progress, waiting, and errors.

**Files touched:** `index.html`, `marg-app.js`, `marg-goals-home.js`, `marg-goals.js`, `marg-follow-through.js` only where view models are needed; no persistence changes.

**Risk:** medium-high; it exposes more conditional states and needs careful empty-state testing.

**Rough size:** large, about 6–9 focused commits.
**Would not change:** task persistence, evidence classification, model prompts, memory retrieval, spending controls, or any domain-specific practice engine.

### Direction C — Goal Rooms

Make each ongoing objective feel like a quiet room with its own conversation, files, action, and journey. General chat remains available for ordinary questions. Home becomes a small switchboard between General and active goals, while the room itself provides continuity without a separate dashboard mental model.

Five concrete changes:

1. Add a compact General/goal switcher above recent chats, using the existing immutable thread-to-goal scope.
2. Replace the broad Home feature grid with active goal cards containing one next action and last evidence signal.
3. Move goal-specific files and history into the selected room; keep global Photos/Files out of primary navigation.
4. Combine goal journey and progress into one room-level timeline; retain a cross-goal summary only in My Progress.
5. Use the same header, card, empty state, and action hierarchy across General and goal rooms.

**Files touched:** `index.html`, `marg-app.js`, `marg-goals-home.js`, `marg-goals-write.js`, `marg-goals-life.js`, and navigation-only pieces of the library views.

**Risk:** high; goal/thread scope is security-sensitive and the UI must never imply that context crosses rooms automatically.

**Rough size:** large, about 8–12 focused commits.
**Would not change:** existing ownership rules, goal isolation, consent gates, persistence schema, model/provider behavior, or specialised tools kept inside a goal.

## 5. Recommended order of work — smallest safe wins first

This order is safe across all three directions; it does not choose a direction for the founder.

1. **Accessibility patch:** raise frequent mobile targets to 44px; replace essential `--text-dim`; correct white-on-green text; add visible focus treatment without changing layout.
2. **Voice and state grammar:** unify loading, quota, timeout, empty, retry, and preserved-work wording; keep the existing functional distinctions.
3. **Type and spacing contract:** define a small set of existing-token-based type roles and spacing steps, then migrate shared chat, navigation, Home, sources, and goals without introducing a second design system.
4. **Choose A, B, or C.** Do not restructure Home or navigation before this founder decision.
5. **Navigation and Profile:** expose the chosen universal information architecture and demote libraries from the primary mentor path.
6. **Home:** implement the selected direction’s one clear hierarchy and eliminate duplicate chat starts.
7. **Progressive disclosure:** reduce choice density in onboarding, waiting, research, and domain-specific cards while preserving access to every valid action.
8. **Real viewport verification:** browser-run 390px and 1280px screenshots for signed-out and controlled signed-in states; check scroll width, clipping, keyboard focus, screen-reader labels, and tap targets before release.

## Founder decision required before Phase 2

Choose one direction—**A: Quiet Mentor Desk**, **B: Evidence-First Mentor**, or **C: Goal Rooms**—and, if possible, name one product whose *feel* (not features) is the closest reference. Phase 2 should not begin until that choice is explicit.
