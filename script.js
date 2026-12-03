const $ = id => document.getElementById(id);
const $$ = s => [...document.querySelectorAll(s)];
const board = $("board");
const ALL = ["blue","green","yellow","red"];
const NAMES = {blue:"Blue",green:"Green",yellow:"Yellow",red:"Red"};
const HEX = {blue:"#2f7cf6",green:"#17b583",yellow:"#f5a911",red:"#ee3f63"};

/* ---------- BOARD DATA ---------- */
const track = [
 [6,1],[6,2],[6,3],[6,4],[6,5],[5,6],[4,6],[3,6],[2,6],[1,6],[0,6],[0,7],[0,8],
 [1,8],[2,8],[3,8],[4,8],[5,8],[6,9],[6,10],[6,11],[6,12],[6,13],[6,14],[7,14],[8,14],
 [8,13],[8,12],[8,11],[8,10],[8,9],[9,8],[10,8],[11,8],[12,8],[13,8],[14,8],[14,7],[14,6],
 [13,6],[12,6],[11,6],[10,6],[9,6],[8,5],[8,4],[8,3],[8,2],[8,1],[8,0],[7,0],[6,0]
];
const startIndex = {blue:0, green:13, yellow:26, red:39};
const homeLanes = {
 blue:[[7,1],[7,2],[7,3],[7,4],[7,5]],
 green:[[1,7],[2,7],[3,7],[4,7],[5,7]],
 yellow:[[7,13],[7,12],[7,11],[7,10],[7,9]],
 red:[[13,7],[12,7],[11,7],[10,7],[9,7]]
};
const LAST_TRACK = 50, HOME = 56;   // 0-50 track, 51-55 home lane, 56 home
const safeSquares = [0,8,13,21,26,34,39,47];
const yardPositions = {
 blue:[[1.5,1.5],[1.5,3.5],[3.5,1.5],[3.5,3.5]], green:[[1.5,10.5],[1.5,12.5],[3.5,10.5],[3.5,12.5]],
 red:[[10.5,1.5],[10.5,3.5],[12.5,1.5],[12.5,3.5]], yellow:[[10.5,10.5],[10.5,12.5],[12.5,10.5],[12.5,12.5]]
};
const PARTNER = {blue:"yellow", yellow:"blue", green:"red", red:"green"};

/* ---------- STORAGE ---------- */
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch(e) { return d; } };
const store = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch(e) {} };
const prefersDark = (() => { try { return matchMedia("(prefers-color-scheme: dark)").matches; } catch(e) { return false; } })();
const settings = Object.assign({dark:prefersDark, sound:true, vibe:true, fast:false, auto:true, timer:false, diceAnim:true}, load("pl.settings", {}));
const setup = Object.assign({mode:"cpu", count:4, len:4, level:"smart", spawn:"6", first:0, names:["You","Player 2","Player 3","Player 4"], kinds:["human","cpu","cpu","cpu"]}, load("pl.setup", {}));
let memSave = load("pl.save", null);

/* ---------- STATE ---------- */
let G = null;              // everything that gets saved
let diceValue = 0, rolled = false, movableTokens = [], mover = null;
let busy = false, over = false, hopping = null, gen = 0, paused = false;
const cellMap = new Map();
const key = (r,c) => `${r}-${c}`;
const cur = () => G.players[G.turn];
const isCpu = c => G.cpu.includes(c);
const nameOf = c => G.names[c];
const turnOf = n => n === "You" ? "Your turn" : `${n}'s turn`;
const esc = s => String(s).replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);
const ally = (a, b) => a === b || (G.team && PARTNER[a] === b);
const done = c => G.tokens[c].every(t => t.progress === HOME);
const speed = () => settings.fast ? .55 : 1;
const canOut = v => v === 6 || (G.spawn === "61" && v === 1);   // which rolls bring a pawn out of the yard

/* Pausable, cancellable delay. Resolves false if the game was left or restarted. */
function wait(ms, g = gen) {
  let left = ms * speed(), last = performance.now();
  return new Promise(res => {
    (function tick() {
      if (g !== gen) return res(false);
      const now = performance.now();
      if (!paused) left -= now - last;
      last = now;
      if (left <= 0 && !paused) return res(true);
      setTimeout(tick, Math.max(16, Math.min(left, 60)));
    })();
  });
}

/* ---------- SOUND ---------- */
let actx = null;
function tone(freq, dur = .1, type = "sine", vol = .08, when = 0) {
  if (!settings.sound) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    actx.resume();
    const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + when;
    o.type = type; o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + dur);
  } catch(e) {}
}
const sfx = {
  rattle: () => tone(260 + Math.random()*260, .04, "square", .03),
  knock: v => tone(150, .08, "square", v),
  step: () => tone(520, .06, "triangle", .07),
  six: () => [523,659,784].forEach((f,i) => tone(f, .14, "triangle", .08, i*.08)),
  capture: () => { tone(220, .25, "sawtooth", .07); tone(110, .3, "sawtooth", .07, .1); },
  home: () => [659,784,988,1319].forEach((f,i) => tone(f, .16, "sine", .08, i*.09)),
  win: () => [523,659,784,1047,1319].forEach((f,i) => tone(f, .25, "triangle", .09, i*.12))
};
const vib = p => { if (settings.vibe) try { navigator.vibrate && navigator.vibrate(p); } catch(e) {} };

/* ---------- ICONS / THEME / SETTINGS ---------- */
const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON = {
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5"/>'),
  moon: svg('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>'),
  gear: svg('<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'),
  back: svg('<path d="m15 5-7 7 7 7"/>'),
  menu: svg('<path d="M9 5v14M15 5v14"/>'),
  list: svg('<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>')
};
function applySettings() {
  document.documentElement.dataset.theme = settings.dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]').content = settings.dark ? "#0e1116" : "#f4f5f7";
  $$('[data-act="theme"]').forEach(b => b.innerHTML = settings.dark ? ICON.sun : ICON.moon);
  $$("[data-set]").forEach(i => i.checked = settings[i.dataset.set]);
  store("pl.settings", settings);
}
$$("[data-set]").forEach(i => i.onchange = () => {
  settings[i.dataset.set] = i.checked; applySettings();
  if (i.dataset.set === "timer") armTimer();
  if (i.dataset.set === "diceAnim" && G && !over && !rolled && !isCpu(cur()))
    say(`${nameOf(cur())}, ${i.checked ? "hold the dice and release" : "tap the dice"}`);
});
let themeT = 0;
$$('[data-act="theme"]').forEach(b => b.onclick = () => {
  const h = document.documentElement;
  h.classList.add("theming"); clearTimeout(themeT); themeT = setTimeout(() => h.classList.remove("theming"), 450);
  settings.dark = !settings.dark; applySettings();
  $$('[data-act="theme"] svg').forEach(s => s.animate([{transform:"rotate(-100deg) scale(.4)", opacity:0}, {transform:"none", opacity:1}],
    {duration:380, easing:"cubic-bezier(.2,1.3,.4,1)"}));
});
$$('[data-open="settings"]').forEach(b => { if (b.classList.contains("icon-btn")) b.innerHTML = ICON.gear; });
document.querySelector('[data-open="menu"]').innerHTML = ICON.menu;
document.querySelector('[data-open="history"]').innerHTML = ICON.list;
$("backBtn").innerHTML = ICON.back;

/* ---------- SHEETS / SCREENS ---------- */
function openSheet(id) {
  closeSheets();
  if (id === "stats") renderLeaderboard();
  $(id).classList.add("show");
  paused = true; freeze(true);
}
function closeSheets() { $$(".modal").forEach(m => m.classList.remove("show")); paused = false; freeze(false); }
/* pause running animations (dice, pawns) while a sheet is open so they stay in step with wait() */
let frozen = [];
function freeze(on) {
  if (on) frozen = [...$("thrower").getAnimations({subtree:true}), ...layer.getAnimations({subtree:true})].filter(a => a.playState === "running");
  frozen.forEach(a => { try { if (on) a.pause(); else if (a.playState === "paused") a.play(); } catch(e) {} });
  if (!on) frozen = [];
}
document.addEventListener("click", e => {
  const o = e.target.closest("[data-open]");
  if (o) return openSheet(o.dataset.open);
  if (e.target.closest("[data-close]") || (e.target.classList.contains("modal") && e.target.id !== "winnerModal")) closeSheets();
});
function show(id) { $$(".screen").forEach(s => s.classList.toggle("on", s.id === id)); }

/* ---------- LOBBY ---------- */
function seatColors() {
  const o = setup.first, n = setup.mode === "team" ? 4 : setup.count;
  const at = i => ALL[(o + i) % 4];
  return n === 2 ? [at(0), at(2)] : Array.from({length:n}, (_, i) => at(i));
}
function renderLobby() {
  [["segMode","mode"],["segCount","count"],["segLen","len"],["segSpawn","spawn"],["segLevel","level"]].forEach(([id, k]) =>
    $$(`#${id} button`).forEach(b => b.classList.toggle("on", b.dataset.v === String(setup[k]))));
  $("countRow").hidden = setup.mode === "team";
  const colors = seatColors();
  $("seats").innerHTML = colors.map((c, i) => `
    <div class="seat" style="--c:${HEX[c]}">
      <button class="swatch" data-color="${i}" aria-label="${NAMES[c]}. Change colors"></button>
      <input data-name="${i}" value="${esc(setup.names[i])}" maxlength="10" aria-label="Name of player ${i+1}">
      <button class="kind" data-kind="${i}">${setup.kinds[i] === "cpu" ? "Computer" : "Human"}</button>
    </div>`).join("");
  $("seatHint").textContent = setup.mode === "team" ? "Team A: players 1 + 3 · Team B: players 2 + 4" : "Tap a color circle to change colors.";
  $("levelRow").hidden = !colors.some((c, i) => setup.kinds[i] === "cpu");
  const s = memSave;
  $("resumeBtn").hidden = !s;
  if (s) $("resumeInfo").textContent = `${s.players.map(c => s.names[c]).join(", ")} · ${turnOf(s.names[s.players[s.turn]])}`;
  store("pl.setup", setup);
  placeThumbs();
}
/* sliding highlight behind the selected segment */
function placeThumbs() {
  $$("#lobby .seg").forEach(seg => {
    const on = seg.querySelector("button.on");
    if (!on || !on.offsetWidth) return;
    let th = seg.querySelector(".thumb");
    const first = !th;
    if (first) { th = document.createElement("i"); th.className = "thumb"; th.style.transition = "none"; seg.prepend(th); }
    th.style.setProperty("--x", on.offsetLeft + "px"); th.style.setProperty("--w", on.offsetWidth + "px");
    if (first) { void th.offsetWidth; th.style.transition = ""; }
    seg.classList.add("thumbed");
  });
}
new ResizeObserver(placeThumbs).observe($("lobby"));
if (document.fonts) document.fonts.ready.then(placeThumbs);
$("lobby").addEventListener("click", e => {
  const b = e.target.closest("button");
  if (!b) return;
  const seg = b.parentElement.id;
  if (seg === "segMode") {
    setup.mode = b.dataset.v;
    setup.kinds = setup.mode === "local" ? ["human","human","human","human"] : ["human","cpu","cpu","cpu"];
  } else if (seg === "segCount") setup.count = +b.dataset.v;
  else if (seg === "segLen") setup.len = +b.dataset.v;
  else if (seg === "segSpawn") setup.spawn = b.dataset.v;
  else if (seg === "segLevel") setup.level = b.dataset.v;
  else if (b.dataset.color !== undefined) setup.first = (setup.first + 1) % 4;
  else if (b.dataset.kind !== undefined) setup.kinds[b.dataset.kind] = setup.kinds[b.dataset.kind] === "cpu" ? "human" : "cpu";
  else return;
  renderLobby();
});
$("seats").addEventListener("input", e => {
  if (e.target.dataset.name !== undefined) { setup.names[e.target.dataset.name] = e.target.value; store("pl.setup", setup); }
});

function newGame() {
  const players = seatColors();
  G = {players, cpu:[], names:{}, tokens:{}, stats:{}, turn:0, sixStreak:0, log:[],
       team: setup.mode === "team", size: setup.len, level: setup.level, spawn: setup.spawn};
  players.forEach((c, i) => {
    G.names[c] = setup.names[i].trim() || NAMES[c];
    if (setup.kinds[i] === "cpu") G.cpu.push(c);
    G.tokens[c] = Array.from({length:G.size}, (_, id) => ({id, progress:-1}));
    G.stats[c] = {rolls:0, sixes:0, captures:0};
  });
  enterGame();
}
function enterGame() {
  gen++; over = false; busy = false; rolled = false; diceValue = 0; movableTokens = []; hopping = null; mover = null;
  closeSheets(); resetThrower();
  show("game"); fit();
  renderPlayers(); createBoard(); renderLog();
  setFace($("dice"), 5);
  const wrap = board.parentElement;
  wrap.classList.add("fresh");                    // pawns live outside #board, so the class goes on the wrapper
  setTimeout(() => wrap.classList.remove("fresh"), 1500);
  startTurn();
}
function toLobby() { gen++; stopTimer(); resetThrower(); closeSheets(); show("lobby"); renderLobby(); }
function save() { memSave = G && !over ? JSON.parse(JSON.stringify(G)) : null; store("pl.save", memSave); }

$("playBtn").onclick = newGame;
$("resumeBtn").onclick = () => { G = JSON.parse(JSON.stringify(memSave)); enterGame(); };
$("backBtn").onclick = toLobby;
$("exitBtn").onclick = toLobby;
$("lobbyBtn").onclick = toLobby;
$("againBtn").onclick = () => restart();
$("restartBtn").onclick = () => restart();
function restart() {
  G.players.forEach(c => { G.tokens[c].forEach(t => t.progress = -1); G.stats[c] = {rolls:0, sixes:0, captures:0}; });
  G.turn = 0; G.sixStreak = 0; G.log = []; delete G.pending;
  enterGame();
}

/* ---------- DICE ---------- */
const PIPS = {1:[4],2:[0,8],3:[0,4,8],4:[0,2,6,8],5:[0,2,4,6,8],6:[0,2,3,5,6,8]};
const FACE_ROT = {1:[0,0],6:[0,180],3:[0,-90],4:[0,90],2:[-90,0],5:[90,0]};
const FACES = [1,2,3,4,5,6].map(k => `<span class="face f${k}">` +
  Array.from({length:9}, (_, i) => `<i class="${PIPS[k].includes(i) ? "pip" : ""}"></i>`).join("") + "</span>").join("");
$$(".cube").forEach(c => c.innerHTML = FACES);
const rot = (x, y, z = 0) => `rotateX(-10deg) rotateY(10deg) rotateX(${x}deg) rotateY(${y}deg) rotateZ(${z}deg)`;
function setFace(host, n) { host.querySelector(".cube").style.transform = rot(...FACE_ROT[n]); }
function resetThrower() {
  const t = $("thrower");
  t.getAnimations({subtree:true}).forEach(a => a.cancel());
  t.style.visibility = "hidden";
  $("dice").classList.remove("away", "shaking");
  clearInterval(rattleId);
  holding = false;
}

/* The die leaves the dock, flies above the board, falls, bounces and settles. */
async function throwDice(n, g) {
  if (!settings.diceAnim) {            // animation off: just show the number
    setFace($("dice"), n); sfx.knock(.08); vib(15);
    return wait(250, g);
  }
  const t = $("thrower"), die = t.querySelector(".die"), cube = t.querySelector(".cube"), shadow = t.querySelector(".shadow");
  const d = $("dice").getBoundingClientRect(), b = board.getBoundingClientRect(), s = 66;
  const sx = d.left + d.width/2 - s/2, sy = d.top + d.height/2 - s/2, s0 = d.width / s;
  const rx = Math.random() - .5;
  const lx = b.left + b.width * (.5 + rx*.4) - s/2, ly = b.top + b.height * (.52 + Math.random()*.16) - s/2;
  const topY = Math.max(4, b.top - s*1.2), dx = lx - rx*90;
  const [fx, fy] = FACE_ROT[n], dir = rx < 0 ? -1 : 1;
  const dur = 1250 * speed();
  const at = (x, y, sc, sqx = 1, sqy = 1) => `translate(${x}px,${y}px) scale(${sc*sqx},${sc*sqy})`;
  const fall = "cubic-bezier(.5,0,1,.6)", rise = "cubic-bezier(0,.4,.5,1)";

  t.style.visibility = "visible"; $("dice").classList.add("away");
  setFace($("dice"), n);
  t.animate([
    {transform:at(sx, sy, s0), offset:0, easing:rise},
    {transform:at(dx, topY, 1.55), offset:.25, easing:fall},
    {transform:at(lx - rx*40, ly, 1.1, 1.18, .8), offset:.52, easing:rise},
    {transform:at(lx - rx*20, ly - b.height*.17, 1.18), offset:.66, easing:fall},
    {transform:at(lx - rx*8, ly, 1.1, 1.1, .9), offset:.78, easing:rise},
    {transform:at(lx - rx*3, ly - b.height*.05, 1.12), offset:.86, easing:fall},
    {transform:at(lx, ly, 1.1), offset:.94},
    {transform:at(lx, ly, 1.1), offset:1}
  ], {duration:dur, fill:"forwards"});
  cube.animate([
    {transform:rot(fx - 1080, fy - 720*dir, -300*dir), offset:0},
    {transform:rot(fx - 380, fy - 250*dir, -110*dir), offset:.52},
    {transform:rot(fx - 110, fy - 80*dir, -30*dir), offset:.78},
    {transform:rot(fx, fy, 0), offset:.94},
    {transform:rot(fx, fy, 0), offset:1}
  ], {duration:dur, fill:"forwards", easing:"linear"});
  shadow.animate([{opacity:0},{opacity:.1, offset:.25},{opacity:1, offset:.52},{opacity:.4, offset:.66},{opacity:1, offset:.78},{opacity:1}],
    {duration:dur, fill:"forwards"});
  die.getBoundingClientRect();
  [[.52,.09],[.78,.05],[.94,.025]].forEach(([p, v]) => setTimeout(() => { if (g === gen) { sfx.knock(v); vib(15); } }, dur*p));

  if (!await wait(1250 + 380, g)) return false;
  const back = t.animate([{transform:at(lx, ly, 1.1)}, {transform:at(sx, sy, s0)}], {duration:260 * speed(), easing:"ease-in-out", fill:"forwards"});
  shadow.animate([{opacity:1},{opacity:0}], {duration:200, fill:"forwards"});
  if (!await wait(270, g)) return false;
  back.cancel(); resetThrower();
  $("dice").querySelector(".die").animate([{transform:"scale(.88)"}, {transform:"scale(1.14)", offset:.55}, {transform:"scale(1)"}], {duration:340, easing:"ease-out"});
  return true;
}

/* hold to shake, release to throw */
let holding = false, rattleId = 0;
const canRoll = () => G && !over && !rolled && !busy && !paused && !isCpu(cur()) && $("game").classList.contains("on");
$("dice").addEventListener("pointerdown", e => {
  if (holding || !canRoll() || !settings.diceAnim) return;
  holding = true; stopTimer();
  try { $("dice").setPointerCapture(e.pointerId); } catch(err) {}
  $("dice").classList.add("shaking");
  say("Release to throw");
  sfx.rattle(); clearInterval(rattleId); rattleId = setInterval(() => { sfx.rattle(); vib(8); }, 90);
});
function release() {
  if (!holding) return;
  holding = false; clearInterval(rattleId);
  $("dice").classList.remove("shaking");
  if (canRoll()) rollDice(); else armTimer();
}
$("dice").addEventListener("pointerup", release);
$("dice").addEventListener("pointercancel", release);
$("dice").addEventListener("lostpointercapture", release);          // safety: never stay stuck in "shaking"
window.addEventListener("blur", release);
document.addEventListener("visibilitychange", () => { if (document.hidden) release(); });
$("dice").addEventListener("click", e => { if ((e.detail === 0 || !settings.diceAnim) && canRoll()) rollDice(); });  // keyboard, or animation off
$("dice").addEventListener("contextmenu", e => e.preventDefault());

/* ---------- TURN TIMER ---------- */
let timerId = 0, timeLeft = 0;
function stopTimer() { clearInterval(timerId); $$(".timer").forEach(t => t.classList.remove("on")); }
function armTimer() {
  stopTimer();
  if (!settings.timer || !G || over || busy || isCpu(cur()) || !$("game").classList.contains("on")) return;
  timeLeft = 15000;
  document.querySelector(".timer").classList.add("on");
  $("timerBar").style.width = "100%";
  timerId = setInterval(() => {
    if (paused || holding) return;
    timeLeft -= 200;
    $("timerBar").style.width = Math.max(0, timeLeft/150) + "%";
    if (timeLeft > 0) return;
    stopTimer();
    if (!rolled) rollDice(); else if (movableTokens.length) selectToken(aiChoose());
  }, 200);
}

/* ---------- UI ---------- */
function say(msg) { $("gameMessage").textContent = msg; }
function toast(msg, color) {
  const t = $("toast");
  t.textContent = msg; t.style.setProperty("--c", HEX[color]);
  t.classList.remove("show"); void t.offsetWidth; t.classList.add("show");
}
function log(msg) { G.log.unshift(msg); G.log.length = Math.min(G.log.length, 60); renderLog(); }
function renderLog() { $("log").innerHTML = G.log.map(m => `<li>${esc(m)}</li>`).join("") || "<li>No moves yet</li>"; }
function renderPlayers() {
  $("playersList").innerHTML = G.players.map((c, i) => `
    <div class="chip" id="row-${c}" style="--c:${HEX[c]}">
      <div class="nm"><i class="dot"></i><span>${esc(nameOf(c))}</span></div>
      <small></small><div class="meter"><i></i></div>
    </div>`).join("");
}
function updatePlayers() {
  G.players.forEach((c, i) => {
    const row = $("row-" + c);
    const home = G.tokens[c].filter(t => t.progress === HOME).length;
    const tag = G.team ? (i % 2 ? "B · " : "A · ") : isCpu(c) ? "CPU · " : "";
    const label = tag ? "" : " home";   // keep the chip text short enough to fit
    row.querySelector("small").textContent = `${tag}${home}/${G.size}${label}`;
    row.querySelector(".meter i").style.width = G.tokens[c].reduce((a, t) => a + Math.max(0, t.progress), 0) / (HOME * G.size) * 100 + "%";
    const was = row.classList.contains("active"), now = c === cur();
    row.classList.toggle("active", now);
    if (now && !was && row.animate) row.animate([{transform:"translateY(-2px) scale(1)"}, {transform:"translateY(-6px) scale(1.06)", offset:.4},
      {transform:"translateY(-2px) scale(1)"}], {duration:420, easing:"ease-out"});
  });
}
function updateTurn() {
  const c = cur();
  document.documentElement.style.setProperty("--turn", HEX[c]);
  $$(".yard-pad").forEach(p => p.classList.toggle("turn", p.dataset.c === c));
  updatePlayers();
}
function updateControls() { $("dice").classList.toggle("ready", !(over || rolled || busy || isCpu(cur()))); }

/* ---------- BOARD ---------- */
function createBoard() {
  board.innerHTML = ""; cellMap.clear();
  const add = (cls, css, parent = board) => {
    const el = document.createElement("div");
    el.className = cls; el.style.cssText = css; parent.appendChild(el); return el;
  };
  const trackMap = new Map(track.map((p, i) => [key(...p), i]));
  const laneMap = new Map();
  ALL.forEach(c => homeLanes[c].forEach(p => laneMap.set(key(...p), c)));
  const startMap = new Map(ALL.map(c => [key(...track[startIndex[c]]), c]));

  for (let r = 0; r < 15; r++) for (let c = 0; c < 15; c++) {
    const cell = add("cell", `grid-row:${r+1};grid-column:${c+1}`);
    const yard = r<6 && c<6 ? "blue" : r<6 && c>8 ? "green" : r>8 && c<6 ? "red" : r>8 && c>8 ? "yellow" : null;
    if (yard) {
      cell.classList.add("yard-" + yard);
      if (!G.players.includes(yard)) cell.classList.add("off");
    }
    const k = key(r, c);
    if (trackMap.has(k)) {
      cell.classList.add("track");
      if (safeSquares.includes(trackMap.get(k))) cell.classList.add("safe");
    }
    if (laneMap.has(k)) cell.classList.add("lane-" + laneMap.get(k));
    if (startMap.has(k)) cell.classList.add("start-" + startMap.get(k));
    const tint = laneMap.get(k) || startMap.get(k);   // grey out lanes and starts of colours that are not playing
    if (tint && !G.players.includes(tint)) cell.classList.add("off");
    cellMap.set(k, cell);
  }
  // white pads sit above yard cells but below the base circles and tokens
  [[6.667,6.667,"blue"],[6.667,66.667,"green"],[66.667,6.667,"red"],[66.667,66.667,"yellow"]].forEach(([t, l, c]) => {
    const pad = add("yard-pad" + (G.players.includes(c) ? "" : " off"), `top:${t}%;left:${l}%`);
    pad.dataset.c = c;
  });
  G.players.forEach(c => G.tokens[c].forEach(t => {
    const [r, col] = yardSpot(c, t.id);
    add("spot", `top:${r*U}%;left:${col*U}%;--c:${HEX[c]}`);
  }));
  [["blue",0,0],["green",0,60],["red",93.333,0],["yellow",93.333,60]].forEach(([c, t, l]) => {
    if (G.players.includes(c)) add("yard-name", `top:${t}%;left:${l}%`).textContent = nameOf(c);
  });
  add("center-art", "");
  createPawns();
  renderTokens();
}

/* ---------- PAWNS ----------
   Pawns live in one layer above the board and are never re-created during a game,
   so no animation gets cut off or hidden behind a square. Positions are in board units (0-15). */
const U = 100 / 15;
const layer = $("pawns");
const pawnEls = new Map();
const PAWN_SVG = '<svg viewBox="0 0 40 50" aria-hidden="true"><path d="M20 20C13 20 14 29 7 40c-3 5 3 9 13 9s16-4 13-9c-7-11-6-20-13-20Z"/><circle cx="20" cy="13" r="11"/><circle class="gloss" cx="16" cy="9" r="3.5"/></svg>';

function yardSpot(color, id) {
  const p = yardPositions[color];
  if (G.size === 1) return [(p[0][0] + p[3][0]) / 2, (p[0][1] + p[3][1]) / 2];
  return p[G.size === 2 ? id * 3 : id];
}
const HOME_SPOT = {blue:[7,6.05], green:[6.05,7], yellow:[7,7.95], red:[7.95,7]};
function baseSpot(color, t) {
  if (t.progress === -1) return yardSpot(color, t.id);
  if (t.progress <= LAST_TRACK) return track[(startIndex[color] + t.progress) % 52];
  if (t.progress < HOME) return homeLanes[color][t.progress - LAST_TRACK - 1];
  return HOME_SPOT[color];
}

function createPawns() {
  layer.innerHTML = ""; pawnEls.clear();
  G.players.forEach(color => G.tokens[color].forEach(t => {
    const b = document.createElement("button");
    b.className = `token ${color}`; b.tabIndex = -1; b.style.setProperty("--i", pawnEls.size);
    b.setAttribute("aria-label", `${color} pawn ${t.id + 1}`);
    b.innerHTML = `<span class="ground"></span><span class="pawn">${PAWN_SVG}<b>${G.size > 1 ? t.id + 1 : ""}</b></span>`;
    b.onpointerenter = b.onfocus = () => { if (b.classList.contains("movable")) showTarget(color, t); };
    b.onpointerleave = b.onblur = hideTarget;
    b.onclick = () => { if (b.classList.contains("movable")) { hideTarget(); selectToken(t.id); } };
    layer.appendChild(b); pawnEls.set(color + t.id, b);
  }));
}
function showTarget(color, t) {
  hideTarget();
  const [r, c] = baseSpot(color, {id:t.id, progress: t.progress === -1 ? 0 : t.progress + diceValue});
  const m = document.createElement("div");
  m.className = "target"; m.style.cssText = `top:${r*U}%;left:${c*U}%`;
  layer.appendChild(m);
}
function hideTarget() { layer.querySelectorAll(".target").forEach(m => m.remove()); }

/* where every pawn should stand, spreading out pawns that share a square */
function computeSpots() {
  const groups = new Map(), out = new Map();
  G.players.forEach(color => G.tokens[color].forEach(t => {
    const [r, c] = baseSpot(color, t), id = color + t.id;
    if (hopping === id) return out.set(id, {r, c, s:1.15});
    const k = t.progress === HOME ? "home-" + color : `${r},${c}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push({id, r, c, color, home: t.progress === HOME});
  }));
  groups.forEach(list => {
    const n = list.length, cols = n < 2 ? 1 : n <= 4 ? 2 : 3, rows = Math.ceil(n / cols);
    list.forEach((p, i) => {
      let {r, c} = p, s = 1;
      if (p.home) {
        const off = (i - (n - 1) / 2) * .36;
        if (p.color === "blue" || p.color === "yellow") r += off; else c += off;
        s = .6;
      } else if (n > 1) {
        const inRow = Math.min(cols, n - Math.floor(i / cols) * cols);
        c += (i % cols - (inRow - 1) / 2) * (.84 / cols);
        r += (Math.floor(i / cols) - (rows - 1) / 2) * .38;
        s = n <= 2 ? .74 : n <= 4 ? .64 : .5;
      }
      out.set(p.id, {r, c, s});
    });
  });
  return out;
}

/* Move pawns to their spots. kinds: {pawnId: "step" | "out" | "fly"}. Others just slide. Returns the longest duration. */
function renderTokens(kinds = {}) {
  hideTarget();
  const spots = computeSpots();
  const unit = layer.clientWidth / 15;
  let longest = 0;
  G.players.forEach(color => G.tokens[color].forEach(t => {
    const id = color + t.id, el = pawnEls.get(id), to = spots.get(id), from = el._spot;
    const movable = rolled && !busy && color === mover && movableTokens.includes(t.id) && !isCpu(cur());
    el.classList.toggle("movable", movable);
    el.classList.toggle("finished", t.progress === HOME);
    el.tabIndex = movable ? 0 : -1;
    el.style.zIndex = hopping === id ? 60 : kinds[id] === "fly" ? 55 : (movable ? 30 : 5) + Math.round(to.r);
    el._spot = to;
    el.style.left = to.c * U + "%"; el.style.top = to.r * U + "%";
    el.style.transform = `scale(${to.s})`;
    if (!from || !el.animate) return;
    const dx = (from.c - to.c) * unit, dy = (from.r - to.r) * unit;
    const kind = kinds[id];
    if (Math.abs(dx) + Math.abs(dy) < .5 && from.s === to.s) return;
    const duration = ({step:210, out:480, fly:620}[kind] || 200) * speed();
    longest = Math.max(longest, duration);
    el.getAnimations().forEach(a => a.cancel());
    el.animate([{transform:`translate(${dx}px,${dy}px) scale(${from.s})`}, {transform:`translate(0,0) scale(${to.s})`}],
      {duration: kind ? duration * .85 : duration, easing: kind === "step" ? "linear" : "cubic-bezier(.4,0,.3,1)", fill:"backwards"});
    if (!kind) return;
    const pawn = el.querySelector(".pawn"), lift = unit * ({step:.75, out:2, fly:3}[kind]);
    pawn.getAnimations().forEach(a => a.cancel());
    pawn.animate([
      {transform:"translateY(0) scale(1,1) rotate(0deg)", offset:0, easing:"cubic-bezier(.2,.6,.4,1)"},
      {transform:`translateY(${-lift}px) scale(.94,1.08) rotate(${kind === "fly" ? 360 : 0}deg)`, offset:.43, easing:"cubic-bezier(.6,0,.8,.4)"},
      {transform:`translateY(0) scale(1,1) rotate(${kind === "fly" ? 720 : 0}deg)`, offset:.85},
      {transform:`translateY(0) scale(1.18,.8) rotate(${kind === "fly" ? 720 : 0}deg)`, offset:.92},
      {transform:`translateY(0) scale(1,1) rotate(${kind === "fly" ? 720 : 0}deg)`, offset:1}
    ], {duration});
  }));
  updatePlayers();
  return longest / speed();   // wait() applies the speed setting itself
}
function shakeBoard() {
  const w = board.parentElement;
  if (w.animate) w.animate([0,-6,5,-3,2,0].map(x => ({transform:`translateX(${x}px)`})), {duration:320});
}

function burst(color, r, c) {
  const make = cls => {
    const p = document.createElement("div");
    p.className = cls; p.style.cssText = `top:${(r+.5)*U}%;left:${(c+.5)*U}%;--c:${HEX[color]}`;
    layer.appendChild(p); return p;
  };
  const ring = make("ripple");
  ring.animate([{transform:"translate(-50%,-50%) scale(.3)", opacity:1},{transform:"translate(-50%,-50%) scale(3)", opacity:0}], {duration:600}).onfinish = () => ring.remove();
  for (let i = 0; i < 14; i++) {
    const p = make("fx"), a = i / 14 * Math.PI * 2, d = 30 + Math.random()*35;
    p.animate([{transform:"translate(-50%,-50%) scale(1)", opacity:1},
      {transform:`translate(calc(-50% + ${Math.cos(a)*d}px),calc(-50% + ${Math.sin(a)*d}px)) scale(.2)`, opacity:0}],
      {duration:650, easing:"cubic-bezier(.2,.7,.4,1)"}).onfinish = () => p.remove();
  }
}

/* ---------- GAME FLOW ---------- */
function startTurn(msg) {
  rolled = false; busy = false; diceValue = 0; movableTokens = []; hopping = null;
  mover = G.team && done(cur()) ? PARTNER[cur()] : cur();
  save(); updateTurn(); updateControls(); renderTokens();
  say(msg || (isCpu(cur()) ? turnOf(nameOf(cur())) : `${nameOf(cur())}, ${settings.diceAnim ? "hold the dice and release" : "tap the dice"}`));
  armTimer();
  if (isCpu(cur())) { const g = gen; wait(700, g).then(ok => ok && rollDice()); }
}

function endTurn(extra, reason) {
  delete G.pending;
  if (!extra) { G.turn = (G.turn + 1) % G.players.length; G.sixStreak = 0; }
  startTurn(extra ? `${nameOf(cur())}: ${reason || "rolled a 6, roll again"}` : null);
}

async function rollDice() {
  if (over || rolled || busy) return;
  const g = gen, color = cur();
  stopTimer();
  rolled = true; busy = true; updateControls();
  diceValue = G.pending || Math.floor(Math.random()*6) + 1;
  G.pending = diceValue; save();           // leaving and resuming must give the same number
  say("Rolling...");
  if (!await throwDice(diceValue, g)) return;
  busy = false;
  G.stats[color].rolls++;
  log(`${nameOf(color)} rolled ${diceValue}`);

  if (diceValue === 6) { G.stats[color].sixes++; G.sixStreak++; sfx.six(); toast("Six!", color); vib(30); } else G.sixStreak = 0;
  if (G.sixStreak === 3) {
    busy = true;
    say("Three 6s in a row. Turn lost.");
    toast("Three 6s!", color);
    if (!await wait(1100, g)) return;
    return endTurn(false);
  }

  movableTokens = G.tokens[mover].filter(t =>
    t.progress === HOME ? false : t.progress === -1 ? canOut(diceValue) : t.progress + diceValue <= HOME).map(t => t.id);
  renderTokens();

  if (!movableTokens.length) {
    busy = true;
    say(`Rolled ${diceValue}. No moves.`);
    if (!await wait(900, g)) return;
    return endTurn(diceValue === 6);
  }
  if (isCpu(color)) {
    say(`${nameOf(color)} rolled ${diceValue}`);
    if (!await wait(500, g)) return;
    return selectToken(aiChoose());
  }
  const same = new Set(movableTokens.map(id => G.tokens[mover][id].progress)).size === 1;
  if (settings.auto && same) {
    say(`Rolled ${diceValue}`);
    busy = true; renderTokens();
    if (!await wait(350, g)) return;
    busy = false;
    return selectToken(movableTokens[0]);
  }
  say(`Rolled ${diceValue}. Pick a pawn${mover !== color ? ` of ${nameOf(mover)}` : ""}.`);
  armTimer();
}

/* how many enemy tokens could hit this square with one roll */
function threats(color, idx) {
  if (safeSquares.includes(idx)) return 0;
  let n = 0;
  G.players.forEach(o => { if (ally(color, o)) return;
    G.tokens[o].forEach(t => {
      if (t.progress < 0 || t.progress > LAST_TRACK) return;
      const gap = (idx - (startIndex[o] + t.progress) % 52 + 52) % 52;
      if (gap >= 1 && gap <= 6 && t.progress + gap <= LAST_TRACK) n++;
    });
  });
  return n;
}
function aiChoose() {
  if (G.level === "easy") return movableTokens[Math.floor(Math.random() * movableTokens.length)];
  const color = mover;
  let best = movableTokens[0], bestScore = -Infinity;
  movableTokens.forEach(id => {
    const t = G.tokens[color][id];
    const np = t.progress === -1 ? 0 : t.progress + diceValue;
    let s = np * .3 + Math.random() * 4;
    if (t.progress === -1) s += 60;
    if (np === HOME) s += 100;
    else if (np > LAST_TRACK) s += 40;
    else {
      const idx = (startIndex[color] + np) % 52;
      if (safeSquares.includes(idx)) s += 25;
      else if (G.players.some(o => !ally(color, o) && G.tokens[o].some(x => x.progress >= 0 && x.progress <= LAST_TRACK &&
        (startIndex[o] + x.progress) % 52 === idx))) s += 80;
      s -= threats(color, idx) * 30;
    }
    if (t.progress >= 0 && t.progress <= LAST_TRACK) s += threats(color, (startIndex[color] + t.progress) % 52) * 25;
    if (s > bestScore) { bestScore = s; best = id; }
  });
  return best;
}

async function selectToken(id) {
  if (over || busy || !rolled || !movableTokens.includes(id)) return;
  const g = gen, color = mover, roller = cur(), token = G.tokens[color][id];
  stopTimer();
  busy = true; movableTokens = []; updateControls();
  hopping = color + id;

  renderTokens();                       // clear highlights and lift the chosen pawn
  const pid = color + id;
  if (token.progress === -1) {
    token.progress = 0; sfx.step();
    if (!await wait(renderTokens({[pid]:"out"}) + 40, g)) return;
  } else for (let s = 0; s < diceValue; s++) {
    token.progress++; sfx.step();
    if (!await wait(renderTokens({[pid]:"step"}) + 15, g)) return;
  }
  hopping = null;

  const hits = captureOpponent(color, token, roller), captured = hits.length;
  const finished = token.progress === HOME;
  const [br, bc] = baseSpot(color, token);
  if (captured) {
    burst(color, br, bc); shakeBoard(); sfx.capture(); toast("Captured!", color); vib([60,40,60]);
    if (!await wait(renderTokens(Object.fromEntries(hits.map(h => [h, "fly"]))) + 120, g)) return;
  } else renderTokens();
  if (finished) { burst(color, br, bc); sfx.home(); toast("Home!", color); vib(60); if (!await wait(500, g)) return; }
  log(`${nameOf(color)} moved pawn ${id+1}` + (captured ? `, captured ${captured}` : "") + (finished ? ", reached home" : ""));

  const winners = G.team ? [color, PARTNER[color]] : [color];
  if (winners.every(done)) return declareWinner(winners);

  // a player who just finished has no extra roll to use (unless helping a partner)
  const extra = (diceValue === 6 || !!captured || finished) && (G.team || !done(roller));
  endTurn(extra, captured ? "capture bonus roll" : finished ? "home bonus roll" : null);
}

function captureOpponent(color, moved, roller) {
  if (moved.progress < 0 || moved.progress > LAST_TRACK) return [];
  const idx = (startIndex[color] + moved.progress) % 52;
  if (safeSquares.includes(idx)) return [];
  const hits = [];
  G.players.forEach(o => { if (ally(color, o)) return;
    G.tokens[o].forEach(t => {
      if (t.progress >= 0 && t.progress <= LAST_TRACK && (startIndex[o] + t.progress) % 52 === idx) {
        t.progress = -1; hits.push(o + t.id); G.stats[roller].captures++;
      }
    });
  });
  return hits;
}

/* ---------- END ---------- */
function confetti() {
  const cols = Object.values(HEX);
  for (let i = 0; i < 110; i++) {
    const p = document.createElement("div");
    Object.assign(p.style, {position:"fixed", left:Math.random()*100+"vw", top:"-20px", width:(5+Math.random()*7)+"px",
      height:(8+Math.random()*9)+"px", background:cols[i % 4], borderRadius:i % 3 ? "3px" : "50%", zIndex:200, pointerEvents:"none"});
    document.body.appendChild(p);
    p.animate([{transform:"translateY(0) rotate(0)", opacity:1},
      {transform:`translate(${Math.random()*300-150}px,${innerHeight+100}px) rotate(${Math.random()*1200}deg)`, opacity:.2}],
      {duration:2200+Math.random()*2200, delay:Math.random()*500, fill:"backwards", easing:"cubic-bezier(.2,.7,.4,1)"}).onfinish = () => p.remove();
  }
}
function declareWinner(colors) {
  over = true; busy = false; rolled = false; stopTimer(); updateControls(); save();
  const title = colors.map(nameOf).join(" & ") + (colors.length > 1 ? " win!" : nameOf(colors[0]) === "You" ? " win!" : " wins!");
  const lb = load("pl.board", {});
  G.players.filter(c => !isCpu(c)).forEach(c => {
    const e = lb[nameOf(c)] || {games:0, wins:0, captures:0};
    e.games++; if (colors.includes(c)) e.wins++; e.captures += G.stats[c].captures;
    lb[nameOf(c)] = e;
  });
  store("pl.board", lb);
  $("winnerText").textContent = title;
  $("winnerStats").innerHTML = "<tr><th>Player</th><th>Rolls</th><th>Sixes</th><th>Captures</th></tr>" +
    G.players.map(c => `<tr><td>${colors.includes(c) ? "👑 " : ""}${esc(nameOf(c))}</td><td>${G.stats[c].rolls}</td><td>${G.stats[c].sixes}</td><td>${G.stats[c].captures}</td></tr>`).join("");
  sfx.win(); confetti(); vib([80,60,80,60,160]);
  const g = gen;
  setTimeout(() => { if (g !== gen) return; closeSheets(); $("winnerModal").classList.add("show"); }, 900);
}
function renderLeaderboard() {
  const rows = Object.entries(load("pl.board", {})).sort((a, b) => b[1].wins - a[1].wins);
  $("statsList").innerHTML = rows.length
    ? "<table><tr><th>Name</th><th>Wins</th><th>Games</th><th>Captures</th></tr>" +
      rows.map(([n, e]) => `<tr><td>${esc(n)}</td><td>${e.wins}</td><td>${e.games}</td><td>${e.captures}</td></tr>`).join("") + "</table>"
    : '<p class="hint">Finish a game to appear here.</p>';
}
$("clearStats").onclick = () => { store("pl.board", null); renderLeaderboard(); };

/* ---------- REACTIONS ---------- */
$("emojiTray").innerHTML = ["😂","😎","😡","😭","👏","🔥"].map(e => `<button>${e}</button>`).join("");
$("emojiBtn").onclick = e => { e.stopPropagation(); $("emojiTray").classList.toggle("on"); };
document.addEventListener("click", e => {
  const tray = $("emojiTray");
  if (e.target.parentElement === tray) {
    const f = document.createElement("div"), r = board.getBoundingClientRect();
    f.className = "float"; f.textContent = e.target.textContent;
    f.style.left = (r.left + r.width*(.2 + Math.random()*.6)) + "px"; f.style.top = (r.bottom - 60) + "px";
    document.body.appendChild(f);
    f.animate([{transform:"scale(.3)", opacity:0},{transform:"translateY(-60px) scale(1.4)", opacity:1, offset:.25},
      {transform:`translateY(${-r.height*.8}px) rotate(15deg)`, opacity:0}], {duration:1700}).onfinish = () => f.remove();
  }
  tray.classList.remove("on");
});

/* ---------- KEYBOARD ---------- */
document.addEventListener("keydown", e => {
  if (e.key === "Escape") {           // never dismiss the winner screen by accident
    $("emojiTray").classList.remove("on");
    if (!$("winnerModal").classList.contains("show")) closeSheets();
    return;
  }
  if (!G || paused || !$("game").classList.contains("on") || isCpu(cur())) return;
  if (e.code === "Space" && document.activeElement === document.body) { e.preventDefault(); if (canRoll()) rollDice(); }
  if (/^[1-4]$/.test(e.key)) selectToken(+e.key - 1);
});

/* ---------- FIT / START ---------- */
function fit() {
  const st = document.querySelector(".stage");
  const room = Math.floor(Math.min(st.clientWidth, st.clientHeight));
  // frame = 2 x (6px padding + 2px border); snapping keeps every cell a whole number of pixels, so grid lines stay crisp
  const size = Math.floor((room - 16) / 15) * 15 + 16;
  if (room > 100) document.documentElement.style.setProperty("--bs", size + "px");
}
new ResizeObserver(fit).observe(document.querySelector(".stage"));
applySettings();
renderLobby();
