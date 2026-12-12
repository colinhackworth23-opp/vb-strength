# Sunday assessment rules

Runs Sundays ~7:45 pm Chicago as a scheduled task. Tunable numbers live in the sheet's **Rules** tab; this file is the procedure.

1. Read Rules. If `enabled` is FALSE, write only the heartbeat row.
2. Back up: copy the Program tab values into a note in the run summary (before/after is also kept in **Program history**).
3. Apply: for Proposals whose latest status is `accepted`/`edited`, write `To` into Program cell W{week} for that exercise, add a row to Program history, append an `applied` row. Pending proposals for past weeks become `expired`.
4. Assess the most recent session per exercise (Sets rows on/after `block_start`):
   - Skip primary lifts, warm-up/primer/cooldown/prehab groups, exercises without an Increment, ids appearing in more than one Program group, non-numeric plans, and the no-increase weeks.
   - Only Sets rows and Proposals dated on/after `block_start` count. Older proposals are ignored (never expired, applied, or treated as "already pending").
   - Planned reps 6-12 (from the exercise's `meta`): use the top set's weight `w` and reps `r` (Reps column; planned reps if blank), planned reps `R`, RIR felt Easy 4 / Right or blank 2 / Grind 0. `e = w × (1 + (r + RIR)/30)`; `w_next = e / (1 + (R + 2)/30)`. Right with r ≥ R: +1 Increment. Easy: at least +1 Increment. Grind: at least -1 Increment. Cap ±`max_jump_pct` of `w`; round to the Increment; shift every set of the plan cell by the same pounds.
   - Planned reps above 12: Easy +`easy_steps`, Right/blank +`right_steps`, Grind repeat the last weights.
   - Pain in the note: propose the last weights, Flags "pain: Coach to review". Fewer sets logged than planned (not counting optional or bonus sets): propose the last weights.
   - Propose whenever the result differs from next week's plan, up or down. Exception: after Week 1 of a block that starts with a re-entry week, propose increases only.
   - Week 11 is the test week (no Program tab column; defined in `program.js`). It is in `no_increase_weeks`, and its top sets and half-volume accessories are not normal progression: never use them to hold or propose.
   - Week 8 has one optional extra set (the last set) on RDL and hip thrust. It is not a planned set for the assessment: judge "any set below plan" on the first three sets only, and never hold or flag because the extra set is missing. A proposal's `To` keeps the same number of sets as the plan cell it replaces, so the optional extra set is never dropped.
5. Append `weight` proposals (status `pending`, source `sunday-run`) with Reason, Last week, Flags; append a `run` heartbeat row.
6. Read decline reasons/notes from the past week and mention anything notable in the summary.
