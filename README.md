# VB Strength

Beach volleyball strength program, as a home-screen web app. Live at
`https://colinhackworth23-opp.github.io/vb-strength/vb-strength-app.html`.

## Files

| File | What it is |
|---|---|
| `vb-strength-app.html` | The page (the home-screen URL — keep this name) |
| `app.css` | Styles |
| `program.js` | Built-in program: weeks, percentages, exercise groups. Used to fill the sheet's Program tab the first time |
| `proposals.js` | Weekly proposals: the banner, the chip on each exercise, the review sheet, and recording your answers |
| `sync.js` | Google Sheets reads (kept on the phone) and the save outbox |
| `app.js` | Everything else |
| `sw.js` | Service worker: opens from the phone's copy when signal is bad |
| `apps-script/Code.gs` | The Google Apps Script behind the sheet (copy of what's deployed) |

To check the save outbox, the pull-up helpers and the per-day read-only lock helpers after a change, run `node tests/sync-helpers.test.js` (plain Node, no packages, no network). It also covers the pull-up plan cells and the volleyball date limits.

New block: add it to `BLOCKS` in `program.js` (id, start Monday, starting TMs) and update `WEEKS`; the app switches on that date by itself.

After changing any of the app files, bump the `?v=` number on the four `<script>` tags and the stylesheet in `vb-strength-app.html` so phones pick up the new versions together.

## Google Sheet tabs

- **Sets** — the training log, one row per set (with a **Block** column saying which training block it belongs to). Created automatically from Log. Warm-ups, primers and cool-downs are checked off in the app but never logged.
- **Feedback** — one row per exercise per session: Easy / Right / Grind and an optional note, tapped at the end of each exercise.
- **Program** — exercises, cues and targets by week (`W1`…`W10`, sets separated by ` / `) for the current block. Edit a cell to change the plan; the app picks it up next time it opens. Week 11 (the test week) is not in the sheet; it is defined in `program.js` (`TEST_WEEK`). A cell starting with `+` (pull-ups) must be typed with a leading `'` or Sheets treats it as a formula.
- **Program fall-2026-b1** — copy of Block 1's Program tab, kept for reference.
- **Proposals** — an event log of weekly plan-change proposals and your answers (the app only adds rows; the latest row for an ID wins). Written by the Sunday assessment, answered in the app.
- **Log** — the old one-row-per-exercise log, kept as a backup. Nothing writes to it.
- **VB Sessions**, **Check-ins**, **Maxes** — unchanged.

## Deploying the Apps Script

Extensions → Apps Script → paste `apps-script/Code.gs` → Save → Deploy → **Manage deployments** → pencil → Version: **New version** → Deploy.
Never "New deployment": it creates a new web address and the app stops reaching the sheet.
