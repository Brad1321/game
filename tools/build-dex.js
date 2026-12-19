// Builds www/data/pokedex.js — the battle model for all 151 Generation I Pokémon.
//   npm install --no-save @pkmn/dex && node tools/build-dex.js
// Source data: @pkmn/dex (Generation I base stats, types, moves and learnsets).
// Each Pokémon gets a 4-move set picked from moves it can really learn in Gen I
// (level-up + TM/HM): best same-type attacks, a coverage attack and a useful status move.
// Hand-picked sets in OVERRIDES win over the automatic pick.

const fs = require("fs");
const path = require("path");
const { Dex } = require("@pkmn/dex");
const g = Dex.forGen(1);

const TYPES = ["Normal","Fire","Water","Electric","Grass","Ice","Fighting","Poison","Ground","Flying","Psychic","Bug","Rock","Ghost","Dragon"];
const LEGENDARY = new Set(["Articuno","Zapdos","Moltres","Mewtwo","Mew"]);

// Moves the engine does not model; never put into a move set.
const UNSUPPORTED = new Set(["counter","bide","metronome","mimic","mirrormove","substitute","disable","conversion",
  "teleport","whirlwind","roar","psywave","mist","rage","payday","struggle","transform"]);
// Supported but too swingy or niche for an automatic pick (still allowed in OVERRIDES).
const NO_AUTO = new Set(["explosion","selfdestruct","fissure","guillotine","horndrill","dreameater","skullbash",
  "razorwind","skyattack","dig","fly","wrap","bind","clamp","firespin","thrash","petaldance","hyperbeam",
  "doubleedge","submission","takedown","jumpkick","highjumpkick","superfang","sonicboom","dragonrage","barrage",
  "cometpunch","doubleslap","furyattack","furyswipes","spikecannon","pinmissile","lowkick","splash","constrict",
  "bubble","ember","watergun","thundershock","vinewhip","peck","gust","acid","lick","confusion","poisonsting","absorb",
  "megadrain","leechlife","rollingkick","stomp","headbutt","tackle","scratch","pound","vicegrip","doublekick","bonemerang"]);

// Status moves worth a slot, best first.
const STATUS_PRIORITY = ["spore","sleeppowder","lovelykiss","hypnosis","sing","glare","thunderwave","stunspore",
  "softboiled","recover","swordsdance","amnesia","toxic","leechseed","agility","confuseray","reflect","rest",
  "barrier","acidarmor","lightscreen","doubleteam","minimize","supersonic","poisonpowder"];

const OVERRIDES = {
  Bulbasaur:["razorleaf","sleeppowder","leechseed","bodyslam"], Venusaur:["razorleaf","sleeppowder","bodyslam","swordsdance"],
  Charizard:["flamethrower","earthquake","slash","swordsdance"], Blastoise:["surf","blizzard","bodyslam","earthquake"],
  Butterfree:["psychic","sleeppowder","stunspore","megadrain"], Beedrill:["twineedle","swordsdance","hyperbeam","agility"],
  Pikachu:["thunderbolt","thunderwave","bodyslam","quickattack"], Raichu:["thunderbolt","thunderwave","bodyslam","seismictoss"],
  Nidoking:["earthquake","blizzard","thunderbolt","bodyslam"], Nidoqueen:["earthquake","blizzard","thunderbolt","bodyslam"],
  Alakazam:["psychic","thunderwave","recover","seismictoss"], Machamp:["submission","earthquake","rockslide","bodyslam"],
  Golem:["earthquake","rockslide","bodyslam","explosion"], Gengar:["nightshade","thunderbolt","hypnosis","psychic"],
  Electrode:["thunderbolt","thunderwave","explosion","screech"], Exeggutor:["psychic","sleeppowder","megadrain","explosion"],
  Chansey:["icebeam","thunderbolt","softboiled","thunderwave"], Starmie:["surf","psychic","thunderbolt","recover"],
  Jynx:["lovelykiss","blizzard","psychic","bodyslam"], Tauros:["bodyslam","hyperbeam","earthquake","blizzard"],
  Gyarados:["hydropump","bodyslam","hyperbeam","thunderbolt"], Lapras:["surf","blizzard","thunderbolt","confuseray"],
  Snorlax:["bodyslam","earthquake","rest","amnesia"], Dragonite:["dragonrage","bodyslam","thunderbolt","blizzard"],
  Mewtwo:["psychic","amnesia","recover","thunderbolt"], Mew:["psychic","softboiled","thunderwave","earthquake"],
  Articuno:["blizzard","icebeam","agility","reflect"], Zapdos:["thunderbolt","drillpeck","thunderwave","agility"],
  Moltres:["fireblast","skyattack","agility","fly"], Persian:["slash","bubblebeam","thunderbolt","hyperbeam"],
  Cloyster:["blizzard","surf","clamp","explosion"], Rhydon:["earthquake","rockslide","bodyslam","thunderbolt"],
  Kangaskhan:["bodyslam","hyperbeam","earthquake","surf"], Hypno:["psychic","hypnosis","thunderwave","seismictoss"],
  Dugtrio:["earthquake","slash","rockslide","sandattack"], Magikarp:["splash","tackle"], Ditto:["transform"],
  Caterpie:["tackle","stringshot"], Metapod:["tackle","harden"], Weedle:["poisonsting","stringshot"], Kakuna:["poisonsting","harden"],
  Arcanine:["fireblast","bodyslam","hyperbeam","dig"], Vaporeon:["surf","icebeam","acidarmor","rest"],
  Jolteon:["thunderbolt","thunderwave","pinmissile","doublekick"], Flareon:["fireblast","bodyslam","quickattack","hyperbeam"],
  Aerodactyl:["skyattack","hyperbeam","fireblast","agility"], Scyther:["slash","swordsdance","wingattack","agility"],
  Kingler:["crabhammer","swordsdance","bodyslam","hyperbeam"], Victreebel:["razorleaf","sleeppowder","swordsdance","bodyslam"],
  Slowbro:["surf","amnesia","psychic","thunderwave"], Poliwrath:["surf","submission","hypnosis","psychic"],
  Ninetales:["fireblast","bodyslam","confuseray","quickattack"], Hitmonlee:["highjumpkick","bodyslam","seismictoss","meditate"],
  Hitmonchan:["submission","firepunch","icepunch","thunderpunch"], Farfetchd:["swordsdance","slash","bodyslam","agility"],
  Vileplume:["petaldance","sleeppowder","stunspore","megadrain"], Pidgeot:["doubleedge","wingattack","quickattack","agility"],
  Porygon:["triattack","psychic","thunderwave","recover"], Mrmime:["psychic","thunderbolt","thunderwave","seismictoss"],
};

// Sets above may name moves the engine can't run (e.g. substitute); swap them out.
const SWAP = { substitute:"rockslide" };

const sid = s => s.replace(/[^a-z0-9]/gi,"").toLowerCase();

function packMove(m) {
  const o = { name:m.name, type:m.type, cat:m.category==="Status"?"Status":m.category, power:m.basePower||0,
    acc:m.accuracy===true?0:m.accuracy, pp:m.pp };
  if (m.priority) o.priority = m.priority;
  if (m.critRatio>1) o.highCrit = 1;
  if (m.multihit) o.hits = m.multihit;
  if (m.drain) o.drain = m.drain[0]/m.drain[1];
  if (m.recoil) o.recoil = m.recoil[0]/m.recoil[1];
  if (m.heal) o.heal = m.heal[0]/m.heal[1];
  if (m.selfdestruct) o.selfKO = 1;
  if (m.ohko) o.ohko = 1;
  if (m.hasCrashDamage) o.crash = 1;
  if (m.damage==="level") o.fixed = "level"; else if (typeof m.damage==="number") o.fixed = m.damage;
  if (m.id==="superfang") o.fixed = "half";
  if (m.flags.charge) o.charge = (m.id==="fly"||m.id==="dig") ? "hide" : 1;
  if (m.self?.volatileStatus==="mustrecharge") o.recharge = 1;
  if (m.self?.volatileStatus==="lockedmove") o.locked = 1;
  if (m.volatileStatus==="partiallytrapped") o.trap = 1;
  if (m.secondary) {
    const s = m.secondary, e = { chance:s.chance };
    if (s.status) e.status = s.status;
    if (s.volatileStatus) e.vol = s.volatileStatus;
    if (s.boosts) e.boosts = statMap(s.boosts);
    if (s.self?.boosts) e.selfBoosts = statMap(s.self.boosts);
    o.secondary = e;
  }
  if (m.self?.boosts) o.selfBoosts = statMap(m.self.boosts);
  if (m.category==="Status") {
    if (m.status) o.status = m.status;
    if (m.volatileStatus && !["reflect","lightscreen"].includes(m.volatileStatus)) o.vol = m.volatileStatus;
    if (m.boosts) { if (m.target==="self") o.selfBoosts = statMap(m.boosts); else o.boosts = statMap(m.boosts); }
    if (m.sideCondition) o.screen = m.sideCondition;
    if (m.id==="rest") o.rest = 1;
    if (m.id==="haze") o.haze = 1;
    if (m.id==="splash") o.splash = 1;
  }
  if (m.id==="dreameater") o.needsSleep = 1;
  if (m.id==="transform") o.transform = 1;
  o.desc = m.shortDesc || m.desc || "";
  return o;
}
// Gen I has one Special stat; @pkmn lists it as spa + spd, so spd is dropped.
function statMap(b) { const map={atk:"atk",def:"def",spa:"spc",spe:"spe",accuracy:"acc",evasion:"eva"}, o={};
  for (const [k,v] of Object.entries(b)) if (map[k]) o[map[k]]=v; return o; }

const usedMoves = {};
function scoreAttack(m, sp) {
  const p = packMove(m);
  if (p.cat==="Status") return 0;
  const stat = p.cat==="Physical" ? sp.baseStats.atk : sp.baseStats.spa;
  let eff;
  if (p.fixed==="level") eff = 75; else if (p.fixed==="half") eff = 60; else if (p.fixed) eff = p.fixed*1.2;
  else {
    eff = p.power * (p.acc||100)/100 * (sp.types.includes(p.type)?1.5:1) * stat/100;
    if (Array.isArray(p.hits)) eff *= 3; else if (p.hits) eff *= p.hits;
    if (p.charge) eff *= .5; if (p.recharge) eff *= .7; if (p.recoil) eff *= .9; if (p.drain) eff *= 1.1;
    if (p.highCrit) eff *= 1.35; if (p.secondary?.status||p.secondary?.vol==="flinch") eff *= 1.05;
  }
  return eff;
}

const out = { version:1, level:50, types:TYPES, chart:{}, moves:{}, pokemon:[] };
for (const atk of TYPES) { out.chart[atk] = {};
  for (const def of TYPES) { const t = g.types.get(def).damageTaken[atk]; const mult = [1,2,.5,0][t]; if (mult!==1) out.chart[atk][def]=mult; } }

(async () => {
  const species = [];
  for (let n=1; n<=151; n++) species.push(g.species.all().find(s=>s.num===n && !s.forme) || g.species.get(String(n)));
  for (const sp of species) {
    // Include moves learnable by earlier evolutions (Starmie keeps Staryu's Recover, etc.).
    const ls = {}; for (let cur = sp; cur && cur.exists; cur = cur.prevo ? g.species.get(cur.prevo) : null)
      for (const [k,v] of Object.entries((await g.learnsets.get(cur.id)).learnset || {})) ls[k] = [...(ls[k]||[]), ...v];
    const pool = Object.keys(ls).filter(id => ls[id].some(src=>/^1[LM]/.test(src))).map(id=>g.moves.get(id))
      .filter(m => m.exists && !UNSUPPORTED.has(m.id));
    let set;
    const key = sp.name.replace(/[^a-z]/gi,"");
    const ovName = Object.keys(OVERRIDES).find(k => sid(k)===sid(key));
    if (ovName) { set = OVERRIDES[ovName].map(id=>SWAP[id]||id).filter(id => g.moves.get(id).exists);
      const bad = set.filter(id => !pool.some(m=>m.id===id) && id!=="transform"); if (bad.length) console.warn("Not learnable in Gen I:", sp.name, bad); }
    else set = autoSet(sp, pool);
    set = [...new Set(set)];
    for (const id of set) usedMoves[id] = 1;
    const b = sp.baseStats;
    out.pokemon.push({ id:sp.num, name:sp.name.replace("Nidoran-F","Nidoran♀").replace("Nidoran-M","Nidoran♂").replace("’","'"),
      types:sp.types, base:{hp:b.hp,atk:b.atk,def:b.def,spc:b.spa,spe:b.spe}, moves:set,
      ...(LEGENDARY.has(sp.name)?{legendary:1}:{}) });
  }
  usedMoves.struggle = 1;
  for (const id of Object.keys(usedMoves).sort()) out.moves[id] = packMove(g.moves.get(id));
  out.moves.struggle.type = "Normal"; out.moves.struggle.recoil = .5; out.moves.struggle.pp = 1;
  if (out.moves.splash) out.moves.splash.desc = "Nothing happens.";
  if (out.moves.transform) out.moves.transform.desc = "Copies the target's types, stats and moves (5 PP each).";

  const js = "// Generated by tools/build-dex.js — Generation I battle model (151 Pokémon). Edit OVERRIDES there, not here.\n" +
    "window.DEX=" + JSON.stringify(out) + ";\n";
  const file = path.join(__dirname, "..", "www", "data", "pokedex.js");
  fs.mkdirSync(path.dirname(file), { recursive:true }); fs.writeFileSync(file, js);
  console.log(`Wrote ${out.pokemon.length} Pokémon, ${Object.keys(out.moves).length} moves, ${(js.length/1024).toFixed(1)} KB`);

  // Human-readable reference.
  const mult = (mt, def) => def.reduce((m,d)=>m*(out.chart[mt][d]??1),1);
  let md = "# Pokédex — battle model (generated)\n\nLevel 50, Generation I base stats and types. HP = base + 75, other stats = base + 20 at level 50.\n\n";
  md += "| # | Pokémon | Type | HP | Atk | Def | Spc | Spe | Moves | Weak to | Resists | Immune |\n|---|---|---|---|---|---|---|---|---|---|---|---|\n";
  for (const p of out.pokemon) {
    const w=[],r=[],i=[]; for (const t of TYPES){ const m=mult(t,p.types); if(m===0)i.push(t); else if(m>1)w.push(m>2?t+" ×4":t); else if(m<1)r.push(m<.5?t+" ×¼":t); }
    md += `| ${p.id} | ${p.name}${p.legendary?" ★":""} | ${p.types.join("/")} | ${p.base.hp} | ${p.base.atk} | ${p.base.def} | ${p.base.spc} | ${p.base.spe} | ${p.moves.map(m=>out.moves[m].name).join(", ")} | ${w.join(", ")||"—"} | ${r.join(", ")||"—"} | ${i.join(", ")||"—"} |\n`;
  }
  md += "\n## Moves\n\n| Move | Type | Category | Power | Accuracy | PP | Effect |\n|---|---|---|---|---|---|---|\n";
  for (const [id,m] of Object.entries(out.moves)) md += `| ${m.name} | ${m.type} | ${m.cat} | ${m.power>1?m.power:"—"} | ${m.acc||"—"} | ${m.pp} | ${m.desc.replace(/\|/g,"/")} |\n`;
  fs.writeFileSync(path.join(__dirname, "..", "POKEDEX.md"), md);
})();

function autoSet(sp, pool) {
  const attacks = pool.filter(m=>m.category!=="Status" && !NO_AUTO.has(m.id)).map(m=>({m, s:scoreAttack(m,sp)}))
    .filter(x=>x.s>0).sort((a,b)=>b.s-a.s);
  // Fallback: allow weaker moves if nothing better.
  const weak = pool.filter(m=>m.category!=="Status" && NO_AUTO.has(m.id) && !["explosion","selfdestruct","fissure","guillotine","horndrill","dreameater"].includes(m.id))
    .map(m=>({m,s:scoreAttack(m,sp)*.8})).sort((a,b)=>b.s-a.s);
  const all = attacks.length>=2 ? attacks : [...attacks, ...weak];
  const picked = [];
  const coveredTypes = new Set();
  for (const t of sp.types) { const best = all.find(x=>x.m.type===t); if (best && (!picked.length || best.s > all[0].s*.45)) { picked.push(best.m.id); coveredTypes.add(t); } }
  if (!picked.length && all[0]) { picked.push(all[0].m.id); coveredTypes.add(all[0].m.type); }
  const status = STATUS_PRIORITY.map(id=>pool.find(m=>m.id===id)).filter(Boolean)
    .filter(m => !(m.id==="swordsdance" && sp.baseStats.atk < sp.baseStats.spa) && !(m.id==="amnesia" && sp.baseStats.spa < sp.baseStats.atk));
  const wantStatus = status.length ? 1 : 0;
  // Coverage: add attacks of new types that hit the most types super-effectively.
  const seHits = t => TYPES.filter(d => g.types.get(d).damageTaken[t]===1).length;
  while (picked.length < 4 - wantStatus) {
    const cand = all.filter(x=>!picked.includes(x.m.id) && !coveredTypes.has(x.m.type))
      .map(x=>({...x, v:x.s*(1+seHits(x.m.type)*.12)})).sort((a,b)=>b.v-a.v)[0]
      || all.filter(x=>!picked.includes(x.m.id))[0];
    if (!cand) break;
    picked.push(cand.m.id); coveredTypes.add(cand.m.type);
  }
  for (const m of status) { if (picked.length>=4) break; picked.push(m.id); if (picked.length>=4 || status.indexOf(m)>=0) break; }
  while (picked.length < 4) { const s = status.find(m=>!picked.includes(m.id)); if (!s) break; picked.push(s.id); }
  while (picked.length < 4) { const x = [...all,...weak].find(x=>!picked.includes(x.m.id)); if (!x) break; picked.push(x.m.id); }
  return picked;
}
