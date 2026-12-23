/* Pokémon Showdown — share a result as an emoji grid (like Wordle: plain text, no image).
   Each side gets two rows: the lineup by type, and how each Pokémon finished. */
const typeEmoji = { Normal: "⚪", Fire: "🔥", Water: "💧", Electric: "⚡", Grass: "🌿", Ice: "❄️", Fighting: "🥊", Poison: "🧪", Ground: "🌍", Flying: "🐦", Psychic: "🔮", Bug: "🐛", Rock: "🪨", Ghost: "👻", Dragon: "🐉" };
const hpSquare = p => { const f = p.hp / p.maxhp; return p.hp <= 0 ? "⬛" : f > .5 ? "🟩" : f > .2 ? "🟨" : "🟥" }; // same colours as the HP bars
function shareText() {
  const N = game.names.map(n => n === "You" && typeof me !== "undefined" && me ? me.player_name : n), left = [BE.alive(bs, 0), BE.alive(bs, 1)];
  const fs = game.forfeitSide, forf = (fs === 0 || fs === 1) && !bs.over, w = bs.over ? bs.winner : forf ? 1 - fs : (game.winner ?? -1), n = bs.turn - 1;
  const first = w === 1 ? 1 : 0, second = 1 - first; // winner on top
  const head = forf ? `🏳️ ${N[fs]} forfeited to ${N[1 - fs]}` : w < 0 ? `🤝 ${N[0]} drew with ${N[1]}` : `🏆 ${N[w]} beat ${N[1 - w]} ${left[w]}–${left[1 - w]}`;
  const side = s => { const t = bs.sides[s].team; return `${N[s]}\n${t.map(p => typeEmoji[types(p.name)[0]] || "⚪").join("")}\n${t.map(hpSquare).join("")}` };
  return `Pokémon Showdown · ${n} ${n === 1 ? "turn" : "turns"}\n${head}\n\n${side(first)}\n\n${side(second)}`;
}
async function shareResult() {
  if (!bs || !game) return;
  const text = shareText(), S = window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform() && Capacitor.Plugins && Capacitor.Plugins.Share;
  try { if (S) { await S.share({ text, dialogTitle: "Share result" }); return } if (navigator.share) { await navigator.share({ text }); return } }
  catch (e) { if (/cancel|abort/i.test((e && (e.message || e.name)) || "")) return } // they closed the share sheet
  try { await navigator.clipboard.writeText(text); toast("Result copied. Paste it anywhere") } catch { toast("Couldn't share the result", true) }
}
$("resShare").onclick = shareResult;
