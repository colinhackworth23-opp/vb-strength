# SPEC.md: VB Strength

## Decision ownership
- Colin has final approval on product direction and material changes.
- Coach owns training rationale and proposed programming behavior.
- App Dev owns implementation, reliability, security, and UX execution.
- Coach and Dev may challenge each other with evidence and explicit trade-offs.
- Dev does not change training prescriptions or invent training logic to fill a gap.
- Coach does not dictate implementation details without a demonstrated need.
- Conflicting or ambiguous items stay Proposed until resolved. Only approved items move to Ready.

Statuses: Proposed -> Ready -> Building -> Shipped (implemented, tested to acceptance criteria, and deployed) -> or Rejected.

Related docs: `README.md` (files, Sheet tabs, deploy steps) and `RULES.md` (Sunday assessment procedure).

## Short form (default)

### [Title]
- Status: Proposed
- Raised by: Coach / Dev / Colin
- Problem: The real-world friction or training question
- Behavior: What the app should do (suggest-and-confirm, never auto-apply)
- Acceptance criteria: Observable pass/fail conditions
  - e.g., a completed set is still visible after refresh
  - e.g., a failed sync retried later does not create a duplicate set

## Full form (use when the item touches data, sync, or training logic)
Add these to the short form:
- Rationale: Principle, evidence strength (Strong / Moderate / Heuristic), assumptions, limits
- UI notes: Placement, tap count, interaction
- Data impact: Fields, Sheet tabs, schema changes, migration
- Edge cases: Offline, missing data, retries, conflicts, invalid input
- Risks: What could regress or mislead
- Rollback: How to disable or revert safely
- Dependencies: Other items or decisions needed first
- Success check: What we expect to see in the logs or in use after release

## Release checklist (full-form items)
- [ ] Existing critical workflows still work
- [ ] Relevant tests pass
- [ ] Offline and sync behavior verified, where applicable
- [ ] No credentials or sensitive data exposed
- [ ] Data integrity checked
- [ ] SPEC.md and decision log updated
- [ ] Commit, push, and deployment status accurately reported

## Active items

### Verify save-outbox retry safety
- Status: Proposed
- Raised by: Dev
- Problem: The app queues saves in an outbox (`sync.js`) when signal is bad. It is not yet confirmed that retrying a queued save can never insert the same set twice, or that a save is never lost.
- Behavior: Audit the current outbox and the Apps Script write path. Report what happens on retry, on refresh mid-save, and on a failed write. No behavior changes until the audit is reviewed.
- Acceptance criteria:
  - A written summary of how each case is handled today (retry, refresh, failed write, duplicate submission)
  - Any gap found is raised as its own item (full form) before any code changes
- Audit result (Dev, 2026-10-13, read-only; code in `sync.js`, `app.js` `saveSession`, `apps-script/Code.gs`): **gaps found**, raised as items below. Nothing was changed. How each case works today:
  - Retry after a failed or unconfirmed send: **safe for Sets and Feedback.** The job is stored on the phone before sending and removed only after the sheet confirms its Save ID. On retry the script checks the last 3,000 rows for that Save ID under a script lock and writes nothing if found. Rows and Save ID go in one write.
  - Refresh or app close mid-save: **safe.** The job is already stored, and the outbox is flushed on app open, when signal returns, and when the app comes to the front. A second tab or app instance resending the same job is also caught by the Save ID check.
  - Failed write (script error, lock timeout): **safe.** The send result is unreadable (`no-cors`), so only the confirm check counts; no confirm means the job stays and retries (5s, doubling to 2 min, no retry limit).
  - Duplicate submission: **partly safe.** Same-job duplicates are blocked by Save ID. Tapping Save again after a refresh makes a new job with a new Save ID, so the same set rows are added again (the in-memory 2-minute guard is lost on refresh). The app reads the latest row for a set, so the screen is right, but the Sheet has duplicate rows (see item D).
  - Not observed live: every one of the 1,836 Sets rows is tagged `from-log`, so no row has ever been written through the outbox into the Sets tab. These findings come from reading the code, not from live saves.

### Gap A: A save with zero rows is never confirmed and blocks all later saves
- Status: Building. Approved by Colin 2026-10-13. Built, tested and pushed (commit `dac83ec`); not Shipped until Colin confirms on his phone.
- Raised by: Dev (from the outbox audit)
- Problem: `saveSession` always queues a Sets job, even when it has no rows (every set blank, or a day whose sets are not programmed that week). The script writes nothing for it, so no Save ID ever lands in the sheet and the confirm check never passes. The outbox stops at the first failed job, so that job retries forever and every save behind it (including real sessions) never syncs. They stay on the phone and still show in "Last:", so nothing is lost until the phone's storage is cleared, but the Sheet stops updating with no clear sign.
- Behavior: Do not queue a job with zero rows (show "Nothing to save"). Also drop zero-row jobs already in the outbox when flushing, so an existing stuck queue clears itself. No change to jobs that have rows.
- Acceptance criteria:
  - Tapping Save with no loggable sets queues nothing and says so.
  - A zero-row job already in the outbox is removed on the next flush, and the jobs behind it send.
  - Normal sessions save and confirm exactly as before; a retry after a dropped confirm still writes once.
- Data impact: None. An empty job holds no data. No sheet or script change.
- Edge cases: Offline (no change); mixed outbox with one empty job and several real ones.
- Risks: Low. The guard must only match `rows.length === 0`, never jobs with rows.
- Rollback: Revert the commit.
- Dependencies: None. Any new way of skipping unfilled sets (including the pull-up reps item) makes an empty job more likely, so this goes first.
- Success check: Pending-save count on the phone returns to zero after a flush with an empty job in the queue.
- Build notes (Dev): `saveSession` no longer queues a Sets job with no rows and shows "Nothing to save yet"; `queueSave` refuses zero-row jobs; `flushOutbox` clears zero-row jobs already stuck. A save with only effort taps (no set rows) still sends its feedback job. Tests: `node tests/sync-helpers.test.js` (an empty job in front of a real save: the real save sends once and the outbox empties; confirmed to fail on the old code). A page-level check (jsdom) of the Save button with nothing entered also passes. Not tested on a real phone.

### Gap B: A save is lost silently if the phone will not store the outbox
- Status: Proposed (low priority)
- Raised by: Dev
- Problem: `saveOutbox` swallows storage errors (private browsing, full or blocked storage). The send still runs once, but if it fails there is nothing to retry, and the screen still says "Saved ✓".
- Behavior: If storing the job fails, keep it in memory for this page's retries and show a visible warning: "Not stored on this phone yet. Keep the app open until it syncs."
- Acceptance criteria: With storage forced to fail, the warning shows; with a failed send then a good one, the job still syncs while the app stays open.
- Data impact: None. Risks: Low. Rollback: Revert the commit. Dependencies: None.
- Success check: Not expected to trigger in normal use; test only by forcing it.

### Gap C: Duplicate row on non-Sets tabs after a long offline gap
- Status: Proposed (low priority, short form)
- Raised by: Dev
- Problem: VB Sessions, Check-ins, Maxes and Proposals have no Save ID column; the script remembers a save for 6 hours. If the send reaches the sheet, the confirm fails, and the phone then stays offline more than 6 hours, the retry adds the row a second time.
- Behavior: Decision needed from Colin whether to add a Save ID column to those tabs (sheet and script change that Colin deploys) or accept the risk.
- Acceptance criteria: A retry after more than 6 hours does not add a second row.

### Gap D: Saving the same session twice adds the set rows twice
- Status: Proposed (decision for Colin, short form)
- Raised by: Dev
- Problem: Re-saving a day after editing (or after a refresh) appends a second set of rows for the same session, exercise and set. The app and the Sunday assessment read the latest row, so results look right, but any other sheet formula or analysis sees duplicates.
- Behavior: Decision needed: keep append-only (safest for data, current behavior) or mark replaced rows. Dev recommends keeping append-only and having any analysis read the latest row per session/exercise/set.
- Acceptance criteria: Whichever is chosen is written down here and RULES.md/analysis follow it.

### Log pull-ups as reps, not weight
- Status: Building. Approved by Colin 2026-10-13 (after Gap A). Built, tested and pushed; not Shipped until Colin confirms on his phone.
- Raised by: Colin (reported); drafted by Dev
- Problem: The Weighted pull-up card prefills each set box with the planned load (`BW`, `+10`, `+20`, `+25`), but Colin logs reps. He has to clear the text before typing, and the box reads as a weight field.
- Behavior:
  - For rep-logged exercises, each set shows the planned load as a read-only label (`BW` or `+10 lb`) next to an empty reps input (number pad).
  - If the load used differs from the plan, tapping the load label edits it for that set. No extra taps in the normal case.
  - Saved Value uses formats the app already parses: bodyweight `6 reps` (Reps 6), weighted `10x6` (Weight 10, Reps 6). Reps must be a whole number 1-99.
  - A set with no reps is not saved. Plan text (`BW`, `+10`) is never saved as if it were a result. If a checked rep-logged set has no reps, the save screen says so in one line.
  - "Copy to all", rest timer, check circles, effort row and session save are unchanged.
  - No suggestions, targets or progression are added. Dev does not define pull-up progression.
- Acceptance criteria:
  - Typing `6` in a bodyweight set saves `6 reps` (Reps column 6, Weight blank); typing `6` with a `+10` load saves `10x6`.
  - An empty reps box saves nothing for that set, and no `BW`/`+10` plan text reaches the Sets tab.
  - "Last:" for rep-logged exercises reads reps (`6 reps`, `+10 lb × 6`); old rows read as stored, labeled "(reps not recorded)" where they have no reps.
  - Primary lifts and non-rep-logged accessories save and display exactly as before.
  - A pull-up session saved offline queues, retries, and does not duplicate.
- Rationale: None needed; this changes input and display only. No training logic is touched. (Coach: see open questions.)
- UI notes: Tap count per set goes down (no clearing prefilled text). Number pad opens on the reps box. Load label stays visible so the plan is still readable at a glance.
- Data impact: No schema change and no Apps Script change, so nothing to redeploy. Old rows are never edited or deleted. Existing 83 Weighted pull-up rows (Apr 16 - Oct 7, 2026): 24 `BW` (reps not recorded), 50 bare numbers (added load in lb, reps not recorded), 5 `LxR` (`25x4`), 3 `N reps` (Oct 7), 1 free text (`30 failed`). The old Log tab is untouched. Bare numbers in old rows stay "load", and the new UI never saves a bare number for these exercises, so the two meanings cannot mix. No migration script; old rows are interpreted at display time only and never guessed into reps.
- Edge cases:
  - Offline: unchanged; goes through the existing outbox.
  - Missing reps: not saved, with the one-line note above.
  - Invalid input (0, negative, decimals, text): rejected in the box, not saved.
  - Load edited away from plan: saved with the edited load; plan is unchanged.
  - Plan edited in the Program tab: label follows the sheet after the daily refresh.
- Risks: A forgotten reps entry means a missing set (mitigated by the save-screen note). Label/tap layout is unproven until tried on the phone.
- Rollback: Revert the commit; no data or sheet changes to undo. Rows already saved in the new format (`6 reps`, `10x6`) are the same formats already in the sheet.
- Dependencies: Coach answers are in (below). Gap A (outbox) went first and is in its own commit, so this item can be reverted without undoing it.
- Success check: After a pull-up session, the Sets rows for that session have Reps filled and no plan text; the next session's "Last:" shows those reps.
- Open questions for Coach / Colin (Dev will not decide these):
  1. Which exercises are rep-logged? Dev proposes Weighted pull-up and Pull-up practice (doorframe bar); Coach confirms Banded negative pull-up and Scapular pull-up.
  2. Rep targets exist only in cue text ("+10 lbs x 5, four sets", "half your max"). Should they become data in the Program tab? Dev will not parse cue text.
  3. Pull-up progression: nothing in RULES.md or the Program tab defines it beyond the weekly cue text, and the Sunday assessment skips pull-ups (no Increment). Any rep-based suggestion needs a rule written here first.
  4. Failed or partial sets: is reps completed enough, or is a marker wanted (the old data has one `30 failed`)?
  5. Is "tap the load label to edit" enough when the load differs from plan?
- Coach answers (2026-10-13; items marked "Colin" need his confirmation):
  1. Rep-logged: Weighted pull-up, Pull-up practice (doorframe bar), Banded negative pull-up, Scapular pull-up. Not Dead hang (time-based). Scapular pull-up is low value to log but harmless to include.
  2. Do not turn cue text into Program data yet. Rep targets only matter if the app ever suggests progression, and that is out of scope here (see 3). Revisit after the Week 4 decision.
  3. No app-side pull-up progression. The Sunday assessment keeps skipping pull-ups and must not read rep counts as weight. Coach decides the Week 5 start by hand at the end of Week 4 from the logged reps. Rationale: small load step after rep gains, Moderate evidence. The decision cut-offs are Heuristic and are not to be built.
  4. Reps completed is enough. No failed-set marker. If grip or a slipping handle ended the set, Colin taps Grind and writes "slipped" in the effort note. Coach reads that note; the app does nothing with it. Old `30 failed` row stays as stored.
  5. Tapping the load label to edit is enough (Colin to confirm on the phone).
  Data-integrity notes from Coach: the Sets rows before Oct 7 for Weighted pull-up record `BW` with no reps, so there is no logged rep history before Oct 7. The Week 1 figure of 5/5/5 is Colin's recollection, not data. Old bare-number rows stay as load and are never converted to reps.
- Build notes (Dev, 2026-10-13): Rep-logged ids are the four Coach-approved variants (Weighted pull-up, Pull-up practice, Banded negative pull-up, Scapular pull-up; not Dead hang), listed in `sync.js` (`REP_LOGGED_IDS`). The load label shows `BW` or `+10 lb`; tapping it opens the phone's built-in prompt box to change the load for that set. Reps box: number pad, digits only, 1-99. Saved Value is `N reps` or `LxN`. Checked sets with no reps are listed on the save screen and not saved. "Last:" reads rep-logged values with `describeRepValue`. The in-app suggestion code skips rep-logged exercises, so reps are never read as weight. "Share this workout" still shows the plan for these exercises. Script/stylesheet `?v=` tags bumped to `20261013a`. No Apps Script, sheet or Program tab change.
- Tests run (Dev): `node tests/sync-helpers.test.js` (13 pass): ids, reps validation, value compose/parse round trip against the formats already in the Sets tab, old-value display, outbox. Page-level check in jsdom with the real scripts (13 pass; scratch test, not in the repo because it needs the `jsdom` package): empty reps boxes and load labels, other exercises untouched, digits-only input, saved rows for typed reps and an edited load, no-reps note, empty-day save, typed values surviving a re-render, "Last:" text for every old format, suggestions guard, share text. One real bug was caught and fixed this way before commit (every set showed `BW` regardless of plan).
- Not verified (needs Colin's phone): one-handed use, tap targets with sweaty hands, number pad on iOS, the load prompt box inside the home-screen app, bad-Wi-Fi save, and the first real save into the Sets tab (no row has gone through the new save path yet).
- Verification Dev can do: diff review for data-loss risk; run the reps parse/compose and "Last:" functions in Node against the real stored formats above; check the deploy serves the new `?v=` files. Verification Dev cannot do: one-handed use, sweaty-hands tap targets and bad-Wi-Fi saves on the iPhone. Colin tests those and reports before this is marked Shipped.

### Test week at the end of Block 1 (Week 11)
- Status: Building. Approved by Colin 2026-11-09 (test Dec 7 - 13; Block 2 starts Dec 14, right after). Built, tested and pushed; not Shipped until Colin has run the test days on his phone.
- Raised by: Colin; drafted by Coach
- Problem: Block 1 ends with a deload (Week 10, Nov 30 - Dec 6). Colin wants fresh numbers as the baseline for Block 2 instead of estimating from 8-rep sets.
- Behavior (suggest-and-confirm, never auto-apply):
  - Add a Week 11 (Dec 7 - 13, after the deload) to the program. It is a test week, not a training week.
  - Mon: Back squat. Wed: bodyweight pull-up test first (arms fresh, matches the usual Wednesday order), then incline bench. The single-arm DB clean and jerk is dropped that day. Fri: Hex bar deadlift.
  - Each test lift: warm-up ramp, then ONE top set of 3 reps (3RM attempt); if a joint is symptomatic that day, drop to a lighter 5-rep top set instead of skipping. Stop the set at the first sign of form breaking or a sharp slowdown. No second attempt. Reps and weight are logged as for any set.
  - Pull-ups: one set of bodyweight reps to the last clean rep. Log reps.
  - Everything else that day is about half the Week 4 volume. Calves and shoulder/knee prehab stay as written.
  - After the top set, the app shows an estimated max (Epley: weight x (1 + reps/30)) and suggests it as the new training max (TM). In this app a TM is the estimated max itself (current TMs: squat 235, bench 170, dl 325, ohp 115), not a percentage of it. Colin confirms or edits the number. Nothing is written to the Program tab or used for Block 2 until he confirms.
  - Sunday assessment makes no proposals for Week 11 and does not read test sets as normal progression (add 11 to the Rules tab `no_increase_weeks`).
- Acceptance criteria:
  - Week 11 appears after Week 10 with only the three test days and the accessory work above.
  - A logged 3-rep top set on each lift shows an estimated max, offered as the new TM, which Colin can edit before confirming. Squat, incline bench and hex bar TMs only; ohp has no test.
  - Without Colin's confirmation, no Program cell and no Rules value changes.
  - Test sets are saved to the Sets tab with Block `fall-2026-b1` and can be told apart from Block 1 training sets (exercise ID and week are enough).
- Rationale: Testing a 3-rep max is safer than a 1RM and, per Moderate evidence, gives a more accurate estimate than extrapolating from 8-rep sets. The single-attempt rule is Heuristic. The new TM equals the estimated max because the program's weekly percentages (65-86% TM) are already built on max-style TMs. A deload before testing lets the numbers reflect readiness, not fatigue.
- Goals to score against (Coach, Heuristic; estimated one-rep max, not the weight on the bar). Equivalent 3-rep weights (floor / solid / stretch): squat 220 / 225 / 235, hex bar 310 / 320 / 325, incline bench 160 / 165 / 170. Estimated-max form: squat 250 solid (floor 240), hex bar 350 (floor 340), incline bench 180 (floor 175), bodyweight pull-ups 9-10 reps (floor 8). Baselines today (estimated, not tested): squat 234, hex bar 329, incline bench 171, pull-ups 7.
- Test day ramps (Coach; Heuristic; weights in lb are placeholders for the "good" top set and Colin picks the final weight with the chooser below). Ramp sets are listed as load x reps, with rest in minutes:
  - Back squat (top set 225 x 3): bar x 8 (1), 95 x 5 (1), 135 x 4 (2), 165 x 3 (2), 185 x 2 (3), 205 x 1 (4-5), then the top set.
  - Hex bar deadlift (top set 320 x 3): 135 x 5 (1), 185 x 4 (2), 225 x 3 (2), 255 x 2 (3), 285 x 1 (4-5), then the top set.
  - Incline bench (top set 165 x 3): bar x 8 (1), 65 x 6 (1), 95 x 5 (2), 115 x 4 (2), 135 x 3 (3), 150 x 1 (4-5), then the top set. Spotter or safeties required.
  - Bodyweight pull-ups (no chooser; reps are the result): scapular pull-ups x 10 (1), 3 bodyweight reps (2), 5 bodyweight reps (3), then one set to the last clean rep (full hang at the bottom, chin over the bar, no kipping). Use the same grip setup Colin plans to use from now on and note it.
  - Reaching the last ramp single before the top set triggers the chooser. Pull-ups have no chooser.
  - Pull-up goals (reps): floor 8, good 9-10, stretch 11-12.
- UI notes (Coach supplies the content; Dev decides layout):
  - Once the last ramp set before the top set is checked, show a "Choose your top set" card with three options per lift. Colin taps one and it fills the top-set weight. Nothing is pre-selected or auto-chosen.
  - Top-set options for 3 reps (floor / good / stretch): squat 220 / 225 / 235, hex bar 310 / 320 / 325, incline bench 160 / 165 / 170. Current TMs for reference: squat 235, hex bar 325, incline bench 170.
  - Guide text on the card, same for all three lifts:
    - Stretch: the last ramp single moved fast and smooth, it felt like 4 or more reps were left, depth and form were clean, nothing hurts, and sleep and energy were normal.
    - Good: the last ramp single moved at a normal pace, it felt like 2-3 reps were left, and form was clean.
    - Floor: the last ramp single was slower, it felt like 2 or fewer reps were left, or sleep or energy was poor, or you are sore.
    - Stop rule: any knee or shoulder pain, depth getting shallow, or the bar slowing sharply means stop. Drop to a lighter 5-rep set instead of forcing the 3.
  - The guide text is advice; it never blocks a choice. These cut-offs are Heuristic.
- Data impact: A Week 11 column in the Program tab (or Dev's proposal for how to add a week) and the test exercises as Program rows. Rules tab: `no_increase_weeks` becomes `10,11`. No change to Sets columns. Dev decides how the app shows the estimate.
- Edge cases: Week 11 skipped or shortened (travel, tournament): nothing carries forward; test in Block 2 Week 1 instead. If Colin is off for more than 2-3 weeks after the test, the Coach re-ramps at Block 2 Week 1 from 5-10% below the tested number.
- Risks: A pain flag on a test day overrides the test. Maxing out can mislead if the set was not a true 3RM; the estimate is only as good as the set.
- Rollback: Remove Week 11 from the Program tab; no data to undo.
- Dependencies: Colin confirms the Block 2 start date and what happens between Dec 7 and January. If there is a long gap, Week 11 stays but the Coach re-ramps in Block 2 Week 1.
- Success check: By Dec 13, three lifts and pull-ups have a logged top set and Colin has confirmed training maxes for Block 2.
- Open questions for Colin: answered 2026-11-09. Test Dec 7 - 13; Block 2 starts Dec 14, the Monday after. No gap after testing, so the re-ramp edge case above does not apply.
- Coach decisions made while building (Heuristic; Colin can overrule any of them):
  - Tue and Thu are recovery days (the existing off-day cuff routine). Saturday prehab stays. Calves and shoulder/knee work stay inside the gym days.
  - Test days run the test lift right after the warm-up and primer. Friday's hang clean, front squat and interval finisher are dropped so the hex bar test is fresh. Wednesday drops the clean and jerk, scapular pull-ups, weighted pull-ups and banded negatives (the pull-up test replaces them).
  - "Half the Week 4 volume" = the first 2 sets of each remaining accessory, at the live Week 4 plan values from the Program tab (for example RDL 165 / 175). No verdict chips, offsets or proposals on test-week accessories.
  - Suggested new TM = the Epley estimate rounded down to 5 lbs (conservative).
- Build notes (Dev, 2026-11-09):
  - Week 11 lives in `program.js` (`WEEKS[10]` with `testWeek:true`, and `TEST_WEEK` holding the ramps, top-set options, guide text and kept accessories). No Program tab column was added, so no sheet schema or Apps Script change and Colin cannot edit Week 11 in the sheet. That is the Dev proposal the data-impact line allowed for.
  - `app.js` `buildTestDay`: readiness card (Rough night shows advice only and changes no load), protocol callout, warm-up and primer, ramp rows (checked off with their own rest timer, never logged), the "Choose your top set" card (hidden until the last ramp single is checked; nothing pre-selected), a top-set row (3 reps by default, weight empty until chosen; an unchosen top set saves nothing), and an estimate card (Epley) with an editable TM box and Confirm. Confirming sets the app TM and queues one Maxes row (squat, bench, dl, ohp), the same row the Maxes screen writes. The pull-up test is one rep-logged set saved as `N reps` under `weighted-pull-up` in Week 11.
  - Confirming a new TM also changes the loads the app shows for Weeks 1-10, because those are computed from the TM. This only affects how past weeks display; logged sets do not change.
  - The week picker now reaches Week 11, and the app opens on it from Dec 7. Rules tab `no_increase_weeks` is now `10,11` (read first: it was `10`).
  - Asset `?v=` tags bumped to `20261109b`.
- Tests run (Dev): `node tests/test-week.test.js` (5 pass: Week 11 dates and days, Weeks 1-10 untouched, options and ramps match this item, kept accessories exist and are at most half their Week 4 sets). Existing suites pass (`week8` 5, `sync-helpers` 13). Page-level check in jsdom with the real scripts, run twice (built-in program and Program-tab-shaped program), 20 pass. It covers: Week 10 unchanged; Week 11 ramps, drops and recovery days; half-volume accessories; chooser hidden until the last single with nothing pre-selected; Good fills 225 → estimate 248 and suggested TM 245; 5 reps recomputes (263); an invalid TM is rejected; confirming 240 updates the TM and queues one Maxes row; the Monday save logs one squat row `225×3` in Week 11 with `fall-2026-b1` and no ramp rows; the Wednesday save logs `9 reps` and saves nothing for an unchosen bench top set; choices survive a re-render. The Week 8 page check still passes (11).
- Not verified (needs Colin's phone): chooser and TM box layout and tap targets, the iOS number pad on the TM box, and whether the Maxes row reaches the sheet. Also, the Sunday Dec 13 run will see Week 11 sessions with no Week 12 to propose for. It should propose nothing; Block 2 setup (new block id, start date, program) is a separate item.

### Week 8: one extra set on five lifts
- Status: Building. Approved by Colin 2026-11-09. Built, tested and pushed; not Shipped until Colin has done Week 8 on his phone (Nov 16 - 22).
- Raised by: Colin (asked why Weeks 7 and 8 have identical loads); drafted by Coach
- Problem: Week 8 is labeled "Peak volume" but has the same percentages and sets as Week 7, so nothing in it is higher volume. The label and the numbers disagree.
- Behavior (Week 8 only, Nov 16 - 22):
  - Add one set to each of: back squat (4 -> 5 sets), incline bench (4 -> 5), hex bar deadlift (3 -> 4), Romanian deadlift (3 -> 4), barbell hip thrust (3 -> 4).
  - The extra set uses the same weight and reps as the last planned set that day (for example squat: Week 8 top weight x 6; RDL and hip thrust: the last set's weight x 10).
  - Intensity, reps and every other week are unchanged. No other exercise changes.
  - The extra set is optional. If Colin skips it, that is not a missed set: the Sunday assessment must not hold or flag progression because it was skipped.
- Acceptance criteria:
  - In Week 8 the five lifts show one more set than Week 7, with the weight and reps above. Weeks 1-7 and 9-10 are unchanged.
  - Skipping the extra set leaves the session savable and creates no "missed plan" flag in the Sunday run.
  - The extra set saves and displays like any other set, with its effort rating on the lift unchanged.
- Rationale: A modest volume increase at unchanged intensity is a standard way to build a peak-volume week (Moderate for the general principle that more volume at moderate loads supports hypertrophy and strength; the specific +1 set is a Heuristic). It adds about 25% to squat and bench volume in one week, which should be easy to absorb at RPE 8-9 loads, but it comes right before Thanksgiving week, the deload and the test.
- UI notes: Nothing new. The set appears in the normal set list.
- Data impact: Squat, bench and hex bar come from `program.js` percentages (the arrays for Week 8 each gain one entry). RDL and hip thrust come from the Program tab: add one value to the Week 8 cell (W8) of each row, copying the last value currently in that cell, and read the current W8 cell first because accepted proposals may have changed it. RULES.md step 4 needs one line: the extra Week 8 set is optional for the assessment.
- Edge cases: Offline and sync unchanged. If Week 8 is shortened (travel, illness), drop the extra sets first. If a pain flag appears, the extra set goes.
- Risks: Added fatigue could carry into Week 9 and the test. If recovery is poor (check-in energy "Dragging", pain, or a long volleyball week), skip the extra set.
- Rollback: Remove the extra entry from each lift in Week 8.
- Dependencies: None. Not blocked by the test-week item.
- Success check: Colin completes Week 8 with the extra sets on most lifts and Week 9 loads still hit plan. If Week 9 loads drop, the Coach reverts this for the next block.
- Build notes (Dev, 2026-11-09):
  - Squat and bench `pcts` gain a fifth entry (0.84) and hex bar a fourth (0.82) in `program.js`, so the extra set is the same % TM and 6 reps as the last planned set. RDL and hip thrust: Program tab cells `R37` (RDL) and `R71` (hip thrust) were read first (still `135 / 145 / 155` and `275 / 305 / 340`, no pending Week 8 proposals) and are now `135 / 145 / 155 / 155` and `275 / 305 / 340 / 340`. The built-in defaults in `program.js` match.
  - Making the set truly optional needed more than adding it, because the app saves every box that has a value whether or not its check circle was ticked. New in `app.js`, only for the five Week 8 extra sets (`OPTIONAL_LAST_SET` in `program.js`): the set is labelled "optional"; it is saved only if its check circle is ticked; the RDL and hip thrust "Next week?" chip appears after the three required sets; the progress bar does not wait for it; a skipped extra set cannot count as a PR. Every other set in every other week behaves exactly as before.
  - RULES.md step 4 has the one line saying the extra set is optional and that a proposal's `To` keeps the same number of sets as the plan cell. The scheduled Sunday task keeps its own copy of the procedure and does not read RULES.md, so the same two sentences were added to its prompt (Colin's call to review). The first run that can touch this is Sunday Nov 15, which proposes Week 8 targets from Week 7.
  - Asset `?v=` tags bumped to `20261109a`. No Apps Script change, nothing to redeploy.
- Tests run (Dev): `node tests/week8.test.js` (5 pass: Week 8 percentages and set counts, other weeks unchanged, RDL and hip thrust defaults, which sets count as optional) and `node tests/sync-helpers.test.js` (13 pass). Page-level check in jsdom with the real scripts (11 pass; scratch test, not in the repo because it needs `jsdom`): Week 7, 9 and 10 render the old set counts; Week 8 renders squat 5, bench 5, hex bar 4, RDL 4, hip thrust 4 with only the last set optional; with the extra sets skipped, the squat rows saved are 4 and RDL 3, and the chip shows; ticking an extra set saves it, unticking removes it. One test mistake was caught and fixed in my own test (stale page elements after a re-render), not in the app.
- Not verified (needs Colin's phone): how the "optional" tag looks and whether it crowds the set boxes on a small screen; the real first Week 8 save into Sets; whether the Sunday Nov 15 run keeps the four-value cells.

### Held or untouched weeks fall back to the old plan (Week 8 hip thrust)
- Status: Rejected (superseded 2026-12-11 by "Accessory progression formula with logged reps", which always proposes when the result differs from the plan)
- Raised by: Colin (asked why Week 8 hip thrust is lighter than Week 7); drafted by Coach
- Problem: The Sunday run only writes a weight into the Program cell for the one week it proposes. When it makes no proposal (a "Grind" rating, a pain note, or nothing above plan), the next week keeps the original planned weight. For lifts Colin has been outrunning, that is a drop. Example: hip thrust W6 295/325/365 (rated Right), W7 305/335/375 (rated Grind, "maxing out, struggling to maintain good form"), W8 plan 275/305/340 (the original plan). The run correctly held the weight but nothing carried last week's weights forward, so the plan fell 30-35 lb. The same pattern affects other lifts with no proposal for the week (for example Romanian deadlift, front squat, seated calf raise and most home-day dumbbell work).
- Behavior (suggest-and-confirm, never auto-apply):
  - When the Sunday run holds an exercise (Grind, pain note, or nothing above plan) and the next week's plan is below the last session's weights, it makes a "hold" proposal instead of leaving the old plan: To = last session's weights, Reason names why ("rated Grind: repeat last week's weights"), Colin accepts, edits or declines like any other proposal. It does not write the Program cell until accepted.
  - A hold never proposes a weight above the last session's. If the plan is already at or above last session, no proposal.
  - Deload and test weeks are excluded, and primary lifts and prep groups stay excluded as today.
  - Hold proposals show in the same review sheet and chip, labeled "Hold".
- Coach decision for this week only (until the above ships): Week 8 hip thrust 295 / 325 / 365 (the weights rated Right in Week 6; Week 7's +10 was a Grind with form breaking down). The optional extra set repeats 365. Colin can enter these weights directly in the set boxes; Dev can set the Program cell W8 for `barbell-hip-thrust` to `295 / 325 / 365 / 365` if Colin approves. Week 9 gets decided after Week 8.
- Acceptance criteria:
  - After a session rated Grind, the next Sunday run produces a pending Hold proposal whose To equals that session's weights when the plan would otherwise be lower.
  - No Program cell changes until Colin accepts.
  - An exercise already at or above last session's weights gets no Hold proposal.
  - Week 10 and Week 11 produce no Hold proposals.
- Rationale: A hold means "repeat what you did", not "return to the original plan". Without it the program moves backward whenever the original plan lags actual performance. Heuristic for the rule itself; the underlying principle (do not drop load after a hard week without a reason) is standard practice.
- Data impact: The Sunday run's instructions and RULES.md (Coach-owned wording below); the Proposals tab gains a type or a flag for Hold; the Program tab is unchanged until a Hold is accepted. Dev decides how Hold appears in the UI.
- Edge cases: A pain note on a lift means reduce, not just hold: the Coach decides the amount that week. If Colin already edited the plan by hand for that week, the run must not override it. Missing effort rating is not a hold.
- Risks: More proposals to review each Sunday. Cap the list in the review sheet (Dev's call) and keep Hold items short.
- Rollback: Remove the hold rule from the Sunday run; existing proposals are unaffected.
- Dependencies: None.
- Success check: The week after this ships, no exercise shows a planned weight below what Colin lifted last week unless it is a deload or a Colin-edited week.
- Coach wording for RULES.md step 4: "If an exercise is held, propose the last session's weights for next week as a Hold (pending), unless the plan is already at or above them."

### Read-only lock per saved day, not per week
- Status: Building (built and tested; not Shipped until Colin confirms on his phone)
- Raised by: Colin (2026-11-20; approval is his request)
- Problem: Saving the last lift day (Friday) marked the whole week done and locked every day as view-only. Colin saved Friday of Week 8 early and could no longer log the rest of the week.
- Behavior: A day becomes view-only only when that day has been saved: the Sets tab, or a save still waiting in the outbox, has a row for that week and weekday. Unsaved days in the same week stay editable. Saving no longer marks the week done.
  - Banner on a locked day reads "Friday saved — view only". Old completed weeks keep "Week N completed — view only".
  - The week pill and "Completed" badge show only when all three gym lift days (lower, push-pull, power) are saved, or for old completed weeks.
- Acceptance criteria:
  - With Week 8 Monday and Friday saved, Monday and Friday are view-only; Tuesday, Wednesday and Thursday take input.
  - Weeks 1-7 stay view-only.
  - A save queued offline locks its day right away; nothing about the save changes.
  - Week 8 is not marked Completed until its three gym lift days are saved.
- Data impact: None to the Sheet. Local only: `doneWeeks` in the phone cache is no longer written. Existing entries still lock a week as a whole, but only for weeks before the current calendar week (from the block start date). This week and later weeks lock day by day. Nothing is deleted. Set checks are cleared for the saved day only, not the whole week.
  - 2026-11-20 fix 2: the Sets tab also holds rows from earlier programs that reused the same week labels ("Week 8 Wednesday" on 5/24/2026, "Week 9 Tuesday" on 7/30/2026, converted from the old Log). Those locked this block's Week 8 Wednesday. A saved day now counts only rows from this block: Block column equal to `PROGRAM_BLOCK`, or no Block value and dated on or after `PROGRAM_START` (new in `program.js`, also used for today's week). Next block: change both together.
  - 2026-11-20 fix: the first build kept a whole-week lock for any week below the highest `doneWeeks` entry. On Colin's phone that still locked Week 8, probably from a stray later-week entry written by an old empty save. Switched to the calendar rule above.
- Edge cases:
  - Day saved on another device: locks here after the next sheet refresh.
  - Phone offline with no cached Sets: the day shows editable until history loads.
  - Effort-only saves (no sets) do not lock a day.
  - A day saved with some sets missing is locked with those sets missing. There is no unlock button yet (Colin's call; see decision log).
- Risks: A day saved by mistake (half-filled) is locked. Before this change the same happened to the whole week.
- Rollback: Revert the commit. Old `doneWeeks` entries still exist on the phone, so weeks 1-8 would lock as before.
- Success check: Colin logs the rest of Week 8 without hitting a view-only day.

### Block 2: strength and power, Dec 14 - Feb 21 (test week Feb 22 - 28)
- Status: Building (Dev, 2026-12-11: built, tested and pushed; Program and Rules tabs written; not Shipped until Colin trains Week 1 on it). Was: Ready (Coach, 2026-12-11). Colin answered the open questions the same day and the item moved to Ready on that basis; he can still change any number. Two Coach reviews the same evening: the first corrected the code's default TMs, accessory starting loads, the two new exercises and the holiday Fridays; the second replaced the primary-lift table (the percentage version repeated identical loads in Weeks 5-6 squat and 7-9 hex bar), lowered Week 1 by 5 lb, and fixed the pull-up plan, pec-swap logging, RDL and hip thrust Week 1 math, and old Block 1 proposals; the third smoothed hex bar Week 4, added a Program tab backup, the Block 2 test-week keep list, the Sunday run prompt's proposal filter, and the pec next-morning rule. Dev: build from this version. Block 2 starts Monday Dec 14, so if the build is not ready, Colin trains Week 1 from the table below and the Program tab is updated by hand.
- Raised by: Coach
- Problem: Block 1 built a base (10 reps down to 6 at 65-86% of TM). The Week 11 test set new training maxes: squat 255, incline bench 190, hex bar 365 (a grind single), OHP 115 (not retested). Block 2 turns that base into maximal strength and power with fewer reps at higher intensity, without overloading the right pec insertion that flared in late November.
- Behavior:
  1. **Block setup.** New block id `winter-2026-b2` (Sets `Block` column), `PROGRAM_START` = Mon Dec 14 2026. Ten weeks as in Block 1: Weeks 1-9 train, Week 10 deload (Feb 15 - 21), Week 11 test week (Feb 22 - 28) reusing the Week 11 mechanism. The Coach reissues the Week 11 ramps and Floor/Good/Stretch numbers in Week 10 from the Block 2 TMs.
  2. **Training maxes** (the confirmed Maxes rows): squat 255, bench 190, dl 365, OHP 115. TM stays the estimated max itself, as in Block 1.
  3. **Primary lifts.** The loads below are the prescription (second review, 2026-12-11). Every week either the top set rises or the reps drop; no two weeks repeat the same load for the same reps. Store them in `pcts` as load ÷ TM to 3 decimals (listed under the table); with the current TMs `r5` reproduces the loads exactly, and a later TM change rescales them. Squat and bench: 4 ascending sets (top set minus 15, 10, 5, then the top set); Week 9 is 3 sets (minus 10, 5, top). Hex bar: 3 sets (top minus 20, 10, then the top set). RIR = reps in reserve on the top set (Epley estimate, Heuristic).

     | Wk | Phase | Reps | RPE | Squat | Incline bench | Hex bar | Top-set RIR (sq / bench / hex) |
     |---|---|---|---|---|---|---|---|
     | 1 | Re-entry | 5 | 5-6 | 175 / 180 / 185 / 190 | 125 / 130 / 135 / 140 | 250 / 260 / 270 | 5 / 6 / 6 |
     | 2 | Strength | 5 | 6 | 180 / 185 / 190 / 195 | 130 / 135 / 140 / 145 | 260 / 270 / 280 | 4 / 4 / 4 |
     | 3 | Strength | 5 | 7 | 185 / 190 / 195 / 200 | 135 / 140 / 145 / 150 | 270 / 280 / 290 | 3 / 3 / 3 |
     | 4 | Strength | 5 | 7-8 | 190 / 195 / 200 / 205 | 140 / 145 / 150 / 155 | 275 / 285 / 295 | 2 / 2 / 2 |
     | 5 | Heavy | 4 | 7-8 | 195 / 200 / 205 / 210 | 140 / 145 / 150 / 155 | 285 / 295 / 305 | 2.5 / 3 / 2 |
     | 6 | Heavy | 4 | 8 | 200 / 205 / 210 / 215 | 145 / 150 / 155 / 160 | 290 / 300 / 310 | 1.5 / 1.5 / 1.5 |
     | 7 | Peak | 3 | 8 | 205 / 210 / 215 / 220 | 145 / 150 / 155 / 160 | 295 / 305 / 315 | 2 / 2.5 / 2 |
     | 8 | Peak | 3 | 8-9 | 210 / 215 / 220 / 225 | 150 / 155 / 160 / 165 | 300 / 310 / 320 | 1 / 1.5 / 1 |
     | 9 | Peak doubles | 2 | 8-9 | 220 / 225 / 230 | 160 / 165 / 170 | 310 / 320 / 330 | 1.5 / 1.5 / 1 |
     | 10 | Deload | 5 | 5 | 140 / 155 / 165 | 105 / 115 / 125 | 200 / 220 / 235 | |

     `pcts` (squat / bench / dl), Weeks 1-9; Week 10 stays `.55 .60 .65` for all three:
     - W1 `.686 .706 .725 .745` / `.658 .684 .711 .737` / `.685 .712 .740`
     - W2 `.706 .725 .745 .765` / `.684 .711 .737 .763` / `.712 .740 .767`
     - W3 `.725 .745 .765 .784` / `.711 .737 .763 .789` / `.740 .767 .795`
     - W4 `.745 .765 .784 .804` / `.737 .763 .789 .816` / `.753 .781 .808`
     - W5 `.765 .784 .804 .824` / `.737 .763 .789 .816` / `.781 .808 .836`
     - W6 `.784 .804 .824 .843` / `.763 .789 .816 .842` / `.795 .822 .849`
     - W7 `.804 .824 .843 .863` / `.763 .789 .816 .842` / `.808 .836 .863`
     - W8 `.824 .843 .863 .882` / `.789 .816 .842 .868` / `.822 .849 .877`
     - W9 `.863 .882 .902` / `.842 .868 .895` / `.849 .877 .904`

     - Bench moves in 5 lb steps (2.6% of its TM), so it holds the load twice while the reps drop (Weeks 4-5 at 155, 6-7 at 160). That is deliberate, given the pec. Week 9 doubles at about 90% are the heaviest exposure before the deload and test; they are not a test. No optional extra sets in Block 2 (`OPTIONAL_LAST_SET` empty).
     - **Default TMs in code.** `app.js` line 5 still hard-codes the Block 1 TMs (`squat:235, bench:170, dl:325`). If the phone's cache is cleared, the app falls back to them and every Block 2 load is wrong. Set the defaults to 255 / 190 / 365 / 115. The progress report's `estStartTM` should become the Block 2 starting TMs so gains are measured from Dec 14.
     - **OHP** is not programmed in Block 1 or Block 2; its TM (115) is stored only. Nothing to build.
     - **TM reviews** at the end of Weeks 4 and 8, run by the Sunday scheduled task (Jan 10 and Feb 7, 2027; added to its prompt 2026-12-11). It recommends a TM change (up, hold or down) in the push summary using the hex bar rule below and an Epley-with-effort check for squat and bench; Colin enters any change on the Maxes screen and can ask the Coach. The Feb 14 run reminds Colin to get the Week 11 test numbers from the Coach. No new proposal type is needed. Nothing changes the TM without his entry.
  4. **Pull-ups** (rep-logged, added weight, protocol replaces the Block 1 cue): baseline is 10 bodyweight reps (Week 11, Grind); Block 1 ended at +25 lb x 4. Four sets at the listed load and reps (Program cell per week like `+15×5 / +15×5 / +15×5 / +15×5`; Colin still logs reps); every week either the load or the reps go up: W1 +15 x 5, W2 +20 x 5, W3 +25 x 4, W4 +25 x 5, W5 +30 x 4, W6 +30 x 5, W7 +35 x 3, W8 +35 x 4, W9 +40 x 2, W10 bodyweight 2 x 5. If any set falls 2 or more reps short, repeat that week's load the next week instead of moving on (Coach applies it by hand). The Sunday run keeps skipping pull-ups (rep-logged); the Coach adjusts by hand.
  5. **Right pec rules.** Incline bench is gated by pain, not only by the table. Before each bench day Colin rates the pec 0-10. Pain 3 or less during the warm-up and the sets: run the table. Pain above 3 during the session, or pain still there the morning after the last bench day: swap the day's bench for neutral-grip DB floor press (4 x 8, moderate effort) and tell the Coach. The landmine press already in the session stays as it is. The pec rating goes in the incline bench note as `pec N/10` (do not use the word "pain" for 0-3, so the Sunday run's pain check is not tripped by a routine rating).
     - **Logging a swap (Dev).** Bench history must not show sets that were not done. Add an optional "Bench swap: DB floor press" row under incline bench on Wednesday, empty by default, saved only if filled. Because unticked boxes with a value are currently saved (Backlog), filling the swap row must stop the bench row from saving that day. Dips are dropped for Block 2 until Colin reports 0-1/10 pec pain on two bench days in a row (earliest Week 3). Return plan: dips replace the landmine press in the same slot. Stage 1 (2 weeks): medium band, 3 x 8, stop with the upper arm at parallel. Stage 2: lightest band, same depth. Stage 3: bodyweight. Move up a stage only if the next morning's pec is 0-1/10; any rating above 3 sends dips back out and the landmine press returns. The Coach tells Dev when to switch (one Program-cell change per stage).
  6. **Accessory changes.** Everything else keeps its Block 1 slot, order and increments (Increment values are unchanged). Only these change:
     - Dips (Wednesday) become **single-arm landmine press**, 3 x 8 per arm, superset B with lat pulldown (dips' slot). Plan cell `25 / 25 / 25` (plate on the sleeve), Increment 5. Colin may edit Week 1. New exercise id needed.
     - Floor DB fly (home upper) becomes **neutral-grip DB floor press**, 3 x 12, superset A with lateral raise. Plan cell `30 / 30 / 30` (per hand), Increment 2. The floor stops the elbow so there is no deep pec stretch. New exercise id needed.
     - RDL and hip thrust go from 3 x 10 to **3 x 8**. Week 1 is a re-entry week like the primary lifts: 90% of the last full Block 1 session, rounded to the nearest 5 lb (RDL Week 9 185 / 205 / 245 → **165 / 185 / 220**; hip thrust Week 9 305 / 335 / 375 → **275 / 300 / 340**). Week 2 onward starts at the Block 1 Week 9 loads (RDL 185 / 205 / 245, hip thrust 305 / 335 / 375) and the Sunday run progresses from there.
     - **Starting loads for every other accessory** (Dev must not invent them): Week 1 = 90% of the last Block 1 full-week session (Week 9, or the latest week logged before Week 10), rounded to the nearest 5 lb (dumbbells: the nearest dumbbell at or below); bodyweight, band and rep-logged cells copy unchanged. Weeks 2 - 9 = the last Block 1 full-week load (flat); the Sunday run proposes increases on top. Week 10 deload = 2 sets at about 80% of Week 9's plan. If an exercise was not logged in Block 1 Weeks 7 - 9, copy its Block 1 Week 9 Program cell.
     - **Flat plans.** Weeks 2 - 9 are flat, so the Sunday run must propose whenever its result differs from the plan. That is handled by "Accessory progression formula with logged reps" (Ready), which replaces the Hold item.
     - Single-arm DB clean and jerk stays on Wednesday as in Block 1 (it was dropped only for the test week).
     - **Friday finish reordered, and a gym Bulgarian split squat added** (Colin's idea, approved 2026-12-11). After the hex bar: superset A = barbell hip thrust + seated calf raise; superset B = **DB Bulgarian split squat** + landmine rotation (new pairing, last in the session). Bulgarian split squat: 2 x 8 per leg, effort about 7 (2-3 reps left, never a Grind), rear foot low as in the home cue. Plan cell `30 / 30` (per hand), Increment 5; Week 1 the same (no 90% rule, it is new at this load). It uses a new gym exercise id, separate from the home `db-bulgarian-split-squat`, so home and gym loads do not mix. Knee rule: knee pain above 3/10 during the set means stop and note it; the Coach decides the next week. The home Bulgarian split squat stays a Tuesday bonus.
     - Hang clean 4 x 3, front squat 3 x 5, hip thrust, landmine rotation, calves, core and prehab: unchanged sets and reps. Hang clean is exempt from the 90% Week 1 rule (speed decides its load, as in Block 1): copy its Block 1 Week 9 Program cell.
     - **Block 2 test week (Week 11).** `TEST_WEEK.keep.pushPull` lists `dips`; in Block 2 replace it with the landmine press id (2 sets). `keep.power` adds the gym Bulgarian split squat (1 set). The Coach supplies new ramps, Floor/Good/Stretch options and goals in Week 10.
  7. **Holiday weeks** (W2 Dec 21 - 27, W3 Dec 28 - Jan 3): no travel planned, so no change to the plan. Dec 25 and Jan 1 are Fridays (hex bar day). If the gym is closed or on holiday hours, Colin moves Friday's session to Saturday and does Saturday's prehab on Sunday. If a session is missed, it is skipped, not made up, and the Sunday run must not treat a skipped session as a missed set.
  8. **Old proposals (Dev, and Coach for the Sunday run).** Proposals are matched by week number only (`proposals.js` `proposalFor`, `openProposals`), and Block 2 reuses Weeks 1-11. A Block 1 proposal (the Sheet has a declined Week 6 one) would show on the Block 2 plan for that week, and an accepted one would replace it. The app ignores proposals created before `PROGRAM_START`. Do not delete the rows.
     - The Sunday run's scheduled-task prompt has the same gap in three places: it expires "pending proposals for past weeks" by week number, it skips an exercise if "a pending proposal for that exercise/week already exists" (a Block 1 leftover would block a Block 2 proposal), and it applies accepted proposals by week. The Coach updates the prompt (and RULES.md) to consider only proposals created on or after `block_start`, before the Dec 20 run. The prompt also gets the Hold rule if Colin approves that item.
  10. **Home days: minimum plus bonus** (Colin approved 2026-12-11; he wants to keep home days but will not hit every one). Each home day has a short required minimum (about 10 minutes); everything else is optional bonus work.
     - Home lower (Tuesday) minimum: Spanish squat hold (both sets), Swiss ball leg curl (first 2 sets), single-leg calf raise (first 2 sets).
     - Home upper (Thursday) minimum: pull-up practice (all 3 sets), neutral-grip DB floor press (first 2 sets), band pull-apart (both sets).
     - Everything else on those days, and the remaining sets of the minimum exercises, is bonus.
     - App: label the minimum exercises "Minimum" and the rest "Bonus". Bonus sets behave like Week 8's optional extra sets: saved only if ticked, the progress bar and verdict wait only for the minimum, and the day counts as done when the minimum is saved.
     - Sunday run: a missing home session is not a missed set and never causes a hold. Unlogged bonus sets are not missed sets. Bonus exercises are still progressed from whatever was logged.
     - Coach: count home days with the minimum logged at the Week 4 review. Under half: fold the minimum work into the gym days for Weeks 5-9.
     - Rationale: tendon loading (knee, cuff) and pull-up practice depend on frequency more than load (Moderate for tendon loading; the choice of exercises and set counts is Heuristic). A short session done beats a full one skipped.
  11. **Sunday assessment.** Rules tab: `current_block` = `winter-2026-b2`, `block_start` = 2026-12-14, `no_increase_weeks` = `10,11` (Block 2 uses the same week numbers). Everything else as in RULES.md.
- Rationale: A hypertrophy-strength base followed by a lower-rep, higher-intensity block is the standard sequence for building maximal strength; periodised programmes beat non-periodised ones for maximal strength (Moderate, meta-analytic evidence). The percentages come from the Epley reps-to-failure relationship, aimed at about 5 reps in reserve in Week 1 and never below about 1 (Heuristic: Epley is individual and loosest for the hex bar single). The plan is written as loads, not round percentages, because 5 lb rounding turned 1-2% weekly steps into repeated weeks. The 70-76% re-entry week and the 20 lb (squat, bench) and 40 lb (hex bar) TM jumps are why Weeks 1-3 are deliberately conservative: the new TMs are test-day numbers after a deload. Pull-up loads are a Heuristic extension of Block 1 (+25 x 4) and the 10-rep test.
- Limits and assumptions: the hex TM of 365 comes from one grind single, while Block 1 Week 9's 305 x 6 for four sets, rated Right, suggests more (Epley about 366 before any reps in reserve). Hex TM rule at the Week 4 review (Colin approved 2026-12-11): if the Week 2 and Week 3 hex top sets were both rated Easy or Right with all reps done, raise the hex TM to 380 (Weeks 5-9 rise about 15 lb through the stored `pcts`); if either was a Grind or missed reps, keep 365; if the Week 3 sets felt above RPE 8 with form slipping, lower to 355. Colin enters the change on the Maxes screen. The bench TM of 190 comes from 4 reps at 170, an Epley estimate beyond 3 reps. A bench TM change is never made while the pec is symptomatic.
- UI notes: none beyond the two new exercises and the new pull-up cue text. The pec rating is a one-line note in the session Feedback, not a new field.
- Data impact: before rewriting, Dev copies the Program tab to a new tab `Program fall-2026-b1` (values only) so Block 1's plan is kept; then Program tab weeks W1-W10 are rewritten (Coach-supplied values, Dev writes them); two new exercise ids; `PROGRAM_BLOCK` / `PROGRAM_START` changed; Rules tab values updated. No schema change. Block 1 data stays under `fall-2026-b1`.
- Edge cases: Block 2 start slips (illness, travel): shift all dates, keep week numbers. A missed week: repeat it, do not skip ahead. Week 11 skipped: test in Block 3 Week 1 instead.
- Risks: heavier loads than Block 1 from the higher TMs; a recurring pec flare; hex bar and bench TMs derived from non-standard top sets.
- Rollback: tag the repo before the change; restore the Program tab from `Program fall-2026-b1` and switch `PROGRAM_BLOCK` / `PROGRAM_START` back.
- Dependencies: the Week 11 test-week code is reused; the accessory formula item (Ready) governs Sunday proposals from Dec 20.
- Success check: By Week 4 all four Block 2 primary lifts are logged weekly with effort ratings; by Week 8 the Coach's TM review shows squat and hex up or held with no pec flare above 3/10; Week 11 shows squat 270+, hex 380+, incline bench 195+ (Heuristic goals), and 11-12 bodyweight pull-ups.
- Open questions for Colin: answered 2026-12-11. No travel over the holidays, no tournaments between Dec 14 and Feb 21 (deload stays in Week 10), and his gym has a landmine attachment (landmine press stays in).
- Dev build notes (2026-12-11):
  - **Switch-over.** The block is picked by date (`BLOCKS` in `program.js`). Until Sun Dec 13 the app stays on Block 1 (saves tagged `fall-2026-b1`, today = Week 11). From Mon Dec 14 it is Block 2: saves tagged `winter-2026-b2`, today = Week 1. On the first open in Block 2 the phone moves Block 1's per-week notes (typed inputs, ticks, effort taps, readiness, check-ins, progression offsets, done weeks) into `archive.fall-2026-b1` in its cache (nothing deleted) and sets the TMs to 255 / 190 / 365 / 115 once. A TM entered on the Maxes screen after that is kept.
  - **Sheet.** `Program fall-2026-b1` is a full copy of the Block 1 Program tab (checked cell for cell). Program rows rewritten for W1 - W10; Rules tab `current_block` = `winter-2026-b2`, `block_start` = 2026-12-14 (`no_increase_weeks` was already `10,11`). Sunday prompt and RULES.md are the Coach's.
  - **Primary lifts.** `pcts` reproduce the load table exactly at 255 / 190 / 365 (checked for all ten weeks).
  - **Accessory starting loads, as applied** (Week 1 = 90% of the last logged Block 1 week, Week 2 - 9 = that week, Week 10 = first two sets at 80%): leg press 205/245/280 then 225/270/310; standing calf (bb) 230 then 255; chest-supported row 50/55/55/60 then 60/65/65/70; lat pulldown 105/115/120 then 115/125/135; DB lateral raise (Wed) 15 then 20; standing calf (Wed) 235 then 260; front squat 120/130/130 then 135/145/145; seated calf 160 then 180; single-arm DB clean and jerk 40/45/55 then 45/55/65; hang clean 145 x 4 (exempt). RDL and hip thrust as written above.
  - **Choices Dev made where the rule was not exact; Coach please check:**
    - Gym dumbbells "nearest at or below" assumes 5 lb steps.
    - Home rows were not logged in Weeks 7 - 9, so they copy their Block 1 Week 9 cell for Weeks 1 - 9. Home DB lateral raise and home band external rotation share an id with gym exercises, so the gym logs were not used for them. Home Week 10 uses Block 1's own Week 10 cell (first two sets), which was already a deload of the same loads. Neutral-grip DB floor press Week 10: 22 / 22 (80% of 30 = 24, rounded down to a weight already used at home).
    - Seated calf raise: Week 9 was logged at 180 (Week 8 at 225), so by the rule Week 1 = 160 and Weeks 2 - 9 = 180.
    - Facepull: Week 9 was logged as the green band, so it stays `grn`, although the test week logged 50 / 60.
    - Banded negative pull-ups: left out of Block 2 (they belonged to the Block 1 pull-up protocol this replaces).
    - Conditioning finisher: keeps Block 1's week-by-week cells (none in Weeks 1 - 2, 6 - 8 rounds after).
    - New cues and day callouts are short factual text from this item; the Coach can reword them in the Program tab.
  - 2026-12-11 fix: Block 2's weeks were on screen before Monday but still carried Block 1's "Completed" marks, saved-day locks and typed values. Each week now belongs to a block (`blockForWeek`): before Dec 14 only the current test week is Block 1; Weeks 1 - 10 are Block 2 (their own saves, locks and tag). On the first open, Block 1's notes for every week except the test week move to the phone's archive; the rest follow on Monday. Proposals made before Dec 14 are hidden now, not only from Monday.
  - 2026-12-11 review fixes: (1) the "Last time … Drop N" suggestion compared Block 2's plan with the Block 1 test week (RDL would have said "Drop 45"); suggestions now ignore last-time data from before the week's block started (the "Last:" line still shows it). (2) The bench swap row now also shows in the deload week. (3) A swapped-out bench no longer counts toward PR detection. (4) The orange "current week" dot was fixed on W1 since Block 1; it now follows today's week.
  - **Pec swap row.** Wednesday shows "Bench swap: DB floor press" (4 empty sets) under incline bench. Any value typed there stops that day's incline bench sets saving.
  - **Home days.** Minimum exercises carry a "Minimum" badge and their bonus sets a "bonus" tag; other exercises carry "Bonus". Bonus sets save only when ticked.
  - **Pull-ups.** Cells like `+15×5` show the load as the label and "5 reps" as the hint in the empty reps box.
  - **Old proposals.** The app ignores proposals created before the current block's start date (rows stay in the sheet).
  - **Week 11.** `TEST_WEEK` still holds Block 1's numbers; Week 11 shows a note saying so until the Coach reissues them. The keep list now has the landmine press (2 sets) instead of dips, and the gym Bulgarian split squat (1 set).
  - **Rollback.** Revert the commits after `9abc02b`, copy `Program fall-2026-b1` back over Program, and set the Rules tab back to `fall-2026-b1` / 2026-09-28. (A git tag could not be pushed from here.)

### Volleyball log: choose the date (log a past session)
- Status: Building (Dev 2026-12-11: built, tested, pushed; not Shipped until Colin logs a past session on his phone). Was: Ready (Colin asked for it 2026-12-11)
- Raised by: Colin; written by Coach
- Problem: `saveVBSession` always stamps today's date, so a session Colin forgot to log can only be saved as if it happened today. The Coach uses VB Sessions to judge playing load against lifting, and a wrong date puts the load in the wrong week. The last logged session is Sep 2.
- Behavior: The volleyball logger gets a date field, defaulting to today, that can be set to any day in the past 30 days (no future dates). The saved row uses that date. Nothing else about the logger changes.
- Acceptance criteria:
  - Opening the logger shows today's date; saving without touching it behaves exactly as now.
  - Choosing a past date saves the row with that date in the VB Sessions tab, and the activity feed shows it on that day.
  - A future date or a date more than 30 days back cannot be saved.
- Rationale: Heuristic. Playing load only helps the Coach if it lands in the right week.
- Dev notes (2026-12-11): a date field at the top of the logger, today by default, limited to the last 30 days (the Save button stays off for any other date). The row's Date column is the chosen day.

### Accessory progression formula with logged reps (replaces the step rule and the Hold item)
- Status: Building for part 1 (Dev 2026-12-11: reps boxes built, tested, pushed). Parts 2-5 are the Sunday run (Coach: RULES.md and the scheduled-task prompt). Was: Ready (Colin approved 2026-12-11: "do formula with adding rep count")
- Raised by: Colin; written by Coach
- Problem: The Sunday run adds 2 / 1 / 0 increments for Easy / Right / Grind. The step sizes are arbitrary, a Grind produces no proposal, and "propose only if above the plan" lets the next week fall back to an old, lower plan (the Week 8 hip thrust). Accessories log weight only, so the run assumes every planned rep was done.
- Behavior:
  1. **Log reps on loaded accessories (Dev).** Every accessory that has an Increment and a numeric plan gets a reps box beside each weight box, like the primary lifts (`lift-input-reps`), prefilled with the planned reps from the exercise's `meta` ("3 × 8" → 8; "8 ea" → 8). Colin changes it only when he got fewer or more. Save `Value` as `weight×reps` and fill the Sets `Weight` and `Reps` columns, as the primary lifts do. Bodyweight, band, timed and rep-logged exercises are unchanged.
  2. **Formula (Sunday run), for exercises whose planned reps are 6 - 12.** Use the session's top (heaviest) set: weight `w`, reps done `r` (logged; if missing, the planned reps), planned reps `R`.
     - Reps in reserve felt (`RIR_felt`) from the effort rating: Easy 4, Right 2, Grind 0; no rating counts as Right.
     - Estimated max: `e = w × (1 + (r + RIR_felt) / 30)`. Next top set: `w_next = e / (1 + (R + 2) / 30)` (target 2 reps in reserve).
     - Adjust: Right with all reps done (`r ≥ R`) adds one Increment on top (the overload step, since the formula alone returns the same weight). Easy is never less than +1 Increment. Grind is never less than −1 Increment.
     - Cap the change at ±`max_jump_pct` (10%) of `w`. Round to the nearest Increment.
     - Apply the same change in pounds to every set in the plan cell, keeping its shape (e.g. 185 / 205 / 245 with +10 → 195 / 215 / 255). The `To` keeps the plan's number of sets.
     - Worked examples (hip thrust, 3 × 8, top set 375, Increment 10): Right, 8 reps → 385. Easy, 8 reps → 390. Grind, 8 reps → 360. Right but 6 reps → 360.
  3. **Exercises with planned reps above 12** (lateral raises, face pulls, most calf work) keep the old rule: Easy +`easy_steps`, Right +`right_steps`, Grind repeat the last weights. Epley is unreliable that high.
  4. **Always propose when the result differs from next week's plan**, up or down (replaces "only if above what the plan already says"). This removes the fall-back problem: a Grind or a missed rep gives a "repeat" or "reduce" proposal instead of silence. Exception: after Block 2 Week 1 (the re-entry week at about 90%), propose only increases, so the planned Week 2 loads are not pulled down.
  5. **Pain note on an exercise:** propose repeating the last weights, flag it "pain: Coach to review", and the Coach decides any reduction that week. A missed set (fewer sets logged than planned, not counting bonus or optional sets) proposes repeating the last weights.
  6. Proposals stay suggest-and-confirm: nothing changes until Colin accepts, edits or declines.
- Rationale: Autoregulating load from reported effort is a reasonable approach (Moderate evidence for RPE/RIR-based autoregulation versus fixed steps). The Epley conversion between reps and load is standard but individual and loosest above about 10 reps, on machines and on small muscles (Heuristic for accessories). The effort-to-RIR mapping (Easy 4, Right 2, Grind 0) and the 2-RIR target are Heuristic; the Coach can tune them after Block 2 Week 4.
- UI notes: one reps box per set, prefilled, so a normal session adds no taps.
- Data impact: Sets `Value` / `Weight` / `Reps` already exist; accessories start filling `Reps`. No schema change. RULES.md step 4 and the scheduled-task prompt change (Coach).
- Edge cases: reps box cleared → use planned reps; reps typed higher than planned → counts (fewer reps in reserve than it looks, so it pushes the load up); a plan cell with one value; dumbbell exercises round to the Increment (2 or 5). Until Dev ships the reps box, the run uses planned reps.
- Risks: more proposals each Sunday, including reductions. Wrong RIR mapping for Colin: watch whether Easy/Grind proposals feel right in Weeks 1-4.
- Rollback: revert RULES.md step 4 and the prompt to the step rule; the reps box can stay.
- Dependencies: Block 2 setup; proposals filtered to the current block.
- Success check: by Block 2 Week 4, no accessory is planned below what Colin lifted the previous week unless the run proposed a reduction he accepted, and accessory top sets trend up.
- Supersedes: "Held or untouched weeks fall back to the old plan (Week 8 hip thrust)", which is closed as folded into this item.
- Dev notes (2026-12-11): a reps box sits beside each weight box when the exercise has an Increment and the set's plan is a plain number. Planned reps come from the "Sets × reps" column ("3 × 8", "8 ea", "2 × 8 per leg"). Saved as `weight×reps` (Weight and Reps columns filled); a cleared box saves the planned reps. Single-arm DB clean and jerk has no Increment, so it gets no reps box. Home Bulgarian split squat (`8 ea`) and home band external rotation (`15 ea`, plan in lb) do get one.

### In-app guide: how to rate and log
- Status: Building (Dev 2026-12-11: built, tested, pushed; not Shipped until Colin opens it on his phone). Was: Ready (Colin asked for it 2026-12-11)
- Raised by: Colin; content by Coach
- Problem: Block 2 asks Colin to give effort ratings, log reps, rate the pec, use Minimum/Bonus on home days and review Sunday proposals. The rules live in SPEC.md and chat, not in the app.
- Behavior: One "How to rate and log" page, reachable in one tap from the menu, plus a small "?" beside the effort chips that opens it at the Effort section. Plain text, works offline (cached like the rest of the app). Dev chooses layout; the Coach owns the wording below and changes it only through this item.
- Content (use as written):
  - **Effort (Easy / Right / Grind)** — rate the hardest set of the exercise.
    - Easy: 4 or more reps left. Bar speed stayed fast.
    - Right: about 2-3 reps left. Hard but clean.
    - Grind: 0-1 reps left, slow reps, or form slipped.
    - Not sure? Pick Right. Sunday uses this rating to set next week's weight: Easy goes up more, Right goes up a little, Grind comes down a little.
  - **Reps** — the box is filled with the planned reps. Change it only if you did more or fewer. Fewer reps lowers next week's suggestion; more raises it.
  - **Notes** — anything worth knowing next week: a form issue, a swap, how a joint felt. Writing "pain" flags the exercise for the Coach.
  - **Pec rating (incline bench note)** — write `pec N/10` every bench day.
    - 0-3 during warm-up and sets: run the plan.
    - Above 3, or still sore the morning after the last bench day: swap to DB floor press (fill in the swap row) and tell the Coach.
    - Two bench days in a row at 0-1: dips can start coming back.
  - **Knee** — Bulgarian split squat or any lower lift above 3/10 knee pain: stop the set and note it.
  - **Home days: Minimum and Bonus** — Minimum takes about 10 minutes and counts as a full session. Bonus is optional. A skipped home day is never a missed session.
  - **Sunday suggestions** — every Sunday night the app suggests next week's accessory weights. Accept, edit or decline each one; nothing changes until you do. A suggestion can go down after a Grind or missed reps; that is on purpose.
  - **Check-ins** — answer honestly; a poor recovery answer makes the Coach hold or trim the next week.
  - **Volleyball** — log every session, with how it felt and any pain. Forgot one? Pick the date it happened.
  - **Test week (Week 11)** — pick Floor, Good or Stretch from how the last warm-up single moved: fast and smooth = Stretch, normal = Good, slow or tired = Floor. Stop on any pain or failing form.
- Acceptance criteria:
  - The page opens from the menu and from the "?" beside the effort chips, with no network.
  - The text matches this item.
  - Opening and closing it does not change or lose anything typed in the session.
- Rationale: Ratings only drive good suggestions if they are given the same way every time (Heuristic).
- Dev notes (2026-12-11): a fifth "Guide" button in the bottom menu; a "?" beside every Felt row opens it at Effort. The text is part of the page, so it works offline. Screens are only hidden, so nothing typed is lost.

### Block 2 Week 11 still shows Block 1's test numbers
- Status: Ready (Coach, 2026-12-27; Colin found it)
- Raised by: Colin
- Problem: `TEST_WEEK` in `program.js` still holds Block 1's ramps, Floor/Good/Stretch options and goals (hex bar options 310 / 320 / 325, "Goal (estimated max): 350 solid · 340 floor. Today about 329"). In Block 2 the Week 11 cards show these, which read as Block 2's targets and sit below Colin's current hex max of 365.
- Behavior: Until the Coach supplies Block 2's test numbers (planned for Week 10, Feb 15 - 21), Week 11 shows the test-week layout with no weights, options or goals, and one line on each test card: "Block 2 test numbers arrive in Week 10." No Block 1 test numbers appear anywhere in Block 2. When the Coach's numbers land, they replace that line.
- Acceptance criteria:
  - Opening Block 2 Week 11 shows no weight, option or goal from Block 1.
  - Block 1's Week 11 history and saved test results are unchanged.
- Rationale: A plan should never show a target below the athlete's current max (Heuristic).

## Backlog / ideas
- Unticked sets are saved as if done: `saveSession` collects every set box that has a value, whether or not its check circle was ticked, so a set skipped on the day but still showing its planned weight is logged as performed. The Sunday assessment then reads that planned weight as the actual one. Week 8's optional extra sets are the only case handled so far. Needs a decision from Colin and the Coach (save only ticked sets, or warn on unticked ones) before any change, because it alters what gets logged for every exercise. (Raised by: Dev)
- Sets tab Block column: the app writes `fall-2026-b1` as a 12th column, but the live Sets header and all 1,836 rows stop at column 11 (Save ID). The deployed Apps Script is probably older than `apps-script/Code.gs`, and RULES.md step 4 (`block_start`) may have no Block data to filter on. Needs Colin to compare the script in the Apps Script editor. (Raised by: Dev)
  - Coach check 2026-10-13: `?tab=__meta` returns version 3, so the new script is live. The Sets header row still ends at Save ID because no Sets save has happened since it was deployed. The Block header is added by the first Sets save after a workout. Dev to confirm after Colin's next session; until then RULES.md `block_start` (date-based) is the filter that works.
- Sheet endpoint is readable by anyone with the URL: `doGet` in Code.gs has no check and `SHEET_URL` is in the public repo, so training, VB notes and pain notes are exposed. Not confirmed live (Dev's fetch failed). Fixing it needs a decision from Colin first. (Raised by: Dev)
  - Coach view: pain notes and VB sessions are in that data, so this is worth fixing, but it is Colin's decision on trade-offs. Not blocking any training work.
- Sunday assessment and pull-ups: the Sunday run skips pull-ups today only because they have no Increment and a non-numeric plan. If someone adds an Increment to a pull-up row in the Program tab, the run could read `6 reps` as a weight of 6. The Coach's rule is that it must not read rep counts as weight; suggest adding a "skip rep-logged exercises (weighted-pull-up, pull-up-practice-doorframe-bar, banded-negative-pull-up, scapular-pull-up)" line to RULES.md step 4. RULES.md is the Coach's file, so Dev has not changed it. (Raised by: Dev)
- Last-session performance for rep-logged exercises, after the pull-up item and the Coach's answers.

- Day strip colors are left over from an older program (Wednesday is coloured as a volleyball day, Saturday as a pump day). Cosmetic. (Raised by: Dev, 2026-12-11 review)
- Unticked home-day minimum sets still save (same as the backlog item above): a home day saved without doing it logs the prefilled BW sets. Same decision covers it. (Raised by: Dev, 2026-12-11 review)

### Bug: accepting a proposal didn't change the weights shown (fixed 2026-12-29)
- Status: Building (fixed, tested, pushed; Shipped once Colin sees an accepted change update his boxes)
- Raised by: Colin (2026-12-29: Week 3 landmine press accepted 40 / 45 / 45, boxes stayed at 30)
- Cause: Accept only replaced a box still showing the proposal's "From" value (the Program plan, 25). The box showed 30 because the in-app "Progression earned: +5" bump was already in it, so nothing matched. Same for every exercise with an earned bump (lat pulldown too). After a full reload the accepted numbers did show, unless the box held a typed value.
- Fix: each box remembers what the app put in it; Accept and Undo replace any box still showing that, and never a typed value. Undo goes back to the plan plus the earned bump.
- For the Coach: two progression systems now overlap. The in-app "Progression earned" bump (Block 1's Clean chips) and the Sunday proposals both raise accessories; an accepted proposal replaces the bumped numbers for that week, but in later weeks the bump stays on top of the Program plan. Worth deciding whether the in-app bump should stop in Block 2.

## Decision log
| Date | Decision | Why | Revisit when |
|------|----------|-----|--------------|
| 2026-10-13 | Adopted the Coach + App Dev two-role workflow with SPEC.md as the handoff | Separate training decisions from implementation; keep a shared record | After the first few weeks of use |
| 2026-10-13 | Colin approved building Gap A (empty saves block the outbox) first, then the pull-up reps item | The audit found Gap A; the pull-up change adds another way to skip sets, so the outbox fix goes first | After Colin's first real session on the new version |
| 2026-11-09 | Add one extra set on squat, incline bench, hex bar, RDL and hip thrust in Week 8 only | Week 8 is labeled Peak volume but matched Week 7; Colin approved | After Week 9 loads are logged |
| 2026-11-09 | Test week Dec 7 - 13; Block 2 starts Dec 14 (earlier than the January plan) | Colin's call; no gap after testing, so no re-ramp | When Block 2 is drafted |
| 2026-11-09 | Week 11 is defined in program.js, not as a Program tab column | One-off week; avoids a sheet schema change and an Apps Script redeploy | If test weeks become a regular block feature |
| 2026-12-11 | Block 2 switches over by date on Dec 14; old phone notes archived, TMs set once | Week numbers restart, so Block 1's per-week phone data would land on Block 2's weeks | If a block start slips |
| 2026-11-20 | Read-only lock moves from the whole week to each saved day | Colin saved Friday early and lost editing for the rest of Week 8 | If Colin needs to correct a saved day (an unlock option would be a new item) |
| 2026-11-09 | Week 8 extra sets are saved only when ticked; the Sunday assessment ignores them | Otherwise a skipped extra set would be logged as done and, for RDL and hip thrust, read as a missed set | After Week 8, with the unticked-sets backlog item |
| 2026-12-11 | Block 2 proposal: strength and power, TMs squat 255 / bench 190 / hex bar 365 / OHP 115, starts Dec 14 | Week 11 test set new TMs; the right pec flare adds a pain gate for bench and removes dips | TM reviews in Weeks 4 and 8 |
| 2026-12-11 | Accessory progression by formula (effort as reps in reserve, Epley) with logged reps; always propose when different from plan | Colin asked for science behind accessory loads; also fixes the fall-back-to-old-plan problem | Block 2 Week 4 |
| 2026-12-11 | Readiness gates (hold increases on Worse knee/shoulder, Dragging energy, volleyball spike) cancelled | Colin's call; pain notes and Grind ratings still drive holds and reductions | If recovery check-ins stay poor in Block 2 |
| 2026-12-11 | Not adding jump tracking, volleyball effort x minutes, or a season plan for now | No reliable jump measurement; load detail not worth the taps; no tournament calendar yet | When a season calendar exists |

## Gym friction log
Real-world annoyances or failures. Each may become an item above.
- 2026-10-13: Pull-up set boxes show the planned weight (`BW`, `+10`) but Colin logs reps; the text has to be cleared before typing. See "Log pull-ups as reps, not weight". 
