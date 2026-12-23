/* Pokémon Showdown — background battle checker.
   Android runs this about every 15 minutes, even when the app is closed (it is NOT part of the web page:
   there is no window or DOM here, only fetch, CapacitorKV, CapacitorNotifications and CapacitorApp).
   It asks Firebase for this player's games in progress and notifies about:
     - a new battle request,
     - a turn that needs a move,
     - reminders 1, 3, 5 and 7 days after a request or turn started waiting.
   The app sends it the sign-in details and what the player has already seen (event "sync"). */
var DAY = 86400000, REMIND_DAYS = [1, 3, 5, 7], REMINDER_ID = 7001, TEST_ID = 7002;
var QUIET_FROM = 22, QUIET_TO = 8; // reminders wait until morning; new requests and turns don't

function load() {
  try { var v = CapacitorKV.get("state"); if (v && typeof v === "object") v = v.value; return v ? JSON.parse(v) : null } catch (e) { return null }
}
function save(st) { CapacitorKV.set("state", JSON.stringify(st)) }
function stageFor(age) { var s = 0; for (var i = 0; i < REMIND_DAYS.length; i++) if (age >= REMIND_DAYS[i] * DAY) s = REMIND_DAYS[i]; return s }
function noteId(gid) { var h = 0; for (var i = 0; i < gid.length; i++) h = (h * 31 + gid.charCodeAt(i)) | 0; return 10000 + Math.abs(h % 1000000000) }

// What needs this player: {id, k: "i" | "t<turn>", opp: other side has already moved, ts, from, mode, turn, first}
function pendingItems(games, uid, names) {
  var out = [];
  games.forEach(function (g) {
    var mine = g.a === uid ? 0 : 1, other = mine === 0 ? g.b : g.a, from = (names && names[other]) || (mine === 0 ? g.bName : g.aName) || "A friend";
    if (g.status === "waiting" && mine === 1) out.push({ id: g.id, k: "i", opp: true, ts: g.createdAt, from: from, mode: g.mode });
    else if (g.status === "active" && g.mode === "turns" && (mine === 0 ? g.pa : g.pb) == null)
      out.push({ id: g.id, k: "t" + g.turn, opp: (mine === 0 ? g.pb : g.pa) != null, ts: g.updatedAt, from: from, mode: g.mode, turn: g.turn + 1, first: g.turn === 0 && mine === 0 });
  });
  return out;
}
// Compares with what was already seen or notified. Changes rec; returns what to notify now.
function decide(rec, items, now, quiet) {
  var fresh = [], remind = [], live = {};
  items.forEach(function (it) {
    live[it.id] = 1; var r = rec[it.id];
    if (!r || r.k !== it.k) { rec[it.id] = { k: it.k, opp: it.opp, since: it.ts, stage: stageFor(now - it.ts), told: "n" }; fresh.push(it); return }
    if (it.opp && !r.opp) { r.opp = true; if (r.told === "app") { r.told = "n"; fresh.push(it); return } } // seen in the app, but the friend has moved since
    var s = stageFor(now - r.since);
    if (s > r.stage && !quiet) { r.stage = s; remind.push({ it: it, days: s }) }
  });
  Object.keys(rec).forEach(function (id) { if (!live[id]) delete rec[id] });
  return { fresh: fresh, remind: remind };
}
function textFor(it) {
  if (it.k === "i") return { title: it.from + " challenged you ⚔️", body: (it.mode === "auto" ? "Auto battle" : "Take turns") + " · pick your secret lineup to accept." };
  if (it.first && !it.opp) return { title: it.from + " accepted your challenge ⚔️", body: "The battle is on. Pick your first move." };
  return { title: "Your move vs " + it.from, body: it.opp ? it.from + " has picked a move for turn " + it.turn + ". Your turn!" : "Pick your move for turn " + it.turn + "." };
}
function reminderText(list) {
  if (list.length > 1) return { title: list.length + " battles are waiting for you", body: "Your friends are ready when you are." };
  var x = list[0], d = x.days === 1 ? "1 day" : x.days + " days";
  return x.it.k === "i" ? { title: x.it.from + " is still waiting ⏰", body: "Their battle request has been open for " + d + "." }
    : { title: "Still your move vs " + x.it.from + " ⏰", body: "Turn " + x.it.turn + " has been waiting for " + d + "." };
}
function show(id, t) { return { id: id, title: t.title, body: t.body, channelId: "battles", smallIcon: "ic_stat_ball", autoCancel: true, actionTypeId: "battles" } }

function val(v) {
  if (!v) return null;
  if ("stringValue" in v) return v.stringValue; if ("integerValue" in v) return Number(v.integerValue);
  if ("booleanValue" in v) return v.booleanValue; if ("doubleValue" in v) return v.doubleValue;
  if ("timestampValue" in v) return Date.parse(String(v.timestampValue).replace(/(\.\d{3})\d*Z$/, "$1Z")) || 0;
  return null;
}
async function idToken(st) {
  var r = await fetch(st.tokenUrl + "?key=" + st.apiKey, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "grant_type=refresh_token&refresh_token=" + encodeURIComponent(st.refresh) });
  if (!r.ok) throw new Error("sign-in " + r.status);
  var j = await r.json(); return j.id_token || j.access_token;
}
async function liveGames(st, token, side) {
  var eq = function (f, v) { return { fieldFilter: { field: { fieldPath: f }, op: "EQUAL", value: v } } };
  var body = { structuredQuery: { from: [{ collectionId: "games" }], where: { compositeFilter: { op: "AND", filters: [eq(side, { stringValue: st.uid }), eq("live", { booleanValue: true })] } } } };
  var r = await fetch(st.dbUrl + "/v1/projects/" + st.project + "/databases/(default)/documents/groups/" + st.group + ":runQuery", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error("games " + r.status);
  return (await r.json()).filter(function (x) { return x.document }).map(function (x) {
    var g = { id: x.document.name.split("/").pop() }, f = x.document.fields;
    Object.keys(f).forEach(function (k) { g[k] = val(f[k]) }); return g;
  });
}
function isActive() { try { return !!CapacitorApp.getState().isActive } catch (e) { return false } }

async function check() {
  var st = load(); if (!st || !st.refresh) return { skipped: "not signed in" };
  if (isActive()) return { skipped: "app is open" }; // the app itself shows what's waiting
  var now = Date.now();
  try {
    var token = await idToken(st), a = await liveGames(st, token, "a"), b = await liveGames(st, token, "b");
    var items = pendingItems(a.concat(b), st.uid, st.names), hour = new Date(now - (st.tz || 0) * 60000).getUTCHours();
    st = load() || st; st.rec = st.rec || {};
    var d = decide(st.rec, items, now, hour >= QUIET_FROM || hour < QUIET_TO), notes = [];
    if (d.fresh.length > 3) notes.push(show(REMINDER_ID, { title: d.fresh.length + " battles need you ⚔️", body: "New requests and turns are waiting." }));
    else d.fresh.forEach(function (it) { notes.push(show(noteId(it.id), textFor(it))) });
    if (d.remind.length) notes.push(show(REMINDER_ID, reminderText(d.remind)));
    if (notes.length) { CapacitorNotifications.schedule(notes); st.posted = now }
    st.last = { t: now, ok: true, waiting: items.length }; save(st);
    return { waiting: items.length, notified: notes.length };
  } catch (e) {
    st = load() || st; st.last = { t: now, ok: false, err: String((e && e.message) || e) }; save(st);
    return { error: st.last.err };
  }
}

addEventListener("checkBattles", async function (resolve, reject, args) { var r; try { r = await check() } catch (e) { r = { error: String(e) } } console.log("checkBattles " + JSON.stringify(r)); resolve(r) });
// From the app: who I am, and everything on screen right now counts as seen.
addEventListener("sync", function (resolve, reject, args) {
  try {
    var old = load() || {}, same = old.uid === args.uid && old.group === args.group, was = same && old.rec || {}, rec = {}, now = Date.now();
    pendingItems(args.games || [], args.uid, args.names).forEach(function (it) {
      var r = was[it.id], keep = r && r.k === it.k;
      rec[it.id] = { k: it.k, opp: it.opp, told: "app", since: keep ? r.since : it.ts, stage: keep ? r.stage : stageFor(now - it.ts) };
    });
    save({ uid: args.uid, group: args.group, project: args.project, apiKey: args.apiKey, refresh: args.refresh, tokenUrl: args.tokenUrl, dbUrl: args.dbUrl, names: args.names, tz: args.tz, rec: rec, last: same ? old.last : null, posted: same ? old.posted : 0 });
    resolve({ ok: true });
  } catch (e) { resolve({ error: String(e) }) }
});
addEventListener("signOut", function (resolve) { CapacitorKV.remove("state"); resolve({ ok: true }) });
// When the app opens: did a notification go out since last time, and how did the last check go?
addEventListener("opened", function (resolve) { var st = load(), r = { posted: st && st.posted || 0, last: st && st.last || null }; if (st) { st.posted = 0; save(st) } resolve(r) });
addEventListener("test", function (resolve) { CapacitorNotifications.schedule([show(TEST_ID, { title: "Notifications are working 🎉", body: "You'll hear about battle requests and turns here." })]); resolve({ ok: true }) });
