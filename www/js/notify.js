/* Pokémon Showdown — notifications (Android app only).
   runners/battles.js does the checking while the app is closed; this file asks for permission, tells the
   checker who is signed in and what has been seen, and opens Battles when a notification is tapped. */
(function () {
  const C = window.Capacitor, P = (C && C.Plugins) || {}, BR = P.CapacitorBackgroundRunner, LN = P.LocalNotifications;
  const on = !!(BR && LN && C.isNativePlatform && C.isNativePlatform());
  let perm = "unknown", last = null, sent = "";
  const send = (event, details) => BR.dispatchEvent({ label: "com.friends.pokemonshowdown.battles", event, details });
  // Just after the app comes back to the front the checker may not be ready yet, so try once more.
  const run = (event, details = {}) => send(event, details).catch(() => new Promise(r => setTimeout(r, 1200)).then(() => send(event, details)));

  // Called after every refresh and whenever an open game changes.
  window.notifySync = function () {
    if (!on || document.hidden) return;
    if (!me) { if (sent !== "out") { sent = "out"; run("signOut").catch(() => { sent = "" }) } return }
    const u = fbAuth && fbAuth.currentUser; if (!u || !u.refreshToken || !gstate || !gstate.games) return;
    const emu = CFG.emulator && "http://" + CFG.emulator, names = {}; (gstate.members || []).forEach(m => names[m.id] = m.name);
    const d = {
      uid: me.player_id, group: me.code, project: CFG.firebase.projectId, apiKey: CFG.firebase.apiKey, refresh: u.refreshToken, names, tz: new Date().getTimezoneOffset(),
      tokenUrl: (emu ? emu + "/securetoken.googleapis.com" : "https://securetoken.googleapis.com") + "/v1/token", dbUrl: emu || "https://firestore.googleapis.com",
      games: gstate.games.filter(g => g.status === "waiting" || g.status === "active").map(({ id, a, b, aName, bName, mode, status, turn, pa, pb, createdAt, updatedAt }) => ({ id, a, b, aName, bName, mode, status, turn, pa, pb, createdAt, updatedAt }))
    };
    const key = JSON.stringify(d); if (key === sent) return; sent = key;
    run("sync", d).catch(() => { sent = "" });
  };

  // The notifications card on the Battles screen ("" in a browser, where there are none).
  window.notifyCard = function () {
    if (!on || perm === "unknown") return "";
    if (perm === "granted") return `<div class="ocard"><div class="row" style="justify-content:space-between"><div><h3 style="margin:0">Notifications on</h3><div class="wl">${last ? (last.ok ? `Last checked ${ago(last.t)}` : `Last check didn't get through (${ago(last.t)})`) : "Checks about every 15 minutes"}</div></div><button id="ntTest" class="btn tint sm">Send a test</button></div><p class="sub" style="margin:10px 0 0">Arriving late? In your phone's Settings, open Apps → Pokémon Showdown → Battery and choose Unrestricted.</p></div>`;
    if (perm === "denied") return `<div class="ocard"><h3>Notifications are off</h3><p class="sub" style="margin:0">To hear about battle requests and turns, open your phone's Settings → Apps → Pokémon Showdown → Notifications and turn them on.</p></div>`;
    return `<div class="ocard"><h3>Know when it's your turn</h3><p class="sub" style="margin:0 0 12px">Get a notification when a friend challenges you or it's your move, with a reminder if a battle is left waiting.</p><button id="ntOn" class="btn primary" style="width:100%">Turn on notifications</button></div>`;
  };
  window.notifyBind = function () {
    const a = $("ntOn"), t = $("ntTest");
    if (a) a.onclick = async () => { try { perm = (await LN.requestPermissions()).display } catch { } if (perm === "granted") toast("Notifications are on"); renderOnline() };
    if (t) t.onclick = () => run("test").then(() => toast("Test sent. Check your notifications")).catch(() => toast("Couldn't send a test notification", true));
  };
  if (!on) return;

  const idle = () => $("battle").classList.contains("hidden") && draftMode !== "online"; // never pull someone out of a battle or a lineup
  async function opened(first) {
    try { perm = (await LN.checkPermissions()).display } catch { }
    LN.removeAllDeliveredNotifications().catch(() => { });
    let posted = 0; try { const r = await run("opened"); last = r && r.last || null; posted = r && r.posted || 0 } catch { }
    if (first && posted && me && idle()) openOnline(); // started from a notification
    else if (!$("online").classList.contains("hidden")) renderOnline();
  }
  LN.createChannel({ id: "battles", name: "Battle requests and turns", description: "Challenges, your moves and reminders", importance: 4, visibility: 1, vibration: true }).catch(() => { });
  BR.addListener("backgroundRunnerNotificationReceived", () => { if (me && idle()) openOnline() });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { sent = ""; opened(false) } });
  opened(true);
})();
