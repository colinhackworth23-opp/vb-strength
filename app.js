// VB Strength — app logic

const DAY_NAMES = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const TM = { squat:255, bench:190, dl:365, ohp:115 }; // Block 2 starting TMs; the phone's saved TMs override these

// ── Local cache — convenience layer, Google Sheets remains source of truth ──
const CACHE_KEY = 'vb-strength-cache-v4';
function loadCache() {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY)) || {}; } catch(e) { return {}; }
}
function saveCache(data) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch(e) { /* quota exceeded or storage blocked — fail silently */ }
}
function saveInputToCache(key, value) {
  const cache = loadCache();
  if (!cache.inputs) cache.inputs = {};
  cache.inputs[key] = value;
  saveCache(cache);
}
function saveTMToCache() {
  const cache = loadCache();
  cache.tms = { ...TM };
  saveCache(cache);
}
// Read-only lock, per day: a day locks once the Sets tab (or the outbox) has a row for that week + weekday.
// Weeks that were completed and are over keep the old whole-week lock. Nothing is deleted by locking.
let SAVED_DAYS = {}; // block id → Set of 'Week N|Day' saved in that block
// Which block a week on screen belongs to. The weeks shown are the new block's, except that before it starts
// the week we are in (the old block's test week) is still the old block's: its saves, locks and ticks stay Block 1.
function blockForWeek(weekN) {
  return (CURRENT_BLOCK !== DATA_BLOCK && weekN === getTodayWeekIdx() + 1) ? CURRENT_BLOCK : DATA_BLOCK;
}
function isWeekDone(weekN) { // whole-week lock (past weeks only)
  const w = WEEKS[weekN - 1];
  const cache = loadCache();
  return weekLockedAsWhole(weekN, !!(w && w.done), cache.doneWeeks, getTodayWeekIdx() + 1);
}
function isDaySaved(weekN, calDay) { const set = SAVED_DAYS[blockForWeek(weekN).id]; return !!set && set.has(savedDayKey('Week ' + weekN, DAY_NAMES[calDay])); }
function isDayLocked(weekN, calDay) { return isWeekDone(weekN) || isDaySaved(weekN, calDay); }
function lockBannerHTML(weekN, calDay) {
  const msg = isWeekDone(weekN) ? `✓ Week ${weekN} completed — view only` : `✓ ${DAY_NAMES[calDay]} saved — view only`;
  return `<div class="locked-banner"><span>${msg}</span></div>`;
}
// A week shows "Completed" once every gym lift day in it is saved (or it is an old whole-week lock)
function isWeekComplete(weekN) {
  if (isWeekDone(weekN)) return true;
  const w = WEEKS[weekN - 1];
  if (!w || !w.days) return false;
  const lifts = [];
  w.days.forEach((t, d) => { if (t === 'lower' || t === 'push-pull' || t === 'power') lifts.push(d); });
  return lifts.length > 0 && lifts.every(d => isDaySaved(weekN, d));
}

// ── Set-check persistence ──
// Stored under cache.checks as a flat object keyed by `w{N}d{N}{exName}s{N}` → true
function checkKey(weekN, dayN, exName, setIdx) {
  return `w${weekN}d${dayN}${exName}s${setIdx}`;
}
function saveCheck(weekN, dayN, exName, setIdx, checked) {
  const cache = loadCache();
  if (!cache.checks) cache.checks = {};
  const k = checkKey(weekN, dayN, exName, setIdx);
  if (checked) cache.checks[k] = true;
  else delete cache.checks[k];
  saveCache(cache);
}
function isChecked(weekN, dayN, exName, setIdx) {
  const cache = loadCache();
  if (!cache.checks) return false;
  return !!cache.checks[checkKey(weekN, dayN, exName, setIdx)];
}
function clearChecksForDay(weekN, dayN) {
  const cache = loadCache();
  if (!cache.checks) return;
  const prefix = `w${weekN}d${dayN}`;
  Object.keys(cache.checks).forEach(k => {
    if (k.startsWith(prefix)) delete cache.checks[k];
  });
  saveCache(cache);
}
// ── Readiness check-in ──
// One tap at the top of each lift day: Rough night drops the day's primary
// loads ~7% (recovery-adjusted); Okay/Fresh run as planned. Local only.
function getReadiness(weekN, slot) {
  const c = loadCache();
  return (c.readiness && c.readiness[`w${weekN}d${slot}`]) || null;
}
function tapReadiness(btn, val) {
  const wrap = btn.closest('.ready-card');
  const weekN = parseInt(wrap.dataset.week, 10);
  const slot = parseInt(wrap.dataset.slot, 10);
  // Snapshot current primary weights so we can animate the change after re-render
  const before = {};
  document.querySelectorAll('.lift-input-weight').forEach(inp => {
    before[`${inp.dataset.ex}|${inp.dataset.s}`] = inp.value;
  });
  const c = loadCache();
  if (!c.readiness) c.readiness = {};
  c.readiness[`w${weekN}d${slot}`] = val;
  saveCache(c);
  haptic(10);
  renderContent(); // re-render so adjusted loads appear
  // Tick each changed number from old → new so the adjustment explains itself
  document.querySelectorAll('.lift-input-weight').forEach(inp => {
    const old = parseFloat(before[`${inp.dataset.ex}|${inp.dataset.s}`]);
    const now = parseFloat(inp.value);
    if (isNaN(old) || isNaN(now) || old === now) return;
    tickNumber(inp, old, now, 350);
  });
}
// Animate an input's value between two numbers with a brief highlight pulse
function tickNumber(inp, from, to, dur) {
  inp.classList.add('num-tick');
  const t0 = performance.now();
  function frame(now) {
    const p = Math.min(1, (now - t0) / dur);
    const eased = 1 - Math.pow(1 - p, 3);
    inp.value = Math.round(from + (to - from) * eased);
    if (p < 1) requestAnimationFrame(frame);
    else { inp.value = to; setTimeout(() => inp.classList.remove('num-tick'), 350); }
  }
  requestAnimationFrame(frame);
}

// ── Accessory auto-progression ──
// Each progressable exercise (has ex.inc) accumulates an offset in the cache.
// Tapping 'Clean' after the last set adds +inc to all future prescriptions;
// 'Hold' (or silence) keeps the current level. Verdicts are stored per
// week+exercise so re-tapping is idempotent.
function progKey(exName) { return exName.replace(/\s/g,'').toLowerCase(); }
// Signature of each exercise's planned numbers (all weeks), filled in as cards render.
// If the numbers change in the Program tab, an earned offset no longer applies —
// the new numbers in the sheet are the plan.
const BASE_SIG = {};
function getProgOffset(exName) {
  const c = loadCache();
  const pk = progKey(exName);
  const off = (c.prog && c.prog[pk]) || 0;
  if (!off) return 0;
  const sig = BASE_SIG[pk];
  if (!sig) return off;
  if (!c.progSig) c.progSig = {};
  if (!c.progSig[pk]) { c.progSig[pk] = sig; saveCache(c); return off; }
  if (c.progSig[pk] !== sig) { delete c.prog[pk]; delete c.progSig[pk]; saveCache(c); return 0; }
  return off;
}
function addProgOffset(exName, delta) {
  const c = loadCache();
  const pk = progKey(exName);
  if (!c.prog) c.prog = {};
  if (!c.progSig) c.progSig = {};
  c.prog[pk] = (c.prog[pk] || 0) + delta;
  if (BASE_SIG[pk]) c.progSig[pk] = BASE_SIG[pk];
  saveCache(c);
}
function setVerdict(weekN, exName, verdict, inc) {
  const c = loadCache();
  if (!c.prog) c.prog = {};
  if (!c.verdicts) c.verdicts = {};
  const vk = `w${weekN}${progKey(exName)}`;
  const prev = c.verdicts[vk];
  if (prev === verdict) return; // no change
  const pk = progKey(exName);
  // Undo previous verdict's effect, apply new one
  if (prev === 'clean') c.prog[pk] = (c.prog[pk] || 0) - inc;
  if (verdict === 'clean') c.prog[pk] = (c.prog[pk] || 0) + inc;
  if (!c.progSig) c.progSig = {};
  if (BASE_SIG[pk]) c.progSig[pk] = BASE_SIG[pk];
  c.verdicts[vk] = verdict;
  saveCache(c);
}
function getVerdict(weekN, exName) {
  const c = loadCache();
  return (c.verdicts && c.verdicts[`w${weekN}${progKey(exName)}`]) || null;
}
// Apply an offset to a set value: '115'→'125', '+15'→'+20'; leave 'BW'/'grn'/'25s' alone
function bumpVal(v, offset) {
  if (!offset) return v;
  const m = /^(\+?)(\d+(?:\.\d+)?)$/.exec((v||'').toString().trim());
  if (!m) return v;
  return m[1] + (parseFloat(m[2]) + offset);
}

// Restore all checkmark visuals after a re-render
function restoreCheckmarks() {
  const checks = (loadCache().checks) || {};   // single parse for the whole pass
  document.querySelectorAll('.set-check').forEach(checkEl => {
    // Find associated input to read the week/day/ex/s identifiers
    const inputRow = checkEl.closest('.set-input-row');
    const liftRow = checkEl.closest('.lift-row');
    const inp = inputRow ? inputRow.querySelector('.set-input') : (liftRow ? liftRow.querySelector('.lift-input-weight') : null);
    if (!inp) return;
    const w = parseInt(inp.dataset.week, 10);
    const d = parseInt(inp.dataset.day, 10);
    const ex = inp.dataset.ex;
    const s = parseInt(inp.dataset.s, 10);
    if (checks[checkKey(w, d, ex, s)]) {
      checkEl.classList.add('checked');
      inp.classList.add('done');
    }
  });
}
// When a new block starts, the phone's per-week notes from the old block (typed inputs, ticks, effort taps, readiness,
// check-ins, progression offsets) would land on the new block's weeks with the same numbers. Move them into an archive
// (nothing is deleted) and set the new block's starting TMs once.
const BLOCK_LABEL_N = 2; // the weeks on screen are Block 2's
const BLOCK_SCOPED_KEYS = ['inputs', 'checks', 'effort', 'verdicts', 'readiness', 'checkins', 'prog', 'progSig', 'sugDismiss', 'testTMs', 'doneWeeks'];
// Keys of week-scoped notes: inputs/checks/readiness/verdicts/check-ins start "w{N}", effort taps "{N}|"
function noteWeek(k) { const m = /^w(\d+)(?!\d)/.exec(k) || /^(\d+)\|/.exec(k); return m ? parseInt(m[1], 10) : null; }
function archiveNotes(c, block, keep) {
  if (!c.archive) c.archive = {};
  const arch = c.archive[block] || (c.archive[block] = {});
  BLOCK_SCOPED_KEYS.forEach(k => {
    const v = c[k];
    if (v === undefined) return;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const stay = {};
      arch[k] = arch[k] || {};
      Object.keys(v).forEach(key => { if (keep && keep(k, key)) stay[key] = v[key]; else arch[k][key] = v[key]; });
      if (Object.keys(stay).length) c[k] = stay; else delete c[k];
    } else if (!(keep && keep(k, null))) { arch[k] = v; delete c[k]; }
  });
}
function migrateBlockCache() {
  const c = loadCache();
  const was = c.block || 'fall-2026-b1'; // older phones never recorded a block
  if (was === PROGRAM_BLOCK) {
    // Before the new block starts: its weeks are already on screen, so move the old block's notes for every week
    // except the one we are in (the test week, still being logged) out of the way now.
    if (PROGRAM_BLOCK !== DATA_BLOCK.id && c.preArchived !== DATA_BLOCK.id) {
      const cw = getTodayWeekIdx() + 1;
      archiveNotes(c, was, (k, key) => k === 'testTMs' || (key !== null && noteWeek(key) === cw));
      c.preArchived = DATA_BLOCK.id;
      c.block = was;
      saveCache(c);
      return true;
    }
    if (!c.block) { c.block = PROGRAM_BLOCK; saveCache(c); }
    return false;
  }
  archiveNotes(c, was, null); // everything left from the old block
  delete c.preArchived;
  if (CURRENT_BLOCK.tms) c.tms = { ...CURRENT_BLOCK.tms };
  c.block = PROGRAM_BLOCK;
  saveCache(c);
  return true;
}
function applyCachedTMs() {
  const cache = loadCache();
  if (cache.tms) {
    Object.keys(TM).forEach(k => {
      if (typeof cache.tms[k] === 'number' && cache.tms[k] > 0) TM[k] = cache.tms[k];
    });
  }
}
function buildCacheKey(inp) {
  const w = inp.getAttribute('data-week');
  const d = inp.getAttribute('data-day');
  const ex = inp.getAttribute('data-ex');
  const s = inp.getAttribute('data-s');
  const type = inp.getAttribute('data-type') || 'val';
  return `w${w}d${d}:${ex}:s${s}:${type}`;
}
function applyCachedInputs() {
  const cache = loadCache();
  if (!cache.inputs) return;
  document.querySelectorAll('.lift-input, .set-input, .acc-reps').forEach(inp => {
    const key = buildCacheKey(inp);
    if (cache.inputs[key] !== undefined) inp.value = cache.inputs[key];
  });
}
// Wire up input change listeners — run after each render
function attachCacheListeners() {
  document.querySelectorAll('.lift-input, .set-input, .acc-reps').forEach(inp => {
    if (inp.dataset.cacheWired) return;
    inp.dataset.cacheWired = '1';
    const key = buildCacheKey(inp);
    inp.addEventListener('change', () => saveInputToCache(key, inp.value));
  });
}

function r5(n) { return Math.round(n/5)*5; }

// ── Last-time lookup — populated from Google Sheets on app load ──
// Maps exercise name (lowercased, trimmed) → { date, displayDate, sets: [s1, s2, s3, ...] }
// Most recent occurrence wins, regardless of week/phase.
const LAST_TIME = {};
let LAST_TIME_LOADED = false;
// PR tracking — primary lifts only. Maps lift key → { e1rm: number, repMaxes: { 1: maxWeight, 3: maxWeight, ... } }
const PR_HISTORY = { squat: null, bench: null, dl: null, ohp: null };
const PR_LIFT_NAMES = { squat: 'Back Squat', bench: 'Incline Bench', dl: 'Hex Bar Deadlift', ohp: 'Overhead Press' };
function epleyE1RM(weight, reps) {
  if (!weight || !reps || reps < 1) return 0;
  if (reps === 1) return weight;
  return Math.round(weight * (1 + reps / 30));
}
function matchPrimaryLiftKey(exNameRaw) {
  const name = (exNameRaw || '').toLowerCase();
  if (name.includes('__squat') || name.includes('back squat') || name.includes('safety bar')) return 'squat';
  if (name.includes('__bench') || name.includes('incline bench')) return 'bench';
  if (name.includes('__dl') || name.includes('hex bar deadlift') || name.includes('hex deadlift')) return 'dl';
  if (name.includes('__ohp') || name.includes('overhead press') || name.startsWith('ohp')) return 'ohp';
  return null;
}
function parseSetCell(val) {
  if (val === null || val === undefined || val === '' || val === '-') return null;
  const s = val.toString().trim();
  if (s === 'BW') return null;
  const m = s.match(/^(\d+(?:\.\d+)?)\s*[x×]\s*(\d+)$/i);
  if (m) return { weight: parseFloat(m[1]), reps: parseInt(m[2], 10) };
  const numOnly = parseFloat(s);
  if (!isNaN(numOnly)) return { weight: numOnly, reps: 1 };
  return null;
}
// ── History — the Sets tab (one row per set), falling back to the old Log tab ──
// Entries: { date: Date, session, id, name, set, value }
function historyFromSets(rows) {
  const out = [];
  rows.forEach((r, i) => {
    const date = new Date(r[0]);
    if (!r[0] || isNaN(date.getTime()) || !r[4]) return;
    out.push({ date, order: i, week: r[1], day: r[2], session: String(r[3] || ''), id: String(r[4]), name: String(r[5] || r[4]), set: Number(r[6]) || 0, value: r[7], block: String(r[11] || '') });
  });
  return out;
}
function historyFromLog(rows) {
  const out = [];
  rows.forEach((r, i) => {
    const date = new Date(r[0]);
    const exRaw = (r[3] || '').toString();
    if (!r[0] || isNaN(date.getTime()) || !exRaw) return;
    const session = `${r[0]}|${r[2]}`;
    r.slice(6, 11).forEach((v, s) => {
      if (v === '' || v === null || v === undefined || v === '-') return;
      out.push({ date, order: i, week: r[1], day: r[2], session, id: exId(exRaw), name: exRaw.split('__')[0].trim(), set: s + 1, value: v });
    });
  });
  return out;
}
let HISTORY_SOURCE = null; // 'Sets' once the new tab exists, else 'Log'
function currentHistory() {
  const sets = getCachedTab('Sets');
  let entries = [];
  if (sets && sets.rows && sets.rows.length > 1) { entries = historyFromSets(tabRows(sets)); HISTORY_SOURCE = 'Sets'; }
  else { entries = historyFromLog(tabRows(getCachedTab('Log'))); HISTORY_SOURCE = 'Log'; }
  // Saves still waiting in the outbox count too, so a session shows up the moment it's saved
  return entries.concat(historyFromSets(pendingRows('Sets')).map(e => ({ ...e, order: e.order + 1e6 })));
}
function applyHistory(entries) {
  SAVED_DAYS = {};
  BLOCKS.forEach(b => { SAVED_DAYS[b.id] = savedDaySetFrom(entries, b.id, b.start); });
  Object.keys(LAST_TIME).forEach(k => delete LAST_TIME[k]);
  if (!entries.length) return;
  Object.keys(PR_HISTORY).forEach(k => PR_HISTORY[k] = { e1rm: 0, repMaxes: {} });
  // Group sets into one entry per exercise per session
  const groups = {};
  entries.forEach(e => {
    const key = e.session + '|' + e.id;
    const g = groups[key] || (groups[key] = { date: e.date, order: e.order, week: e.week, sets: [] });
    g.sets[e.set > 0 ? e.set - 1 : g.sets.length] = e.value;
    if (e.order > g.order) g.order = e.order;
    // PRs — primary lifts only
    if (PR_HISTORY[e.id]) {
      const sd = parseSetCell(e.value);
      if (sd && sd.weight && sd.reps) {
        const h = PR_HISTORY[e.id];
        const e1 = epleyE1RM(sd.weight, sd.reps);
        if (e1 > h.e1rm) h.e1rm = e1;
        if (!h.repMaxes[sd.reps] || sd.weight > h.repMaxes[sd.reps]) h.repMaxes[sd.reps] = sd.weight;
      }
    }
  });
  Object.entries(groups).forEach(([key, g]) => {
    const id = key.slice(key.lastIndexOf('|') + 1);
    const prev = LAST_TIME[id];
    if (prev && (prev.date > g.date || (+prev.date === +g.date && prev.order > g.order))) return;
    const sets = g.sets.filter(v => v !== undefined && v !== '');
    if (!sets.length) return;
    LAST_TIME[id] = { date: g.date, order: g.order, week: g.week, dateRaw: g.date.toISOString(), displayDate: `${g.date.getMonth()+1}/${g.date.getDate()}`, sets: sets.map(String) };
  });
  LAST_TIME_LOADED = true;
}
// "Last time" + PR data from the copy on the phone, before any network call
function applyLocalHistory() {
  try { applyHistory(currentHistory()); } catch(e) {}
}
// Refresh history from Google. Returns true when anything changed (caller re-renders only then).
async function loadLastTimeData(opts) {
  let changed = false;
  try {
    const sets = await fetchTab('Sets', opts);
    changed = sets.changed;
    if (!(sets.data.rows && sets.data.rows.length > 1)) {
      const log = await fetchTab('Log', opts); // older script, or Sets not created yet
      changed = changed || log.changed;
    }
  } catch(e) {
    return false; // offline — keep what's on the phone
  }
  if (changed) applyLocalHistory();
  return changed;
}
function getLastTime(exerciseNameOrId) {
  return LAST_TIME[exId(exerciseNameOrId)] || null;
}
function formatLastTime(exerciseName) {
  const data = getLastTime(exerciseName);
  if (!data) return '';
  const setsStr = isRepLogged(exerciseName) ? data.sets.map(describeRepValue).join(' / ') : data.sets.join(' / ');
  return `<div class="acc-last"><span>Last: ${setsStr}</span><span class="acc-last-date">${data.displayDate}</span></div>`;
}

// ── PR detection + celebration ──
// Build a snapshot of historical PRs BEFORE saving, then compare against this session's lifts.
function snapshotPRs() {
  const snap = {};
  Object.keys(PR_HISTORY).forEach(k => {
    if (!PR_HISTORY[k]) { snap[k] = { e1rm: 0, repMaxes: {} }; return; }
    snap[k] = { e1rm: PR_HISTORY[k].e1rm, repMaxes: { ...PR_HISTORY[k].repMaxes } };
  });
  return snap;
}
// Parse the just-saved session's primary lift data from DOM.
// Returns array of { liftKey, weight, reps } — best set per lift only (highest weight).
// An optional extra set (see OPTIONAL_LAST_SET in program.js) only counts once its check circle is ticked
function isSetChecked(inp) {
  const row = inp.closest('.set-input-row') || inp.closest('.lift-row');
  return !!(row && row.querySelector('.set-check.checked'));
}
function optionalSkipped(inp) { return !!inp.dataset.optional && !isSetChecked(inp); }
function getSessionLiftBests(weekN, dayN) {
  const liftRaw = {};
  document.querySelectorAll(`.lift-input[data-week="${weekN}"][data-day="${dayN}"]`).forEach(inp => {
    if (optionalSkipped(inp)) return;
    const exKey = inp.getAttribute('data-ex'); // "Back squat / safety bar__squat"
    const s = parseInt(inp.getAttribute('data-s'));
    const type = inp.getAttribute('data-type');
    if (!liftRaw[exKey]) liftRaw[exKey] = {};
    if (!liftRaw[exKey][s]) liftRaw[exKey][s] = {};
    liftRaw[exKey][s][type] = inp.value;
  });
  const sessionLifts = [];
  const swapped = benchSwapped(weekN, dayN);
  Object.entries(liftRaw).forEach(([exKey, sets]) => {
    const liftKey = matchPrimaryLiftKey(exKey);
    if (!liftKey) return;
    if (swapped && liftKey === 'bench') return; // bench swapped out today: its boxes are not real sets
    // Find the best e1rm-producing set across this session for this lift
    let best = null;
    Object.values(sets).forEach(set => {
      const w = parseFloat(set.weight);
      const r = parseInt(set.reps);
      if (isNaN(w) || isNaN(r) || w <= 0 || r <= 0) return;
      const e1rm = epleyE1RM(w, r);
      if (!best || e1rm > best.e1rm) best = { weight: w, reps: r, e1rm };
    });
    if (best) sessionLifts.push({ liftKey, ...best });
  });
  return sessionLifts;
}
// Compare session lifts against snapshot and return queue of PR events.
function detectPRs(snapshot, sessionLifts) {
  const prs = [];
  sessionLifts.forEach(lift => {
    const prev = snapshot[lift.liftKey] || { e1rm: 0, repMaxes: {} };
    // e1RM PR — only if there was a prior baseline (skip first-ever logged session for a lift)
    if (prev.e1rm > 0 && lift.e1rm > prev.e1rm) {
      prs.push({
        type: 'e1rm',
        liftKey: lift.liftKey,
        liftName: PR_LIFT_NAMES[lift.liftKey],
        value: lift.e1rm,
        prev: prev.e1rm,
        repsContext: `${lift.weight} × ${lift.reps}`,
      });
    }
    // Rep-max PR at this rep range
    const prevRM = prev.repMaxes[lift.reps] || 0;
    if (prevRM > 0 && lift.weight > prevRM) {
      prs.push({
        type: 'repmax',
        liftKey: lift.liftKey,
        liftName: PR_LIFT_NAMES[lift.liftKey],
        value: lift.weight,
        prev: prevRM,
        reps: lift.reps,
      });
    }
  });
  return prs;
}

// ── Confetti engine ──
let confettiAnimId = null;
function startConfetti() {
  const canvas = document.getElementById('prConfetti');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  canvas.style.width = window.innerWidth + 'px';
  canvas.style.height = window.innerHeight + 'px';
  ctx.scale(dpr, dpr);
  const W = window.innerWidth;
  const H = window.innerHeight;
  const colors = ['#e8a33d', '#f5c870', '#fafaf7', '#bfb8a8', '#d97757', '#7a9b76'];
  const pieces = [];
  for (let i = 0; i < 140; i++) {
    pieces.push({
      x: Math.random() * W,
      y: -20 - Math.random() * H * 0.5,
      vx: (Math.random() - 0.5) * 3,
      vy: 2 + Math.random() * 4,
      w: 6 + Math.random() * 8,
      h: 10 + Math.random() * 8,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.2,
      color: colors[Math.floor(Math.random() * colors.length)],
      shape: Math.random() < 0.5 ? 'rect' : 'circle',
    });
  }
  function frame() {
    ctx.clearRect(0, 0, W, H);
    pieces.forEach(p => {
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vrot;
      p.vy += 0.05; // slight gravity acceleration
      if (p.y > H + 50) {
        p.y = -20;
        p.x = Math.random() * W;
        p.vy = 2 + Math.random() * 4;
      }
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.shape === 'rect') {
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });
    confettiAnimId = requestAnimationFrame(frame);
  }
  frame();
}
function stopConfetti() {
  if (confettiAnimId) {
    cancelAnimationFrame(confettiAnimId);
    confettiAnimId = null;
  }
  const canvas = document.getElementById('prConfetti');
  if (canvas) {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
}

// ── PR queue + display ──
let PR_QUEUE = [];
let prAutoDismissTimer = null;
function celebratePRs(prs) {
  if (!prs || !prs.length) return;
  PR_QUEUE = prs.slice();
  showNextPR();
}
function showNextPR() {
  if (!PR_QUEUE.length) return;
  const pr = PR_QUEUE.shift();
  const overlay = document.getElementById('prOverlay');
  if (!overlay) return;
  const emojis = ['🎉', '💪', '🔥', '⚡', '🏆', '🚀'];
  document.getElementById('prEmoji').textContent = emojis[Math.floor(Math.random() * emojis.length)];
  document.getElementById('prKicker').textContent = pr.type === 'e1rm' ? 'NEW ESTIMATED 1RM' : `NEW ${pr.reps}-REP MAX`;
  document.getElementById('prHeadline').textContent = pr.liftName;
  document.getElementById('prWeight').textContent = pr.value + ' lbs';
  document.getElementById('prSubtype').textContent = pr.type === 'e1rm'
    ? `From ${pr.repsContext}`
    : `At ${pr.reps} reps`;
  document.getElementById('prPrev').innerHTML = pr.prev > 0
    ? `Previous best: <strong>${pr.prev} lbs</strong> &nbsp;·&nbsp; <strong>+${pr.value - pr.prev} lbs</strong>`
    : '';
  // Reset animations by removing & re-adding visible class
  overlay.classList.remove('visible');
  // Force reflow so animations restart on the next add
  void overlay.offsetWidth;
  overlay.classList.add('visible');
  haptic(40);
  setTimeout(() => haptic(60), 500);
  setTimeout(() => haptic(80), 1100);
  startConfetti();
  // Auto-dismiss after 10s so confetti doesn't run the battery down if the phone is set down
  if (prAutoDismissTimer) clearTimeout(prAutoDismissTimer);
  prAutoDismissTimer = setTimeout(dismissPR, 10000);
}
function dismissPR() {
  const overlay = document.getElementById('prOverlay');
  if (!overlay) return;
  if (prAutoDismissTimer) { clearTimeout(prAutoDismissTimer); prAutoDismissTimer = null; }
  overlay.classList.remove('visible');
  stopConfetti();
  // Brief delay before showing next so the transition feels distinct
  setTimeout(showNextPR, 400);
}

// ── Haptics ──
function haptic(ms) {
  if (navigator.vibrate) navigator.vibrate(ms || 10);
}

// ── Wake lock — keep screen on during workouts ──
let wakeLock = null;
async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
    }
  } catch(e) { /* fallback: browser doesn't support, ignore */ }
}
async function releaseWakeLock() {
  if (wakeLock) { try { await wakeLock.release(); } catch(e){} wakeLock = null; }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !wakeLock) requestWakeLock();
});

// ── Live TM adjustment ──
function updateTM(lift, value) {
  const n = parseInt(value);
  if (isNaN(n) || n < 50 || n > 800) return;
  TM[lift] = n;
  saveTMToCache();
  haptic(8);
  renderContent();
}

function renderMaxesInputs() {
  document.getElementById('tm-squat').value = TM.squat;
  document.getElementById('tm-bench').value = TM.bench;
  document.getElementById('tm-dl').value = TM.dl;
  document.getElementById('tm-ohp').value = TM.ohp;
}

// ── Plate calculator ──
let currentBar = 45;
function togglePlateCalc() {
  const m = document.getElementById('plateModal');
  m.classList.toggle('visible');
  if (m.classList.contains('visible')) {
    haptic(8);
    setTimeout(() => document.getElementById('plateInput').focus(), 50);
  }
}
function setBar(weight) {
  currentBar = weight;
  document.querySelectorAll('.bar-btn').forEach(b => b.classList.remove('bar-active'));
  document.getElementById('bar' + weight).classList.add('bar-active');
  calcPlates();
}
function calcPlates() {
  const target = parseFloat(document.getElementById('plateInput').value);
  const resultEl = document.getElementById('plateResult');
  if (!target || target < currentBar) {
    resultEl.innerHTML = target ? `<span style="color:var(--red)">Target must be at least ${currentBar} lbs (bar weight).</span>` : 'Enter a target weight above.';
    return;
  }
  const perSide = (target - currentBar) / 2;
  if (perSide < 0) { resultEl.innerHTML = '<span style="color:var(--red)">Target is less than bar weight.</span>'; return; }
  const plates = [45, 35, 25, 10, 5, 2.5];
  let remaining = perSide;
  const loaded = [];
  plates.forEach(p => {
    const count = Math.floor(remaining / p);
    if (count > 0) {
      loaded.push({ weight: p, count });
      remaining -= count * p;
    }
  });
  const leftover = remaining > 0.01 ? remaining : 0;
  let html = `<div style="font-size:13px;color:var(--text2);margin-bottom:8px">Per side (${perSide} lbs):</div>`;
  if (loaded.length === 0) {
    html += `<div style="color:var(--text2)">Just the bar.</div>`;
  } else {
    html += '<div style="display:flex;flex-wrap:wrap;gap:6px">';
    loaded.forEach(p => {
      html += `<div class="plate-chip">${p.count} × ${p.weight}</div>`;
    });
    html += '</div>';
  }
  if (leftover > 0) {
    html += `<div style="font-size:12px;color:var(--amber);margin-top:8px">Note: ${leftover.toFixed(1)} lbs short — can't be loaded with standard plates.</div>`;
  }
  resultEl.innerHTML = html;
}

// ── Today detection ──
function getTodayDayIdx() {
  const d = new Date().getDay(); // 0=Sun
  return [6,0,1,2,3,4,5][d]; // remap to Mon=0..Sun=6
}
function getTodayWeekIdx() {
  // Week 1 started Aug 3, 2026 (Monday). Parse as LOCAL time with Y,M,D args.
  const start = PROGRAM_START; // Monday Sep 28 2026, set in program.js
  const today = new Date();
  // Normalize both to midnight local so DST and hour-of-day don't skew the math
  const startMid = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const todayMid = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const diffDays = Math.floor((todayMid - startMid) / 86400000);
  const weekIdx = Math.max(0, Math.min(WEEKS.length - 1, Math.floor(diffDays / 7)));
  return weekIdx;
}

// ── Timer ──
let timerInterval = null;
let timerTotal = 0;
let timerLeft = 0;
const circumference = 2 * Math.PI * 21;

// ── Audio beep for timer countdown ──
// iOS Safari (especially in standalone/PWA mode) has strict rules about Web Audio:
//   1. AudioContext must be created inside a user gesture handler
//   2. resume() returns a Promise and the context may linger in 'suspended' state
//   3. If the first gesture doesn't fully unlock it, subsequent scheduled sounds silently fail
// This implementation re-attempts unlock on every tap until the context is confirmed running.
let audioCtx = null;
let audioUnlocked = false;
function unlockAudio() {
  // Must run inside a real user-gesture handler (tap/click).
  try {
    if (!audioCtx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return;
      audioCtx = new Ctor();
    }
    // Always try to resume — even if previously "unlocked", iOS can re-suspend
    // the context when the PWA backgrounds and returns.
    if (audioCtx.state === 'suspended') {
      const p = audioCtx.resume();
      if (p && typeof p.then === 'function') {
        p.then(() => { audioUnlocked = (audioCtx.state === 'running'); }).catch(() => {});
      }
    } else if (audioCtx.state === 'running') {
      audioUnlocked = true;
    }
    // Play a silent priming tick inside the gesture — fully activates the audio graph on iOS.
    // We do this on every tap (it's cheap) so that if the first attempt failed, later taps recover.
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    gain.gain.setValueAtTime(0.0001, audioCtx.currentTime);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.01);
  } catch(e) { /* audio blocked — silently fail */ }
}
function beep(freq, durationMs) {
  try {
    if (!audioCtx) return;
    // Attempt to resume if the context has been suspended (e.g. by backgrounding).
    // This won't unlock a never-unlocked context, but it will wake a sleeping one.
    if (audioCtx.state === 'suspended') {
      const p = audioCtx.resume();
      if (p && typeof p.then === 'function') p.catch(() => {});
    }
    // If we can't produce sound, bail before creating nodes (prevents leaks).
    if (audioCtx.state !== 'running') return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.frequency.value = freq;
    osc.type = 'sine';
    gain.gain.setValueAtTime(0.15, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + durationMs / 1000);
    osc.start();
    osc.stop(audioCtx.currentTime + durationMs / 1000);
  } catch(e) { /* silently fail */ }
}

function startTimer(seconds, label) {
  stopTimer();
  timerTotal = seconds;
  timerLeft = seconds;
  document.getElementById('timerLabel').textContent = label;
  const overlay = document.getElementById('timerOverlay');
  overlay.classList.add('visible');
  updateTimerDisplay();
  timerInterval = setInterval(() => {
    timerLeft--;
    updateTimerDisplay();
    // Countdown beeps: short at 5,4,3,2; longer higher beep at 1/end
    if (timerLeft === 5 || timerLeft === 4 || timerLeft === 3 || timerLeft === 2) {
      beep(660, 100);
    } else if (timerLeft === 1) {
      beep(880, 200);
    }
    if (timerLeft <= 0) {
      beep(990, 350);
      stopTimer();
    }
  }, 1000);
}

function updateTimerDisplay() {
  const m = Math.floor(timerLeft / 60);
  const s = timerLeft % 60;
  document.getElementById('timerCountdown').textContent = `${m}:${s.toString().padStart(2,'0')}`;
  const pct = timerLeft / timerTotal;
  const offset = circumference * (1 - pct);
  document.getElementById('timerArc').style.strokeDashoffset = offset;
  document.getElementById('timerArc').style.strokeDasharray = circumference;
}

function stopTimer() {
  clearInterval(timerInterval);
  timerInterval = null;
  document.getElementById('timerOverlay').classList.remove('visible');
}

// ── Progress tracking ──
function updateProgress() {
  const activeDay = document.querySelector('.day-screen.active');
  if (!activeDay) return;
  const checks = activeDay.querySelectorAll('.set-check:not([data-optional])');
  const done = activeDay.querySelectorAll('.set-check.checked');
  const optionalDone = activeDay.querySelectorAll('.set-check[data-optional].checked').length;
  const total = checks.length + optionalDone; // an optional extra set counts only if you did it
  const completed = done.length;
  const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
  const fillEl = document.getElementById('progressFill');
  fillEl.style.width = pct + '%';
  fillEl.classList.toggle('complete', pct === 100 && total > 0);
  document.getElementById('progressLabel').textContent = pct === 100 && total > 0 ? `Session complete — ${total} sets` : `${completed} of ${total} sets completed`;
}

// ── Set check handler ──
function handleSetCheck(checkEl, isWorkingSet, restOverride) {
  unlockAudio();
  checkEl.classList.toggle('checked');
  haptic(checkEl.classList.contains('checked') ? 12 : 6);
  const checked = checkEl.classList.contains('checked');
  // Find the input to mark "done" — accessories have .set-input inside .set-input-row, primary lifts have .lift-input-weight in the row
  const inputRow = checkEl.closest('.set-input-row');
  const liftRow = checkEl.closest('.lift-row');
  const inp = inputRow ? inputRow.querySelector('.set-input') : (liftRow ? liftRow.querySelector('.lift-input-weight') : null);
  if (checked) {
    if (inp) inp.classList.add('done');
    // rest:0 marks warm-up / cool-down / conditioning rows — no rest timer for those
    if (restOverride !== 0) {
      const restTime = restOverride || (isWorkingSet ? 180 : 90);
      const label = restOverride
        ? `Rest — ${Math.round(restOverride/60*10)/10} min, full recovery`
        : (isWorkingSet ? 'Rest — 3 min for primary lifts' : 'Rest — 90s for accessories');
      startTimer(restTime, label);
    }
    requestWakeLock();
  } else {
    if (inp) inp.classList.remove('done');
    stopTimer();
  }
  // Persist check state
  if (inp) {
    const w = parseInt(inp.dataset.week, 10);
    const d = parseInt(inp.dataset.day, 10);
    const ex = inp.dataset.ex;
    const s = parseInt(inp.dataset.s, 10);
    if (!isNaN(w) && !isNaN(d) && ex && !isNaN(s)) saveCheck(w, d, ex, s, checked);
  }
  // Reveal/hide progression verdict when an accessory's sets are all checked
  maybeRevealVerdict(checkEl);
  // Clear all active-row highlights
  document.querySelectorAll('.acc-row, .lift-row').forEach(r => r.classList.remove('active-row'));
  // Highlight current row only when unchecking (mid-exercise state)
  const row = checkEl.closest('.acc-row') || checkEl.closest('.lift-row');
  if (row && !checked) row.classList.add('active-row');
  updateProgress();
}

// ── Autofill ──
function autofill(btn) {
  const body = btn.closest('.acc-body');
  const inputs = body.querySelectorAll('.set-input');
  if (inputs.length < 2) return;
  const firstVal = inputs[0].value;
  if (!firstVal) return;
  inputs.forEach((inp, i) => { if (i > 0 && !inp.classList.contains('done')) inp.value = firstVal; });
}

// ── Auto-progression interactions ──
function allSetsChecked(weekN, dayN, exName, count) {
  const checks = (loadCache().checks) || {};
  for (let s = 0; s < count; s++) {
    if (!checks[checkKey(weekN, dayN, exName, s)]) return false;
  }
  return count > 0;
}
function tapVerdict(btn, verdict) {
  const wrap = btn.closest('.prog-verdict');
  const exName = wrap.dataset.ex;
  const inc = parseFloat(wrap.dataset.inc);
  const weekN = parseInt(wrap.dataset.week, 10);
  setVerdict(weekN, exName, verdict, inc);
  wrap.querySelectorAll('.prog-chip').forEach(c => c.classList.remove('selected'));
  btn.classList.add('selected');
  haptic(verdict === 'clean' ? 15 : 8);
}
function maybeRevealVerdict(checkEl) {
  const row = checkEl.closest('.acc-row');
  if (!row) return;
  const wrap = row.querySelector('.prog-verdict');
  if (!wrap) return;
  const total = row.querySelectorAll('.set-check:not([data-optional])').length;
  const done = row.querySelectorAll('.set-check:not([data-optional]).checked').length;
  if (done === total && total > 0) {
    if (!wrap.classList.contains('revealed')) { wrap.classList.add('revealed'); haptic(10); }
  } else {
    wrap.classList.remove('revealed');
  }
}

// ── Toggle cue ──
function toggleCue(header) {
  const row = header.closest('.acc-row');
  const cue = row.querySelector('.acc-cue');
  const last = row.querySelector('.acc-last');
  const chevron = row.querySelector('.acc-chevron');
  cue.classList.toggle('visible');
  if (last) last.classList.toggle('visible');
  chevron.classList.toggle('open');
}

let currentWeekIdx = getTodayWeekIdx();
let currentDayIdx = getTodayDayIdx();

// ── Suggested targets — from what you actually lifted last time ──
// Compares your last session's top set with what the plan asked for that week.
// Beat it by at least one increment → suggest moving the plan up by the difference.
// Missed it by at least one increment → suggest moving it down. You confirm either way.
function numericTop(sets) {
  const n = (sets || []).map(v => parseFloat(String(v).replace(/^\+/, ''))).filter(x => !isNaN(x));
  return n.length ? Math.max(...n) : null;
}
function getSuggestion(ex, weekN) {
  if (!ex.inc || weekN !== getTodayWeekIdx() + 1) return null; // only on this week's cards
  if (isRepLogged(ex.id || ex.name)) return null; // reps are not weight — no suggestions for rep-logged exercises
  const last = getLastTime(ex.id || ex.name);
  if (!last) return null;
  if (last.date < blockForWeek(weekN).start) return null; // last time was in an earlier block (e.g. the half-volume test week): not a guide to this plan
  const lastTop = numericTop(last.sets);
  if (lastTop === null) return null;
  const off = getProgOffset(ex.name);
  const lastWeekN = parseInt(String(last.week || '').replace(/\D/g, ''), 10);
  const base = ex.baseSets || ex.sets;
  const plannedThenRaw = Array.isArray(base) ? base : (base && base[lastWeekN]);
  const plannedThen = plannedThenRaw && plannedThenRaw.length ? numericTop(plannedThenRaw.map(v => bumpVal(v, off))) : numericTop(ex.sets);
  if (plannedThen === null) return null;
  const diff = lastTop - plannedThen;
  if (Math.abs(diff) < ex.inc) return null; // within one increment of the plan — leave it
  const delta = diff; // match what you actually lifted
  const c = loadCache();
  const key = `${last.dateRaw}|${last.order}`;
  if (c.sugDismiss && c.sugDismiss[progKey(ex.name)] === key) return null;
  return { delta, lastTop, plannedThen, key };
}
function suggestionHTML(ex, weekN) {
  const s = getSuggestion(ex, weekN);
  if (!s) return '';
  const up = s.delta > 0;
  const label = up ? `Use +${s.delta}` : `Drop ${-s.delta}`;
  return `<div class="acc-suggest" data-ex="${ex.name}" data-delta="${s.delta}" data-key="${s.key}">
    <span class="acc-suggest-text">Last time: top set ${s.lastTop}, plan was ${s.plannedThen}.</span>
    <span class="acc-suggest-btns">
      <button class="prog-chip prog-clean" onclick="acceptSuggestion(this)">${label}</button>
      <button class="prog-chip prog-hold" onclick="dismissSuggestion(this)">Keep plan</button>
    </span>
  </div>`;
}
function acceptSuggestion(btn) {
  const wrap = btn.closest('.acc-suggest');
  addProgOffset(wrap.dataset.ex, parseFloat(wrap.dataset.delta));
  haptic(15);
  renderContent();
}
function dismissSuggestion(btn) {
  const wrap = btn.closest('.acc-suggest');
  const c = loadCache();
  if (!c.sugDismiss) c.sugDismiss = {};
  c.sugDismiss[progKey(wrap.dataset.ex)] = wrap.dataset.key;
  saveCache(c);
  haptic(8);
  wrap.remove();
}

// ── Program tab — exercises, cues and targets live in the Google Sheet ──
// Columns: Group | Order | Exercise ID | Name | Superset | Sets × reps | Rec | Rest (s) | Increment | Cue | W1 … W10
// Each week cell lists that week's sets, e.g. "225 / 245 / 245". Empty = not programmed that week.
const PROGRAM_WEEKS = 10;
const DEFAULT_ACC = JSON.parse(JSON.stringify(ACC)); // the built-in program, used to fill an empty tab
function programRowsFromDefaults() {
  const rows = [];
  Object.entries(DEFAULT_ACC).forEach(([group, list]) => list.forEach((ex, i) => {
    const weeks = [];
    for (let w = 1; w <= PROGRAM_WEEKS; w++) {
      const s = Array.isArray(ex.sets) ? ex.sets : (ex.sets[w] || []);
      weeks.push(s.join(' / '));
    }
    rows.push([group, i + 1, exId(ex.name), ex.name, ex.ss || '', ex.meta || ex.vol || '', ex.rec || '',
      ex.rest !== undefined ? ex.rest : '', ex.inc !== undefined ? ex.inc : '', ex.cue || '', ...weeks]);
  }));
  return rows;
}
function parseWeekCell(v) {
  const s = String(v === null || v === undefined ? '' : v).trim();
  return s ? s.split(/\s*\/\s*/) : [];
}
function applyProgramRows(rows) {
  const groups = {};
  const num = v => (v === '' || v === null || v === undefined || isNaN(Number(v))) ? undefined : Number(v);
  rows.forEach(r => {
    const group = String(r[0] || '').trim();
    const name = String(r[3] || '').trim();
    if (!group || !name) return;
    const sets = {};
    for (let w = 1; w <= PROGRAM_WEEKS; w++) sets[w] = parseWeekCell(r[9 + w]);
    const ex = { id: String(r[2] || '').trim() || exId(name), name, sets, meta: String(r[5] || ''), rec: String(r[6] || ''), cue: String(r[9] || '') };
    const order = num(r[1]);
    ex._order = order === undefined ? 9999 : order;
    if (String(r[4] || '').trim()) ex.ss = String(r[4]).trim();
    const rest = num(r[7]); if (rest !== undefined) ex.rest = rest;
    const inc = num(r[8]); if (inc) ex.inc = inc;
    (groups[group] = groups[group] || []).push(ex);
  });
  if (!Object.keys(groups).length) return false;
  // Groups in the sheet replace the built-in ones; any group missing from the sheet keeps the built-in version
  Object.keys(DEFAULT_ACC).forEach(g => {
    ACC[g] = groups[g] ? groups[g].sort((a, b) => a._order - b._order) : JSON.parse(JSON.stringify(DEFAULT_ACC[g]));
  });
  Object.keys(groups).forEach(g => { if (!DEFAULT_ACC[g]) ACC[g] = groups[g].sort((a, b) => a._order - b._order); });
  return true;
}
function applyCachedProgram() {
  const rows = tabRows(getCachedTab('Program'));
  if (rows.length) { try { applyProgramRows(rows); } catch(e) {} }
}
// Returns true when the program changed (caller re-renders)
async function loadProgram() {
  try {
    const r = await fetchTab('Program', { full: true });
    const rows = tabRows(r.data);
    if (rows.length) return r.changed ? applyProgramRows(rows) : false;
    // Empty tab: fill it from the built-in program, if this Apps Script supports it
    if ((await getServerVersion()) >= 2) {
      await fetch(SHEET_URL, {
        method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ action: 'seedProgram', rows: programRowsFromDefaults() })
      });
      const again = await fetchTab('Program', { fresh: true, full: true });
      if (tabRows(again.data).length) applyProgramRows(tabRows(again.data));
    }
  } catch(e) { /* offline — keep the program on the phone */ }
  return false;
}

// ── Builders ──
function calcLoads(weekN) {
  const w = WEEKS[weekN - 1];
  const out = {};
  ['squat','bench','dl'].forEach(lift => {
    const tm = TM[lift];
    const pcts = (w.pcts && w.pcts[lift]) || [];
    const wu1 = r5(tm * 0.60);
    const ws = pcts.map(p => r5(tm * p));
    const wu2 = (w.deload || !ws.length) ? null : r5((wu1 + ws[0]) / 2);
    out[lift] = { wu1, wu2, ws, pcts };
  });
  return out;
}

function liftRows(loads, key, name, w, dayN, locked) {
  const { wu1, wu2, ws, pcts } = loads[key];
  const isTest = w.testing;
  const rLabel = isTest ? 'Attempt' : 'Working set';
  const bClass = isTest ? 'badge-attempt' : 'badge-work';
  const rCount = isTest ? 1 : w.reps;
  const pLabels = isTest
    ? ['88% TM','93% TM','97% TM','100% TM']
    : pcts.map(p => `${Math.round(p*100)}% TM`);
  let h = `<div class="lift-row"><div class="lift-label">${name}<div class="lift-sub">Pattern activation ~60% TM</div></div><span class="badge badge-wu">${w.deload?'3':'5'} reps</span><div class="lift-target">${wu1} lbs</div></div>`;
  if (wu2) h += `<div class="lift-row"><div class="lift-label">Warm-up 2<div class="lift-sub">Bridge to working weight</div></div><span class="badge badge-wu">2 reps</span><div class="lift-target">${wu2} lbs</div></div>`;
  ws.forEach((wt, i) => {
    const disAttr = locked ? ' disabled' : '';
    const exKey = `${name}__${key}`;
    const opt = isOptionalSet(w.n, key, i, ws.length);
    const optAttr = opt ? ' data-optional="1"' : '';
    const checkHTML = locked ? '' : `<div class="set-check lift-check"${optAttr} onclick="handleSetCheck(this,true)"></div>`;
    h += `<div class="lift-row"><div class="lift-label">${rLabel} ${i+1}<div class="lift-sub">${pLabels[i]}${opt ? ' · optional extra set' : ''}</div></div>` +
      `<input class="lift-input lift-input-reps" data-week="${w.n}" data-day="${dayN}" data-ex="${exKey}" data-s="${i}" data-type="reps" type="text" inputmode="numeric" value="${rCount}"${optAttr}${disAttr}>` +
      `<span class="lift-unit">reps</span>` +
      `<input class="lift-input lift-input-weight" data-week="${w.n}" data-day="${dayN}" data-ex="${exKey}" data-s="${i}" data-type="weight" type="text" inputmode="numeric" value="${wt}"${optAttr}${disAttr}>` +
      `<span class="lift-unit">lbs</span>` +
      checkHTML +
      `</div>`;
  });
  if (!locked) h += effortRowHTML(w.n, dayN, key, name);
  return h;
}

// ── Effort feedback — one tap (+ optional note) per logged exercise ──
// `prep` rows (warm-up, primer, cool-down, prehab) are checked off but never logged.
const EFFORT_LABELS = { easy: 'Easy', right: 'Right', grind: 'Grind' };
function effortKey(weekN, dayN, exid) { return `${weekN}|${dayN}|${exid}`; }
function getEffort(weekN, dayN, exid) {
  const c = loadCache();
  return (c.effort && c.effort[effortKey(weekN, dayN, exid)]) || { e: '', n: '' };
}
function setEffortState(weekN, dayN, exid, patch) {
  const c = loadCache();
  if (!c.effort) c.effort = {};
  const k = effortKey(weekN, dayN, exid);
  const cur = c.effort[k] || { e: '', n: '' };
  c.effort[k] = { ...cur, ...patch };
  if (!c.effort[k].e && !c.effort[k].n) delete c.effort[k];
  saveCache(c);
}
function effortRowHTML(weekN, dayN, exid, name) {
  const cur = getEffort(weekN, dayN, exid);
  const chip = v => `<button class="prog-chip eff-chip eff-${v}${cur.e === v ? ' selected' : ''}" onclick="tapEffort(this,'${v}')">${EFFORT_LABELS[v]}</button>`;
  const noteOpen = !!cur.n;
  return `<div class="effort-row" data-week="${weekN}" data-day="${dayN}" data-exid="${exid}" data-name="${String(name).replace(/"/g, '&quot;')}">
    <div class="effort-line">
      <span class="prog-q">Felt</span>
      ${chip('easy')}${chip('right')}${chip('grind')}
      <button class="eff-help" onclick="openGuide('effort')" aria-label="How to rate">?</button>
      <button class="eff-note-btn${noteOpen ? ' has-note' : ''}" onclick="toggleEffortNote(this)" aria-label="Add a note">${noteOpen ? 'Note ✓' : 'Note'}</button>
    </div>
    <textarea class="eff-note" rows="2" maxlength="400" placeholder="Anything worth telling Claude — pain, gear, how the last reps moved"${noteOpen ? '' : ' hidden'} oninput="saveEffortNote(this)">${(cur.n || '').replace(/</g, '&lt;')}</textarea>
  </div>`;
}
function tapEffort(btn, val) {
  const row = btn.closest('.effort-row');
  const { week, day, exid } = row.dataset;
  const was = getEffort(week, day, exid).e;
  const next = was === val ? '' : val; // tapping the same one again clears it
  setEffortState(week, day, exid, { e: next });
  row.querySelectorAll('.eff-chip').forEach(b => b.classList.toggle('selected', b.classList.contains('eff-' + next)));
  haptic(10);
}
function toggleEffortNote(btn) {
  const row = btn.closest('.effort-row');
  const ta = row.querySelector('.eff-note');
  ta.hidden = !ta.hidden;
  if (!ta.hidden) ta.focus();
}
function saveEffortNote(ta) {
  const row = ta.closest('.effort-row');
  const { week, day, exid } = row.dataset;
  setEffortState(week, day, exid, { n: ta.value.trim() });
  const b = row.querySelector('.eff-note-btn');
  const has = !!ta.value.trim();
  b.classList.toggle('has-note', has);
  b.textContent = has ? 'Note ✓' : 'Note';
}
// Feedback rows for the exercises on screen that were rated or noted
function collectFeedbackRows(weekN, dayN, session, date, dayLabel) {
  const rows = [];
  document.querySelectorAll(`.effort-row[data-week="${weekN}"][data-day="${dayN}"]`).forEach(row => {
    const exid = row.dataset.exid;
    const cur = getEffort(weekN, dayN, exid);
    if (!cur.e && !cur.n) return;
    rows.push([date, `Week ${weekN}`, dayLabel, session, exid, row.dataset.name, cur.e, cur.n, '']);
  });
  return rows;
}

// Planned reps from the exercise's "Sets × reps" text: "3 × 8" → 8, "8 ea" → 8, "2 × 8 per leg" → 8. null if none.
function plannedRepsFromMeta(meta) {
  const s = String(meta || '');
  let m = /[×x]\s*(\d{1,2})\b/.exec(s);
  if (m) return parseInt(m[1], 10);
  m = /^\s*(\d{1,2})\s*(ea|reps?)\b/i.exec(s);
  return m ? parseInt(m[1], 10) : null;
}
function accRow(ex, weekN, dayN, isWorking, locked, prep) {
  const idBase = `w${weekN}d${dayN}${ex.name.replace(/\s/g,'').substring(0,8)}`;
  const nologAttr = prep ? ' data-nolog="1"' : '';
  const repLogged = isRepLogged(ex.id || ex.name);
  const plannedReps = plannedRepsFromMeta(ex.meta || ex.vol);
  const inputs = ex.sets.map((v, si) => {
    const id = `${idBase}s${si}`;
    const disAttr = locked ? ' disabled' : '';
    const restArg = (ex.rest !== undefined) ? `,${ex.rest}` : '';
    const checkFn = isWorking ? `handleSetCheck(this,true${restArg})` : `handleSetCheck(this,false${restArg})`;
    if (repLogged) {
      // Planned load is a label (tap to change it for this set); the box is for reps and starts empty
      const planSplit = splitRepPlan(v); // "+15×5" → load +15, target 5 reps (shown as the hint; the box stays empty)
      const plan = planSplit.load;
      const savedLoad = ((loadCache().inputs || {})[`w${weekN}d${dayN}:${ex.name}:s${si}:reps:load`]);
      const load = (savedLoad ? normalizeLoadInput(savedLoad) : null) || plan; // only a load changed on this phone overrides the plan
      return `<div class="set-wrap">
      <span class="set-lbl">S${si+1}</span>
      <button type="button" class="set-load${load !== plan ? ' edited' : ''}" onclick="editSetLoad(this)"${disAttr} aria-label="Load for set ${si+1}">${repEsc(loadLabel(load))}</button>
      <div class="set-input-row">
        <input id="${id}" class="set-input rep-input" data-week="${weekN}" data-day="${dayN}" data-ex="${ex.name}" data-exid="${ex.id || exId(ex.name)}" data-s="${si}" data-type="reps" data-replog="1" data-plan="${repEsc(plan)}" data-load="${repEsc(load)}" type="text" value="" placeholder="${planSplit.reps ? planSplit.reps + ' reps' : 'reps'}" inputmode="numeric" pattern="[0-9]*" maxlength="2" oninput="this.value=this.value.replace(/\\D/g,'').slice(0,2)"${disAttr}${nologAttr}>
        ${!locked ? `<div class="set-check" onclick="${checkFn}"></div>` : ''}
      </div>
    </div>`;
    }
    const bonus = !prep && ex.homeMin !== undefined && si >= ex.homeMin;
    // Loaded accessories log reps too (SPEC "Accessory progression formula"), prefilled with the planned reps
    const repsBox = !prep && !!ex.inc && plannedReps !== null && /^\d+(?:\.\d+)?$/.test(String(v).trim());
    const opt = bonus || (!prep && isOptionalSet(weekN, ex.id || exId(ex.name), si, ex.sets.length));
    const optAttr = opt ? ' data-optional="1"' : '';
    return `<div class="set-wrap">
      <span class="set-lbl">S${si+1}${opt ? `<span class="opt-tag">${bonus ? 'bonus' : 'optional'}</span>` : ''}</span>
      <div class="set-input-row">
        <input id="${id}" class="set-input" data-week="${weekN}" data-day="${dayN}" data-ex="${ex.name}" data-exid="${ex.id || exId(ex.name)}" data-s="${si}" data-plan-val="${v}" type="text" value="${v}" inputmode="text"${optAttr}${disAttr}${nologAttr}>${repsBox ? `<span class="acc-x">×</span><input class="acc-reps" data-week="${weekN}" data-day="${dayN}" data-ex="${ex.name}" data-s="${si}" data-type="reps" data-plan-reps="${plannedReps}" type="text" value="${plannedReps}" inputmode="numeric" pattern="[0-9]*" maxlength="2" aria-label="Reps for set ${si+1}" oninput="this.value=this.value.replace(/\\D/g,'').slice(0,2)"${optAttr}${disAttr}>` : ''}
        ${!locked ? `<div class="set-check"${optAttr} onclick="${checkFn}"></div>` : ''}
      </div>
    </div>`;
  }).join('');
  const autofillBtn = !locked && ex.sets.length > 1 ? `<button class="autofill-btn" onclick="autofill(this)">Copy to all</button>` : '';
  // Auto-progression verdict chips — hidden until the last set is checked
  let verdictHTML = '';
  let progLine = '';
  if (ex.inc && !locked) {
    const off = getProgOffset(ex.name);
    if (off) progLine = `<div class="acc-last visible" style="display:block">Progression earned: +${off}</div>`;
    const v = getVerdict(weekN, ex.name);
    const topSet = ex.sets[ex.sets.length - 1];
    const nextVal = bumpVal(topSet, ex.inc);
    verdictHTML = `<div class="prog-verdict${allSetsChecked(weekN, dayN, ex.name, ex.homeMin !== undefined && ex.homeMin > 0 ? Math.min(ex.homeMin, ex.sets.length) : ex.sets.length - (isOptionalSet(weekN, ex.id || exId(ex.name), ex.sets.length - 1, ex.sets.length) ? 1 : 0)) ? ' revealed' : ''}" data-ex="${ex.name}" data-inc="${ex.inc}" data-week="${weekN}">
      <span class="prog-q">Next week?</span>
      <button class="prog-chip prog-clean${v==='clean'?' selected':''}" onclick="tapVerdict(this,'clean')">Clean → ${nextVal}</button>
      <button class="prog-chip prog-hold${v==='hold'?' selected':''}" onclick="tapVerdict(this,'hold')">Hold</button>
    </div>`;
  }
  return `<div class="acc-row">
    <div class="acc-header" onclick="toggleCue(this)">
      <div class="acc-header-left">
        <div class="acc-top">
          <span class="acc-name">${ex.name}</span>${ex.ss ? `<span class="ss-badge">SS ${ex.ss}</span>` : ''}${ex.homeMin !== undefined ? `<span class="min-badge${ex.homeMin ? '' : ' bonus'}">${ex.homeMin ? 'Minimum' : 'Bonus'}</span>` : ''}
          <span class="acc-meta">${ex.meta||ex.vol||''}</span>
          <span class="acc-rec">rec: ${ex.rec}</span>
        </div>
      </div>
      <span class="acc-chevron">▾</span>
    </div>
    ${formatLastTime(ex.id || ex.name)}${typeof progLine !== 'undefined' ? progLine : ''}${locked ? '' : proposalChipHTML(ex.id || exId(ex.name), weekN) + (proposalFor(weekN, ex.id || exId(ex.name)) ? '' : suggestionHTML(ex, weekN))}
    <div class="acc-cue">${ex.cue}</div>
    <div class="acc-body">
      <div class="set-inputs">${inputs}</div>
      ${autofillBtn}
      ${verdictHTML}
      ${(prep || locked) ? '' : effortRowHTML(weekN, dayN, ex.id || exId(ex.name), ex.name)}
    </div>
  </div>`;
}

function accRows(arr, weekN, dayN, isWorking, locked, prep) {
  return arr.map(ex => {
    let sets = Array.isArray(ex.sets) ? ex.sets : (ex.sets[weekN] || []);
    if (!sets.length) return ''; // exercise not programmed this week
    if (ex.inc) BASE_SIG[progKey(ex.name)] = JSON.stringify(ex.sets);
    if (ex.inc) {
      const off = getProgOffset(ex.name);
      if (off) sets = sets.map(v => bumpVal(v, off));
    }
    sets = applyProposalOverride(sets, weekN, ex.id || exId(ex.name)); // an accepted weekly proposal wins
    return accRow({ ...ex, sets, baseSets: ex.sets }, weekN, dayN, isWorking, locked, prep);
  }).join('');
}

function getPB(weekN, dayN) {
  if (dayN === 0) return weekN <= 1 ? PB.monEarly : PB.monLate;
  if (dayN === 1) return weekN <= 1 ? PB.tueEarly : PB.tueLate;
  return PB.fri;
}

function getPBTitle(dayN) {
  if (dayN === 0) return 'Power block · vertical jump (15 min)';
  if (dayN === 1) return 'Power block · hitting power (15 min)';
  return 'Power block · explosiveness (15 min)';
}

function pullupPlanText(weekN) {
  const ex = (ACC.pushPull || []).find(e => (e.id || exId(e.name)) === 'weighted-pull-up');
  const sets = ex && !Array.isArray(ex.sets) ? (ex.sets[weekN] || []) : [];
  if (!sets.length) return 'as listed';
  const p = splitRepPlan(sets[0]);
  return `${sets.length} sets of ${p.reps || '?'} at ${loadLabel(p.load)}`;
}
function getGymCallout(weekN, slot) {
  const w = WEEKS[weekN - 1] || {};
  const phase = w.deload ? 'Deload: light loads, same movements.' : `${w.phase}: sets of ${w.reps}, RPE ${w.rpe}.`;
  if (slot === 'lower') return `Block ${BLOCK_LABEL_N} Week ${weekN}. ${phase} Spanish squat holds go FIRST today, before you touch a bar.`;
  if (slot === 'pushPull') return `Push + pull. Clean and jerk first while you are fresh, then pull-ups (${pullupPlanText(weekN)}) before any rowing. Bench and row are a superset. Rate the pec in the bench note as pec N/10: above 3, fill in the bench swap row instead and tell the Coach.`;
  return `Power day. Hang cleans FIRST, speed decides the load. Front squat while the rack position is grooved, then the hex bar. Finish with hip thrust + seated calf raise, then Bulgarian split squat + landmine rotation. Knee above 3/10 on the split squat: stop the set and note it.`;
}
function getHomeCallout(slot) {
  if (slot === 'homeUpper') return 'Home upper. MINIMUM (about 10 minutes, counts as a full session): pull-up practice, the first 2 sets of the floor press, band pull-aparts. Everything marked Bonus is optional and saved only if ticked.';
  return 'Home lower + core. MINIMUM (about 10 minutes, counts as a full session): Spanish squat holds, the first 2 sets of Swiss ball leg curls and single-leg calf raises. Everything marked Bonus is optional and saved only if ticked. Rear foot LOW on Bulgarians.';
}

function buildGymDay(weekN, slot, w, loads, calDay) {
  const locked = isDayLocked(weekN, calDay);
  const dayLabel = DAY_NAMES[calDay];
  const titles = { lower:'Lower body + hinge', pushPull:'Push + pull', power:'Power + posterior chain' };
  const primaryMap = { lower:'squat', pushPull:'bench', power:'dl' };
  const liftNames = { squat:'Back squat / safety bar', bench:'Incline bench', dl:'Hex bar deadlift' };
  const slot_title = titles[slot] || slot;
  const primaryKey = primaryMap[slot];
  let h = `<div style="padding:12px 16px 0"><span class="day-tag tag-lift">${slot_title}</span></div>`;
  if (locked) h += lockBannerHTML(weekN, calDay === undefined ? 5 : calDay);
  // Check-in prompt for weeks 3, 5, 8
  if (w.checkin && !locked && slot === 'lower') h += buildCheckinPrompt(weekN);
  if (w.thanksgiving && !locked && slot === 'lower') h += `<div class="callout c-amber">Thanksgiving is Thursday this week and it lands in your heaviest week. If you are travelling, tell Claude and this becomes the deload week instead — do not try to force a peak week around a holiday.</div>`;
  // Readiness check-in
  const readiness = getReadiness(weekN, slot === 'lower' ? 0 : slot === 'pushPull' ? 1 : 2);
  const slotIdx = slot === 'lower' ? 0 : slot === 'pushPull' ? 1 : 2;
  if (!locked) {
    const opts = [['rough','😴','Rough night'],['okay','😐','Okay'],['fresh','💪','Fresh']];
    h += `<div class="ready-card" data-week="${weekN}" data-slot="${slotIdx}">
      <span class="ready-q">How'd you sleep?</span>
      <div class="ready-chips">${opts.map(([v,e,l]) =>
        `<button class="ready-chip${readiness===v?' selected':''}" onclick="tapReadiness(this,'${v}')">${e} ${l}</button>`).join('')}
      </div></div>`;
  }
  if (readiness === 'rough' && !locked) {
    loads = JSON.parse(JSON.stringify(loads));
    ['squat','bench','dl'].forEach(k => { loads[k].ws = loads[k].ws.map(x => r5(x * 0.93)); });
    h += `<div class="callout c-amber">Loads adjusted −7% for recovery. Accessories stay as listed.</div>`;
  }
  h += `<div class="callout c-blue">${getGymCallout(weekN, slot)}</div>`;
  // Warm-up — identical general block every day, then a primer specific to today
  const primers = { lower: ACC.primerLower, pushPull: ACC.primerPushPull, power: ACC.primerPower };
  h += `<div class="section"><div class="section-header">Warm-up · same every day</div>${accRows(ACC.warmupGeneral, weekN, slotIdx, false, locked, true)}</div>`;
  if (primers[slot]) {
    h += `<div class="section"><div class="section-header">Primer · today only</div>${accRows(primers[slot], weekN, slotIdx, false, locked, true)}</div>`;
  }
  // Primary lift (power day: speed work comes before the heavy hex bar pull)
  if (slot === 'power') {
    // Speed work first: hang clean + front squat come BEFORE the heavy hex bar pull
    h += `<div class="section"><div class="section-header">Speed work · before the heavy pull</div>${accRows(ACC.powerPre, weekN, slotIdx, false, locked)}</div>`;
    h += `<div class="section"><div class="section-header">Hex bar deadlift · primary lift</div>${liftRows(loads, 'dl', 'Hex bar deadlift', w, slotIdx, locked)}</div>`;
  } else if (loads[primaryKey] && loads[primaryKey].ws.length) {
    const pairNote = slot === 'pushPull' ? ' · SS A with chest-supported row' : '';
    h += `<div class="section"><div class="section-header">${liftNames[primaryKey]} · primary lift${pairNote}</div>${liftRows(loads, primaryKey, liftNames[primaryKey], w, slotIdx, locked)}</div>`;
    if (slot === 'pushPull') h += `<div class="section"><div class="section-header">Bench swap · only if the pec says so</div>${accRow({ ...BENCH_SWAP, sets: BENCH_SWAP.sets.slice() }, weekN, slotIdx, false, locked)}</div>`;
  }
  h += `<div class="section"><div class="section-header">Accessories · tap for cues + last time</div>${accRows(ACC[slot], weekN, slotIdx, false, locked)}</div>`;
  // Conditioning finisher — Friday only, from Week 3, always last training item
  if (slot === 'power' && (ACC.conditioning[0].sets[weekN] || []).length) {
    h += `<div class="section"><div class="section-header">Conditioning · after the lifting</div>${accRows(ACC.conditioning, weekN, slotIdx, false, locked)}</div>`;
  }
  const cooldowns = { lower: ACC.cooldownLower, pushPull: ACC.cooldownPushPull, power: ACC.cooldownPower };
  if (cooldowns[slot]) {
    h += `<div class="section"><div class="section-header">Cool-down · optional</div>${accRows(cooldowns[slot], weekN, slotIdx, false, locked, true)}</div>`;
  }
  if (!locked) {
    h += `<div id="status-${weekN}-${slotIdx}"></div>`;
    h += `<button class="save-btn" onclick="saveSession(${weekN},${slotIdx},'${dayLabel}',this)">Save session to Google Sheets</button>`;
    h += `<button class="share-btn" onclick="shareDay(${weekN-1},${calDay},'Block ${BLOCK_LABEL_N} · Week ${weekN} · ${dayLabel} — ${slot_title}')">Share this workout</button>`;
  }
  if (w.deload && slot === 'power') h += buildEndReport();
  return h + `<div class="spacer"></div>`;
}

// ── Week 11 test week (SPEC.md "Test week at the end of Block 1") ──
// Content comes from TEST_WEEK in program.js. The app shows the Coach's ramps and top-set options,
// never picks a weight, and only changes a training max when Colin confirms it.
const TEST_LIFT_LABEL = { squat:'squat', bench:'incline bench', dl:'hex bar' };
// Week 11 has no Program-tab column: take the live Week 4 plan (first N sets when `keep` is given) and
// drop the progression extras (no verdict chips, offsets or proposals in a test week).
function testWeekView(arr, keep) {
  const out = [];
  (arr || []).forEach(ex => {
    const id = ex.id || exId(ex.name);
    if (keep && !keep[id]) return;
    const src = Array.isArray(ex.sets) ? ex.sets : ((ex.sets || {})[TEST_WEEK.refWeek] || []);
    const sets = keep ? src.slice(0, keep[id]) : src.slice();
    if (!sets.length) return;
    const copy = { ...ex, id, sets };
    delete copy.inc;
    out.push(copy);
  });
  return out;
}
function testLoadLabel(v) { return v === 'bar' ? 'Bar' : (typeof v === 'number' ? `${v} lbs` : String(v)); }
// Ramp sets: checked off with their own rest timer, never logged (the hidden input only keeps the tick)
function testRampRows(weekN, dayN, exKey, ramp, locked) {
  return ramp.map(([load, reps, mins], i) => {
    const last = i === ramp.length - 1;
    const check = locked ? '' : `<div class="set-check"${last ? ' data-ramp-last="1"' : ''} onclick="handleSetCheck(this,false,${Math.round(mins * 60)});refreshTestUI()"></div>`;
    return `<div class="lift-row test-ramp"><div class="lift-label">Ramp ${i + 1}<div class="lift-sub">then rest ${mins === 4.5 ? '4-5' : mins} min</div></div>` +
      `<span class="badge badge-wu">${reps} reps</span><div class="lift-target">${testLoadLabel(load)}</div>` +
      `<input type="hidden" class="lift-input-weight" data-week="${weekN}" data-day="${dayN}" data-ex="${exKey}" data-s="${i}">` + check + `</div>`;
  }).join('');
}
function testLiftBlock(weekN, dayN, key, locked) {
  const t = TEST_WEEK.lifts[key];
  const g = TEST_WEEK.guide;
  const exKey = `${t.name}__${key}`;
  let h = `<div class="callout c-blue">${t.goal}${t.note ? ` <b>${t.note}</b>` : ''}</div>`;
  h += testRampRows(weekN, dayN, `${exKey}__ramp`, t.ramp, locked);
  if (!locked) {
    const o = t.options;
    h += `<div class="callout c-amber test-chooser" data-lift="${key}" hidden>
      <div class="test-chooser-title">Choose your top set · 3 reps</div>
      <div class="test-opts">${['floor', 'good', 'stretch'].map(k =>
        `<button type="button" class="prog-chip test-opt" data-w="${o[k]}" onclick="chooseTopSet(this,${o[k]})">${k[0].toUpperCase() + k.slice(1)} ${o[k]}</button>`).join('')}</div>
      <div class="test-guide"><p><b>Stretch</b> if ${g.stretch}</p><p><b>Good</b> if ${g.good}</p><p><b>Floor</b> if ${g.floor}</p><p><b>Stop:</b> ${g.stop}</p><p class="test-fine">Advice only. Any of the three is your call.</p></div>
    </div>`;
  }
  const dis = locked ? ' disabled' : '';
  h += `<div class="lift-row test-top"><div class="lift-label">Top set<div class="lift-sub">one set · 3 reps (5 if a joint is talking)</div></div>` +
    `<input class="lift-input lift-input-reps" data-week="${weekN}" data-day="${dayN}" data-ex="${exKey}" data-s="0" data-type="reps" type="text" inputmode="numeric" value="3"${dis} oninput="refreshTestUI()">` +
    `<span class="lift-unit">reps</span>` +
    `<input class="lift-input lift-input-weight" data-week="${weekN}" data-day="${dayN}" data-ex="${exKey}" data-s="0" data-type="weight" type="text" inputmode="numeric" value="" placeholder="pick"${dis} oninput="refreshTestUI()">` +
    `<span class="lift-unit">lbs</span>` +
    (locked ? '' : `<div class="set-check lift-check" onclick="handleSetCheck(this,true)"></div>`) + `</div>`;
  h += `<div class="test-est" data-lift="${key}"></div>`;
  if (!locked) h += effortRowHTML(weekN, dayN, key, t.name);
  return h;
}
function testPullupBlock(weekN, dayN, locked) {
  const p = TEST_WEEK.pullup;
  let h = `<div class="callout c-blue">${p.goal} Full hang at the bottom, chin over the bar, no kipping. Use the grip you plan to keep and write it in the note.</div>`;
  h += testRampRows(weekN, dayN, 'Pull-up test__ramp', p.ramp, locked);
  h += accRows([{ id:'weighted-pull-up', name:'Pull-up test (bodyweight)', meta:'1 set', rec:'to the last clean rep', rest:180,
    cue:'One set of bodyweight pull-ups to the last clean rep: full hang at the bottom, chin over the bar, no kipping. Type the reps you got.', sets:['BW'] }],
    weekN, dayN, true, locked);
  return h;
}
// The chooser fills the top-set weight. Nothing is pre-selected.
function chooseTopSet(btn, weight) {
  const inp = btn.closest('.section').querySelector('.test-top .lift-input-weight');
  if (!inp || inp.disabled) return;
  inp.value = String(weight);
  saveInputToCache(buildCacheKey(inp), inp.value);
  haptic(10);
  refreshTestUI();
}
function refreshTestUI() {
  // The chooser appears once the last ramp single is checked
  document.querySelectorAll('.test-chooser').forEach(card => {
    const sec = card.closest('.section');
    const last = sec && sec.querySelector('.set-check[data-ramp-last]');
    card.hidden = !(last && last.classList.contains('checked'));
    const top = sec && sec.querySelector('.test-top .lift-input-weight');
    card.querySelectorAll('.test-opt').forEach(b => b.classList.toggle('selected', !!top && top.value !== '' && Number(top.value) === Number(b.dataset.w)));
  });
  document.querySelectorAll('.test-est').forEach(paintTestEstimate);
}
function paintTestEstimate(el) {
  const key = el.dataset.lift;
  const row = el.previousElementSibling;
  if (!row) return;
  const wt = parseFloat(row.querySelector('.lift-input-weight').value);
  const reps = parseInt(row.querySelector('.lift-input-reps').value, 10);
  const done = (loadCache().testTMs || {})[key];
  const valid = wt > 0 && reps >= 1 && reps <= 12;
  const sig = `${valid ? wt : ''}|${valid ? reps : ''}|${done ? done.value : ''}|${TM[key]}`;
  if (el.dataset.sig === sig) return; // unchanged: keep whatever is being typed in the TM box
  el.dataset.sig = sig;
  const doneLine = done ? `<div class="test-done">✓ New ${TEST_LIFT_LABEL[key]} TM ${done.value} confirmed ${done.date}</div>` : '';
  if (!valid) { el.innerHTML = done ? `<div class="callout c-green">${doneLine}</div>` : ''; return; }
  const est = epleyE1RM(wt, reps);
  const suggested = Math.floor(est / 5) * 5;
  el.innerHTML = `<div class="callout c-green test-est-card">
    <div>Estimated max <b>${est} lbs</b> (Epley, ${wt} × ${reps}). Current TM ${TM[key]}.</div>
    <div class="test-tm-line"><span>New TM</span><input class="test-tm-input" type="text" inputmode="numeric" value="${done ? done.value : suggested}" aria-label="New training max">` +
    `<button type="button" class="prog-chip prog-clean" onclick="confirmTestTM(this,'${key}')">${done ? 'Update TM' : 'Confirm TM'}</button></div>
    <div class="test-fine">Suggested: the estimate rounded down to 5 lbs. Edit it if you want. Nothing changes until you confirm.</div>
    ${doneLine}
  </div>`;
}
// Confirming sets the app's training max and logs a Maxes row (the same row the Maxes screen saves)
function confirmTestTM(btn, key) {
  const inp = btn.closest('.test-est').querySelector('.test-tm-input');
  const raw = String(inp.value).trim();
  const n = parseInt(raw, 10);
  if (!/^\d+$/.test(raw) || n < 50 || n > 800) { window.alert('Enter the new training max in pounds, like 245.'); return; }
  TM[key] = n;
  saveTMToCache();
  const date = new Date().toLocaleDateString('en-US');
  const c = loadCache();
  c.testTMs = c.testTMs || {};
  c.testTMs[key] = { value: n, date };
  saveCache(c);
  const row = [date, TM.squat, TM.bench, TM.dl, TM.ohp];
  queueSave({ id: newSaveId(), tab: 'Maxes', rows: [row], legacy: [{ tab: 'Maxes', row }], label: `New ${TEST_LIFT_LABEL[key]} TM` });
  haptic(15);
  const el = btn.closest('.test-est');
  el.dataset.sig = '';
  paintTestEstimate(el);
}
function buildTestDay(weekN, slot, w, calDay) {
  const locked = isDayLocked(weekN, calDay);
  const dayLabel = DAY_NAMES[calDay];
  const slotIdx = slot === 'lower' ? 0 : slot === 'pushPull' ? 1 : 2;
  const titles = { lower:'Test · back squat', pushPull:'Test · pull-ups + incline bench', power:'Test · hex bar deadlift' };
  let h = `<div style="padding:12px 16px 0"><span class="day-tag tag-lift">${titles[slot]}</span></div>`;
  if (locked) h += lockBannerHTML(weekN, calDay === undefined ? 5 : calDay);
  if (TEST_WEEK.block !== PROGRAM_BLOCK) h += `<div class="callout c-amber">These test numbers are from the Block 1 test. The Coach reissues them from the Block 2 maxes in Week 10.</div>`;
  const readiness = getReadiness(weekN, slotIdx);
  if (!locked) {
    const opts = [['rough','😴','Rough night'],['okay','😐','Okay'],['fresh','💪','Fresh']];
    h += `<div class="ready-card" data-week="${weekN}" data-slot="${slotIdx}">
      <span class="ready-q">How'd you sleep?</span>
      <div class="ready-chips">${opts.map(([v,e,l]) =>
        `<button class="ready-chip${readiness===v?' selected':''}" onclick="tapReadiness(this,'${v}')">${e} ${l}</button>`).join('')}
      </div></div>`;
  }
  if (readiness === 'rough' && !locked) h += `<div class="callout c-amber">Rough night: pick Floor, or do the lighter 5-rep set. Moving the test a day is fine too. Loads are not changed for you.</div>`;
  h += `<div class="callout c-blue">Test day. Warm up, ramp, then ONE top set — no second attempt. Stop the set at the first sign of form breaking or a sharp slowdown. A pain flag today beats the test.</div>`;
  const primers = { lower: ACC.primerLower, pushPull: ACC.primerPushPull, power: ACC.primerPower };
  h += `<div class="section"><div class="section-header">Warm-up · same every day</div>${accRows(testWeekView(ACC.warmupGeneral), weekN, slotIdx, false, locked, true)}</div>`;
  h += `<div class="section"><div class="section-header">Primer · today only</div>${accRows(testWeekView(primers[slot]), weekN, slotIdx, false, locked, true)}</div>`;
  if (slot === 'pushPull') {
    h += `<div class="section"><div class="section-header">Pull-up test · first, arms fresh</div>${testPullupBlock(weekN, slotIdx, locked)}</div>`;
    h += `<div class="section"><div class="section-header">Incline bench · test</div>${testLiftBlock(weekN, slotIdx, 'bench', locked)}</div>`;
  } else {
    const key = slot === 'lower' ? 'squat' : 'dl';
    h += `<div class="section"><div class="section-header">${TEST_WEEK.lifts[key].name} · test</div>${testLiftBlock(weekN, slotIdx, key, locked)}</div>`;
  }
  h += `<div class="section"><div class="section-header">Accessories · half volume</div>${accRows(testWeekView(ACC[slot], TEST_WEEK.keep[slot]), weekN, slotIdx, false, locked)}</div>`;
  const cooldowns = { lower: ACC.cooldownLower, pushPull: ACC.cooldownPushPull, power: ACC.cooldownPower };
  h += `<div class="section"><div class="section-header">Cool-down · optional</div>${accRows(testWeekView(cooldowns[slot]), weekN, slotIdx, false, locked, true)}</div>`;
  if (!locked) {
    h += `<div id="status-${weekN}-${slotIdx}"></div>`;
    h += `<button class="save-btn" onclick="saveSession(${weekN},${slotIdx},'${dayLabel}',this)">Save session to Google Sheets</button>`;
    h += `<button class="share-btn" onclick="shareDay(${weekN-1},${calDay},'Block ${BLOCK_LABEL_N} · Test week · ${dayLabel} — ${titles[slot]}')">Share this workout</button>`;
  }
  return h + `<div class="spacer"></div>`;
}

function buildEndReport() {
  const estStartTM = { squat: 255, bench: 190, dl: 365, ohp: 115 }; // Block 2 starting TMs (Dec 14)
  const gains = {};
  ['squat','bench','dl','ohp'].forEach(k => { gains[k] = TM[k] - estStartTM[k]; });
  return `
  <div class="section" style="margin-top:20px">
    <div class="section-header">Program complete · end-of-program report</div>
    <div class="report-hero">
      <div class="report-title">🏐 Block 2 — Strength + power complete</div>
      <div class="report-body">Training maxes now, against where Block 2 started on Dec 14. The test week comes next.</div>
    </div>
    <div style="padding:4px 0">
      <div class="report-stat"><span class="report-stat-label">Back Squat TM</span><span><span class="report-stat-val">${TM.squat} lbs</span>${gains.squat !== 0 ? `<span class="report-delta" style="color:${gains.squat > 0 ? 'var(--green)' : 'var(--red)'}">${gains.squat > 0 ? '+' : ''}${gains.squat}</span>` : ''}</span></div>
      <div class="report-stat"><span class="report-stat-label">Incline Bench TM</span><span><span class="report-stat-val">${TM.bench} lbs</span>${gains.bench !== 0 ? `<span class="report-delta" style="color:${gains.bench > 0 ? 'var(--green)' : 'var(--red)'}">${gains.bench > 0 ? '+' : ''}${gains.bench}</span>` : ''}</span></div>
      <div class="report-stat"><span class="report-stat-label">Hex Bar Deadlift TM</span><span><span class="report-stat-val">${TM.dl} lbs</span>${gains.dl !== 0 ? `<span class="report-delta" style="color:${gains.dl > 0 ? 'var(--green)' : 'var(--red)'}">${gains.dl > 0 ? '+' : ''}${gains.dl}</span>` : ''}</span></div>
      <div class="report-stat"><span class="report-stat-label">OHP TM</span><span><span class="report-stat-val">${TM.ohp} lbs</span>${gains.ohp !== 0 ? `<span class="report-delta" style="color:${gains.ohp > 0 ? 'var(--green)' : 'var(--red)'}">${gains.ohp > 0 ? '+' : ''}${gains.ohp}</span>` : ''}</span></div>
    </div>
  </div>
  <div class="callout c-blue" style="margin-top:12px">Block 2 complete. Get the Week 11 test numbers from the Coach before Monday.</div>`;
}

function buildWed(weekN, locked) {
  const w = WEEKS[weekN - 1];
  let h = `<div style="padding:12px 16px 0"><span class="day-tag tag-vb">VB practice tonight</span></div>`;
  if (locked) h += `<div class="locked-banner"><span>✓ Week ${weekN} completed — view only</span></div>`;
  if (w && w.tournament) {
    h += `<div class="callout c-amber" style="margin-top:12px">🏐 Tournament this Saturday: ${w.tournament}. Keep everything easy this week — you're tapering.</div>`;
  }
  h += `<div class="callout c-green" style="margin-top:12px">Practice 8–10:30pm. No lifting today. Do this pre-practice prep 30–45 min before you play.</div>`;
  h += `<div class="section"><div class="section-header">Pre-practice activation · 20–25 min</div>`;
  [['Assault bike easy','Low intensity — raise core temp without spiking HR','5 min'],
   ['Hip 90/90 switches','Full ROM both sides — hip capsule prep for lateral movement','2 × 8 each'],
   ['Ankle CARs + heel raise','Dorsiflexion — directly limits jump landing depth if stiff','2 × 10 each'],
   ['Adductor rock-back','Groin prep — lateral VB movement protection','2 × 8 each'],
   ['Band pull-apart','Rear cuff activation — mandatory before spiking and blocking','3 × 15'],
   ['Prone Y-T-W','Lower trap + scapular control — overhead hitting mechanics','2 × 8 each'],
   ['Ankle pogo (small, fast)','Achilles stiffness — biggest factor in reactive jump height','2 × 20'],
   ['Approach jumps at 70%','Pattern warm-up — don\'t go max effort before practice','3–4 reps'],
  ].forEach(([n,d,v]) => {
    h += `<div class="mob-row"><div class="mob-check" onclick="this.classList.toggle('checked')"></div><div class="mob-info"><div class="mob-name">${n}</div><div class="mob-detail">${d}</div><div class="mob-vol">${v}</div></div></div>`;
  });
  h += `</div><div class="callout c-green">VB practice is your energy systems work tonight. Don't add any gym sessions after.</div><div class="spacer"></div>`;
  return h;
}

function buildThu(weekN, locked) {
  let h = `<div style="padding:12px 16px 0"><span class="day-tag tag-rest">Recovery day</span></div>`;
  if (locked) h += `<div class="locked-banner"><span>✓ Week ${weekN} completed — view only</span></div>`;
  h += `<div class="callout c-gray" style="margin-top:12px">Between VB practice last night and heavy hex bar tomorrow — protect Friday's session. Keep everything easy.</div>`;
  h += `<div class="section"><div class="section-header">Mobility flow · 20–30 min</div>`;
  [['Hip 90/90 + thoracic rotation','Hip capsule + t-spine — two biggest limiters at 6\'10"','3 × 8 each, slow'],
   ['Couch stretch','Hip flexor — critical for DL setup, gets compressed sitting','2 min each side'],
   ['Adductor side-lying stretch','Groin recovery from lateral VB movement last night','90s each side'],
   ['Ankle CARs (slow)','Full circles — Achilles + ankle joint recovery','2 × 10 each'],
   ['Dead bug (slow)','Anterior core — re-establish brace without loading the back','2 × 6 each side'],
   ['Cat-cow + child\'s pose','Lumbar decompression after VB lateral loading','2 min'],
  ].forEach(([n,d,v]) => {
    h += `<div class="mob-row"><div class="mob-check" onclick="this.classList.toggle('checked')"></div><div class="mob-info"><div class="mob-name">${n}</div><div class="mob-detail">${d}</div><div class="mob-vol">${v}</div></div></div>`;
  });
  h += `</div><div class="section"><div class="section-header">Optional light cardio</div>`;
  h += `<div class="mob-row"><div class="mob-check" onclick="this.classList.toggle('checked')"></div><div class="mob-info"><div class="mob-name">Easy walk or bike</div><div class="mob-detail">20–30 min conversational pace — blood flow without fatigue</div><div class="mob-vol">Zone 1 only</div></div></div></div>`;
  h += `<div class="callout c-gray">Goal: arrive at Friday's hex bar session completely fresh.</div><div class="spacer"></div>`;
  return h;
}

function buildSat(weekN, locked) {
  let h = `<div style="padding:12px 16px 0"><span class="day-tag tag-pump">Arm pump day</span></div>`;
  if (locked) h += `<div class="locked-banner"><span>✓ Week ${weekN} completed — view only</span></div>`;
  h += `<div class="callout c-amber" style="margin-top:12px">No heavy loading, no leg work. Fun and upper body blood flow only. Leave 2–3 reps in the tank.</div>`;
  h += `<div class="section"><div class="section-header">Arm pump · tap name for cues</div>${accRows(PUMP, weekN, 5, false, locked)}</div>`;
  h += `<div class="callout c-amber">Keep it fun. No PRs today — just a good pump and get out in 45 min.</div>`;
  if (!locked) {
    h += `<div id="status-${weekN}-5"></div><button class="save-btn" onclick="saveSession(${weekN},5,undefined,this)">Save session to Google Sheets</button>`;
  }
  return h + `<div class="spacer"></div>`;
}

function buildSun() {
  return `<div style="padding:12px 16px 0"><span class="day-tag tag-rest">Full rest</span></div>
  <div class="rest-hero">
    <div class="rest-title">Rest day</div>
    <div class="rest-body">Full recovery. No gym, no drills. Sleep, eat, hydrate.<br><br>At 6'10" and 240 lbs, your connective tissue needs this more than most. Adaptation happens during recovery — not the session.</div>
  </div>
  <div class="section" style="margin-top:12px">
    <div class="section-header">Optional — if you feel like moving</div>
    <div class="mob-row"><div class="mob-check" onclick="this.classList.toggle('checked')"></div><div class="mob-info"><div class="mob-name">Easy walk</div><div class="mob-detail">20–30 min conversational pace — blood flow only</div><div class="mob-vol">Zone 1</div></div></div>
    <div class="mob-row"><div class="mob-check" onclick="this.classList.toggle('checked')"></div><div class="mob-info"><div class="mob-name">Hip + ankle mobility</div><div class="mob-detail">90/90s, ankle CARs, couch stretch — 10–15 min total</div><div class="mob-vol">Optional</div></div></div>
  </div>
  <div class="callout c-gray" style="margin-top:12px">Monday is back squat day. Show up fresh.</div>
  <div class="spacer"></div>`;
}

const LIFT_DAY_MAP = [0, 1, null, null, 2, null, null]; // Mon=0, Tue=1, Fri=2

function buildTournamentFriday(weekN, w, locked) {
  let h = `<div style="padding:12px 16px 0"><span class="day-tag tag-vb">Pre-tournament</span></div>`;
  if (locked) h += `<div class="locked-banner"><span>✓ Week ${weekN} completed — view only</span></div>`;
  h += `<div class="callout c-amber" style="margin-top:12px">🏐 Tournament tomorrow: ${w.tournament}. NO lifting today — fresh legs win matches. Activation only, 15 minutes max.</div>`;
  h += `<div class="section"><div class="section-header">Optional activation · 15 min max</div>`;
  [['Band external rotations','Rotator cuff primed for tomorrow\'s swings','2 × 15 each'],
   ['Shoulder CARs','Full range, slow and controlled','2 × 5 each direction'],
   ['Light calf raises','Blood flow, not fatigue — cramp prevention','2 × 20'],
   ['Hip 90/90 switches','Hip mobility for low defensive positions','1 × 8 each side'],
   ['Easy walk','Keep blood moving, nothing more','10–15 min'],
  ].forEach(([n,d,v]) => {
    h += `<div class="mob-row"><div class="mob-check" onclick="this.classList.toggle('checked')"></div><div class="mob-info"><div class="mob-name">${n}</div><div class="mob-detail">${d}</div><div class="mob-vol">${v}</div></div></div>`;
  });
  h += `</div>`;
  h += `<div class="callout c-blue">Hydration and sodium start NOW, not tomorrow morning. Cramping prevention is a today problem.</div>`;
  if (w.n === 9) h += buildEndReport();
  return h + `<div class="spacer"></div>`;
}
function buildHomeDay(weekN, slot, w, calDay) {
  const locked = isDayLocked(weekN, calDay);
  const dayLabel = DAY_NAMES[calDay];
  const titles = { homeUpper:'Home — upper hypertrophy', homeLower:'Home — lower + core' };
  const slotIdx = slot === 'homeUpper' ? 3 : 4;
  let h = `<div style="padding:12px 16px 0"><span class="day-tag tag-lift">${titles[slot]}</span></div>`;
  if (locked) h += lockBannerHTML(weekN, calDay === undefined ? 5 : calDay);
  h += `<div class="callout c-blue">${getHomeCallout(slot)}</div>`;
  const mins = HOME_MINIMUM[slot] || {};
  const withMin = (ACC[slot] || []).map(ex => ({ ...ex, homeMin: mins[ex.id || exId(ex.name)] || 0 }));
  h += `<div class="section"><div class="section-header">Exercises · Minimum first, Bonus optional</div>${accRows(withMin, weekN, slotIdx, false, locked)}</div>`;
  const homeCool = slot === 'homeUpper' ? ACC.cooldownHomeUpper : ACC.cooldownHomeLower;
  h += `<div class="section"><div class="section-header">Cool-down · optional</div>${accRows(homeCool, weekN, slotIdx, false, locked, true)}</div>`;
  if (!locked) {
    h += `<div id="status-${weekN}-${slotIdx}"></div>`;
    h += `<button class="save-btn" onclick="saveSession(${weekN},${slotIdx},'${dayLabel}',this)">Save to Google Sheets</button>`;
    h += `<button class="share-btn" onclick="shareDay(${weekN-1},${calDay},'Block ${BLOCK_LABEL_N} · Week ${weekN} · ${dayLabel} — ${titles[slot]}')">Share this workout</button>`;
  }
  return h + `<div class="spacer"></div>`;
}
function buildPrehab(weekN, w, calDay) {
  const locked = isDayLocked(weekN, calDay === undefined ? 5 : calDay);
  let h = `<div style="padding:12px 16px 0"><span class="day-tag tag-vb">Prehab · 15 min</span></div>`;
  if (locked) h += lockBannerHTML(weekN, calDay === undefined ? 5 : calDay);
  h += `<div class="callout c-green">Saturday prehab — 15 minutes, no excuses. Two days before Monday's gym session. Shoulder and knee maintenance that compounds across the whole block.</div>`;
  h += `<div class="section"><div class="section-header">Prehab circuit · tap to check off</div>${accRows(w && w.testWeek ? testWeekView(ACC.prehab) : ACC.prehab, weekN, 5, false, locked, true)}</div>`;
  h += `<div class="section"><div class="section-header">Zone 2 · the cramping lever</div>${accRows([{ rest:0, name:'Zone 2 aerobic', meta:'30-40 min', rec:'conversational pace', cue:'Brisk walk with the stroller, home stairs, or bike/stairmaster if you are at the gym. You must be able to hold a conversation — if you cannot, slow down. This is the piece that actually raises the ceiling you played under in the finals, and it only works if it is boring and consistent. Sunday counts as a second dose if life allows.', sets:['30-40 min'] }], weekN, 5, false, locked)}</div>`;
  return h + `<div class="spacer"></div>`;
}
function buildOffDay(weekN, w) {
  let h = `<div style="padding:12px 16px 0"><span class="day-tag tag-vb">Recovery day</span></div>`;
  h += `<div class="callout c-green" style="margin-top:12px">No barbell today. Ten minutes of shoulder care + optional zone-2 — this is where the cuff actually rebuilds and the anti-cramp engine gets built.</div>`;
  h += `<div class="section"><div class="section-header">Home cuff routine · ~10 min</div>`;
  [['Band external rotation','Slow, controlled, pain-free range only','2 × 15 each side'],
   ['Prone T raise','Face down, thumbs up, squeeze blades','2 × 10'],
   ['Serratus wall slide','Reach long at the top','2 × 10'],
   ['Sleeper stretch','Gentle — stretch, never pain','30s each side'],
  ].forEach(([n,d,v]) => {
    h += `<div class="mob-row"><div class="mob-check" onclick="this.classList.toggle('checked')"></div><div class="mob-info"><div class="mob-name">${n}</div><div class="mob-detail">${d}</div><div class="mob-vol">${v}</div></div></div>`;
  });
  h += `</div>`;
  h += `<div class="section"><div class="section-header">Zone-2 · optional but valuable</div>`;
  h += `<div class="mob-row"><div class="mob-check" onclick="this.classList.toggle('checked')"></div><div class="mob-info"><div class="mob-name">Brisk walk (stroller counts) or home stairs</div><div class="mob-detail">Conversational pace from your front door — aerobic base = later fatigue = less cramping. Rough night? Just the cuff work above is a successful day</div><div class="mob-vol">30–40 min</div></div></div>`;
  h += `</div>`;
  return h + `<div class="spacer"></div>`;
}
function buildActivationDay(weekN, w) {
  let h = `<div style="padding:12px 16px 0"><span class="day-tag tag-vb">Pre-tournament</span></div>`;
  h += `<div class="callout c-amber" style="margin-top:12px">🏐 ${w.tournament} is coming. NO lifting — fresh legs and a quiet shoulder win matches. Activation only, 15 minutes max.</div>`;
  [['Band external rotations','Wake the cuff, do not fatigue it','2 × 15 each'],
   ['Shoulder CARs','Full range, slow and controlled','2 × 5 each direction'],
   ['Light calf raises','Blood flow only — cramp prevention','2 × 20'],
   ['Hip 90/90 switches','Hip mobility for low defensive positions','1 × 8 each side'],
   ['Easy walk','Keep blood moving, nothing more','10–15 min'],
  ].forEach(([n,d,v]) => {
    h += `<div class="mob-row"><div class="mob-check" onclick="this.classList.toggle('checked')"></div><div class="mob-info"><div class="mob-name">${n}</div><div class="mob-detail">${d}</div><div class="mob-vol">${v}</div></div></div>`;
  });
  h += `<div class="callout c-blue">Hydration and sodium start today, not tournament morning.</div>`;
  return h + `<div class="spacer"></div>`;
}
function buildOlympianDay(weekN, w) {
  let h = `<div style="padding:12px 16px 0"><span class="day-tag tag-vb">Olympian session 🏐</span></div>`;
  h += `<div class="callout c-amber" style="margin-top:12px">Training with an Olympian today. No lifting — you tapered the shoulder all week for this.</div>`;
  h += `<div class="section"><div class="section-header">The game plan</div>`;
  [['Steal the invisible stuff','Footwork, positioning, vision, serve-receive habits — these transfer forever','all session'],
   ['Swing when drills demand it',"Don't audition your arm — an Olympian respects load management",'as needed'],
   ['If the shoulder barks','Shift to learning mode, not push-through mode','instantly'],
   ['Light cuff activation beforehand','Band ER 2 × 10 each, shoulder CARs','10 min prior'],
  ].forEach(([n,d,v]) => {
    h += `<div class="mob-row"><div class="mob-check" onclick="this.classList.toggle('checked')"></div><div class="mob-info"><div class="mob-name">${n}</div><div class="mob-detail">${d}</div><div class="mob-vol">${v}</div></div></div>`;
  });
  h += `</div><div class="callout c-blue">Log it with the 🏐 button afterward — including how the shoulder responded.</div>`;
  return h + `<div class="spacer"></div>`;
}
function buildTournamentSat(weekN, w) {
  let h = `<div style="padding:12px 16px 0"><span class="day-tag tag-vb">Tournament day</span></div>`;
  h += `<div class="callout c-amber" style="margin-top:12px">🏐 ${w.tournament} — Tournament day. No lifting. Go compete.</div>`;
  h += `<div class="section"><div class="section-header">Tournament checklist</div>`;
  [['Electrolytes + sodium every hour','Not just water — sodium is the cramp lever','all day'],
   ['Stay loose between matches','Shade + easy movement, don\'t go fully static','between matches'],
   ['Band work before match one','Light external rotations to wake the cuff up','2 × 10'],
   ['Log it afterward','🏐 button on the Activity tab','30 seconds'],
  ].forEach(([n,d,v]) => {
    h += `<div class="mob-row"><div class="mob-check" onclick="this.classList.toggle('checked')"></div><div class="mob-info"><div class="mob-name">${n}</div><div class="mob-detail">${d}</div><div class="mob-vol">${v}</div></div></div>`;
  });
  h += `</div>`;
  return h + `<div class="spacer"></div>`;
}

function buildWeekContent(weekIdx) {
  const w = WEEKS[weekIdx];
  const loads = calcLoads(w.n);
  let html = '';
  for (let d = 0; d < 7; d++) {
    const token = (w.days && w.days[d]) || 'off';
    let content;
    if (w.testWeek && (token === 'lower' || token === 'push-pull' || token === 'power')) content = buildTestDay(w.n, token === 'push-pull' ? 'pushPull' : token, w, d);
    else if (token === 'lower') content = buildGymDay(w.n, 'lower', w, loads, d);
    else if (token === 'push-pull') content = buildGymDay(w.n, 'pushPull', w, loads, d);
    else if (token === 'power') content = buildGymDay(w.n, 'power', w, loads, d);
    else if (token === 'home-upper') content = buildHomeDay(w.n, 'homeUpper', w, d);
    else if (token === 'home-lower') content = buildHomeDay(w.n, 'homeLower', w, d);
    else if (token === 'prehab') content = buildPrehab(w.n, w, d);
    else if (token === 'activation') content = buildActivationDay(w.n, w);
    else if (token === 'tournament') content = buildTournamentSat(w.n, w);
    else content = buildOffDay(w.n, w);
    const isActive = d === currentDayIdx;
    html += `<div class="day-screen${isActive?' active':''}" id="day-${weekIdx}-${d}">${content}</div>`;
  }
  return html;
}

// ── Render ──
function renderWeekStrip() {
  document.getElementById('weekStrip').innerHTML = WEEKS.map((w, i) => {
    const done = isWeekComplete(w.n);
    const cls = done ? 'done' : (w.n === getTodayWeekIdx() + 1 ? 'current' : 'upcoming');
    return `<button class="week-pill ${cls}${i===currentWeekIdx?' active':''}" onclick="switchWeek(${i})">W${w.n}<div class="wdot"></div></button>`;
  }).join('');
}

function renderWeekInfo() {
  const w = WEEKS[currentWeekIdx];
  const badge = isWeekComplete(w.n) ? '<span class="done-badge">Completed</span>' : '';
  document.getElementById('weekInfo').innerHTML = `<span class="week-title">${w.phase}</span><span class="week-meta">${w.dates} &middot; ${w.intensity} &middot; ${w.volume}</span>${badge}`;
  const heroLbl = document.getElementById('heroWeekLabel');
  if (heroLbl) heroLbl.textContent = w.testWeek ? 'Test week' : `Week ${w.n} of 10`;
}

function renderDayStrip() {
  const todayDayIdx = getTodayDayIdx();
  const todayWeekIdx = getTodayWeekIdx();
  const days = [
    {label:'Mon',cls:'lift-day'},{label:'Tue',cls:'lift-day'},{label:'Wed',cls:'vb-day'},
    {label:'Thu',cls:''},{label:'Fri',cls:'lift-day'},{label:'Sat',cls:'pump-day'},{label:'Sun',cls:''},
  ];
  document.getElementById('dayStrip').innerHTML = days.map((d, i) => {
    const isToday = i === todayDayIdx && currentWeekIdx === todayWeekIdx;
    const todayMarker = isToday ? '<div class="today-dot"></div>' : '';
    return `<button class="day-pill ${d.cls}${i===currentDayIdx?' active':''}${isToday?' today-pill':''}" onclick="switchDay(${i})">${d.label}<div class="ddot"></div>${todayMarker}</button>`;
  }).join('');
}

function renderContent() {
  document.getElementById('programContent').innerHTML = buildWeekContent(currentWeekIdx);
  applyCachedInputs();
  attachCacheListeners();
  restoreCheckmarks();
  refreshTestUI();
  setTimeout(updateProgress, 50);
}

function switchWeek(idx) {
  currentWeekIdx = idx;
  currentDayIdx = 0;
  stopTimer();
  renderWeekStrip();
  renderWeekInfo();
  renderDayStrip();
  renderContent();
}

function switchDay(idx) {
  const dir = idx > currentDayIdx ? 'slide-fwd' : 'slide-back';
  currentDayIdx = idx;
  document.querySelectorAll('.day-pill').forEach((p,i) => p.classList.toggle('active', i===idx));
  document.querySelectorAll('.day-screen').forEach((s,i) => {
    s.classList.remove('slide-fwd','slide-back');
    s.classList.toggle('active', i===idx);
    if (i === idx) s.classList.add(dir);
  });
  stopTimer();
  setTimeout(updateProgress, 50);
}

// The "?" beside the effort chips: open the guide at a section. Screens are only hidden, so nothing typed is lost.
function openGuide(section) {
  showScreen('guide');
  const el = document.getElementById('guide-' + (section || 'effort'));
  if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' });
}
function showScreen(name) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById('screen-'+name).classList.add('active');
  document.getElementById('mainHeader').style.display = name==='program' ? 'block' : 'none';
  document.getElementById('appBanner').style.display = name==='program' ? 'block' : 'none';
  ['program','warmup','activity','guide','maxes'].forEach(n => {
    const icon = document.getElementById('ni-'+n);
    const lbl = document.getElementById('nl-'+n);
    if (icon) icon.className = 'nav-icon'+(n===name?' on':'');
    if (lbl) lbl.className = 'nav-lbl'+(n===name?' on':'');
  });
  // Show VB FAB only on activity screen
  const vbFab = document.getElementById('vbFabWrap');
  if (vbFab) vbFab.style.display = name==='activity' ? 'flex' : 'none';
  // Show LB plate calc FAB only on program screen
  const plateFab = document.getElementById('plateFab');
  if (plateFab) plateFab.style.display = name==='program' ? 'flex' : 'none';
  if (name==='activity') loadActivity();
  if (name==='maxes') { renderMaxesInputs(); applyTheme(getStoredTheme()); }
}

// ── Google Sheets ──
// Change the load used for one rep-logged set (only needed when it differs from the plan)
function editSetLoad(btn) {
  const inp = btn.closest('.set-wrap').querySelector('.set-input');
  if (!inp) return;
  const cur = inp.dataset.load || 'BW';
  const ans = window.prompt('Load used for this set — pounds added, or BW', cur === 'BW' ? 'BW' : cur.replace(/^\+/, ''));
  if (ans === null) return; // cancelled
  const next = normalizeLoadInput(ans);
  if (next === null) { window.alert('Enter BW or a number of pounds, like 10.'); return; }
  inp.dataset.load = next;
  btn.textContent = loadLabel(next);
  btn.classList.toggle('edited', next !== inp.dataset.plan);
  saveInputToCache(buildCacheKey(inp) + ':load', next);
  haptic(8);
}
// Checked rep-logged sets with no valid reps are not saved — say so on the save screen
function missingRepsNoteHTML(weekN, dayN) {
  const missing = [];
  document.querySelectorAll(`.set-input[data-replog][data-week="${weekN}"][data-day="${dayN}"]:not([data-nolog])`).forEach(inp => {
    const checked = inp.closest('.set-input-row') && inp.closest('.set-input-row').querySelector('.set-check.checked');
    if (checked && cleanReps(inp.value) === null) missing.push(`${inp.dataset.ex} S${parseInt(inp.dataset.s, 10) + 1}`);
  });
  if (!missing.length) return '';
  return `<div class="callout c-amber" style="margin-top:8px">No reps entered, so not saved: ${repEsc(missing.join(', '))}. Add the reps and tap Save again.</div>`;
}

const INPUT_IDS = {}; // exercise name → id, filled from the inputs on screen
function benchSwapped(weekN, dayN) {
  return Array.from(document.querySelectorAll(`.set-input[data-week="${weekN}"][data-day="${dayN}"][data-exid="${BENCH_SWAP.id}"]`)).some(i => i.value.trim() !== '');
}
function getInputsForDay(weekN, dayN) {
  const data = {};
  // Accessories
  document.querySelectorAll(`.set-input[data-week="${weekN}"][data-day="${dayN}"]:not([data-nolog])`).forEach(inp => {
    const ex = inp.getAttribute('data-ex');
    const s = parseInt(inp.getAttribute('data-s'));
    if (inp.dataset.exid) INPUT_IDS[ex] = inp.dataset.exid;
    if (!data[ex]) data[ex] = [];
    if (optionalSkipped(inp)) { data[ex][s] = '-'; return; } // optional extra set not done: nothing saved
    if (inp.dataset.replog) {
      // Reps only; no valid reps means the set is not saved (plan text like BW is never saved as a result)
      const composed = composeRepValue(inp.value, inp.dataset.load);
      data[ex][s] = composed === null ? '-' : composed;
    } else {
      const repsInp = inp.parentElement && inp.parentElement.querySelector('.acc-reps');
      const wt = String(inp.value || '').trim();
      if (repsInp && /^\d+(?:\.\d+)?$/.test(wt)) {
        const r = cleanReps(repsInp.value) || cleanReps(repsInp.dataset.planReps); // cleared box → planned reps
        data[ex][s] = r ? `${wt}×${r}` : wt;
      } else {
        data[ex][s] = inp.value || '-';
      }
    }
  });
  // Primary lifts — combine reps × weight per set
  const liftData = {};
  document.querySelectorAll(`.lift-input[data-week="${weekN}"][data-day="${dayN}"]`).forEach(inp => {
    const ex = inp.getAttribute('data-ex');
    const s = parseInt(inp.getAttribute('data-s'));
    const type = inp.getAttribute('data-type');
    if (!liftData[ex]) liftData[ex] = {};
    if (!liftData[ex][s]) liftData[ex][s] = {};
    liftData[ex][s][type] = optionalSkipped(inp) ? '-' : (inp.value || '-');
  });
  // Bench swap row filled in: the incline bench was not done, so its sets are not saved (bench history shows only real sets)
  const swapped = benchSwapped(weekN, dayN);
  Object.entries(liftData).forEach(([ex, sets]) => {
    if (swapped && /__bench$/.test(ex)) return;
    data[ex] = Object.values(sets).map(s => `${s.weight || '-'}×${s.reps || '-'}`);
  });
  return data;
}

const _savingSessions = {};
const _lastSessionSave = {};
const _lastFeedbackSig = {};
async function saveSession(weekN, dayN, dayLabelOverride, btnEl) {
  const lockKey = `${weekN}-${dayN}`;
  if (_savingSessions[lockKey]) return; // ignore repeat taps while a save is running
  _savingSessions[lockKey] = true;
  const statusEl = document.getElementById(`status-${weekN}-${dayN}`);
  const btn = btnEl || document.querySelector(`button[onclick="saveSession(${weekN},${dayN})"]`);
  const btnLabel = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }
  if (navigator.vibrate) { try { navigator.vibrate(15); } catch(e){} }
  // Snapshot PRs BEFORE saving so we can compare this session against history
  const prSnapshot = snapshotPRs();
  const sessionLifts = (dayN === 0 || dayN === 1 || dayN === 2) ? getSessionLiftBests(weekN, dayN) : [];
  const inputs = getInputsForDay(weekN, dayN);
  const date = new Date().toLocaleDateString('en-US');
  const dayLabel = dayLabelOverride || DAY_NAMES[dayN]; // fix: Friday no longer saved as 'Wednesday'
  try {
    const now = new Date();
    const session = localSessionId(now, dayLabel);
    const setRows = [];
    const legacy = [];
    Object.entries(inputs).forEach(([ex, sets]) => {
      legacy.push({ tab: 'Log', row: [date, `Week ${weekN}`, dayLabel, ex, sets.length, '', ...sets] });
      const id = (INPUT_IDS[ex]) || exId(ex);
      const name = ex.split('__')[0].trim();
      sets.forEach((v, i) => {
        if (v === undefined || v === null || v === '' || v === '-' || /^-×/.test(v)) return;
        const pv = parseSetValue(v);
        setRows.push([date, `Week ${weekN}`, dayLabel, session, id, name, i + 1, String(v), pv.weight, pv.reps, '', blockForWeek(weekN).id]);
      });
    });
    // Effort taps (Easy / Right / Grind + note) travel in their own small job
    const fbRows = collectFeedbackRows(weekN, dayN, session, date, dayLabel);
    // Nothing entered at all: don't queue an empty save (it could never be confirmed)
    if (!setRows.length && !fbRows.length) {
      if (statusEl) statusEl.innerHTML = `<div class="callout c-amber sync-note" style="margin-top:8px">Nothing to save yet — no sets have anything entered.${missingRepsNoteHTML(weekN, dayN)}</div>`;
      if (btn) { btn.disabled = false; btn.textContent = btnLabel || 'Save session to Google Sheets'; }
      return;
    }
    // A second tap on an identical session within 2 minutes is ignored
    const sig = JSON.stringify(setRows.map(r => r.slice(4, 8)));
    const last = _lastSessionSave[lockKey];
    if (setRows.length && last && last.sig === sig && Date.now() - last.at < 120000) {
      if (statusEl) statusEl.innerHTML = `<div class="callout c-success sync-note" style="margin-top:8px">Already saved — no duplicate added.</div>`;
      if (btn) { btn.textContent = 'Saved ✓'; setTimeout(()=>{ btn.disabled=false; btn.textContent='Save session to Google Sheets'; }, 3000); }
      return;
    }
    let saveId = newSaveId();
    let queuedAny = false;
    if (setRows.length) {
      queuedAny = true;
      _lastSessionSave[lockKey] = { sig, at: Date.now() };
      queueSave({ id: saveId, tab: 'Sets', rows: setRows, legacy, label: `${dayLabel} session` });
    }
    // How each exercise felt (Easy / Right / Grind + note) goes in its own small job.
    // Only re-sent if something changed since the last save of this day.
    const fbSig = JSON.stringify(fbRows.map(r => r.slice(4, 8)));
    if (fbRows.length && _lastFeedbackSig[lockKey] !== fbSig) {
      _lastFeedbackSig[lockKey] = fbSig;
      const fbId = newSaveId();
      queueSave({ id: fbId, tab: 'Feedback', rows: fbRows, legacy: fbRows.map(r => ({ tab: 'Feedback', row: r })), label: `${dayLabel} feedback` });
      queuedAny = true;
      if (!setRows.length) saveId = fbId; // only effort notes this time — the status note follows that job
    }
    if (!queuedAny) { // only effort notes, and they were already sent
      if (statusEl) statusEl.innerHTML = `<div class="callout c-success sync-note" style="margin-top:8px">Already saved — nothing new to send.</div>`;
      if (btn) { btn.disabled = false; btn.textContent = btnLabel || 'Save session to Google Sheets'; }
      return;
    }
    applyLocalHistory(); // "last time" includes this session straight away
    if (statusEl) statusEl.innerHTML = syncNoteHTML(saveId) + missingRepsNoteHTML(weekN, dayN);
    if (btn) { btn.textContent = 'Saved ✓'; setTimeout(()=>{ btn.disabled=false; btn.textContent='Save session to Google Sheets'; }, 3000); }
    // This day is now in the Sets tab / outbox, so it turns read-only (other days of the week stay editable).
    // applyLocalHistory above already recorded it; redraw after the "Saved ✓" feedback registers.
    if (setRows.length) {
      clearChecksForDay(weekN, dayN);
      renderWeekStrip();
      setTimeout(renderContent, 1200);
    }
    // Detect PRs against the pre-save snapshot
    const prs = detectPRs(prSnapshot, sessionLifts);
    if (prs.length) {
      // Slight delay so the "Saved ✓" feedback registers before the celebration
      setTimeout(() => celebratePRs(prs), 600);
    }
  } catch(e) {
    if (statusEl) statusEl.innerHTML = `<div class="callout c-error" style="margin-top:8px">Couldn't save — try again</div>`;
    if (btn) { btn.disabled=false; btn.textContent='Save session to Google Sheets'; }
  } finally {
    delete _savingSessions[lockKey];
  }
}

async function saveMaxes() {
  const btn = event.target;
  const statusEl = document.getElementById('maxes-status');
  btn.disabled=true; btn.textContent='Saving...';
  const row = [new Date().toLocaleDateString('en-US'), document.getElementById('tm-squat').value, document.getElementById('tm-bench').value, document.getElementById('tm-dl').value, document.getElementById('tm-ohp').value];
  try {
    const saveId = newSaveId();
    queueSave({ id: saveId, tab: 'Maxes', rows: [row], legacy: [{ tab: 'Maxes', row }], label: 'Maxes' });
    statusEl.innerHTML = syncNoteHTML(saveId);
    btn.textContent='Saved ✓';
    setTimeout(()=>{btn.disabled=false;btn.textContent='Save maxes to sheet';},3000);
  } catch(e) {
    statusEl.innerHTML='<div class="callout c-error" style="margin-top:8px">Save failed — check your connection</div>';
    btn.disabled=false; btn.textContent='Save maxes to sheet';
  }
}

// ── Share a day's workout ──
// Reads the rendered day screen so it exports what is actually on screen,
// including any weights Colin edited, then hands off to the iOS share sheet.
function buildShareText(screenEl, headerLine) {
  const lines = [headerLine, ''];
  let usedTM = false;
  let usedSS = false;
  screenEl.querySelectorAll('.section').forEach(sec => {
    const hdr = sec.querySelector('.section-header');
    const rawTitle = hdr ? hdr.textContent.trim() : '';
    // Keep the whole header when it names a superset partner; otherwise drop the UI hint after the ·
    const title = /SS [A-Z]/.test(rawTitle) ? rawTitle.replace(/SS ([A-Z])/, 'Superset $1') : rawTitle.split('·')[0].trim();
    const body = [];
    // Primary lift rows
    sec.querySelectorAll('.lift-row').forEach(row => {
      const lbl = row.querySelector('.lift-label');
      if (!lbl) return;
      const name = lbl.childNodes[0] ? lbl.childNodes[0].textContent.trim() : '';
      const subEl = lbl.querySelector('.lift-sub');
      const sub = subEl ? subEl.textContent.trim() : '';
      const pct = sub.match(/\d+%\s*TM/);          // share the percentage, not my weight
      const badge = row.querySelector('.badge');
      const target = row.querySelector('.lift-target');
      if (target) {                                  // warm-up rows
        const reps = badge ? badge.textContent.trim() : '';
        body.push(`  ${name} — ${reps}${pct ? ' @ ~'+pct[0] : (sub ? ' ('+sub+')' : '')}`);
        usedTM = true;
        return;
      }
      const reps = row.querySelector('.lift-input-reps');
      if (reps) {
        body.push(`  ${name} — ${reps.value} reps @ ${pct ? pct[0] : sub}`);
        usedTM = true;
      }
    });
    // Accessory rows
    sec.querySelectorAll('.acc-row').forEach(row => {
      const name = row.querySelector('.acc-name');
      const meta = row.querySelector('.acc-meta');
      const ss = row.querySelector('.ss-badge');
      const vals = [...row.querySelectorAll('.set-input')].map(i => i.dataset.replog ? (i.dataset.plan || '') : i.value).filter(Boolean);
      if (!name) return;
      let line = `  ${name.textContent.trim()} — ${meta ? meta.textContent.trim() : ''}`;
      if (vals.length) line += `: ${vals.join(' / ')}`;
      if (ss) { line += `  [Superset ${ss.textContent.trim().replace(/^SS\s*/, '')}]`; usedSS = true; }
      body.push(line);
    });
    if (body.length) { lines.push(title.toUpperCase()); lines.push(...body); lines.push(''); }
  });
  if (usedSS) lines.push('Superset letters (A, B, C...) = do those two back to back, alternating, and rest only after the pair.');
  if (usedTM) lines.push('Main lifts are % of training max — use your own TM (roughly 90% of your 1RM).');
  lines.push('— sent from my training app');
  return lines.join('\n');
}
async function shareDay(weekIdx, dayIdx, headerLine) {
  const screenEl = document.getElementById(`day-${weekIdx}-${dayIdx}`);
  if (!screenEl) return;
  const text = buildShareText(screenEl, headerLine);
  haptic(10);
  try {
    if (navigator.share) { await navigator.share({ title: headerLine, text }); return; }
    await navigator.clipboard.writeText(text);
    flashShareMsg('Copied to clipboard');
  } catch(e) {
    if (e && e.name === 'AbortError') return; // user dismissed the share sheet
    try { await navigator.clipboard.writeText(text); flashShareMsg('Copied to clipboard'); }
    catch(_) { flashShareMsg('Could not share on this device'); }
  }
}
function flashShareMsg(msg) {
  let el = document.getElementById('shareToast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'shareToast';
    el.className = 'share-toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add('visible');
  setTimeout(() => el.classList.remove('visible'), 1800);
}

// ── Check-in prompt ──
const CHECKIN_QUESTIONS = [
  { id:'home', q:'Home sessions happening?', opts:['Both days','One day','Struggling'] },
  { id:'knee', q:'Knee status vs last check?', opts:['Better','Same','Worse'] },
  { id:'shoulder', q:'Shoulder status?', opts:['Better','Same','Worse'] },
  { id:'progress', q:'Progressions on schedule?', opts:['Yes — chipping up','Most of them','Stalled on some'] },
  { id:'energy', q:'Energy in sessions?', opts:['Strong','Moderate','Dragging'] },
];
let checkinState = {};
function buildCheckinPrompt(weekN) {
  // Only show if not already submitted this week
  const c = loadCache();
  if (c.checkins && c.checkins[`w${weekN}`]) return `<div class="callout c-green" style="margin:12px 16px 0">✓ Week ${weekN} check-in logged — thanks.</div>`;
  return `<div class="checkin-card" id="checkinCard${weekN}">
    <div class="checkin-title">📋 Week ${weekN} Check-in</div>
    <div class="checkin-sub">Quick pulse — 30 seconds, then back to training</div>
    ${CHECKIN_QUESTIONS.map(q => `
      <div class="checkin-q">${q.q}</div>
      <div class="checkin-opts">${q.opts.map(o =>
        `<button class="checkin-opt" data-qid="${q.id}" data-val="${o}" onclick="tapCheckin(this)">${o}</button>`
      ).join('')}</div>
    `).join('')}
    <textarea class="vb-notes" id="checkinNotes${weekN}" placeholder="Anything else? (optional)" rows="2" style="margin-top:8px"></textarea>
    <button class="vb-save-btn" id="checkinSaveBtn${weekN}" onclick="submitCheckin(${weekN})" disabled>Submit check-in</button>
  </div>`;
}
function tapCheckin(btn) {
  const qid = btn.dataset.qid;
  const val = btn.dataset.val;
  checkinState[qid] = val;
  // Highlight selected in this question
  btn.closest('.checkin-opts').querySelectorAll('.checkin-opt').forEach(b => b.classList.toggle('selected', b === btn));
  haptic(6);
  // Enable submit when all questions answered
  const allCards = document.querySelectorAll('.checkin-card');
  allCards.forEach(card => {
    const btn2 = card.querySelector('[id^="checkinSaveBtn"]');
    if (btn2) btn2.disabled = CHECKIN_QUESTIONS.some(q => !checkinState[q.id]);
  });
}
async function submitCheckin(weekN) {
  const btn = document.getElementById(`checkinSaveBtn${weekN}`);
  if (btn) { btn.disabled = true; btn.textContent = 'Logging...'; }
  const notes = document.getElementById(`checkinNotes${weekN}`)?.value || '';
  const date = new Date().toLocaleDateString('en-US');
  const row = [date, `Week ${weekN}`,
    checkinState.home||'', checkinState.knee||'', checkinState.shoulder||'',
    checkinState.progress||'', checkinState.energy||'', notes];
  try {
    queueSave({ id: newSaveId(), tab: 'Check-ins', rows: [row], legacy: [{ tab: 'Check-ins', row }], label: `Week ${weekN} check-in` });
    const c = loadCache();
    if (!c.checkins) c.checkins = {};
    c.checkins[`w${weekN}`] = true;
    saveCache(c);
    checkinState = {};
    haptic(20);
    renderContent();
  } catch(e) {
    if (btn) { btn.disabled = false; btn.textContent = 'Retry'; }
  }
}

// ── VB Session logger ──
let vbState = { type: null, felt: null, pain: [], notes: '' };
function resetVBState() { vbState = { type: null, felt: null, pain: [], notes: '' }; }
function openVBLogger() {
  resetVBState();
  // Reset UI
  document.querySelectorAll('.vb-chip').forEach(c => c.classList.remove('selected'));
  document.querySelectorAll('.vb-feel').forEach(c => c.classList.remove('selected'));
  document.querySelectorAll('.vb-pain-chip').forEach(c => c.classList.remove('selected'));
  document.getElementById('vbNotes').value = '';
  // Date: today by default; any day in the last 30 can be picked
  const now = new Date();
  const dateInp = document.getElementById('vbDate');
  dateInp.value = isoDay(now);
  dateInp.max = isoDay(now);
  dateInp.min = isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - VB_MAX_DAYS_BACK));
  onVBDateChange();
  document.getElementById('vbModal').classList.add('visible');
  haptic(8);
  updateVBSaveButton();
}
function onVBDateChange() {
  const now = new Date();
  const d = vbDateFromInput(document.getElementById('vbDate').value, now);
  document.getElementById('vbDateErr').hidden = !!d;
  const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const isToday = d && isoDay(d) === isoDay(now);
  document.getElementById('vbModalDate').textContent = d ? `${isToday ? 'Today' : 'Past session'} — ${days[d.getDay()]}, ${months[d.getMonth()]} ${d.getDate()}` : 'Pick a date';
  updateVBSaveButton();
}
function closeVBLogger() {
  document.getElementById('vbModal').classList.remove('visible');
}
function setVBType(t) {
  vbState.type = t;
  document.querySelectorAll('.vb-chip').forEach(c => c.classList.toggle('selected', c.dataset.type === t));
  haptic(6);
  updateVBSaveButton();
}
function setVBFeel(f) {
  vbState.felt = f;
  document.querySelectorAll('.vb-feel').forEach(c => c.classList.toggle('selected', c.dataset.feel === f));
  haptic(6);
  updateVBSaveButton();
}
function toggleVBPain(p) {
  const idx = vbState.pain.indexOf(p);
  if (idx >= 0) vbState.pain.splice(idx, 1);
  else vbState.pain.push(p);
  document.querySelectorAll('.vb-pain-chip').forEach(c => c.classList.toggle('selected', vbState.pain.includes(c.dataset.pain)));
  haptic(6);
}
function updateVBSaveButton() {
  const btn = document.getElementById('vbSaveBtn');
  if (!btn) return;
  const dateInp = document.getElementById('vbDate');
  const dateOk = !dateInp || !!vbDateFromInput(dateInp.value, new Date());
  btn.disabled = !(vbState.type && vbState.felt && dateOk);
}
async function saveVBSession() {
  if (!vbState.type || !vbState.felt) return;
  vbState.notes = document.getElementById('vbNotes').value.trim();
  const btn = document.getElementById('vbSaveBtn');
  btn.disabled = true;
  btn.textContent = 'Saving...';
  const day = vbDateFromInput(document.getElementById('vbDate').value, new Date());
  if (!day) { btn.disabled = false; btn.textContent = 'Save session'; onVBDateChange(); return; }
  const date = day.toLocaleDateString('en-US'); // the day it happened (today unless changed)
  const row = [date, vbState.type, vbState.felt, vbState.pain.join(', '), vbState.notes];
  try {
    queueSave({ id: newSaveId(), tab: 'VB Sessions', rows: [row], legacy: [{ tab: 'VB Sessions', row }], label: 'Volleyball session' });
    btn.textContent = 'Saved ✓';
    haptic(12);
    setTimeout(() => {
      closeVBLogger();
      btn.textContent = 'Save session';
      btn.disabled = false;
      loadActivity();
    }, 700);
  } catch(e) {
    btn.textContent = 'Save failed — retry';
    btn.disabled = false;
  }
}

// ── Activity feed — combines lifting (Log tab) and VB sessions (VB Sessions tab) ──
function parseSheetDate(raw) {
  if (!raw) return null;
  const d = new Date(raw);
  return isNaN(d.getTime()) ? null : d;
}
function formatActivityDate(d) {
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  return `${days[d.getDay()]} ${months[d.getMonth()]} ${d.getDate()}`;
}
function getWeekStart(d) {
  // Monday as week start
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  const monday = new Date(d);
  monday.setDate(d.getDate() + diff);
  monday.setHours(0,0,0,0);
  return monday;
}
function weekGroupLabel(weekStart, now) {
  const today = getWeekStart(now);
  const diff = Math.round((today - weekStart) / (7 * 86400000));
  if (diff === 0) return 'This Week';
  if (diff === 1) return 'Last Week';
  return `${diff} weeks ago`;
}

// One row per exercise per session, in the shape paintActivity expects: [date, week, day, exercise]
function activityLiftRows() {
  const seen = {};
  const out = [];
  currentHistory().forEach(e => {
    const key = e.session + '|' + e.id;
    if (seen[key]) return;
    seen[key] = true;
    out.push([e.date.toISOString(), e.week, e.day, e.name, e.session]);
  });
  return out;
}
function activityVBRows() {
  return tabRows(getCachedTab('VB Sessions')).concat(pendingRows('VB Sessions'));
}
async function loadActivity(opts) {
  const el = document.getElementById('activity-content');
  const firstLoad = !el.dataset.loaded;
  // Show what's on the phone immediately
  const hasLocal = getCachedTab('Sets') || getCachedTab('Log') || getCachedTab('VB Sessions') || pendingCount();
  let painted = false;
  if (hasLocal) {
    try { paintActivity(el, activityLiftRows(), activityVBRows()); painted = true; } catch(e) {}
  }
  if (!painted && firstLoad) el.innerHTML =
    '<div class="skel-group"></div>' +
    Array.from({length: 4}, (_, i) => `<div class="skel-row" style="animation-delay:${i * 0.08}s"><div class="skel-icon"></div><div class="skel-lines"><div class="skel-line" style="width:${55 + (i%3)*12}%"></div><div class="skel-line thin" style="width:${30 + (i%2)*15}%"></div></div></div>`).join('');
  try {
    // Refresh in parallel (shares any read already in flight); tolerate VB Sessions tab not existing yet
    const [liftRes, vbRes] = await Promise.allSettled([loadLastTimeData(opts), fetchTab('VB Sessions', opts)]);
    const liftOk = liftRes.status === 'fulfilled', vbOk = vbRes.status === 'fulfilled';
    if (!vbOk && !(liftOk && liftRes.value) && !painted) throw new Error('offline');
    const changed = !painted || (liftOk && liftRes.value) || (vbOk && vbRes.value.changed);
    if (!changed) return;
    paintActivity(el, activityLiftRows(), activityVBRows());
  } catch(e) {
    // Only show an error when there's nothing on screen — a failed background
    // refresh keeps the saved feed visible
    if (!painted && firstLoad) el.innerHTML = '<div class="empty-state">Could not load activity.<br>Check your internet connection.</div>';
  }
}

function paintActivity(el, liftRows, vbRows) {
  {
    // Group lifting by date+day to collapse multiple exercises into one entry
    const liftSessions = {};
    liftRows.forEach(r => {
      const dateRaw = r[0];
      const week = r[1];
      const day = r[2];
      const ex = r[3];
      const d = parseSheetDate(dateRaw);
      if (!d || !day) return;
      const key = r[4] || `${dateRaw}|${day}`;
      if (!liftSessions[key]) liftSessions[key] = { date: d, dateRaw, week, day, exercises: [] };
      liftSessions[key].exercises.push((ex || '').toString().split('__')[0]);
    });
    const liftEntries = Object.values(liftSessions).map(s => ({
      kind: 'lift',
      date: s.date,
      week: s.week,
      day: s.day,
      exercises: s.exercises,
    }));

    // VB sessions: [Date, Type, Felt, Pain, Notes]
    const vbEntries = vbRows.map(r => {
      const d = parseSheetDate(r[0]);
      if (!d) return null;
      return {
        kind: 'vb',
        date: d,
        type: r[1] || '',
        felt: r[2] || '',
        pain: r[3] || '',
        notes: r[4] || '',
      };
    }).filter(Boolean);

    const all = [...liftEntries, ...vbEntries].sort((a, b) => b.date - a.date);
    if (!all.length) {
      el.innerHTML = '<div class="empty-state">No activity logged yet.<br>Save a lift or tap the volleyball to log a session.</div>';
      return;
    }

    // Group by week start (Monday)
    const now = new Date();
    const groups = {};
    all.forEach(entry => {
      const ws = getWeekStart(entry.date);
      const key = ws.toISOString();
      if (!groups[key]) groups[key] = { weekStart: ws, entries: [] };
      groups[key].entries.push(entry);
    });
    const sortedGroups = Object.values(groups).sort((a,b) => b.weekStart - a.weekStart);

    let html = '';
    sortedGroups.forEach(g => {
      html += `<div class="activity-group-label">${weekGroupLabel(g.weekStart, now)}</div>`;
      g.entries.forEach(entry => {
        if (entry.kind === 'lift') {
          const exPreview = entry.exercises.slice(0,3).join(', ');
          const more = entry.exercises.length > 3 ? ` +${entry.exercises.length - 3} more` : '';
          html += `<div class="activity-row activity-row-lift">
            <div class="activity-icon">🏋️</div>
            <div class="activity-body">
              <div class="activity-headline">${entry.day} — ${entry.week}</div>
              <div class="activity-sub">${formatActivityDate(entry.date)}</div>
              <div class="activity-detail">${exPreview}${more}</div>
            </div>
          </div>`;
        } else {
          const feltIcon = entry.felt === 'good' ? '👍' : (entry.felt === 'rough' ? '👎' : '');
          const painChips = entry.pain ? entry.pain.split(',').map(p => p.trim()).filter(Boolean).map(p => `<span class="activity-pain-chip">${p}</span>`).join('') : '';
          const notesLine = entry.notes ? `<div class="activity-notes">"${entry.notes}"</div>` : '';
          html += `<div class="activity-row activity-row-vb">
            <div class="activity-icon">🏐</div>
            <div class="activity-body">
              <div class="activity-headline">${entry.type} session ${feltIcon}</div>
              <div class="activity-sub">${formatActivityDate(entry.date)}</div>
              ${painChips ? `<div class="activity-pain-row">${painChips}</div>` : ''}
              ${notesLine}
            </div>
          </div>`;
        }
      });
    });
    el.innerHTML = html + '<div class="spacer"></div>';
    el.dataset.loaded = '1';
  }
}

// ── Theme management ──
// 'auto' follows system preference (no data-theme attribute set)
// 'light' / 'dark' override via data-theme on <html>
const THEME_KEY = 'vb-theme-v1';
function getStoredTheme() {
  try { return localStorage.getItem(THEME_KEY) || 'auto'; } catch(e) { return 'auto'; }
}
function applyTheme(theme) {
  const html = document.documentElement;
  if (theme === 'auto') {
    html.removeAttribute('data-theme');
  } else {
    html.setAttribute('data-theme', theme);
  }
  // Update toggle UI if rendered
  document.querySelectorAll('.theme-opt').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-theme') === theme);
  });
}
function setTheme(theme) {
  try { localStorage.setItem(THEME_KEY, theme); } catch(e) {}
  applyTheme(theme);
  haptic(8);
}
// Apply stored theme as early as possible (before init render)
applyTheme(getStoredTheme());

// ── Sync status ──
// Under the save button: what happened to this save. Above the nav: anything still waiting.
function syncNoteHTML(saveId) {
  return `<div class="callout c-success sync-note" data-save-id="${saveId}" style="margin-top:8px">Saved on your phone · sending to Google Sheets…</div>`;
}
let _syncPillTimer = null;
function updateSyncPill(state, pending) {
  const pill = document.getElementById('syncPill');
  if (!pill) return;
  clearTimeout(_syncPillTimer);
  if (pending > 0) {
    pill.hidden = false;
    pill.classList.remove('ok');
    const n = pending === 1 ? '1 save' : `${pending} saves`;
    pill.textContent = state === 'sending' ? `Syncing ${n}…` : `${n} waiting · tap to retry`;
  } else if (!pill.hidden) {
    pill.classList.add('ok');
    pill.textContent = 'All saved to Google Sheets ✓';
    _syncPillTimer = setTimeout(() => { pill.hidden = true; }, 2500);
  }
}
onSync(ev => {
  updateSyncPill(ev.type, ev.pending);
  if (ev.type === 'synced' && ev.job) {
    document.querySelectorAll(`.sync-note[data-save-id="${ev.job.id}"]`).forEach(el => { el.textContent = 'Saved to Google Sheets ✓'; });
    // Pull the synced rows back down so the copy on the phone matches the sheet
    if (ev.job.tab === 'Sets') loadLastTimeData({ fresh: true });
    if (ev.job.tab === 'VB Sessions') fetchTab('VB Sessions', { fresh: true }).catch(() => {});
    if (ev.job.tab === PROPOSALS_TAB) loadProposals({ fresh: true });
  }
  if (ev.type === 'waiting') {
    const waiting = new Set(loadOutbox().map(j => j.id));
    document.querySelectorAll('.sync-note[data-save-id]').forEach(el => {
      if (waiting.has(el.dataset.saveId)) el.textContent = 'Saved on your phone · will send to Google Sheets when you have signal';
    });
  }
});

// ── Init ──
migrateBlockCache();
applyCachedTMs();
applyCachedProgram(); // targets and cues from the Program tab copy on the phone
applyLocalHistory(); // "last time" values from the copy on the phone, so they're there on first paint
applyCachedProposals(); // weekly proposals from the copy on the phone
renderWeekStrip();
renderWeekInfo();
renderDayStrip();
renderContent();
// Refresh from Google in the background — re-render only if anything actually changed
Promise.all([loadProgram(), loadLastTimeData(), loadProposals()]).then(([p, h, pr]) => { if (p || h || pr) renderContent(); updateProposalBanner(); });
// Send anything saved while offline last time
if (pendingCount()) { updateSyncPill('waiting', pendingCount()); flushOutbox(); }
// Service worker — network-first app shell so deploys appear on next open,
// with offline fallback. Relative path keeps the scope at the repo folder.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => { /* SW unsupported or file missing — app works fine without it */ });
}
