// node tools/tests/runner.test.mjs — checks when the background checker notifies.
import fs from "node:fs"; import vm from "node:vm"; import assert from "node:assert/strict";
const src = fs.readFileSync(new URL("../../www/runners/battles.js", import.meta.url), "utf8"), DAY = 86400000, MIN = 60000;
function phone() {
  const kv = {}, h = {}, notes = [], w = { now: Date.UTC(2026, 0, 10, 12), games: [], active: false, offline: false, authFail: false };
  class D extends Date { constructor(...a) { a.length ? super(...a) : super(w.now) } static now() { return w.now } }
  const ts = t => ({ timestampValue: new Date(t).toISOString().replace("Z", "123Z") });
  const enc = v => v === null ? { nullValue: null } : typeof v === "number" ? { integerValue: String(v) } : typeof v === "boolean" ? { booleanValue: v } : { stringValue: v };
  const ctx = { console: { log() { } }, Date: D, JSON, Math, Object, String, Number, encodeURIComponent, Error,
    addEventListener: (n, f) => h[n] = f, CapacitorKV: { get: k => kv[k] ? { value: kv[k] } : null, set: (k, v) => { kv[k] = v }, remove: k => { delete kv[k] } },
    CapacitorApp: { getState: () => ({ isActive: w.active }) }, CapacitorNotifications: { schedule: l => notes.push(...l) },
    fetch: async (u, o) => {
      if (w.offline) throw new Error("no network");
      if (u.includes("token?")) return w.authFail ? { ok: false, status: 400 } : { ok: true, json: async () => ({ id_token: "T" }) };
      const f = JSON.parse(o.body).structuredQuery.where.compositeFilter.filters, side = f[0].fieldFilter.field.fieldPath, me = f[0].fieldFilter.value.stringValue;
      const rows = w.games.filter(g => g[side] === me && ["waiting", "active"].includes(g.status)).map(g => ({ document: { name: "x/games/" + g.id, fields: Object.fromEntries(Object.entries(g).filter(([k]) => k !== "id").map(([k, v]) => [k, /At$/.test(k) ? ts(v) : enc(v)])) } }));
      return { ok: true, json: async () => rows.length ? rows : [{ readTime: "x" }] };
    } };
  vm.runInNewContext(src, ctx);
  const ev = (n, a) => new Promise((res, rej) => h[n](res, rej, a));
  return { w, notes, ev, take: () => notes.splice(0).map(n => n.title), check: () => ev("checkBattles", {}), sync: () => ev("sync", { uid: "me", group: "G", project: "p", apiKey: "k", refresh: "r", tokenUrl: "http://t/token", dbUrl: "http://d", names: { bo: "Steamy Boy" }, tz: 0, games: w.games }) };
}
const game = (o, t) => ({ id: "g1", a: "bo", b: "me", aName: "Bo", bName: "Me", mode: "turns", status: "waiting", turn: 0, pa: null, pb: null, createdAt: t, updatedAt: t, live: true, ...o });
{ // new request, no repeats, then reminders on days 1, 3, 5 and 7 only
  const p = phone(); await p.sync(); const t0 = p.w.now; p.w.games = [game({}, t0)]; p.w.now += 10 * MIN;
  await p.check(); assert.deepEqual(p.take(), ["Steamy Boy challenged you ⚔️"]);
  const days = []; for (let i = 0; i < 12 * 96; i++) { p.w.now += 15 * MIN; await p.check(); if (p.take().length) days.push(Math.floor((p.w.now - t0) / DAY)) }
  assert.deepEqual(days, [1, 3, 5, 7]);
}
{ // seen in the app: no instant notification, reminders still come; answering stops them
  const p = phone(); p.w.games = [game({}, p.w.now)]; await p.sync(); await p.check(); assert.deepEqual(p.take(), []);
  p.w.now += DAY + MIN; await p.check(); assert.deepEqual(p.take(), ["Steamy Boy is still waiting ⏰"]);
  p.w.games[0].status = "declined"; p.w.now += 2 * DAY; await p.check(); assert.deepEqual(p.take(), []);
}
{ // turns: my turn seen in the app, friend then moves → one notification; after I move → none; next turn → one
  const p = phone(); const g = game({ status: "active", turn: 4 }, p.w.now); p.w.games = [g]; await p.sync(); await p.check(); assert.deepEqual(p.take(), []);
  g.pa = 2; g.updatedAt = p.w.now += MIN; await p.check(); assert.equal(p.notes[0].body, "Steamy Boy has picked a move for turn 5. Your turn!"); p.take(); await p.check(); assert.deepEqual(p.take(), []);
  g.pa = null; g.pb = 1; g.turn = 5; await p.check(); assert.deepEqual(p.take(), []);
  g.pb = null; g.turn = 6; g.updatedAt = p.w.now; await p.check(); assert.deepEqual(p.take(), ["Your move vs Steamy Boy"]);
}
{ // my challenge gets accepted
  const p = phone(); await p.sync(); p.w.games = [game({ a: "me", b: "bo", status: "active" }, p.w.now)]; await p.check(); assert.deepEqual(p.take(), ["Steamy Boy accepted your challenge ⚔️"]);
}
{ // waiting on the friend, auto battles and finished games never notify
  const p = phone(); await p.sync(); p.w.games = [game({ a: "me", b: "bo" }, p.w.now), game({ id: "g2", mode: "auto", status: "active" }, p.w.now), game({ id: "g3", status: "done" }, p.w.now)]; await p.check(); assert.deepEqual(p.take(), []);
}
{ // reminders wait for morning, new requests don't; several reminders become one
  const p = phone(); p.w.now = Date.UTC(2026, 0, 10, 23); await p.sync(); p.w.games = [game({}, p.w.now), game({ id: "g2" }, p.w.now)]; await p.check(); assert.equal(p.take().length, 2);
  p.w.now += DAY + MIN; await p.check(); assert.deepEqual(p.take(), []); p.w.now += 9 * 60 * MIN; await p.check(); assert.deepEqual(p.take(), ["2 battles are waiting for you"]);
}
{ // offline or signed out by the server: no crash, nothing lost; quiet while the app is open
  const p = phone(); await p.sync(); p.w.games = [game({}, p.w.now)]; p.w.offline = true; assert.match((await p.check()).error, /network/); p.w.offline = false; p.w.authFail = true; assert.match((await p.check()).error, /400/); p.w.authFail = false;
  p.w.active = true; await p.check(); assert.deepEqual(p.take(), []); p.w.active = false; await p.check(); assert.equal(p.take().length, 1);
  const o = await p.ev("opened", {}); assert.ok(o.posted && o.last.ok); assert.equal((await p.ev("opened", {})).posted, 0);
  await p.ev("signOut", {}); assert.equal((await p.check()).skipped, "not signed in");
}
console.log("runner tests: all passed");
