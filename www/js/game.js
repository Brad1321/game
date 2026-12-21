/* Pokémon Showdown — UI. Data: window.DEX (data/pokedex.js). Rules: window.Engine (js/engine.js). */
const APP_VERSION = "5.0"; // bump when battle rules change: replays need the same version
const E = Engine(DEX); // for info screens; each battle gets its own seeded engines
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
const newSeed = () => { try { return crypto.getRandomValues(new Uint32Array(1))[0] } catch { return Math.floor(Math.random() * 4294967296) } };
const fullDex = DEX.pokemon.map(p => p.name);
const spById = Object.fromEntries(DEX.pokemon.map(p => [p.name, p]));
const $ = id => document.getElementById(id);
function read(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } }
function write(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch { } }
let allowLegends = read("ks_legends", false);
let lineupLegends = false; // online lineups follow the game's setting, not this phone's
const roster = () => fullDex.filter(n => (draftMode === "online" ? lineupLegends : allowLegends) || !spById[n].legendary);
const id = n => spById[n].id;
const art = n => `art/${id(n)}.webp`;
const types = n => spById[n]?.types || ["Normal"];
const multiplier = (moveType, defTypes) => E.eff(moveType, Array.isArray(defTypes) ? defTypes : types(defTypes));
const tc = { Normal: ["#A8A77A", "#fff"], Fire: ["#EE8130", "#fff"], Water: ["#6390F0", "#fff"], Electric: ["#F7D02C", "#3a3000"], Grass: ["#7AC74C", "#10300a"], Ice: ["#96D9D6", "#06403d"], Fighting: ["#C22E28", "#fff"], Poison: ["#A33EA1", "#fff"], Ground: ["#E2BF65", "#3d2e00"], Flying: ["#A98FF3", "#fff"], Psychic: ["#F95587", "#fff"], Bug: ["#A6B91A", "#1f2600"], Rock: ["#B6A136", "#fff"], Ghost: ["#735797", "#fff"], Dragon: ["#6F35FC", "#fff"] };
const allTypes = DEX.types;
const pill = t => `<span class="pill" style="background:${tc[t][0]};color:${tc[t][1]}">${t}</span>`;
const fxMap = { Fire: ["🔥", 1], Water: ["💧", 1], Electric: ["⚡", 1], Grass: ["🍃", 1], Ice: ["❄️", 1], Poison: ["☠️", 1], Psychic: ["🌀", 1], Ghost: ["👻", 1], Dragon: ["🐲", 1], Flying: ["💨", 1], Normal: ["💥", 0], Fighting: ["👊", 0], Ground: ["🪨", 0], Rock: ["🪨", 0], Bug: ["🐛", 0] };
const statusIcon = { brn: "🔥", par: "⚡", psn: "☠️", tox: "☠️", slp: "💤", frz: "🧊", conf: "💫", seed: "🌱" };
const sleep = ms => new Promise(r => setTimeout(r, ms));
// App-styled confirmation (instead of the browser's "localhost says…" pop-up). Resolves true/false.
function ask(title, msg, yes = "OK", danger = false) {
  return new Promise(res => {
    const sh = $("askSheet"), y = $("askYes"), n = $("askNo");
    $("askTitle").textContent = title; $("askMsg").textContent = msg || ""; $("askMsg").style.display = msg ? "" : "none";
    y.textContent = yes; y.style.background = danger ? "var(--bad)" : ""; sh.classList.remove("hidden"); setTimeout(() => y.focus(), 50);
    const done = v => { sh.classList.add("hidden"); y.onclick = n.onclick = sh.onclick = null; res(v) };
    y.onclick = () => done(true); n.onclick = () => done(false); sh.onclick = e => { if (e.target === sh) done(false) };
    sh.cancel = () => done(false);
  });
}
const buzz = ms => { try { navigator.vibrate && navigator.vibrate(ms) } catch { } };
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

const teams = [[], []]; let draftMode = "local", active = 0, typeFilter = null, favOnly = false;
let favs = read("ks_favs", []), savedTeams = read("ks_savedteams", []);

/* ---------- Draft ---------- */
function buildChips() {
  $("chips").innerHTML = `<button class="chip on" data-f="all">All</button><button class="chip" data-f="fav">★ Favourites</button>` + allTypes.map(t => `<button class="chip" data-f="${t}"><i style="background:${tc[t][0]}"></i>${t}</button>`).join("");
}
$("chips").addEventListener("click", e => {
  const b = e.target.closest(".chip"); if (!b) return; const f = b.dataset.f;
  favOnly = f === "fav"; typeFilter = (f === "all" || f === "fav") ? null : f;
  $("chips").querySelectorAll(".chip").forEach(c => c.classList.toggle("on", c === b));
  buildGrid(); window.scrollTo({ top: 0 });
});
function cardHtml(n) {
  const t = types(n), c1 = tc[t[0]][0], c2 = tc[t[t.length - 1]][0];
  return `<div class="card" role="button" tabindex="0" data-n="${esc(n)}" style="background-image:linear-gradient(155deg,${c1}55,${c2}1f 55%,transparent 80%)"><button class="fav" data-fav="${esc(n)}" aria-label="Favourite ${esc(n)}">★</button><span class="tick">✓</span><img loading="lazy" decoding="async" src="${art(n)}" alt=""><strong>${esc(n)}</strong><div class="pills">${t.map(pill).join("")}</div><button class="info" data-info="${esc(n)}" aria-label="${esc(n)} details"></button></div>`;
}
function buildGrid() {
  const q = $("search").value.trim().toLowerCase();
  const list = roster().filter(n => (!q || n.toLowerCase().includes(q)) && (!favOnly || favs.includes(n)) && (!typeFilter || types(n).includes(typeFilter)));
  $("grid").innerHTML = list.map(cardHtml).join("") || `<div class="empty">No Pokémon found</div>`;
  syncSelection();
}
function syncSelection() {
  const mine = teams[active];
  $("grid").classList.toggle("full", mine.length >= 6);
  $("grid").querySelectorAll(".card").forEach(c => {
    c.classList.toggle("sel", mine.includes(c.dataset.n));
    c.querySelector(".fav").classList.toggle("on", favs.includes(c.dataset.n));
  });
}
function togglePick(n) {
  const mine = teams[active];
  if (mine.includes(n)) teams[active] = mine.filter(x => x !== n);
  else if (mine.length < 6) { mine.push(n); buzz(8) }
  else { $("slots").animate([{ transform: "translateX(0)" }, { transform: "translateX(-6px)" }, { transform: "translateX(6px)" }, { transform: "translateX(0)" }], { duration: 220 }); return }
  syncSelection(); renderDock();
}
// Long-press is only a shortcut for the ⓘ button: a deliberate 650 ms hold that any finger movement cancels.
let pressTimer = null, pressed = false, pressAt = null;
const cancelPress = () => { clearTimeout(pressTimer); pressTimer = null };
$("grid").addEventListener("pointerdown", e => {
  const c = e.target.closest(".card"); if (!c || e.target.closest("button")) return;
  pressed = false; pressAt = { x: e.clientX, y: e.clientY }; cancelPress();
  pressTimer = setTimeout(() => { pressed = true; buzz(15); openInfo(c.dataset.n) }, 650);
});
$("grid").addEventListener("pointermove", e => { if (pressTimer && pressAt && Math.hypot(e.clientX - pressAt.x, e.clientY - pressAt.y) > 8) cancelPress() }, { passive: true });
["pointerup", "pointercancel", "pointerleave", "scroll"].forEach(ev => $("grid").addEventListener(ev, cancelPress, { passive: true }));
window.addEventListener("scroll", cancelPress, { passive: true });
$("grid").addEventListener("contextmenu", e => { if (e.target.closest(".card")) e.preventDefault() });
$("grid").addEventListener("click", e => {
  const info = e.target.closest(".info"); if (info) { openInfo(info.dataset.info); return }
  const fav = e.target.closest(".fav");
  if (fav) { const n = fav.dataset.fav; favs = favs.includes(n) ? favs.filter(x => x !== n) : [...favs, n]; write("ks_favs", favs); if (favOnly) buildGrid(); else syncSelection(); renderTeamsSheet(); return }
  if (pressed) { pressed = false; return }
  const c = e.target.closest(".card"); if (c) togglePick(c.dataset.n);
});
$("grid").addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("card")) { e.preventDefault(); togglePick(e.target.dataset.n) } });
function removePick(n) { teams[active] = teams[active].filter(x => x !== n); syncSelection(); renderDock(); }
function renderDock() {
  const mine = teams[active];
  $("count1").textContent = teams[0].length + "/6"; $("count2").textContent = teams[1].length + "/6";
  $("tab1").classList.toggle("on", active === 0); $("tab2").classList.toggle("on", active === 1);
  $("slots").innerHTML = Array.from({ length: 6 }, (_, i) => mine[i] ? `<button class="slot filled" data-rmt="${esc(mine[i])}" aria-label="Remove ${esc(mine[i])}"><img src="${art(mine[i])}" alt=""><span class="x">✕</span></button>` : `<div class="slot"></div>`).join("");
  const full = mine.length === 6, left = 6 - mine.length;
  const cta = $("cta"); cta.disabled = !full;
  const ol = draftMode === "online";
  cta.textContent = full ? (ol ? (window.onlineCtaText || "Lock in lineup") : active === 0 ? "Pass to Player 2" : "Start battle ⚔") : `Pick ${left} more`;
  $("startTop").classList.toggle("hidden", ol || !(active === 1 && full)); $("h1a").style.display = (!ol && active === 1 && full) ? "none" : "";
  $("playerSeg").classList.toggle("hidden", ol); $("editBar").classList.toggle("hidden", !ol); $("onlineBtn").classList.toggle("hidden", ol);
  $("clearTeam").disabled = !mine.length; $("clearTeam").style.opacity = mine.length ? 1 : .45;
}
$("slots").addEventListener("click", e => { const b = e.target.closest("[data-rmt]"); if (b) removePick(b.dataset.rmt) });
$("cta").onclick = () => { if (teams[active].length !== 6) return; if (draftMode === "online") { saveOnlineTeam(); return } if (active === 0) $("handoff").classList.remove("hidden"); else startBattle() };
$("startTop").onclick = () => startBattle(); // local battle
$("clearTeam").onclick = () => { teams[active] = []; syncSelection(); renderDock(); };
$("handoffBack").onclick = () => $("handoff").classList.add("hidden");
$("readyP2").onclick = () => { $("handoff").classList.add("hidden"); active = 1; $("search").value = ""; favOnly = false; typeFilter = null; buildChips(); buildGrid(); renderDock(); renderTeamsSheet(); window.scrollTo({ top: 0 }) };
$("search").oninput = buildGrid;
window.addEventListener("scroll", () => $("nav").classList.toggle("scrolled", window.scrollY > 4), { passive: true });

/* ---------- Pokédex info sheet ---------- */
function matchup(defTypes) {
  const out = { weak: [], resist: [], immune: [] };
  for (const t of allTypes) { const m = multiplier(t, defTypes); if (m === 0) out.immune.push([t, m]); else if (m > 1) out.weak.push([t, m]); else if (m < 1) out.resist.push([t, m]); }
  return out;
}
const multTxt = m => m === 4 ? "×4" : m === 2 ? "×2" : m === .5 ? "×½" : m === .25 ? "×¼" : m === 0 ? "×0" : "";
const pillM = ([t, m]) => `<span class="pill" style="background:${tc[t][0]};color:${tc[t][1]}">${t}${m === 4 || m === .25 ? " " + multTxt(m) : ""}</span>`;
function moveLine(id, vs) {
  const m = DEX.moves[id], c = tc[m.type][0];
  const meta = [m.type, m.cat, m.power > 1 ? `Power ${m.power}` : m.fixed ? "Fixed damage" : null, m.acc ? `${m.acc}%` : "Never misses", `${m.pp} PP`].filter(Boolean).join(" · ");
  let tag = ""; if (vs && m.cat !== "Status" && !m.fixed) { const x = multiplier(m.type, vs); if (x !== 1) tag = ` <span class="pill" style="background:${x > 1 ? "#30b455" : x === 0 ? "#1c1c1e" : "#8a8a99"};color:#fff">${multTxt(x)}</span>`; }
  return `<div class="imove" style="--c:${c}"><b>${esc(m.name)}</b>${tag}<small>${meta}</small><small>${esc(m.desc)}</small></div>`;
}
function openInfo(n, vs) {
  const sp = spById[n], st = E.calcStats(sp.base), mu = matchup(sp.types);
  const bar = (label, k) => { const v = sp.base[k]; const c = v >= 100 ? "#30b455" : v >= 70 ? "#f5b301" : "#ff7a45"; return `<span>${label}</span><b>${v}</b><i><u style="width:${Math.min(100, v / 1.6)}%;background:${c}"></u></i>`; };
  $("infoBody").innerHTML = `<div class="ihead"><img src="${art(n)}" alt=""><div><small>#${String(sp.id).padStart(3, "0")}${sp.legendary ? " · Legendary" : ""}</small><h2>${esc(n)}</h2><div class="pills" style="justify-content:flex-start">${sp.types.map(pill).join("")}</div><small>Level 50 · ${st.hp} HP · Speed ${st.spe}</small></div></div>
  <div class="bars">${bar("HP", "hp")}${bar("Attack", "atk")}${bar("Defense", "def")}${bar("Special", "spc")}${bar("Speed", "spe")}</div>
  <div class="isec">Moves${vs ? " · vs " + esc(vs.name) : ""}</div><div class="ilist">${sp.moves.map(m => moveLine(m, vs?.types)).join("")}</div>
  <div class="isec">Takes extra damage from</div><div class="mrow">${mu.weak.map(pillM).join("") || "<small>Nothing</small>"}</div>
  <div class="isec">Resists</div><div class="mrow">${mu.resist.map(pillM).join("") || "<small>Nothing</small>"}</div>
  ${mu.immune.length ? `<div class="isec">Immune to</div><div class="mrow">${mu.immune.map(pillM).join("")}</div>` : ""}`;
  $("infoSheet").classList.remove("hidden"); $("infoSheet").querySelector(".sheet").scrollTop = 0;
}
$("infoClose").onclick = () => $("infoSheet").classList.add("hidden");
$("infoSheet").addEventListener("click", e => { if (e.target.id === "infoSheet") $("infoSheet").classList.add("hidden") });

/* ---------- Teams sheet ---------- */
const teamList = t => Array.isArray(t) ? t : (t.pokemon || []);
function renderTeamsSheet() {
  const visible = savedTeams.map((t, i) => ({ t, i })).filter(({ t }) => t.owner === undefined || t.owner === active);
  $("savedTeams").innerHTML = visible.map(({ t, i }) => `<div class="saved"><div><b>${esc(t.name || "Team")}</b><small>${teamList(t).length} Pokémon</small></div><div class="row" style="gap:6px"><button class="btn tint sm" data-load="${i}">Load</button><button class="btn tint sm" style="color:var(--bad)" data-del="${i}" aria-label="Delete">✕</button></div></div>`).join("") || '<div class="sub" style="margin-top:12px">No saved teams yet.</div>';
  $("savedChars").innerHTML = favs.length ? favs.filter(n => spById[n]).map(n => `<span><img src="${art(n)}" alt="">${esc(n)}</span>`).join("") : '<div class="sub" style="margin:0">Tap ★ on a Pokémon to save it here.</div>';
  $("legendToggle").checked = allowLegends;
}
$("legendToggle").onchange = e => {
  allowLegends = e.target.checked; write("ks_legends", allowLegends);
  if (!allowLegends) teams.forEach((t, i) => teams[i] = t.filter(n => !spById[n].legendary));
  buildGrid(); renderDock();
};
$("savedTeams").addEventListener("click", e => {
  const l = e.target.closest("[data-load]"), d = e.target.closest("[data-del]");
  if (l) { teams[active] = teamList(savedTeams[+l.dataset.load]).filter(n => roster().includes(n)).slice(0, 6); syncSelection(); renderDock(); $("teamsSheet").classList.add("hidden") }
  if (d) { savedTeams.splice(+d.dataset.del, 1); write("ks_savedteams", savedTeams); renderTeamsSheet() }
});
$("saveTeamBtn").onclick = () => {
  if (!teams[active].length) { $("teamName").placeholder = "Pick at least one Pokémon first"; return }
  savedTeams.push({ name: $("teamName").value.trim() || `Player ${active + 1} team`, owner: active, pokemon: [...teams[active]] }); write("ks_savedteams", savedTeams); $("teamName").value = ""; renderTeamsSheet();
};
$("teamsBtn").onclick = () => { renderTeamsSheet(); $("teamsSheet").classList.remove("hidden") };
$("teamsClose").onclick = () => $("teamsSheet").classList.add("hidden");
$("teamsSheet").addEventListener("click", e => { if (e.target.id === "teamsSheet") $("teamsSheet").classList.add("hidden") });
$("logBtn").onclick = () => $("logSheet").classList.remove("hidden");
$("logClose").onclick = () => $("logSheet").classList.add("hidden");
$("logSheet").addEventListener("click", e => { if (e.target.id === "logSheet") $("logSheet").classList.add("hidden") });

/* ---------- Battle ---------- */
let bs = null, picks = [null, null], picker = 0, busy = false, auto = false, logs = [], view = null;
let battleGen = 0; // bumps whenever a battle starts or is left, so a stale animation can't touch a newer battle
let BE = E, AIE = E, game = null, flip = 0; // game: {mode:'local'|'turns'|'replay', names, seed, teams, mySide, ...}; flip puts your side at the bottom
function show(screen) { ["draft", "battle", "online"].forEach(x => $(x).classList.toggle("hidden", screen !== x)); window.scrollTo({ top: 0 }) }
const K = s => (s ^ flip) === 0 ? "A" : "B";
const stage = side => $("stage" + K(side));
const cur = (snap, s) => snap[s].team[snap[s].idx];

// opts: {teams:[a,b], seed, names:[n0,n1], mode:'local'|'turns'|'replay', choices (saved moves), mySide, ff (turns already watched), forfeitSide, winner, gid}
function startBattle(opts) {
  opts = opts || { teams: [[...teams[0]], [...teams[1]]], seed: newSeed(), names: ["Player 1", "Player 2"], mode: "local" };
  if (opts.teams[0].length !== 6 || opts.teams[1].length !== 6) return;
  battleGen++; game = null; stopAuto(); busy = false; show("battle"); $("toast").classList.add("hidden");
  flip = opts.mySide || 0;
  if (opts.mode === "replay") { auto = true; $("auto").classList.add("hidden"); $("pause").classList.remove("hidden"); }
  $("resultModal").classList.add("hidden"); $("resChipWrap").classList.add("hidden"); $("fx").innerHTML = ""; $("flash").textContent = "";
  // Same teams + seed + move choices always replay the same battle.
  BE = Engine(DEX, mulberry32(opts.seed)); AIE = Engine(DEX, mulberry32((opts.seed ^ 0x9E3779B9) >>> 0));
  game = { ...opts, replayChoices: opts.mode !== "local" ? opts.choices || "" : null, choices: "" };
  $("who" + K(0)).textContent = opts.names[0].toUpperCase(); $("who" + K(1)).textContent = opts.names[1].toUpperCase();
  $("auto").classList.toggle("hidden", opts.mode === "turns" || opts.mode === "replay"); $("pause").classList.toggle("hidden", opts.mode !== "replay");
  $("forfeitBtn").classList.toggle("hidden", opts.mode !== "turns" || !!opts.done);
  stage(0).style.opacity = ""; stage(1).style.opacity = "";
  bs = BE.newBattle(opts.teams[0], opts.teams[1]); logs = []; $("log").innerHTML = "";
  log(opts.mode === "replay" ? "Replay — the same teams, luck and moves as the original battle." : opts.mode === "turns" ? `Turn by turn vs ${opts.names[1 - flip]}. Pick a move whenever you open the game; the turn plays out once you've both picked.` : "The battle starts! Each side picks a move every turn; the faster Pokémon strikes first. A winner stays in with the HP it has left.");
  // Skip ahead silently past turns already watched.
  const ff = Math.min(opts.ff || 0, Math.floor(game.replayChoices ? game.replayChoices.length / 2 : 0));
  for (let t = 0; t < ff && !bs.over; t++) BE.runTurn(bs, [+game.replayChoices[2 * t], +game.replayChoices[2 * t + 1]]);
  if (ff) log(`Picked up at turn ${bs.turn}.`);
  view = snapNow(); renderBattle([0, 1]);
  $("battleMessage").textContent = ff ? `Turn ${bs.turn}: ${cur(view, flip).name} vs ${cur(view, 1 - flip).name}` : `${cur(view, flip).name} vs ${cur(view, 1 - flip).name}!`;
  newTurn();
}
// Engine messages say "Player 1/2"; online and replays use names instead.
function named(msg) {
  if (!msg || !game || game.mode === "local") return msg;
  return msg.replace(/Player ([12]) sends out/g, (m, d) => game.names[d - 1] === "You" ? "You send out" : `${game.names[d - 1]} sends out`)
    .replace(/Player ([12])'s team/g, (m, d) => game.names[d - 1] === "You" ? "your team" : `${game.names[d - 1]}'s team`)
    .replace(/Player ([12])/g, (m, d) => game.names[d - 1]);
}
function snapNow() { return bs.sides.map(sd => ({ idx: sd.idx, team: sd.team.map(m => ({ name: m.name, hp: m.hp, maxhp: m.maxhp, status: m.status, types: [...m.types], conf: !!m.v.confusion, boosts: { ...m.boosts } })) })); }
function setHp(side, snap) {
  const p = cur(snap, side), k = K(side), pct = Math.max(0, p.hp / p.maxhp * 100), bar = $("hp" + k);
  bar.style.width = pct + "%"; bar.className = pct > 50 ? "" : pct > 20 ? "mid" : "low";
  $("hpText" + k).textContent = `${Math.ceil(p.hp)} / ${p.maxhp}`;
}
function renderStatus(side, snap) {
  const p = cur(snap, side); let h = "";
  if (p.status) h += `<b class="${p.status}">${{ brn: "BRN", par: "PAR", psn: "PSN", tox: "TOX", slp: "SLP", frz: "FRZ" }[p.status]}</b>`;
  if (p.conf) h += `<b class="conf">CNF</b>`;
  const up = Object.entries(p.boosts).filter(([, v]) => v), short = { atk: "ATK", def: "DEF", spc: "SPC", spe: "SPE", acc: "ACC", eva: "EVA" };
  up.slice(0, 2).forEach(([k, v]) => h += `<b class="${v > 0 ? "up" : "down"}">${short[k]}${v > 0 ? "+" : ""}${v}</b>`);
  $("stt" + K(side)).innerHTML = h;
}
function renderPips(side, snap) {
  $("pips" + K(side)).innerHTML = snap[side].team.map((p, i) => `<i class="${p.hp <= 0 ? "ko" : ""} ${i === snap[side].idx ? "cur" : ""}"></i>`).join("");
}
function renderBattle(entering = [], snap = view) {
  [0, 1].forEach(side => {
    const p = cur(snap, side), key = K(side);
    $("name" + key).textContent = p.name; const real = bs.sides[side].team[snap[side].idx]; $("img" + key).src = art(real.v.transformed || real.name);
    $("type" + key).innerHTML = p.types.map(pill).join("");
    if (entering.includes(side)) {
      stage(side).getAnimations().forEach(a => a.cancel());
      const dx = (side ^ flip) === 0 ? -130 : 130;
      stage(side).animate([{ transform: `translateX(${dx}%) scale(.6)`, opacity: 0 }, { transform: "translateX(0) scale(1.08)", opacity: 1, offset: .7 }, { transform: "translateX(0) scale(1)", opacity: 1 }], { duration: 320, easing: "ease-out" });
      const bar = $("hp" + key); bar.style.transition = "none"; setHp(side, snap); void bar.offsetWidth; bar.style.transition = "";
    } else setHp(side, snap);
    renderStatus(side, snap); renderPips(side, snap);
  });
}
function log(s) { logs.unshift(s); $("log").innerHTML = logs.slice(0, 80).map(x => `<div>${esc(x)}</div>`).join(""); }

/* move panel */
function newTurn() {
  if (!bs || bs.over) return;
  picks = [null, null]; picker = 0;
  if (game.mode === "turns") {
    const t = bs.turn - 1, c = game.replayChoices, mine = game.mySide;
    if (2 * t + 1 < c.length) { picks = [+c[2 * t], +c[2 * t + 1]]; resolveTurn(); return } // a turn you haven't watched yet
    if (game.done) { finish(game.forfeitSide); return }
    if (game.myPickSent) { lockPanel(`Waiting for ${game.names[1 - mine]} to pick a move…`); onlineWait(); return }
    picker = mine;
    if (BE.forced(bs, mine)) { submitTurnPick(0); return } // recharging / charging: nothing to choose
    renderMoves(); return;
  }
  if (game.mode === "replay") {
    const t = bs.turn - 1, c = game.replayChoices;
    if (2 * t + 1 >= c.length) { finish(game.forfeitSide); return }
    picks = [+c[2 * t], +c[2 * t + 1]];
    if (auto) resolveTurn(); else lockPanel("Replay paused — tap ▶ to continue");
    return;
  }
  for (const s of [0, 1]) if (BE.forced(bs, s)) picks[s] = -1;
  advancePicker();
}
function advancePicker() {
  if (game.mode === "turns") { if (picks[picker] !== null) submitTurnPick(picks[picker]); return }
  while (picker < 2 && picks[picker] !== null) picker++;
  if (picker >= 2) { resolveTurn(); return }
  if (auto) { picks[picker] = AIE.aiChoose(bs, picker); advancePicker(); return }
  renderMoves();
}
function renderMoves() {
  const s = picker, me = BE.active(bs, s), foe = BE.active(bs, 1 - s);
  const other = game.mode === "local" && picks[1 - s] !== null && picks[1 - s] !== -1 && s === 1 ? " · P1 locked in ✓" : "";
  $("pickWho").className = s === 0 ? "p1" : "p2";
  $("pickWho").textContent = `${game.mode === "local" ? "PLAYER " + (s + 1) : game.names[s].toUpperCase()} · ${me.name.toUpperCase()}${other}`;
  $("cpuPick").classList.remove("hidden");
  const f = BE.forced(bs, s);
  if (f && game.mode === "turns") { // charging / recharging: nothing to choose, just confirm (also the retry after a failed send)
    $("moves").innerHTML = `<button class="mv" style="--c:var(--red)" data-i="0"><b>Continue</b><small>${f === "recharge" ? `${esc(me.name)} must recharge` : f === "struggle" ? "No PP left — Struggle" : `${esc(me.name)} keeps going`}</small></button>`;
    $("cpuPick").classList.add("hidden"); return;
  }
  $("moves").innerHTML = BE.choices(bs, s).map(c => {
    const m = c.move, x = c.mult; let tag = "";
    if (x !== null && x !== 1) tag = `<span class="tag ${x > 1 ? "se" : x === 0 ? "im" : "nv"}">${multTxt(x)}</span>`;
    const meta = [m.type, m.power > 1 ? m.power : m.cat === "Status" ? "Status" : "Fixed", `PP ${c.pp}/${c.maxpp}`].join(" · ");
    return `<button class="mv" style="--c:${tc[m.type][0]}" data-i="${c.i}" ${c.disabled ? "disabled" : ""} aria-label="${esc(m.name)}, ${esc(meta)}"><b>${esc(m.name)}</b><small>${meta}</small>${tag}</button>`;
  }).join("");
}
function lockPanel(text) { if (bs) { $("pickWho").className = ""; $("pickWho").textContent = `TURN ${bs.turn}`; } $("moves").innerHTML = `<div class="mv wait">${esc(text)}</div>`; $("cpuPick").classList.add("hidden"); }
$("moves").addEventListener("click", e => { const b = e.target.closest(".mv[data-i]"); if (!b || b.disabled || busy) return; buzz(8); picks[picker] = +b.dataset.i; advancePicker(); });
$("cpuPick").onclick = () => { if (busy || !bs || bs.over || picker > 1) return; picks[picker] = AIE.aiChoose(bs, picker); advancePicker(); };
async function submitTurnPick(i) {
  lockPanel("Sending your move…"); const turn = bs.turn, gen = battleGen;
  const slow = setTimeout(() => { if (gen === battleGen && bs && bs.turn === turn) lockPanel("Still sending… check your connection") }, 5000);
  try { const d = await onlineSubmitPick(game.gid, turn, game.mySide, i, game.teams, game.seed); clearTimeout(slow); if (gen !== battleGen) return; applyGameDoc(d) }
  catch (e) { clearTimeout(slow); if (gen !== battleGen) return; toast(e.message, true); if (game && bs && bs.turn === turn) { picks = [null, null]; picker = game.mySide; renderMoves() } return }
  if (game && !busy) newTurn();
}
// Takes the latest saved game and moves the battle on if there's something new.
function applyGameDoc(d) {
  if (!game || game.mode !== "turns" || !d || d.id !== game.gid) return false;
  const before = game.replayChoices.length + (game.done ? 1 : 0) + (game.myPickSent ? .5 : 0);
  game.replayChoices = d.choices; game.done = d.status === "done";
  game.forfeitSide = d.forfeitBy ? (d.forfeitBy === d.a ? 0 : 1) : undefined; game.winner = d.winner;
  game.myPickSent = (game.mySide === 0 ? d.pa : d.pb) != null && !game.done;
  return game.replayChoices.length + (game.done ? 1 : 0) + (game.myPickSent ? .5 : 0) !== before;
}
$("infoBtn").onclick = () => { if (!bs) return; const s = game && game.mode !== "local" ? flip : picker > 1 ? 0 : picker; const me = BE.active(bs, s), foe = BE.active(bs, 1 - s); openInfo(me.name, { name: foe.name, types: foe.types }); };

/* animation helpers */
function center(el) { const a = $("arena").getBoundingClientRect(), r = el.getBoundingClientRect(); return { x: r.left - a.left + r.width / 2, y: r.top - a.top + r.height / 2 } }
function particle(txt, x, y, size = 28) { const s = document.createElement("span"); s.textContent = txt; s.style.left = x + "px"; s.style.top = y + "px"; s.style.fontSize = size + "px"; s.style.marginLeft = -size / 2 + "px"; s.style.marginTop = -size / 2 + "px"; $("fx").appendChild(s); return s }
function done(anim, el) { return anim.finished.catch(() => { }).then(() => el.remove()) }
function projectile(emoji, from, to, count = 6) {
  return Promise.all(Array.from({ length: count }, (_, i) => {
    const s = particle(emoji, from.x, from.y, 26 + Math.random() * 14), jx = (Math.random() - .5) * 40, jy = (Math.random() - .5) * 40;
    const an = s.animate([{ transform: "translate(0,0) scale(.6) rotate(0deg)", opacity: 0 }, { opacity: 1, offset: .15 }, { transform: `translate(${to.x - from.x + jx}px,${to.y - from.y + jy}px) scale(1.15) rotate(${(Math.random() - .5) * 360}deg)`, opacity: 1 }], { duration: 200, delay: i * 18, easing: "ease-in", fill: "both" });
    return done(an, s);
  }));
}
function burst(emoji, at, count = 9) {
  return Promise.all(Array.from({ length: count }, (_, i) => {
    const s = particle(emoji, at.x, at.y, 22 + Math.random() * 12), ang = i / count * Math.PI * 2 + Math.random() * .5, dist = 45 + Math.random() * 45;
    const an = s.animate([{ transform: "translate(0,0) scale(.5)", opacity: 1 }, { transform: `translate(${Math.cos(ang) * dist}px,${Math.sin(ang) * dist}px) scale(1.2)`, opacity: 0 }], { duration: 320, easing: "ease-out", fill: "both" });
    return done(an, s);
  }));
}
function floatText(txt, at, cls) {
  const s = particle(txt, at.x, at.y - 30, 26); s.className = "dmg " + cls; s.style.fontSize = ""; s.style.marginLeft = "-60px"; s.style.width = "120px"; s.style.textAlign = "center";
  return done(s.animate([{ transform: "translateY(0) scale(.6)", opacity: 0 }, { transform: "translateY(-18px) scale(1.25)", opacity: 1, offset: .25 }, { transform: "translateY(-62px) scale(1)", opacity: 0 }], { duration: 640, easing: "ease-out", fill: "both" }), s);
}
function shakeArena(strong) {
  const m = strong ? 10 : 5;
  $("arena").animate([{ transform: "translate(0,0)" }, { transform: `translate(${-m}px,${m / 2}px)` }, { transform: `translate(${m}px,${-m / 2}px)` }, { transform: `translate(${-m / 2}px,${m / 3}px)` }, { transform: "translate(0,0)" }], { duration: strong ? 260 : 200 });
}
function popFlash(txt) {
  const f = $("flash"); f.textContent = txt;
  if (txt) f.animate([{ transform: "scale(.4)", opacity: 0 }, { transform: "scale(1.3)", opacity: 1, offset: .35 }, { transform: "scale(1)", opacity: 1, offset: .8 }, { opacity: 0 }], { duration: 700, easing: "ease-out" }).finished.then(() => { if ($("flash").textContent === txt) $("flash").textContent = "" }).catch(() => { });
}
function hitShake(side) {
  stage(side).animate([{ transform: "translateX(0)", filter: "brightness(1)" }, { transform: "translateX(-14px)", filter: "brightness(2.4)", offset: .2 }, { transform: "translateX(11px)", filter: "brightness(1)", offset: .45 }, { transform: "translateX(-6px)", offset: .7 }, { transform: "translateX(0)", filter: "brightness(1)" }], { duration: 260 });
}
const speedF = () => auto ? .75 : 1;

async function playEvent(e) {
  const side = e.side, msg = e.msg; // shown via named()
  const msg2 = named(msg);
  if (msg2) { $("battleMessage").textContent = msg2; log(msg2); }
  switch (e.t) {
    case "use": case "charge": {
      const mv = DEX.moves[e.move], aS = stage(side), dS = stage(1 - side), [emoji, ranged] = fxMap[mv.type] || ["💥", 0];
      const from = center(aS), to = center(dS), vx = to.x - from.x, vy = to.y - from.y;
      if (e.t === "charge") { await burst("✨", from, 8); if (mv.charge === "hide") aS.animate([{ opacity: 1 }, { opacity: .15 }], { duration: 250, fill: "forwards" }); await sleep(300 * speedF()); break; }
      aS.getAnimations().forEach(a => a.cancel());
      if (mv.cat === "Status") {
        const selfMove = mv.selfBoosts || mv.heal || mv.rest || mv.screen || mv.haze || mv.vol === "focusenergy";
        aS.animate([{ transform: "scale(1)" }, { transform: "scale(1.08)" }, { transform: "scale(1)" }], { duration: 260 });
        await sleep(120); await burst(selfMove ? "✨" : emoji, selfMove ? from : to, 8);
        break;
      }
      const k = ranged ? .16 : .72;
      const lunge = aS.animate([{ transform: "translate(0,0) scale(1)" }, { transform: `translate(${-vx * .07}px,${-vy * .07}px) scale(1.03)`, offset: .28 }, { transform: `translate(${vx * k}px,${vy * k}px) scale(1.1)`, offset: .58 }, { transform: "translate(0,0) scale(1)" }], { duration: 300, easing: "ease-in-out" });
      await sleep(110);
      if (ranged) await projectile(emoji, from, to, 5); else await sleep(60);
      burst(emoji, to, 10);
      if (mv.type === "Ground" || mv.type === "Rock") shakeArena(false);
      await lunge.finished.catch(() => { });
      break;
    }
    case "hit": {
      const to = center(stage(side));
      floatText("-" + e.dmg, to, e.crit ? "crit" : e.mult > 1 ? "super" : e.mult < 1 ? "weak" : "");
      hitShake(side); if (e.crit || e.mult > 1) shakeArena(true);
      buzz(e.crit || e.mult > 1 ? 40 : 15);
      setHp(side, e.snap); await sleep(260 * speedF());
      break;
    }
    case "miss": case "immune": case "fail":
      floatText(e.t === "miss" ? "Miss" : e.t === "immune" ? "No effect" : "Failed", center(stage(e.t === "fail" ? side : 1 - side)), "weak");
      if (e.t === "immune") popFlash("NO EFFECT");
      await sleep(420 * speedF()); break;
    case "status":
      burst(statusIcon[e.status] || "✨", center(stage(side)), 7); renderStatus(side, e.snap); await sleep(420 * speedF()); break;
    case "boost": {
      const at = center(stage(side)); floatText(e.n > 0 ? "▲".repeat(Math.min(2, e.n)) : e.n < 0 ? "▼".repeat(Math.min(2, -e.n)) : "–", at, e.n > 0 ? "super" : "weak");
      renderStatus(side, e.snap); await sleep(380 * speedF()); break;
    }
    case "heal": floatText("+", center(stage(side)), "super"); setHp(side, e.snap); renderStatus(side, e.snap); await sleep(380 * speedF()); break;
    case "residual": case "recoil": case "selfhit":
      if (e.kind) burst(statusIcon[e.kind === "brn" ? "brn" : e.kind === "seed" ? "seed" : e.kind === "trap" ? "conf" : "psn"] || "💢", center(stage(side)), 5);
      hitShake(side); setHp(0, e.snap); setHp(1, e.snap); await sleep(380 * speedF()); break;
    case "cure": renderStatus(side, e.snap); await sleep(320 * speedF()); break;
    case "transform":
      await burst("✨", center(stage(side)), 12); $("img" + K(side)).src = art(e.into);
      $("type" + K(side)).innerHTML = cur(e.snap, side).types.map(pill).join(""); await sleep(300); break;
    case "faint": {
      buzz(60); renderPips(side, e.snap);
      await stage(side).animate([{ transform: "translateY(0) rotate(0deg)", opacity: 1 }, { transform: `translateY(46px) rotate(${(side ^ flip) === 0 ? -18 : 18}deg) scale(.8)`, opacity: 0 }], { duration: 360, easing: "ease-in", fill: "forwards" }).finished.catch(() => { });
      break;
    }
    case "enter": stage(side).style.opacity = ""; renderBattle([side], e.snap); await sleep(380); break;
    case "text": if (e.flash) popFlash(e.flash); await sleep((e.flash ? 380 : 340) * speedF()); break;
    case "end": break;
  }
  if (e.t !== "use" && e.t !== "faint") { /* keep HUDs in sync */ renderStatus(0, e.snap); renderStatus(1, e.snap); }
}

async function resolveTurn() {
  const gen = battleGen;
  busy = true; lockPanel(auto ? "Auto battle…" : "…");
  try {
    const ch = picks.map(x => x < 0 ? 0 : x);
    if (game.mode === "local") game.choices += ch.join("");
    const ev = BE.runTurn(bs, ch);
    for (const e of ev) {
      if (!bs || gen !== battleGen) return;
      // a Pokémon that came back from flying/digging becomes visible again
      if (e.t === "use") { stage(e.side).getAnimations().forEach(a => a.cancel()); stage(e.side).style.opacity = ""; }
      await playEvent(e);
    }
    view = snapNow(); renderBattle([], view);
    // a Pokémon that lost its turn while flying/digging comes back into view
    [0, 1].forEach(s => { if (!bs.sides[s].team[bs.sides[s].idx].v.hidden) stage(s).getAnimations().forEach(a => a.cancel()) });
  } finally { if (gen === battleGen) busy = false }
  if (!bs || gen !== battleGen) return;
  if (game.mode === "turns") onlineSeen(game.gid, bs.turn - 1);
  if (bs.over) { finish(); return }
  await sleep(auto ? 220 : 120);
  if (gen === battleGen) newTurn();
}

function teamHtml(side) {
  return `<div class="tgrid">${bs.sides[side].team.map(p => `<div class="tm ${p.hp > 0 ? "alive" : "ko"}"><img src="${art(p.name)}" alt=""><span>${esc(p.name)}</span><small>${p.hp > 0 ? Math.ceil(p.hp) + "/" + p.maxhp + " HP" : "Fainted"}</small></div>`).join("")}</div>`;
}
// fs: side that forfeited (0/1), if any.
function finish(fs) {
  stopAuto(); lockPanel("Battle over"); if (typeof onlineStopWait === "function") onlineStopWait(); $("forfeitBtn").classList.add("hidden");
  const N = game.names, c0 = BE.alive(bs, 0), c1 = BE.alive(bs, 1), forf = (fs === 0 || fs === 1) && !bs.over;
  const winner = bs.over ? bs.winner : forf ? 1 - fs : (game.winner ?? -1);
  const wins = n => n === "You" ? "win" : "wins";
  const title = forf ? `${N[fs]} ${N[fs] === "You" ? "forfeit" : "forfeited"}` : winner < 0 ? "It's a draw!" : `${N[winner]} ${wins(N[winner])}!`;
  $("battleMessage").textContent = title; $("flash").textContent = "";
  log(forf ? title + "." : winner < 0 ? "Both teams were eliminated at the same time — draw!" : `${N[winner]} ${wins(N[winner])} with ${winner === 0 ? c0 : c1} Pokémon still standing after ${bs.turn - 1} turns!`);
  $("resTitle").textContent = (game.mode === "replay" ? "Replay · " : "") + title; $("resSub").textContent = `Survivors — ${N[0]}: ${c0} · ${N[1]}: ${c1} · ${bs.turn - 1} turns`;
  // Both lineups are revealed once the game is over.
  $("resTeams").innerHTML = winner < 0
    ? `<div class="rsec"><h3>${esc(N[0])}</h3>${teamHtml(0)}</div><div class="rsec"><h3>${esc(N[1])}</h3>${teamHtml(1)}</div>`
    : `<div class="rsec win"><h3>🏆 ${esc(N[winner])} · Winning team</h3>${teamHtml(winner)}</div><div class="rsec lose"><h3>${esc(N[1 - winner])} · Losing team</h3>${teamHtml(1 - winner)}</div>`;
  const m = game.mode;
  $("resAgain").textContent = m === "local" ? "New teams" : "Back to games";
  $("resRematch").textContent = m === "local" ? "Rematch" : m === "turns" ? "New challenge" : "Watch again";
  if (m !== "local" && typeof onlineResultSeen === "function" && (bs.over || forf || game.done)) { onlineResultSeen(game.gid); renderBadge() }
  buzz([40, 60, 40]);
  setTimeout(() => { if (bs && (bs.over || forf || game.mode !== "local")) { $("resultModal").classList.remove("hidden"); $("resChipWrap").classList.remove("hidden") } }, 400);
}
function stopAuto() {
  auto = false; $("auto").classList.toggle("hidden", !!game && game.mode === "turns"); $("pause").classList.add("hidden");
  if (bs && !bs.over && !busy && game && game.mode === "local" && picker < 2) renderMoves();
}
$("auto").onclick = () => {
  if (!bs || bs.over) return; auto = true; $("auto").classList.add("hidden"); $("pause").classList.remove("hidden");
  if (game.mode === "replay") { if (!busy) newTurn(); return }
  if (!busy && picker < 2) { lockPanel("Auto battle…"); advancePicker(); }
};
$("pause").onclick = stopAuto;
function reset() {
  battleGen++; stopAuto(); busy = false; teams[0].length = 0; teams[1].length = 0; active = 0; bs = null;
  $("resultModal").classList.add("hidden"); $("resChipWrap").classList.add("hidden"); $("fx").innerHTML = "";
  $("search").value = ""; favOnly = false; typeFilter = null; buildChips(); show("draft"); buildGrid(); renderDock();
}
function leaveBattle() {
  const m = game ? game.mode : "local"; battleGen++; busy = false;
  stopAuto(); $("resultModal").classList.add("hidden"); $("resChipWrap").classList.add("hidden"); $("fx").innerHTML = "";
  if (typeof onlineStopWait === "function") onlineStopWait();
  if (m === "local") reset(); else { bs = null; game = null; openOnline() }
}
function again() {
  const g = game; $("resultModal").classList.add("hidden");
  if (g.mode === "local") startBattle({ teams: g.teams, seed: newSeed(), names: g.names, mode: "local" });
  else if (g.mode === "replay") startBattle({ ...g, mode: "replay", choices: g.replayChoices, ff: 0 });
  else { leaveBattle(); onlineChallenge(g.oppId); }
}
$("resAgain").onclick = leaveBattle; $("resRematch").onclick = again;
// ✕ on the result: straight back to the home screen
$("resX").onclick = () => {
  const m = game ? game.mode : "local";
  if (m === "local") { reset(); return }
  battleGen++; stopAuto(); busy = false; if (typeof onlineStopWait === "function") onlineStopWait();
  $("resultModal").classList.add("hidden"); $("resChipWrap").classList.add("hidden"); $("fx").innerHTML = ""; bs = null; game = null; show("draft");
};
$("resClose").onclick = () => $("resultModal").classList.add("hidden"); $("showResult").onclick = () => $("resultModal").classList.remove("hidden");
$("resultModal").addEventListener("click", e => { if (e.target.id === "resultModal") $("resultModal").classList.add("hidden") });
$("exitBtn").onclick = () => {
  if (!bs || bs.over || !game || game.mode !== "local") { leaveBattle(); return } // online games are saved; come back any time
  ask("Leave this battle?", "This local battle won't be saved.", "Leave", true).then(ok => { if (ok) leaveBattle() });
};
/* ---------- Android back button ---------- */
// Closes the top sheet, then steps back a screen; on the home screen it leaves the app.
function goBack() {
  const as = $("askSheet"); if (as && !as.classList.contains("hidden")) { as.cancel && as.cancel(); return true }
  for (const id of ["infoSheet", "logSheet", "teamsSheet", "chSheet", "resultModal"]) { const el = $(id); if (el && !el.classList.contains("hidden")) { el.classList.add("hidden"); return true } }
  const ns = $("nameSheet"); if (ns && !ns.classList.contains("hidden")) { $("nameLater").click(); return true }
  if (!$("handoff").classList.contains("hidden")) { $("handoff").classList.add("hidden"); return true }
  if (!$("battle").classList.contains("hidden")) { $("exitBtn").click(); return true }
  if (!$("online").classList.contains("hidden")) { show("draft"); return true }
  if (draftMode === "online") { $("editBack").click(); return true }
  return false;
}
(function hookBackButton() {
  const C = window.Capacitor; if (!C) return;
  const App = (C.Plugins && C.Plugins.App) || (C.registerPlugin && C.registerPlugin("App")); if (!App || !App.addListener) return;
  try { App.addListener("backButton", () => { if (!goBack()) App.exitApp() }) } catch { }
})();
buildChips(); buildGrid(); renderDock();
