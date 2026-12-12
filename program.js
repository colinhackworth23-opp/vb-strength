// VB Strength — built-in program (weeks, exercise groups).
// The Program tab in the Google Sheet overrides the exercise groups once it exists.

// Training blocks. The current one is picked by date, so Block 2 takes over on Monday Dec 14 by itself and
// anything saved before then (the rest of the Block 1 test week) is still tagged Block 1.
// New log rows carry the block id in the Sets tab's Block column. Week numbers restart at 1 in every block.
const BLOCKS = [
  { id:'fall-2026-b1', n:1, start:new Date(2026, 8, 28), name:'Hypertrophy + foundation' },   // Mon Sep 28 2026
  // Mon Dec 14 2026 (month is 0-indexed). tms = the confirmed Maxes rows (Dec 11), set once on the phone when the block starts.
  { id:'winter-2026-b2', n:2, start:new Date(2026, 11, 14), name:'Strength + power', tms:{ squat:255, bench:190, dl:365, ohp:115 } },
];
function pickBlock(now) {
  let b = BLOCKS[0];
  BLOCKS.forEach(x => { if (now >= x.start) b = x; });
  return b;
}
const CURRENT_BLOCK = pickBlock(new Date());
const PROGRAM_BLOCK = CURRENT_BLOCK.id;
const PROGRAM_START = CURRENT_BLOCK.start; // Monday of Week 1 of the current block (local time)
// The block whose weeks the app shows (WEEKS and the Program tab below). Before it starts, only the week we are in
// (the old block's test week) still belongs to the old block; see blockForWeek in app.js.
const DATA_BLOCK = BLOCKS[BLOCKS.length - 1];

// Weeks where the LAST set of an exercise is an optional extra (Block 1 Week 8 only). Block 2 has none.
// Skipping one is not a missed set: it is not saved unless checked, and the progress bar and verdict chip do not wait for it.
const OPTIONAL_LAST_SET = {};
function isOptionalSet(weekN, idOrKey, setIdx, totalSets) {
  const ids = OPTIONAL_LAST_SET[weekN];
  return !!ids && ids.indexOf(idOrKey) !== -1 && totalSets > 1 && setIdx === totalSets - 1;
}

// ── Data ──
// Block 2 (SPEC.md "Block 2: strength and power"). pcts = the Coach's load table divided by TM, so 255 / 190 / 365 reproduce it.
// Squat and bench: 4 ascending sets (3 in Week 9); hex bar: 3 sets.
const WEEKS = [
  { n:1, phase:'Re-entry', dates:'Dec 14 – Dec 20', intensity:'66–74% TM', volume:'4×5', rpe:'5–6', reps:5,
    pcts:{ squat:[0.686,0.706,0.725,0.745], bench:[0.658,0.684,0.711,0.737], dl:[0.685,0.712,0.740] },
    days:['lower','home-lower','push-pull','home-upper','power','prehab','off'], lastLiftSlot:'power', done:false },
  { n:2, phase:'Strength', dates:'Dec 21 – Dec 27', intensity:'68–77% TM', volume:'4×5', rpe:'6', reps:5,
    pcts:{ squat:[0.706,0.725,0.745,0.765], bench:[0.684,0.711,0.737,0.763], dl:[0.712,0.740,0.767] },
    days:['lower','home-lower','push-pull','home-upper','power','prehab','off'], lastLiftSlot:'power', done:false },
  { n:3, phase:'Strength', dates:'Dec 28 – Jan 3', intensity:'71–80% TM', volume:'4×5', rpe:'7', reps:5,
    pcts:{ squat:[0.725,0.745,0.765,0.784], bench:[0.711,0.737,0.763,0.789], dl:[0.740,0.767,0.795] },
    days:['lower','home-lower','push-pull','home-upper','power','prehab','off'], lastLiftSlot:'power', done:false, checkin:3 },
  { n:4, phase:'Strength', dates:'Jan 4 – Jan 10', intensity:'74–82% TM', volume:'4×5', rpe:'7–8', reps:5,
    pcts:{ squat:[0.745,0.765,0.784,0.804], bench:[0.737,0.763,0.789,0.816], dl:[0.753,0.781,0.808] },
    days:['lower','home-lower','push-pull','home-upper','power','prehab','off'], lastLiftSlot:'power', done:false },
  { n:5, phase:'Heavy', dates:'Jan 11 – Jan 17', intensity:'74–84% TM', volume:'4×4', rpe:'7–8', reps:4,
    pcts:{ squat:[0.765,0.784,0.804,0.824], bench:[0.737,0.763,0.789,0.816], dl:[0.781,0.808,0.836] },
    days:['lower','home-lower','push-pull','home-upper','power','prehab','off'], lastLiftSlot:'power', done:false, checkin:5 },
  { n:6, phase:'Heavy', dates:'Jan 18 – Jan 24', intensity:'76–85% TM', volume:'4×4', rpe:'8', reps:4,
    pcts:{ squat:[0.784,0.804,0.824,0.843], bench:[0.763,0.789,0.816,0.842], dl:[0.795,0.822,0.849] },
    days:['lower','home-lower','push-pull','home-upper','power','prehab','off'], lastLiftSlot:'power', done:false },
  { n:7, phase:'Peak', dates:'Jan 25 – Jan 31', intensity:'76–86% TM', volume:'4×3', rpe:'8', reps:3,
    pcts:{ squat:[0.804,0.824,0.843,0.863], bench:[0.763,0.789,0.816,0.842], dl:[0.808,0.836,0.863] },
    days:['lower','home-lower','push-pull','home-upper','power','prehab','off'], lastLiftSlot:'power', done:false },
  { n:8, phase:'Peak', dates:'Feb 1 – Feb 7', intensity:'79–88% TM', volume:'4×3', rpe:'8–9', reps:3,
    pcts:{ squat:[0.824,0.843,0.863,0.882], bench:[0.789,0.816,0.842,0.868], dl:[0.822,0.849,0.877] },
    days:['lower','home-lower','push-pull','home-upper','power','prehab','off'], lastLiftSlot:'power', done:false, checkin:8 },
  { n:9, phase:'Peak doubles', dates:'Feb 8 – Feb 14', intensity:'84–90% TM', volume:'3×2', rpe:'8–9', reps:2,
    pcts:{ squat:[0.863,0.882,0.902], bench:[0.842,0.868,0.895], dl:[0.849,0.877,0.904] },
    days:['lower','home-lower','push-pull','home-upper','power','prehab','off'], lastLiftSlot:'power', done:false },
  { n:10, phase:'Deload', dates:'Feb 15 – Feb 21', intensity:'55–65% TM', volume:'3×5', rpe:'5', reps:5,
    pcts:{ squat:[0.55,0.60,0.65], bench:[0.55,0.60,0.65], dl:[0.55,0.60,0.65] },
    days:['lower','home-lower','push-pull','home-upper','power','prehab','off'], lastLiftSlot:'power', deload:true, done:false },
  // Test week. Tue/Thu are recovery days. The Coach reissues the ramps and options from the Block 2 TMs in Week 10.
  { n:11, phase:'Test week', dates:'Feb 22 – Feb 28', intensity:'3-rep top set', volume:'1×3 per lift', rpe:'9', reps:3,
    pcts:{ squat:[], bench:[], dl:[] },
    days:['lower','off','push-pull','off','power','prehab','off'], lastLiftSlot:'power', testWeek:true, done:false },
];

// ── Week 11 test week ──
// The Coach supplies these numbers (Heuristic); the app only displays them and never chooses for Colin.
// Ramp sets: [load, reps, rest minutes]. 'bar' = the empty bar. Ramp sets are checked off, never logged.
const TEST_WEEK = {
  block: 'fall-2026-b1', // whose numbers these are; the app flags them as old until the Coach reissues them
  refWeek: 4, // accessories: the live Week 4 plan, first N sets ("about half the Week 4 volume")
  lifts: {
    squat: { name:'Back squat / safety bar', ramp:[['bar',8,1],[95,5,1],[135,4,2],[165,3,2],[185,2,3],[205,1,4.5]],
      options:{ floor:220, good:225, stretch:235 }, goal:'Goal (estimated max): 250 solid · 240 floor. Today about 234.' },
    bench: { name:'Incline bench', ramp:[['bar',8,1],[65,6,1],[95,5,2],[115,4,2],[135,3,3],[150,1,4.5]],
      options:{ floor:160, good:165, stretch:170 }, goal:'Goal (estimated max): 180 solid · 175 floor. Today about 171.',
      note:'Spotter or safeties required.' },
    dl: { name:'Hex bar deadlift', ramp:[[135,5,1],[185,4,2],[225,3,2],[255,2,3],[285,1,4.5]],
      options:{ floor:310, good:320, stretch:325 }, goal:'Goal (estimated max): 350 solid · 340 floor. Today about 329.' },
  },
  pullup: { ramp:[['Scapular pull-ups',10,1],['Bodyweight',3,2],['Bodyweight',5,3]],
    goal:'Goal: 9-10 reps · floor 8 · stretch 11-12. Today about 7.' },
  // Exercise id → sets kept from the Week 4 plan. Anything not listed is dropped for the test week
  // (Friday's hang clean, front squat and finisher; Wednesday's clean and jerk and pull-up work).
  keep: {
    lower: { 'romanian-deadlift-barbell':2, 'leg-press':2, 'nordic-curl-slow-eccentric':2, 'standing-calf-raise-barbell':2 },
    pushPull: { 'chest-supported-db-row':2, 'single-arm-landmine-press':2, 'lat-pulldown':2, 'facepull':2, 'band-external-rotation':2, 'db-lateral-raise':2, 'standing-calf-raise':2 },
    power: { 'barbell-hip-thrust':2, 'landmine-rotation':2, 'seated-calf-raise':2, 'gym-db-bulgarian-split-squat':1 },
  },
  guide: {
    stretch:'the last ramp single moved fast and smooth, it felt like 4 or more reps were left, depth and form were clean, nothing hurts, and sleep and energy were normal.',
    good:'the last ramp single moved at a normal pace, it felt like 2-3 reps were left, and form was clean.',
    floor:'the last ramp single was slower, it felt like 2 or fewer reps were left, or sleep or energy was poor, or you are sore.',
    stop:'any knee or shoulder pain, depth getting shallow, or the bar slowing sharply means stop. Drop to a lighter 5-rep set instead of forcing the 3.',
  },
};

// Home days in Block 2: a short required minimum, everything else bonus (SPEC.md item 10).
// Exercise id -> sets that are the minimum. Other sets of these exercises, and every other exercise on that day, are bonus:
// saved only if ticked, and the progress bar and verdict wait only for the minimum.
const HOME_MINIMUM = {
  homeLower: { 'spanish-squat-hold':2, 'swiss-ball-leg-curl':2, 'single-leg-calf-raise':2 },
  homeUpper: { 'pull-up-practice-doorframe-bar':3, 'neutral-grip-db-floor-press':2, 'band-pull-apart':2 },
};
// Wednesday: logged only when the pec rule swaps out the bench (SPEC.md item 5). Filling it stops the bench sets saving that day.
const BENCH_SWAP = { id:'bench-swap-db-floor-press', name:'Bench swap: DB floor press', meta:'4 × 8', rec:'only if the pec is above 3/10',
  cue:'Use this row only when the pec rule says swap: pain above 3/10 during the bench warm-up or sets, or still there the morning after the last bench day. Neutral grip, moderate effort, 4 × 8. Type the weight per hand for each set you did. Anything typed here means the incline bench sets are not saved today. Tell the Coach.',
  sets:['', '', '', ''] };

// Built-in copy of the Program tab (Block 2). The sheet overrides it once loaded; this is only the fallback.
const ACC = {
  warmupGeneral: [
    { id:"bike-or-stairs-easy", rest:0, name:"Bike or stairs — easy", meta:"3 min", rec:"raise temperature", cue:"Same every single day so you can stop looking at your phone. Easy pace, just enough to break a light sweat. The point is warm tissue and blood flow, not fatigue.", sets:{1:["3 min"],2:["3 min"],3:["3 min"],4:["3 min"],5:["3 min"],6:["3 min"],7:["3 min"],8:["3 min"],9:["3 min"],10:["3 min"]} },
    { id:"world-greatest-stretch", rest:0, name:"World greatest stretch", meta:"5 ea side", rec:"full body opener", cue:"Lunge, elbow to instep, then rotate and reach to the ceiling. Hits hips, hamstrings, thoracic spine and shoulders in one movement. The most efficient 90 seconds in any warm-up.", sets:{1:["5 ea"],2:["5 ea"],3:["5 ea"],4:["5 ea"],5:["5 ea"],6:["5 ea"],7:["5 ea"],8:["5 ea"],9:["5 ea"],10:["5 ea"]} },
    { id:"cat-cow-into-thoracic-rotation", rest:0, name:"Cat-cow into thoracic rotation", meta:"8 ea", rec:"spine prep", cue:"Eight cat-cows, then eight open-book rotations per side. At 6ft10 your thoracic spine takes a beating from sitting and driving — this is the reset before you load it.", sets:{1:["8 ea"],2:["8 ea"],3:["8 ea"],4:["8 ea"],5:["8 ea"],6:["8 ea"],7:["8 ea"],8:["8 ea"],9:["8 ea"],10:["8 ea"]} },
    { id:"band-pull-apart", rest:0, name:"Band pull-apart", meta:"15 reps", rec:"shoulder activation", cue:"Light band, arms straight, squeeze the blades. Wakes up the rear delts and scapular muscles before anything heavy. Same every day.", sets:{1:["15"],2:["15"],3:["15"],4:["15"],5:["15"],6:["15"],7:["15"],8:["15"],9:["15"],10:["15"]} },
  ],
  primerLower: [
    { id:"spanish-squat-hold", rest:0, name:"Spanish squat hold", meta:"2 × 45s", rec:"knee prep — do not skip", cue:"Band around a post at knee height, sit back, shins vertical. Heavy isometrics often take the edge off patellar tendon pain for a while afterward, which is exactly the window when your knee complains.", sets:{1:["45s", "45s"],2:["45s", "45s"],3:["45s", "45s"],4:["45s", "45s"],5:["45s", "45s"],6:["45s", "45s"],7:["45s", "45s"],8:["45s", "45s"],9:["45s", "45s"],10:["45s", "45s"]} },
    { id:"ankle-rock-knee-to-wall", rest:0, name:"Ankle rock (knee to wall)", meta:"10 ea side", rec:"squat depth", cue:"Knee tracks forward over the toes, heel stays down. Limited ankle dorsiflexion is the most common reason a tall lifter loses depth or pitches forward. Ninety seconds well spent.", sets:{1:["10 ea"],2:["10 ea"],3:["10 ea"],4:["10 ea"],5:["10 ea"],6:["10 ea"],7:["10 ea"],8:["10 ea"],9:["10 ea"],10:["10 ea"]} },
    { id:"banded-lateral-walk", rest:0, name:"Banded lateral walk", meta:"10 ea way", rec:"glute med activation", cue:"Band above the knees, small steps, stay low. Wakes up the glute medius so your knees do not cave under load later.", sets:{1:["10 ea"],2:["10 ea"],3:["10 ea"],4:["10 ea"],5:["10 ea"],6:["10 ea"],7:["10 ea"],8:["10 ea"],9:["10 ea"],10:["10 ea"]} },
    { id:"bodyweight-squat", rest:0, name:"Bodyweight squat", meta:"10 reps", rec:"pattern rehearsal", cue:"Slow, full depth, pause at the bottom. Rehearse the exact pattern you are about to load.", sets:{1:["10"],2:["10"],3:["10"],4:["10"],5:["10"],6:["10"],7:["10"],8:["10"],9:["10"],10:["10"]} },
  ],
  primerPushPull: [
    { id:"wall-slide", rest:0, name:"Wall slide", meta:"10 reps", rec:"scapular upward rotation", cue:"Back and arms flat to the wall, slide up and reach long at the top. Primes the shoulder blade mechanics that every press and pull today depends on.", sets:{1:["10"],2:["10"],3:["10"],4:["10"],5:["10"],6:["10"],7:["10"],8:["10"],9:["10"],10:["10"]} },
    { id:"band-external-rotation-light", rest:0, name:"Band external rotation — light", meta:"15 ea side", rec:"cuff wake-up", cue:"Light band, elbow pinned, slow. This is a primer dose, not the training dose — the loaded version comes later in the session.", sets:{1:["15 ea"],2:["15 ea"],3:["15 ea"],4:["15 ea"],5:["15 ea"],6:["15 ea"],7:["15 ea"],8:["15 ea"],9:["15 ea"],10:["15 ea"]} },
    { id:"dead-hang", rest:0, name:"Dead hang", meta:"30s", rec:"decompress + grip prep", cue:"Relaxed hang before you pull anything. Decompresses the shoulders and gets the grip ready for pull-up work.", sets:{1:["30s"],2:["30s"],3:["30s"],4:["30s"],5:["30s"],6:["30s"],7:["30s"],8:["30s"],9:["30s"],10:["30s"]} },
    { id:"push-up", rest:0, name:"Push-up", meta:"10 reps", rec:"pressing rehearsal", cue:"Slow and controlled, full range. Warms the pressing pattern and the serratus before the bench comes out.", sets:{1:["10"],2:["10"],3:["10"],4:["10"],5:["10"],6:["10"],7:["10"],8:["10"],9:["10"],10:["10"]} },
  ],
  primerPower: [
    { id:"spanish-squat-hold", rest:0, name:"Spanish squat hold", meta:"2 × 45s", rec:"knee prep before cleans", cue:"Same hold as Monday. Quiets the knee before the most explosive session of the week.", sets:{1:["45s", "45s"],2:["45s", "45s"],3:["45s", "45s"],4:["45s", "45s"],5:["45s", "45s"],6:["45s", "45s"],7:["45s", "45s"],8:["45s", "45s"],9:["45s", "45s"],10:["45s", "45s"]} },
    { id:"leg-swings-front-and-side", rest:0, name:"Leg swings — front and side", meta:"10 ea direction", rec:"dynamic hip prep", cue:"Controlled swings, front to back then side to side. Dynamic range for the hips before explosive hip extension.", sets:{1:["10 ea"],2:["10 ea"],3:["10 ea"],4:["10 ea"],5:["10 ea"],6:["10 ea"],7:["10 ea"],8:["10 ea"],9:["10 ea"],10:["10 ea"]} },
    { id:"front-rack-wrist-stretch", rest:0, name:"Front rack + wrist stretch", meta:"30s ea", rec:"rack position", cue:"Elbows up, gentle pressure into the rack position, then wrist circles. Your rack position is the limiting factor on cleans and front squats at your height — prepare it deliberately.", sets:{1:["30s", "30s"],2:["30s", "30s"],3:["30s", "30s"],4:["30s", "30s"],5:["30s", "30s"],6:["30s", "30s"],7:["30s", "30s"],8:["30s", "30s"],9:["30s", "30s"],10:["30s", "30s"]} },
    { id:"empty-bar-clean-pull", rest:0, name:"Empty bar clean pull", meta:"2 × 5", rec:"pattern rehearsal", cue:"Empty bar from the hang. Rehearse hip drive, shrug and high pull before you add any weight. Speed even here.", sets:{1:["5", "5"],2:["5", "5"],3:["5", "5"],4:["5", "5"],5:["5", "5"],6:["5", "5"],7:["5", "5"],8:["5", "5"],9:["5", "5"],10:["5", "5"]} },
  ],
  cooldownLower: [
    { id:"couch-stretch", rest:0, name:"Couch stretch", meta:"45s ea side", rec:"hip flexor + quad", cue:"Rear foot elevated against a wall or bench, squeeze the glute of the back leg. Squats and leg press shorten the hip flexors — this unwinds them.", sets:{1:["45s", "45s"],2:["45s", "45s"],3:["45s", "45s"],4:["45s", "45s"],5:["45s", "45s"],6:["45s", "45s"],7:["45s", "45s"],8:["45s", "45s"],9:["45s", "45s"],10:["45s", "45s"]} },
    { id:"standing-hamstring-stretch", rest:0, name:"Standing hamstring stretch", meta:"45s ea side", rec:"posterior chain", cue:"Heel on a bench, hinge from the hip with a flat back. After RDLs and Nordics your hamstrings have earned this.", sets:{1:["45s", "45s"],2:["45s", "45s"],3:["45s", "45s"],4:["45s", "45s"],5:["45s", "45s"],6:["45s", "45s"],7:["45s", "45s"],8:["45s", "45s"],9:["45s", "45s"],10:["45s", "45s"]} },
    { id:"calf-wall-stretch", rest:0, name:"Calf wall stretch", meta:"45s ea side", rec:"straight and bent knee", cue:"Do 45 seconds with the knee straight for the gastroc, then 45 with it bent for the soleus. Both get hammered by your calf volume.", sets:{1:["45s", "45s"],2:["45s", "45s"],3:["45s", "45s"],4:["45s", "45s"],5:["45s", "45s"],6:["45s", "45s"],7:["45s", "45s"],8:["45s", "45s"],9:["45s", "45s"],10:["45s", "45s"]} },
    { id:"hip-90-90", rest:0, name:"Hip 90/90", meta:"8 ea side", rec:"hip rotation", cue:"Slow switches between internal and external rotation. Feeds landing mechanics and knee health.", sets:{1:["8 ea"],2:["8 ea"],3:["8 ea"],4:["8 ea"],5:["8 ea"],6:["8 ea"],7:["8 ea"],8:["8 ea"],9:["8 ea"],10:["8 ea"]} },
  ],
  cooldownPushPull: [
    { id:"doorway-pec-stretch", rest:0, name:"Doorway pec stretch", meta:"45s ea side", rec:"chest opener", cue:"Forearm on the frame at shoulder height, step through gently. Counteracts the bench and dip volume and pulls your shoulders back out of a rounded position.", sets:{1:["45s", "45s"],2:["45s", "45s"],3:["45s", "45s"],4:["45s", "45s"],5:["45s", "45s"],6:["45s", "45s"],7:["45s", "45s"],8:["45s", "45s"],9:["45s", "45s"],10:["45s", "45s"]} },
    { id:"child-pose-lat-stretch", rest:0, name:"Child pose lat stretch", meta:"45s ea side", rec:"lat lengthening", cue:"Hands on a bench, sink the hips back and reach long to one side. Long lats need this after a heavy pulling day.", sets:{1:["45s", "45s"],2:["45s", "45s"],3:["45s", "45s"],4:["45s", "45s"],5:["45s", "45s"],6:["45s", "45s"],7:["45s", "45s"],8:["45s", "45s"],9:["45s", "45s"],10:["45s", "45s"]} },
    { id:"sleeper-stretch", rest:0, name:"Sleeper stretch", meta:"30s ea side", rec:"internal rotation", cue:"Side-lying, gently rotate the forearm down. Gentle — this should never be painful. Helps the internal rotation range that overhead athletes lose.", sets:{1:["30s", "30s"],2:["30s", "30s"],3:["30s", "30s"],4:["30s", "30s"],5:["30s", "30s"],6:["30s", "30s"],7:["30s", "30s"],8:["30s", "30s"],9:["30s", "30s"],10:["30s", "30s"]} },
    { id:"thoracic-extension-over-a-roller", rest:0, name:"Thoracic extension over a roller", meta:"60s", rec:"upper back", cue:"Roller across the mid-back, extend over it slowly. Undoes the forward posture that a pressing day encourages.", sets:{1:["60s"],2:["60s"],3:["60s"],4:["60s"],5:["60s"],6:["60s"],7:["60s"],8:["60s"],9:["60s"],10:["60s"]} },
  ],
  cooldownPower: [
    { id:"couch-stretch", rest:0, name:"Couch stretch", meta:"45s ea side", rec:"hip flexor", cue:"After cleans and front squats the hip flexors are shortened and angry. Squeeze the glute on the back leg.", sets:{1:["45s", "45s"],2:["45s", "45s"],3:["45s", "45s"],4:["45s", "45s"],5:["45s", "45s"],6:["45s", "45s"],7:["45s", "45s"],8:["45s", "45s"],9:["45s", "45s"],10:["45s", "45s"]} },
    { id:"front-rack-wrist-stretch", rest:0, name:"Front rack + wrist stretch", meta:"30s ea", rec:"undo the rack position", cue:"Gentle wrist extension and flexion, then the rack stretch again. Your wrists took the clean catches today.", sets:{1:["30s", "30s"],2:["30s", "30s"],3:["30s", "30s"],4:["30s", "30s"],5:["30s", "30s"],6:["30s", "30s"],7:["30s", "30s"],8:["30s", "30s"],9:["30s", "30s"],10:["30s", "30s"]} },
    { id:"standing-hamstring-stretch", rest:0, name:"Standing hamstring stretch", meta:"45s ea side", rec:"after the hex bar", cue:"Heel elevated, flat back, hinge. Your hamstrings did hex bar pulls and hip thrusts today.", sets:{1:["45s", "45s"],2:["45s", "45s"],3:["45s", "45s"],4:["45s", "45s"],5:["45s", "45s"],6:["45s", "45s"],7:["45s", "45s"],8:["45s", "45s"],9:["45s", "45s"],10:["45s", "45s"]} },
    { id:"thoracic-extension-over-a-roller", rest:0, name:"Thoracic extension over a roller", meta:"60s", rec:"upper back reset", cue:"Slow extensions over the roller. Finishes the week well.", sets:{1:["60s"],2:["60s"],3:["60s"],4:["60s"],5:["60s"],6:["60s"],7:["60s"],8:["60s"],9:["60s"],10:["60s"]} },
  ],
  cooldownHomeUpper: [
    { id:"doorway-pec-stretch", rest:0, name:"Doorway pec stretch", meta:"45s ea side", rec:"chest opener", cue:"Forearm on the door frame, step through gently. Thirty seconds of work, real payoff for posture.", sets:{1:["45s", "45s"],2:["45s", "45s"],3:["45s", "45s"],4:["45s", "45s"],5:["45s", "45s"],6:["45s", "45s"],7:["45s", "45s"],8:["45s", "45s"],9:["45s", "45s"],10:["45s", "45s"]} },
    { id:"overhead-triceps-stretch", rest:0, name:"Overhead triceps stretch", meta:"30s ea side", rec:"after the extensions", cue:"Elbow behind your head, gentle pull. Straight after the overhead work.", sets:{1:["30s", "30s"],2:["30s", "30s"],3:["30s", "30s"],4:["30s", "30s"],5:["30s", "30s"],6:["30s", "30s"],7:["30s", "30s"],8:["30s", "30s"],9:["30s", "30s"],10:["30s", "30s"]} },
    { id:"dead-hang", rest:0, name:"Dead hang", meta:"30s", rec:"decompression", cue:"One relaxed hang to finish. Decompresses everything you just loaded.", sets:{1:["30s"],2:["30s"],3:["30s"],4:["30s"],5:["30s"],6:["30s"],7:["30s"],8:["30s"],9:["30s"],10:["30s"]} },
  ],
  cooldownHomeLower: [
    { id:"couch-stretch", rest:0, name:"Couch stretch", meta:"45s ea side", rec:"hip flexor", cue:"Rear foot on the couch you did not put your Bulgarian foot on. Squeeze the back glute.", sets:{1:["45s", "45s"],2:["45s", "45s"],3:["45s", "45s"],4:["45s", "45s"],5:["45s", "45s"],6:["45s", "45s"],7:["45s", "45s"],8:["45s", "45s"],9:["45s", "45s"],10:["45s", "45s"]} },
    { id:"calf-wall-stretch", rest:0, name:"Calf wall stretch", meta:"45s ea side", rec:"straight and bent knee", cue:"Straight knee then bent knee. Your calves get four doses a week — give them this.", sets:{1:["45s", "45s"],2:["45s", "45s"],3:["45s", "45s"],4:["45s", "45s"],5:["45s", "45s"],6:["45s", "45s"],7:["45s", "45s"],8:["45s", "45s"],9:["45s", "45s"],10:["45s", "45s"]} },
    { id:"hip-90-90", rest:0, name:"Hip 90/90", meta:"8 ea side", rec:"hip rotation", cue:"Slow switches, breathe. Good one to finish on before bed.", sets:{1:["8 ea"],2:["8 ea"],3:["8 ea"],4:["8 ea"],5:["8 ea"],6:["8 ea"],7:["8 ea"],8:["8 ea"],9:["8 ea"],10:["8 ea"]} },
  ],
  conditioning: [
    { id:"interval-finisher-20s-hard-100s-easy", rest:0, name:"Interval finisher — 20s hard / 100s easy", meta:"6-8 rounds", rec:"bike, stairs or assault runner", cue:"LAST thing in the session, never before lifting. Twenty seconds genuinely hard, then 100 seconds easy spinning — the long recovery is the point. This trains your ability to recover BETWEEN efforts, which is exactly what a long tournament demands and what failed you in the finals. Skip it entirely if you are playing tomorrow. Not the ski-erg while the shoulder is still the project.", sets:{3:["6 rounds"],4:["6 rounds"],5:["6 rounds"],6:["7 rounds"],7:["7 rounds"],8:["7 rounds"],9:["8 rounds"],10:["8 rounds"]} },
  ],
  lower: [
    { id:"romanian-deadlift-barbell", inc:10, name:"Romanian deadlift (barbell)", meta:"3 × 8", rec:"straps on heavy sets", cue:"Hips back, neutral spine, 3s eccentric. Your grip fails before your posterior chain does — use straps on the top set so the hamstrings get the honest stimulus. Weight only moves when you tap Clean.", sets:{1:["165", "185", "220"],2:["185", "205", "245"],3:["185", "205", "245"],4:["185", "205", "245"],5:["185", "205", "245"],6:["185", "205", "245"],7:["185", "205", "245"],8:["185", "205", "245"],9:["185", "205", "245"],10:["150", "165"]} },
    { id:"leg-press", inc:10, ss:"A", name:"Leg press", meta:"3 × 12", rec:"ADDED weight — sled starts at 167", cue:"Numbers here are plates ADDED, not total. Your sled weighs 167 empty, so 180 added is about 347 total. Feet shoulder-width, toes slightly out, full range, knees tracking over the toes and never caving. Pure quad work with zero load on your lower back — this is the structural knee work that makes jumping cheaper. Remember this comes third, after squats and RDLs, and both of those get heavier as the block goes on — so a top set that feels easy in Week 1 will not feel easy in Week 6.", sets:{1:["205", "245", "280"],2:["225", "270", "310"],3:["225", "270", "310"],4:["225", "270", "310"],5:["225", "270", "310"],6:["225", "270", "310"],7:["225", "270", "310"],8:["225", "270", "310"],9:["225", "270", "310"],10:["180", "215"]} },
    { id:"nordic-curl-slow-eccentric", ss:"A", name:"Nordic curl (slow eccentric)", meta:"3 × 5", rec:"BW — 4s down", cue:"Superset with leg press: alternate, minimal rest. Lower as slowly as you can — 4 full seconds. Hamstring eccentric strength is your best landing-injury insurance.", sets:{1:["BW", "BW", "BW"],2:["BW", "BW", "BW"],3:["BW", "BW", "BW"],4:["BW", "BW", "BW"],5:["BW", "BW", "BW"],6:["BW", "BW", "BW"],7:["BW", "BW", "BW"],8:["BW", "BW", "BW"],9:["BW", "BW", "BW"],10:["BW", "BW"]} },
    { id:"standing-calf-raise-barbell", inc:10, name:"Standing calf raise (barbell)", meta:"4 × 12", rec:"3s eccentric, full stretch", cue:"Full stretch at the bottom — that range is where calves actually grow. 3-second lowering, pause at the bottom, drive up. One of five calf doses this week.", sets:{1:["230", "230", "230", "230"],2:["255", "255", "255", "255"],3:["255", "255", "255", "255"],4:["255", "255", "255", "255"],5:["255", "255", "255", "255"],6:["255", "255", "255", "255"],7:["255", "255", "255", "255"],8:["255", "255", "255", "255"],9:["255", "255", "255", "255"],10:["205", "205"]} },
  ],
  homeLower: [
    { id:"swiss-ball-leg-curl", name:"Swiss ball leg curl", meta:"3 × 10", rec:"BW — 3s eccentric", cue:"On your back, heels on the ball, hips HIGH the whole time. Curl the ball to your glutes, then lower over 3 seconds. This is your Nordic substitute at home and it protects the knee on every landing.", sets:{1:["BW", "BW", "BW"],2:["BW", "BW", "BW"],3:["BW", "BW", "BW"],4:["BW", "BW", "BW"],5:["BW", "BW", "BW"],6:["BW", "BW", "BW"],7:["BW", "BW", "BW"],8:["BW", "BW", "BW"],9:["BW", "BW", "BW"],10:["BW", "BW"]} },
    { id:"db-bulgarian-split-squat", inc:5, name:"DB Bulgarian split squat", meta:"8 ea", rec:"per hand — rear foot ~12in", cue:"REAR FOOT LOW — a 12-inch step or a couple of stacked books, NOT the couch or a chair. At 6ft10 a standard-height rear foot forces your back hip and knee into the position that made them ache. Front shin vertical, drive through the heel.", sets:{1:["15", "20", "20"],2:["15", "20", "20"],3:["15", "20", "20"],4:["15", "20", "20"],5:["15", "20", "20"],6:["15", "20", "20"],7:["15", "20", "20"],8:["15", "20", "20"],9:["15", "20", "20"],10:["15", "15"]} },
    { id:"single-leg-calf-raise", ss:"A", name:"Single-leg calf raise", meta:"20 ea leg", rec:"BW — 3s up, 3s down", cue:"Superset with the Spanish squat. Toes on a step or thick book for full range. Slow both directions, full stretch at the bottom.", sets:{1:["BW", "BW", "BW"],2:["BW", "BW", "BW"],3:["BW", "BW", "BW"],4:["BW", "BW", "BW"],5:["BW", "BW", "BW"],6:["BW", "BW", "BW"],7:["BW", "BW", "BW"],8:["BW", "BW", "BW"],9:["BW", "BW", "BW"],10:["BW", "BW"]} },
    { id:"spanish-squat-hold", ss:"A", name:"Spanish squat hold", meta:"2 × 45s", rec:"BW — tendon loading", cue:"Band around a door handle, sit back, shins vertical. Three minutes total. The cumulative effect on your warmup knee pain over 10 weeks is the whole point.", sets:{1:["45s", "45s"],2:["45s", "45s"],3:["45s", "45s"],4:["45s", "45s"],5:["45s", "45s"],6:["45s", "45s"],7:["45s", "45s"],8:["45s", "45s"],9:["45s", "45s"],10:["45s", "45s"]} },
    { id:"ab-roller", ss:"B", name:"Ab roller", meta:"3 × 8", rec:"slow and controlled", cue:"Superset with dead bugs. From your knees, roll out until your hips want to drop, then pull back with your abs — not your arms. Anterior core protects your back under heavy RDLs.", sets:{1:["BW", "BW", "BW"],2:["BW", "BW", "BW"],3:["BW", "BW", "BW"],4:["BW", "BW", "BW"],5:["BW", "BW", "BW"],6:["BW", "BW", "BW"],7:["BW", "BW", "BW"],8:["BW", "BW", "BW"],9:["BW", "BW", "BW"],10:["BW", "BW"]} },
    { id:"dead-bug", ss:"B", name:"Dead bug", meta:"6 ea side", rec:"low back stays DOWN", cue:"Opposite arm and leg extend together. Your lower back must stay pressed to the floor the entire time — if it lifts, stop the set. Best lumbar stability drill for heavy lifters.", sets:{1:["BW", "BW", "BW"],2:["BW", "BW", "BW"],3:["BW", "BW", "BW"],4:["BW", "BW", "BW"],5:["BW", "BW", "BW"],6:["BW", "BW", "BW"],7:["BW", "BW", "BW"],8:["BW", "BW", "BW"],9:["BW", "BW", "BW"],10:["BW", "BW"]} },
    { id:"band-external-rotation", inc:1, name:"Band external rotation", meta:"15 ea", rec:"1-2 lb ankle weight or band", cue:"Elbow pinned to your side, slow both directions. One of four cuff doses this week — the frequency away from the gym is what actually rebuilds shoulder tissue capacity.", sets:{1:["1", "1", "2"],2:["1", "1", "2"],3:["1", "1", "2"],4:["1", "1", "2"],5:["1", "1", "2"],6:["1", "1", "2"],7:["1", "1", "2"],8:["1", "1", "2"],9:["1", "1", "2"],10:["1", "1"]} },
  ],
  pushPull: [
    { id:"single-arm-db-clean-and-jerk", rest:120, name:"Single-arm DB clean and jerk", meta:"4 ea side", rec:"explosive — FIRST today", cue:"This goes first while your nervous system is fresh. Clean: hips drive, catch at the shoulder. Jerk: dip, drive, lock overhead. Moderate load, every rep fast — it trains explosive hip extension and overhead shoulder stability at once.", sets:{1:["40", "45", "55"],2:["45", "55", "65"],3:["45", "55", "65"],4:["45", "55", "65"],5:["45", "55", "65"],6:["45", "55", "65"],7:["45", "55", "65"],8:["45", "55", "65"],9:["45", "55", "65"],10:["35", "40"]} },
    { id:"scapular-pull-up", name:"Scapular pull-up", meta:"2 × 10", rec:"BW — every week", cue:"Dead hang, then ONLY depress and retract the shoulder blades. No elbow bend. This is the lat engagement long-armed lifters skip, and it primes every pull that follows.", sets:{1:["BW", "BW"],2:["BW", "BW"],3:["BW", "BW"],4:["BW", "BW"],5:["BW", "BW"],6:["BW", "BW"],7:["BW", "BW"],8:["BW", "BW"],9:["BW", "BW"],10:["BW", "BW"]} },
    { id:"weighted-pull-up", rest:150, name:"Weighted pull-up", meta:"4 sets", rec:"added weight — log the reps you did", cue:"PROTOCOL — four sets at the listed load and reps; every week the load or the reps go up. Log the reps you actually did. If any set falls 2 or more reps short, tell the Coach: that week's load repeats the next week. Fresh today — this comes before all the rowing.", sets:{1:["#ERROR!"],2:["#ERROR!"],3:["#ERROR!"],4:["#ERROR!"],5:["#ERROR!"],6:["#ERROR!"],7:["#ERROR!"],8:["#ERROR!"],9:["#ERROR!"],10:["BW×5", "BW×5"]} },
    { id:"banded-negative-pull-up", name:"Banded negative pull-up", meta:"3 × 5", rec:"W3-4 only — 4s down", cue:"Jump or step to the top, then lower over 4 full seconds. Eccentric overload builds pulling strength faster than concentric reps and gets you past the 30 lb wall.", sets:{} },
    { id:"chest-supported-db-row", inc:5, ss:"A", name:"Chest-supported DB row", meta:"4 × 12", rec:"per hand — pairs with incline bench", cue:"Superset with your incline bench sets above: bench, then row, minimal rest. Chest stays on the pad so there is no lower-back compensation — pure lat and rear delt. Full stretch at the bottom.", sets:{1:["50", "55", "55", "60"],2:["60", "65", "65", "70"],3:["60", "65", "65", "70"],4:["60", "65", "65", "70"],5:["60", "65", "65", "70"],6:["60", "65", "65", "70"],7:["60", "65", "65", "70"],8:["60", "65", "65", "70"],9:["60", "65", "65", "70"],10:["45", "50"]} },
    { id:"single-arm-landmine-press", inc:5, ss:"B", name:"Single-arm landmine press", meta:"3 × 8 per arm", rec:"per arm — plate on the sleeve", cue:"Superset with lat pulldown. Plate on the sleeve, press one arm at a time. Takes the place of dips until the pec has been 0-1/10 on two bench days in a row; the Coach says when dips come back.", sets:{1:["25", "25", "25"],2:["25", "25", "25"],3:["25", "25", "25"],4:["25", "25", "25"],5:["25", "25", "25"],6:["25", "25", "25"],7:["25", "25", "25"],8:["25", "25", "25"],9:["25", "25", "25"],10:["20", "20"]} },
    { id:"lat-pulldown", inc:5, ss:"B", name:"Lat pulldown", meta:"3 × 12", rec:"lat width — full stretch", cue:"Superset with the landmine press. Let the bar pull your arms FULLY overhead between reps — the stretch at the top is where lat width comes from. Pull to the upper chest, squeeze hard.", sets:{1:["105", "115", "120"],2:["115", "125", "135"],3:["115", "125", "135"],4:["115", "125", "135"],5:["115", "125", "135"],6:["115", "125", "135"],7:["115", "125", "135"],8:["115", "125", "135"],9:["115", "125", "135"],10:["90", "100"]} },
    { id:"facepull", ss:"C", name:"Facepull", meta:"3 × 15", rec:"green band, 2s pause", cue:"Superset with band external rotation. Pull to your forehead, elbows HIGH, 2-second pause at the end range. This covers your rear delts and cuff in one movement.", sets:{1:["grn", "grn", "grn"],2:["grn", "grn", "grn"],3:["grn", "grn", "grn"],4:["grn", "grn", "grn"],5:["grn", "grn", "grn"],6:["grn", "grn", "grn"],7:["grn", "grn", "grn"],8:["grn", "grn", "grn"],9:["grn", "grn", "grn"],10:["grn", "grn"]} },
    { id:"band-external-rotation", ss:"C", name:"Band external rotation", meta:"3 × 15", rec:"light band", cue:"Straight into these after facepulls. Elbow pinned, slow and controlled. Cuff dose number two of the week.", sets:{1:["lgt", "lgt", "lgt"],2:["lgt", "lgt", "lgt"],3:["lgt", "lgt", "lgt"],4:["lgt", "lgt", "lgt"],5:["lgt", "lgt", "lgt"],6:["lgt", "lgt", "lgt"],7:["lgt", "lgt", "lgt"],8:["lgt", "lgt", "lgt"],9:["lgt", "lgt", "lgt"],10:["lgt", "lgt"]} },
    { id:"db-lateral-raise", inc:2, ss:"D", name:"DB lateral raise", meta:"3 × 15", rec:"per hand — shoulder width", cue:"Superset with calf raises — no rest needed between them. Lead with the elbow, stop at shoulder height. Second side-delt dose of the week; this is the primary driver of shoulder width.", sets:{1:["15", "15", "15"],2:["20", "20", "20"],3:["20", "20", "20"],4:["20", "20", "20"],5:["20", "20", "20"],6:["20", "20", "20"],7:["20", "20", "20"],8:["20", "20", "20"],9:["20", "20", "20"],10:["15", "15"]} },
    { id:"standing-calf-raise", inc:10, ss:"D", name:"Standing calf raise", meta:"3 × 12", rec:"3s eccentric", cue:"Straight after laterals. Full stretch at the bottom, same progression as Monday.", sets:{1:["235", "235", "235"],2:["260", "260", "260"],3:["260", "260", "260"],4:["260", "260", "260"],5:["260", "260", "260"],6:["260", "260", "260"],7:["260", "260", "260"],8:["260", "260", "260"],9:["260", "260", "260"],10:["210", "210"]} },
  ],
  homeUpper: [
    { id:"pull-up-practice-doorframe-bar", name:"Pull-up practice (doorframe bar)", meta:"3 sets @ half max", rec:"NEVER to failure", cue:"If your max is 8, do sets of 4. Stop with plenty left every set. Frequency — not load — is what breaks a pull-up plateau, and at your arm length the practice matters more than usual. This is the main reason the bar was worth buying.", sets:{1:["BW", "BW", "BW"],2:["BW", "BW", "BW"],3:["BW", "BW", "BW"],4:["BW", "BW", "BW"],5:["BW", "BW", "BW"],6:["BW", "BW", "BW"],7:["BW", "BW", "BW"],8:["BW", "BW", "BW"],9:["BW", "BW", "BW"],10:["BW", "BW"]} },
    { id:"swiss-ball-incline-db-press", inc:2, name:"Swiss ball incline DB press", meta:"3 × 12", rec:"per hand — 45 degree angle", cue:"Sit on the ball, walk your feet out until your upper back rests on it at about 45 degrees. Targets the upper chest and clavicle area directly. Floor press is the fallback if the ball feels unstable.", sets:{1:["20", "20", "20"],2:["20", "20", "20"],3:["20", "20", "20"],4:["20", "20", "20"],5:["20", "20", "20"],6:["20", "20", "20"],7:["20", "20", "20"],8:["20", "20", "20"],9:["20", "20", "20"],10:["15", "15"]} },
    { id:"neutral-grip-db-floor-press", inc:2, ss:"A", name:"Neutral-grip DB floor press", meta:"3 × 12", rec:"per hand — palms facing", cue:"Superset with lateral raises. Palms facing each other, the floor stops the elbow so there is no deep pec stretch.", sets:{1:["30", "30", "30"],2:["30", "30", "30"],3:["30", "30", "30"],4:["30", "30", "30"],5:["30", "30", "30"],6:["30", "30", "30"],7:["30", "30", "30"],8:["30", "30", "30"],9:["30", "30", "30"],10:["22", "22"]} },
    { id:"db-lateral-raise", inc:2, ss:"A", name:"DB lateral raise", meta:"3 × 15", rec:"per hand — second dose", cue:"Straight after the floor press. Lead with the elbow, stop at shoulder height, control the lowering.", sets:{1:["15", "15", "15"],2:["15", "15", "15"],3:["15", "15", "15"],4:["15", "15", "15"],5:["15", "15", "15"],6:["15", "15", "15"],7:["15", "15", "15"],8:["15", "15", "15"],9:["15", "15", "15"],10:["12", "12"]} },
    { id:"db-curl-incline-on-ball", inc:2, ss:"B", name:"DB curl (incline on ball)", meta:"3 × 12", rec:"per hand — bicep length", cue:"Superset with overhead triceps. Lean back on the ball so your arms hang behind your torso — that stretch builds the long head and the peak. 3s lowering, turn the palm fully up at the top.", sets:{1:["20", "20", "20"],2:["20", "20", "20"],3:["20", "20", "20"],4:["20", "20", "20"],5:["20", "20", "20"],6:["20", "20", "20"],7:["20", "20", "20"],8:["20", "20", "20"],9:["20", "20", "20"],10:["15", "15"]} },
    { id:"overhead-db-triceps-extension", inc:2, ss:"B", name:"Overhead DB triceps extension", meta:"3 × 12", rec:"one DB, both hands", cue:"NEW — and the biggest gap in your old program. Triceps are about two thirds of your arm mass. Overhead puts the long head on stretch, which is the version that actually adds size. Elbows point forward, lower slowly behind your head.", sets:{1:["25", "25", "25"],2:["25", "25", "25"],3:["25", "25", "25"],4:["25", "25", "25"],5:["25", "25", "25"],6:["25", "25", "25"],7:["25", "25", "25"],8:["25", "25", "25"],9:["25", "25", "25"],10:["20", "20"]} },
    { id:"hammer-curl", inc:2, ss:"C", name:"Hammer curl", meta:"3 × 12", rec:"per hand — arm thickness", cue:"Superset with reverse curls. Neutral grip, strict — no swinging. Builds the brachialis underneath the bicep, which pushes it up and makes the arm look bigger from every angle.", sets:{1:["20", "20", "20"],2:["20", "20", "20"],3:["20", "20", "20"],4:["20", "20", "20"],5:["20", "20", "20"],6:["20", "20", "20"],7:["20", "20", "20"],8:["20", "20", "20"],9:["20", "20", "20"],10:["15", "15"]} },
    { id:"reverse-curl", inc:2, ss:"C", name:"Reverse curl", meta:"2 × 15", rec:"per hand — forearm mass", cue:"Straight after hammers. Overhand grip, go light — this is much harder than it looks. Forearm development shows on long arms more than on anyone else.", sets:{1:["12", "12"],2:["12", "12"],3:["12", "12"],4:["12", "12"],5:["12", "12"],6:["12", "12"],7:["12", "12"],8:["12", "12"],9:["12", "12"],10:["10", "10"]} },
    { id:"band-pull-apart", name:"Band pull-apart", meta:"2 × 20", rec:"light-medium band", cue:"Arms straight, squeeze the shoulder blades. Low fatigue, compounds over weeks. Fine to do these in front of the TV.", sets:{1:["lgt", "lgt"],2:["lgt", "lgt"],3:["lgt", "lgt"],4:["lgt", "lgt"],5:["lgt", "lgt"],6:["lgt", "lgt"],7:["lgt", "lgt"],8:["lgt", "lgt"],9:["lgt", "lgt"],10:["lgt", "lgt"]} },
    { id:"dead-hang", name:"Dead hang", meta:"2 × 40s", rec:"grip + decompression", cue:"Steel doorframe bar, fully relaxed hang. Directly attacks the grip limitation behind your pull-up ceiling. Once a week, try one set hanging from a towel over the bar.", sets:{1:["40s", "40s"],2:["40s", "40s"],3:["40s", "40s"],4:["40s", "40s"],5:["40s", "40s"],6:["40s", "40s"],7:["40s", "40s"],8:["40s", "40s"],9:["40s", "40s"],10:["30s", "30s"]} },
  ],
  powerPre: [
    { id:"hang-clean", rest:150, name:"Hang clean", meta:"4 × 3", rec:"SPEED decides the load", cue:"FIRST real lift of the day, while you are fresh. Bar at the hang just above the knee. Hips drive, shrug, high pull, catch high in the power position — no deep squat receive needed. Controlled eccentric back to the hang, no dropping. If the bar slows at your hip, strip 10 lbs. Full 2.5 min rest — this is neural work, not conditioning.", sets:{1:["145", "145", "145", "145"],2:["145", "145", "145", "145"],3:["145", "145", "145", "145"],4:["145", "145", "145", "145"],5:["145", "145", "145", "145"],6:["145", "145", "145", "145"],7:["145", "145", "145", "145"],8:["145", "145", "145", "145"],9:["145", "145", "145", "145"],10:["115", "115"]} },
    { id:"front-squat", rest:120, inc:5, name:"Front squat", meta:"3 × 5", rec:"rack position + quads", cue:"Straight after cleans while the rack position is already grooved — this was your idea and it is the right one. Elbows HIGH, bar on the front delts not the hands, wrists loose. Upright torso means quad work that spares your knee.", sets:{1:["120", "130", "130"],2:["135", "145", "145"],3:["135", "145", "145"],4:["135", "145", "145"],5:["135", "145", "145"],6:["135", "145", "145"],7:["135", "145", "145"],8:["135", "145", "145"],9:["135", "145", "145"],10:["110", "115"]} },
  ],
  power: [
    { id:"barbell-hip-thrust", inc:10, ss:"A", name:"Barbell hip thrust", meta:"3 × 8", rec:"glutes, no spinal load", cue:"Superset with seated calf raises. Drive through the heels, 1s squeeze at the top. No spinal load.", sets:{1:["275", "300", "340"],2:["305", "335", "375"],3:["305", "335", "375"],4:["305", "335", "375"],5:["305", "335", "375"],6:["305", "335", "375"],7:["305", "335", "375"],8:["305", "335", "375"],9:["305", "335", "375"],10:["245", "270"]} },
    { id:"seated-calf-raise", inc:5, ss:"A", name:"Seated calf raise", meta:"3 × 15", rec:"plates on lap", cue:"Superset with hip thrusts. Full range, 1s pause at the bottom.", sets:{1:["160", "160", "160"],2:["180", "180", "180"],3:["180", "180", "180"],4:["180", "180", "180"],5:["180", "180", "180"],6:["180", "180", "180"],7:["180", "180", "180"],8:["180", "180", "180"],9:["180", "180", "180"],10:["145", "145"]} },
    { id:"gym-db-bulgarian-split-squat", inc:5, ss:"B", name:"Gym DB Bulgarian split squat", meta:"2 × 8 per leg", rec:"per hand — effort 7, never a Grind", cue:"Superset with landmine rotations. REAR FOOT LOW, as at home. Stop with 2-3 reps left. Knee pain above 3/10 during a set: stop and note it; the Coach decides next week.", sets:{1:["30", "30"],2:["30", "30"],3:["30", "30"],4:["30", "30"],5:["30", "30"],6:["30", "30"],7:["30", "30"],8:["30", "30"],9:["30", "30"],10:["20", "20"]} },
    { id:"landmine-rotation", ss:"B", name:"Landmine rotation", meta:"5 ea side", rec:"plate on the sleeve", cue:"Superset with the Bulgarian split squat, last in the session. Bar in a corner, light plate on the sleeve. Hips BEFORE shoulders. No slamming.", sets:{1:["10", "10", "10"],2:["10", "10", "10"],3:["10", "10", "10"],4:["10", "10", "10"],5:["10", "10", "10"],6:["10", "10", "10"],7:["10", "10", "10"],8:["10", "10", "10"],9:["10", "10", "10"],10:["10", "10"]} },
  ],
  prehab: [
    { id:"band-external-rotation", name:"Band external rotation", meta:"15 ea", rec:"light band", cue:"Elbow pinned, slow both ways. Saturday maintenance dose, two days before Monday.", sets:{1:["lgt", "lgt"],2:["lgt", "lgt"],3:["lgt", "lgt"],4:["lgt", "lgt"],5:["lgt", "lgt"],6:["lgt", "lgt"],7:["lgt", "lgt"],8:["lgt", "lgt"],9:["lgt", "lgt"],10:["lgt", "lgt"]} },
    { id:"band-pull-apart", name:"Band pull-apart", meta:"20 reps", rec:"light band", cue:"Arms straight, squeeze the blades. Keeps the rear delts and scapula honest.", sets:{1:["lgt", "lgt"],2:["lgt", "lgt"],3:["lgt", "lgt"],4:["lgt", "lgt"],5:["lgt", "lgt"],6:["lgt", "lgt"],7:["lgt", "lgt"],8:["lgt", "lgt"],9:["lgt", "lgt"],10:["lgt", "lgt"]} },
    { id:"dead-hang", name:"Dead hang", meta:"30s", rec:"decompression", cue:"Relaxed hang on the home bar — decompresses the spine and shoulders going into Monday.", sets:{1:["30s", "30s"],2:["30s", "30s"],3:["30s", "30s"],4:["30s", "30s"],5:["30s", "30s"],6:["30s", "30s"],7:["30s", "30s"],8:["30s", "30s"],9:["30s", "30s"],10:["30s", "30s"]} },
    { id:"single-leg-calf-raise", name:"Single-leg calf raise", meta:"15 ea", rec:"full range", cue:"Fifth and final calf dose of the week. Even two easy sets compound over 10 weeks.", sets:{1:["BW", "BW"],2:["BW", "BW"],3:["BW", "BW"],4:["BW", "BW"],5:["BW", "BW"],6:["BW", "BW"],7:["BW", "BW"],8:["BW", "BW"],9:["BW", "BW"],10:["BW", "BW"]} },
    { id:"hip-90-90-switches", name:"Hip 90/90 switches", meta:"8 ea side", rec:"BW — hip mobility", cue:"Rotate slowly between internal and external hip positions. Hip mobility feeds landing mechanics and knee health.", sets:{1:["BW", "BW"],2:["BW", "BW"],3:["BW", "BW"],4:["BW", "BW"],5:["BW", "BW"],6:["BW", "BW"],7:["BW", "BW"],8:["BW", "BW"],9:["BW", "BW"],10:["BW", "BW"]} },
  ],
};

const PB = {
  monEarly: [
    { name:'Box jump (step down)', vol:'4 × 4', rec:'BW', cue:'Max height intent, step down — protect ankles at 240 lbs', sets:['BW','BW','BW','BW'] },
    { name:'Broad jump → stick', vol:'3 × 5', rec:'BW', cue:'Horizontal power, stick 2s — sand court landing mechanics', sets:['BW','BW','BW'] },
    { name:'Ankle pogo (continuous)', vol:'3 × 15', rec:'BW', cue:'Minimal knee bend, fast ground contact — reactive ankle stiffness', sets:['BW','BW','BW'] },
  ],
  monLate: [
    { name:'Depth drop → box jump', vol:'4 × 4', rec:'BW', cue:'Drop, instant reaction — minimize ground contact time', sets:['BW','BW','BW','BW'] },
    { name:'Single-leg bound → stick', vol:'3 × 5 ea', rec:'BW', cue:'Drive knee up, stick 2s — mimics VB approach takeoff', sets:['BW','BW','BW'] },
    { name:'Trap bar jump', vol:'4 × 4', rec:'155 lbs', cue:'Hinge back, explode through hips — transfers DL strength to power', sets:['155','155','155','155'] },
    { name:'Ankle pogo (fast)', vol:'3 × 20', rec:'BW', cue:'Minimal knee bend, fast ground contact — reactive ankle stiffness', sets:['BW','BW','BW'] },
  ],
  tueEarly: [
    { name:'Med ball overhead slam', vol:'4 × 6', rec:'10 lbs', cue:'Overhead deceleration — mirrors spike follow-through mechanics', sets:['10','10','10','10'] },
    { name:'Explosive push-up', vol:'4 × 5', rec:'BW', cue:'Tight core, max push velocity — rate of force development', sets:['BW','BW','BW','BW'] },
    { name:'Med ball rotational throw', vol:'3 × 6 ea', rec:'10 lbs', cue:'Hips before shoulders, max trunk rotation — primary hitting velocity driver', sets:['10','10','10'] },
  ],
  tueLate: [
    { name:'Med ball spike sim (kneeling)', vol:'4 × 6', rec:'10 lbs', cue:'Full wind-up, accelerate through contact — direct arm swing pattern', sets:['10','10','10','10'] },
    { name:'Band-resisted arm swing', vol:'3 × 10', rec:'light→med', cue:'Fast elbow drive, don\'t let band win — acceleration phase of spike', sets:['lgt','med','med'] },
    { name:'Med ball rotational throw', vol:'4 × 6 ea', rec:'10 lbs', cue:'Hips before shoulders, max trunk rotation — primary hitting velocity driver', sets:['10','10','10','10'] },
    { name:'Explosive push-up → plyo', vol:'3 × 5', rec:'BW', cue:'Tight core, max push velocity — upper body RFD, protect shoulder at contact', sets:['BW','BW','BW'] },
  ],
  fri: [
    { name:'VB approach jump (max effort)', vol:'4 × 5', rec:'BW — film it', cue:'Full 3-step, 2-foot plant, max arm swing — measure height each week', sets:['BW','BW','BW','BW'] },
    { name:'Single-leg vertical (non-dom)', vol:'3 × 4 ea', rec:'BW', cue:'Drive knee up hard, full hip extension — reduce bilateral deficit', sets:['BW','BW','BW'] },
    { name:'Sled push 20m', vol:'4 rounds', rec:'mod→heavy', cue:'Low hips, drive through full hip extension — posterior chain endurance', sets:['mod','mod','hvy','hvy'] },
    { name:'Assault bike 12s / 48s off', vol:'5 rounds', rec:'max effort', cue:'Max output from first stroke, full recovery between — mirrors VB point energy system', sets:['max','max','max','max','max'] },
  ],
};

const PUMP = [
  { name:'EZ bar curl', meta:'4 × 10', rec:'moderate', cue:'Full supination at top, slow eccentric — peak contraction focus', sets:['','','',''] },
  { name:'Incline DB curl', meta:'3 × 12', rec:'light-mod', cue:'Full stretch at bottom — long head emphasis, great for arm size', sets:['','',''] },
  { name:'Hammer curl', meta:'3 × 12', rec:'moderate', cue:'Neutral grip, controlled — brachialis and forearm thickness', sets:['','',''] },
  { name:'Tricep pushdown (rope)', meta:'4 × 12', rec:'moderate', cue:'Elbows pinned, flare at bottom — lateral head pump', sets:['','','',''] },
  { name:'Overhead tricep extension', meta:'3 × 12', rec:'light-mod', cue:'Full stretch overhead — long head, biggest part of the tricep', sets:['','',''] },
  { name:'DB lateral raise', meta:'3 × 15', rec:'light', cue:'Light weight, high reps — shoulder cap pump, keep it easy', sets:['','',''] },
  { name:'Cable curl (single arm)', meta:'3 × 12 ea', rec:'light-mod', cue:'Constant tension throughout — finish with a hard squeeze at top', sets:['','',''] },
];
