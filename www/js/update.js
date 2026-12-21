/* Pokémon Showdown — "update available" prompt.
   Each APK knows its build number (build.js, written by the GitHub Action). On opening, the app asks
   GitHub for the latest release; if it's a newer build, a banner offers to download it. */
(function () {
  const REPO = (window.SHOWDOWN_CONFIG && window.SHOWDOWN_CONFIG.repo) || "Brad1321/game";
  const APK = `https://github.com/${REPO}/releases/latest/download/pokemon-showdown.apk`;
  const mine = +window.APP_BUILD || 0;
  let latest = null, lastCheck = 0;
  window.updateInfo = () => latest;

  async function check() {
    if (!mine || Date.now() - lastCheck < 30 * 60 * 1000) return; // development copy, or checked recently
    lastCheck = Date.now();
    try {
      const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: "application/vnd.github+json" }, cache: "no-store" });
      if (!r.ok) return;
      const rel = await r.json(), m = /build\s*[=:#]?\s*(\d+)/i.exec(`${rel.name || ""} ${rel.body || ""}`);
      const build = m ? +m[1] : 0, ver = (/version\s*[=:]?\s*([\d.]+)/i.exec(rel.body || "") || [])[1] || "";
      const hasApk = (rel.assets || []).some(a => a.name === "pokemon-showdown.apk");
      latest = build > mine && hasApk ? { build, version: ver } : null;
      render();
    } catch { /* offline: try again next time */ }
  }
  function render() {
    const bar = $("updateBar"); if (!bar) return;
    let hidden = false; try { hidden = sessionStorage.getItem("ks_update_later") === String(latest && latest.build) } catch { }
    if (!latest || hidden) { bar.classList.add("hidden"); return }
    $("updateText").textContent = `A new version${latest.version ? " (" + latest.version + ")" : ""} is ready.`;
    bar.classList.remove("hidden");
  }
  $("updateGo").onclick = () => {
    toast("Downloading… when it finishes, open it and tap Install. Your username and teams are kept.");
    setTimeout(() => { location.href = APK }, 600); // opens the phone's browser, which downloads the APK
  };
  $("updateLater").onclick = () => { try { sessionStorage.setItem("ks_update_later", String(latest && latest.build)) } catch { } $("updateBar").classList.add("hidden") };
  window.appBuildLabel = () => mine ? `build ${mine}` : "development copy";
  check(); setInterval(check, 6 * 60 * 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) check() });
})();
