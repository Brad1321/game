// Drives the real app on an Android emulator (see .github/workflows/android-test.yml).
import { execFileSync } from "node:child_process"; import fs from "node:fs";
const PKG = "com.friends.pokemonshowdown", OUT = "e2e-out"; fs.mkdirSync(OUT, { recursive: true });
const adb = (...a) => execFileSync("adb", a, { encoding: "utf8", maxBuffer: 64e6 }), sh = c => adb("shell", c), sleep = ms => new Promise(r => setTimeout(r, ms));
const lines = []; let fails = 0;
const say = m => { console.log(m); lines.push(m); fs.writeFileSync(OUT + "/report.txt", lines.join("\n") + "\n") };
const ok = (c, m) => { say((c ? "OK   " : "FAIL ") + m); if (!c) fails++; return c };
const shot = n => fs.writeFileSync(`${OUT}/${n}.png`, execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 64e6 }));
const pid = () => { try { return sh("pidof " + PKG).trim() } catch { return "" } };
const notes = () => sh("dumpsys notification --noredact").split("\n").filter(l => /android\.title=|channel=|pkg=/.test(l) && !/mChannel/.test(l)).join("\n");
let ws, seq = 0; const wait = new Map();
async function connect() {
  for (let i = 0; i < 40; i++) {
    try {
      adb("forward", "tcp:9222", `localabstract:webview_devtools_remote_${pid()}`);
      const page = (await (await fetch("http://127.0.0.1:9222/json")).json()).find(x => x.type === "page");
      ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j });
      ws.onmessage = e => { const m = JSON.parse(e.data); if (wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id) } }; return;
    } catch { await sleep(1500) }
  }
  throw new Error("could not reach the app's web view");
}
const js1 = (expression, ms) => new Promise((res, rej) => { const id = ++seq; wait.set(id, m => m.result?.exceptionDetails ? rej(new Error(m.result.exceptionDetails.exception?.description || "js error")) : res(m.result?.result?.value)); ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } })); setTimeout(() => rej(new Error("timeout: " + expression.slice(0, 80))), ms) });
// Connects again if the page went away; waits until the app's own scripts answer.
const js = (e, ms = 45000) => js1(e, ms);
async function ready() {
  for (let i = 0; i < 12; i++) { try { await connect(); if (await js1("!!window.Capacitor&&typeof notifyCard==='function'&&document.readyState==='complete'", 15000)) return } catch { } try { ws.close() } catch { } await sleep(4000) }
  throw new Error("the app never became ready");
}
const until = async (f, ms, step = 1000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true } catch { } await sleep(step) } return false };
const vis = id => js(`!!document.getElementById("${id}")&&document.getElementById("${id}").offsetParent!==null||!document.getElementById("${id}").classList.contains("hidden")`);
const launch = () => sh(`am start -W -n ${PKG}/.MainActivity`);

const mem = () => { const t = sh(`dumpsys meminfo ${PKG}`), g = k => (new RegExp(k + ":?\\s+(\\d+)").exec(t) || [])[1]; return `memory KB total=${g("TOTAL PSS")} graphics=${g("Graphics")} native=${g("Native Heap")}` };
const why = () => sh(`dumpsys activity exit-info ${PKG}`).split("\n").filter(l => /reason=|description|timestamp/.test(l)).slice(0, 9).join("\n");

try {
  adb("logcat", "-G", "16M");
  sh("settings put global hide_error_dialogs 1"); await sleep(120000); // a freshly started emulator is busy for a while
  adb("install", "-r", process.env.APK); say("installed on Android " + sh("getprop ro.build.version.release").trim());
  const perms = sh(`dumpsys package ${PKG}`); ok(!/LOCATION|SCHEDULE_EXACT/.test(perms.split("install permissions")[0].split("requested permissions")[1] || perms), "app doesn't ask for location or alarms");
  launch(); await sleep(12000); await ready();
  ok(await until(() => vis("nameSheet"), 10000), "username screen on first open"); shot("1-username");
  await js(`document.getElementById("nameInput").value="Tall Guy";document.getElementById("nameGo").click()`); await sleep(5000);
  ok(await js("!!me&&me.player_name==='Tall Guy'"), "signed in and on the players list");
  await js(`document.getElementById("onlineBtn").click()`); await sleep(3000);
  ok(await js(`!!document.getElementById("ntOn")`), "notification card offered"); shot("2-card");
  await js(`document.getElementById("ntOn").click()`); await sleep(2500); shot("3-permission");
  sh("uiautomator dump /sdcard/u.xml"); let ui = sh("cat /sdcard/u.xml"), m = /text="Allow"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(ui);
  if (ok(!!m, "Android asks to allow notifications")) sh(`input tap ${(+m[1] + +m[3]) / 2} ${(+m[2] + +m[4]) / 2}`);
  await sleep(2500); ok(await js(`!!document.getElementById("ntTest")`), "card shows notifications on"); shot("4-on");
  await js(`document.getElementById("ntTest").click()`); ok(await until(() => /Notifications are working/.test(notes()), 20000), "test notification arrives"); say(notes().split("\n").filter(l => /pokemon|working|battles/i.test(l)).slice(0, 4).join("\n"));
  sh("cmd statusbar expand-notifications"); await sleep(2000); shot("5-test-notification"); sh("cmd statusbar collapse"); await sleep(2000);

  // share sheet
  await js(`document.getElementById("onBack").click();startBattle({teams:[["Charizard","Pikachu","Gengar","Blastoise","Dragonite","Alakazam"],["Venusaur","Snorlax","Gyarados","Jolteon","Machamp","Starmie"]],seed:5,names:["Player 1","Player 2"],mode:"local"});document.getElementById("auto").click()`);
  let tick = 0; const done = await until(async () => { if (!(tick++ % 8)) say("  " + mem()); if (!pid()) return true; return js(`!document.getElementById("resultModal").classList.contains("hidden")`, 10000) }, 240000, 1500);
  if (!pid()) { ok(false, "app stayed open through a battle"); say(why()); launch(); await sleep(12000); await ready(); }
  else { ok(done, "local auto battle finishes"); say("  " + mem()); await sleep(800); shot("6-result");
  say(await js("shareText()")); js(`document.getElementById("resShare").click()`).catch(() => { }); await sleep(4000); shot("7-share");
  ok(/ChooserActivity|ResolverActivity|intentresolver/i.test(sh("dumpsys activity activities | grep -i resumed")), "share sheet opens"); sh("input keyevent 4"); await sleep(1500);
  await js(`document.getElementById("resX").click()`); await sleep(800); }

  // several battles in a row, watching for the app closing by itself
  let closed = 0; for (let k = 1; k <= 8; k++) {
    const p0 = pid(); await js(`startBattle({teams:[["Charizard","Pikachu","Gengar","Blastoise","Dragonite","Alakazam"],["Venusaur","Snorlax","Gyarados","Jolteon","Machamp","Starmie"]],seed:${k === 1 ? 5 : k * 97},names:["Player 1","Player 2"],mode:"local"});document.getElementById("auto").click()`);
    const d = await until(async () => { if (pid() !== p0) return true; return js(`!document.getElementById("resultModal").classList.contains("hidden")`, 10000) }, 240000, 1500);
    if (pid() !== p0) { closed++; say(`  battle ${k}: app closed`); say(why()); launch(); await sleep(12000); await ready(); continue }
    say(`  battle ${k}: ${d ? "finished" : "NOT finished"}; ${mem()}`); if (!d) closed++; await js(`document.getElementById("resX").click()`); await sleep(500);
  }
  ok(!closed, "eight battles in a row without the app closing");

  // physical back button
  await js(`document.getElementById("onlineBtn").click()`); await sleep(1500); sh("input keyevent 4"); await sleep(1200);
  ok(await js(`!document.getElementById("draft").classList.contains("hidden")`) && sh("dumpsys activity activities | grep -i resumed").includes(PKG), "back button returns home without closing the app");
  await js("refreshOnline(true)"); await sleep(3000);

  // app closed; a friend challenges; Android's own schedule must run the checker
  sh("input keyevent 3"); await sleep(3000); sh(`am kill ${PKG}`); await sleep(3000); if (pid()) { sh(`run-as ${PKG} kill -9 ${pid()}`); await sleep(4000) } ok(!pid(), "app process is gone");
  say(JSON.stringify(await (await fetch("http://127.0.0.1:8790/__challenge")).json())); const t0 = Date.now();
  const got = await until(() => /Steamy Boy challenged you/.test(notes()), 28 * 60000, 15000);
  ok(got, `challenge notification with the app closed (after ${Math.round((Date.now() - t0) / 60000)} min)`);
  if (got) {
    sh("cmd statusbar expand-notifications"); await sleep(2500); shot("8-challenge"); sh("uiautomator dump /sdcard/u.xml"); ui = sh("cat /sdcard/u.xml");
    m = /text="Steamy Boy challenged you[^"]*"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(ui);
    if (ok(!!m, "notification visible in the shade")) { sh(`input tap ${(+m[1] + +m[3]) / 2} ${(+m[2] + +m[4]) / 2}`); await sleep(7000); shot("9-opened"); await ready(); ok(await until(() => js(`!document.getElementById("online").classList.contains("hidden")&&document.getElementById("onBody").innerText.includes("challenged you")`), 15000), "tapping it opens Battles with the request"); shot("10-battles") }
  }
} catch (e) { ok(false, "stopped: " + (e.stack || e)); try { say(why()); shot("error") } catch { } }
try { fs.writeFileSync(OUT + "/crash.txt", adb("logcat", "-d", "-b", "crash")); fs.writeFileSync(OUT + "/system.txt", adb("logcat", "-d").split("\n").filter(l => /lmkd|lowmemory|killing|has died|pokemonshowdown|tombstone|DEBUG|WindowManager|ActivityTaskManager/i.test(l)).slice(-900).join("\n")) } catch { }
fs.writeFileSync(OUT + "/logcat.txt", (() => { try { return adb("logcat", "-d").split("\n").filter(l => /Runner|Capacitor|WM-|checkBattles|AndroidRuntime|JSEngine|chromium/i.test(l)).slice(-500).join("\n") } catch { return "" } })());
say(fails ? `${fails} FAILED` : "ALL PASSED"); process.exit(0);
