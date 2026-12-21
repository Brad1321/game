// Pokémon Showdown battle engine — Generation I rules at level 50, using window.DEX (www/data/pokedex.js).
// Pure logic, no DOM: runTurn() returns a list of events the UI animates.
// Where Gen I was famously broken, modern rules are used instead (noted inline).
(function (root) {
  "use strict";
  const LV = 50;
  const MAX_TURNS = 900; // safety net: a battle can never run forever
  const STATUS_NAME = { brn: "burned", par: "paralyzed", psn: "poisoned", tox: "badly poisoned", slp: "asleep", frz: "frozen" };
  const STAT_NAME = { atk: "Attack", def: "Defense", spc: "Special", spe: "Speed", acc: "accuracy", eva: "evasiveness" };

  function Engine(DEX, rng = Math.random) {
    const species = {}; DEX.pokemon.forEach(p => { species[p.name] = p; });
    const R = () => rng();
    const ri = (a, b) => a + Math.floor(R() * (b - a + 1));

    function eff(moveType, defTypes) { return defTypes.reduce((m, d) => m * (DEX.chart[moveType]?.[d] ?? 1), 1); }
    function calcStats(base) {
      return { hp: base.hp + 75, atk: base.atk + 20, def: base.def + 20, spc: base.spc + 20, spe: base.spe + 20 };
    }
    function makeMon(name) {
      const sp = species[name]; if (!sp) throw new Error("Unknown Pokémon " + name);
      const stats = calcStats(sp.base);
      return { name, id: sp.id, types: [...sp.types], base: sp.base, stats, maxhp: stats.hp, hp: stats.hp,
        moves: sp.moves.map(id => ({ id, pp: DEX.moves[id].pp, maxpp: DEX.moves[id].pp })),
        status: null, sleep: 0, toxic: 0, boosts: blankBoosts(), v: {} };
    }
    const blankBoosts = () => ({ atk: 0, def: 0, spc: 0, spe: 0, acc: 0, eva: 0 });
    const stageMult = n => n >= 0 ? (2 + n) / 2 : 2 / (2 - n);
    const accMult = n => n >= 0 ? (3 + n) / 3 : 3 / (3 - n);

    function stat(mon, k) {
      let s = mon.stats[k] * stageMult(mon.boosts[k]);
      if (k === "spe" && mon.status === "par") s *= .25;
      if (k === "atk" && mon.status === "brn") s *= .5;
      return Math.max(1, Math.floor(s));
    }

    function newBattle(teamA, teamB) {
      return { sides: [{ team: teamA.map(makeMon), idx: 0, screens: {} }, { team: teamB.map(makeMon), idx: 0, screens: {} }],
        turn: 1, over: false, winner: null };
    }
    const active = (st, s) => st.sides[s].team[st.sides[s].idx];
    const alive = (st, s) => st.sides[s].team.filter(m => m.hp > 0).length;

    // Which move the side must use this turn (charging, recharging, locked), or null if it may choose.
    function forced(st, s) {
      const m = active(st, s);
      if (m.v.recharge) return "recharge";
      if (m.v.charging) return m.v.charging;
      if (m.v.locked) return m.v.locked.move;
      if (m.moves.every(x => x.pp <= 0)) return "struggle";
      return null;
    }
    function choices(st, s) {
      const m = active(st, s), f = forced(st, s);
      return m.moves.map((x, i) => ({ i, id: x.id, move: DEX.moves[x.id], pp: x.pp, maxpp: x.maxpp,
        disabled: !!f || x.pp <= 0, mult: DEX.moves[x.id].cat === "Status" || DEX.moves[x.id].fixed ? null : eff(DEX.moves[x.id].type, active(st, 1 - s).types) }));
    }

    function snapshot(st) {
      return st.sides.map(sd => ({ idx: sd.idx, team: sd.team.map(m => ({ name: m.name, hp: m.hp, maxhp: m.maxhp, status: m.status,
        types: [...m.types], conf: !!m.v.confusion, boosts: { ...m.boosts }, hidden: !!m.v.hidden })) }));
    }

    // ---------- Turn ----------
    // choice per side: move index (0-3); ignored when the move is forced.
    function runTurn(st, choice) {
      const ev = [];
      const push = (e) => { e.snap = snapshot(st); ev.push(e); };
      const say = (msg, extra = {}) => push({ t: "text", msg, ...extra });
      if (st.over) return ev;

      const plan = [0, 1].map(s => {
        const f = forced(st, s), mon = active(st, s);
        if (f) return { s, id: f, slot: -1 };
        let slot = Math.max(0, Math.min(mon.moves.length - 1, choice[s] | 0));
        if (mon.moves[slot].pp <= 0) slot = mon.moves.findIndex(x => x.pp > 0); // a move with no PP left can't be used
        return { s, id: mon.moves[slot].id, slot };
      });
      const prio = p => p.id === "recharge" ? 0 : (DEX.moves[p.id].priority || 0);
      const order = [...plan].sort((a, b) => prio(b) - prio(a) || stat(active(st, b.s), "spe") - stat(active(st, a.s), "spe") || (R() < .5 ? -1 : 1));
      const startMons = [active(st, 0), active(st, 1)];

      for (let k = 0; k < 2; k++) {
        const p = order[k], me = active(st, p.s), foe = active(st, 1 - p.s);
        if (me !== startMons[p.s] || me.hp <= 0 || foe.hp <= 0) continue;
        useMove(st, p.s, p, k === 0, push, say);
        if (st.sides.some((sd, s) => active(st, s).hp <= 0)) break;
      }
      // End of turn residuals.
      for (const s of order.map(p => p.s)) {
        const m = active(st, s), o = active(st, 1 - s);
        if (m.hp <= 0) continue;
        if (m.status === "brn" || m.status === "psn" || m.status === "tox") {
          const n = m.status === "tox" ? ++m.toxic : 1;
          hurt(m, Math.max(1, Math.floor(m.maxhp * n / 16)));
          push({ t: "residual", side: s, kind: m.status, msg: `${m.name} is hurt by its ${m.status === "brn" ? "burn" : "poison"}!` });
        }
        if (m.hp > 0 && m.v.seeded && o.hp > 0) {
          const d = Math.min(m.hp, Math.max(1, Math.floor(m.maxhp / 8))); hurt(m, d); o.hp = Math.min(o.maxhp, o.hp + d);
          push({ t: "residual", side: s, kind: "seed", msg: `Leech Seed saps ${m.name}!` });
        }
        if (m.hp > 0 && m.v.trap) {
          hurt(m, Math.max(1, Math.floor(m.maxhp / 16)));
          push({ t: "residual", side: s, kind: "trap", msg: `${m.name} is hurt by ${DEX.moves[m.v.trap.move].name}!` });
          if (--m.v.trap.turns <= 0) delete m.v.trap;
        }
      }
      for (const sd of st.sides) for (const k of Object.keys(sd.screens)) if (--sd.screens[k] <= 0) { delete sd.screens[k]; say(`${k === "reflect" ? "Reflect" : "Light Screen"} wore off.`); }
      // Faints and replacements (winner stays in with remaining HP).
      for (const s of [0, 1]) {
        if (active(st, s).hp <= 0) {
          push({ t: "faint", side: s, msg: `${active(st, s).name} fainted!` });
        }
      }
      for (const s of [0, 1]) {
        const sd = st.sides[s];
        if (active(st, s).hp <= 0) {
          const next = sd.team.findIndex((m, i) => i > sd.idx && m.hp > 0);
          if (next >= 0) { sd.idx = next; sd.screens = {}; push({ t: "enter", side: s, msg: `Player ${s + 1} sends out ${active(st, s).name}!` }); }
        }
      }
      const a0 = alive(st, 0), a1 = alive(st, 1);
      if (!a0 || !a1) { st.over = true; st.winner = a0 === a1 ? -1 : a0 > a1 ? 0 : 1; push({ t: "end", winner: st.winner }); }
      else if (st.turn >= MAX_TURNS) { // out of turns: more Pokémon standing wins, then more total HP
        const hp = s => st.sides[s].team.reduce((t, m) => t + m.hp / m.maxhp, 0);
        st.over = true; st.winner = a0 !== a1 ? (a0 > a1 ? 0 : 1) : hp(0) === hp(1) ? -1 : hp(0) > hp(1) ? 0 : 1;
        say("The battle has gone on too long — it's called on remaining Pokémon!"); push({ t: "end", winner: st.winner });
      }
      st.turn++;
      return ev;
    }

    function hurt(m, d) { m.hp = Math.max(0, m.hp - d); }

    function canAct(st, s, me, say, push) {
      if (me.v.flinch) { delete me.v.flinch; say(`${me.name} flinched!`, { side: s }); return false; }
      if (me.status === "slp") {
        if (--me.sleep <= 0) { me.status = null; push({ t: "cure", side: s, msg: `${me.name} woke up!` }); } // modern: acts on waking
        else { say(`${me.name} is fast asleep.`, { side: s, icon: "💤" }); return false; }
      }
      if (me.status === "frz") {
        if (R() < .2) { me.status = null; push({ t: "cure", side: s, msg: `${me.name} thawed out!` }); } // modern: 20% thaw
        else { say(`${me.name} is frozen solid!`, { side: s, icon: "🧊" }); return false; }
      }
      if (me.status === "par" && R() < .25) { say(`${me.name} is fully paralyzed!`, { side: s, icon: "⚡" }); delete me.v.charging; delete me.v.locked; return false; }
      if (me.v.confusion) {
        if (--me.v.confusion <= 0) { delete me.v.confusion; push({ t: "cure", side: s, msg: `${me.name} snapped out of confusion!` }); }
        else {
          say(`${me.name} is confused…`, { side: s, icon: "💫" });
          if (R() < 1 / 3) { // modern odds (Gen I was 50%)
            const d = baseDamage(me, me, 40, "atk", "def", false);
            hurt(me, d); push({ t: "selfhit", side: s, dmg: d, msg: "It hurt itself in its confusion!" });
            delete me.v.locked; return false;
          }
        }
      }
      return true;
    }

    function baseDamage(att, def, power, aK, dK, crit, screen = 1, defMult = 1) {
      let A = crit ? att.stats[aK] : stat(att, aK), D = crit ? def.stats[dK] : stat(def, dK);
      if (crit && aK === "atk" && att.status === "brn") A = Math.floor(A / 2);
      if (!crit) D *= screen;
      D = Math.max(1, Math.floor(D * defMult)); // Explosion halves the target's Defense
      return Math.floor(Math.floor(Math.floor(2 * LV / 5 + 2) * power * A / D) / 50) + 2;
    }

    function useMove(st, s, p, movedFirst, push, say) {
      const me = active(st, s), foe = active(st, 1 - s), sd = st.sides[s], fsd = st.sides[1 - s];
      if (p.id === "recharge") { delete me.v.recharge; say(`${me.name} must recharge!`, { side: s }); return; }
      if (!canAct(st, s, me, say, push)) { delete me.v.charging; delete me.v.hidden; return; }
      const mv = DEX.moves[p.id];
      // PP is spent when a move is chosen freely (not on the second turn of a charge or lock).
      if (p.slot >= 0) me.moves[p.slot].pp = Math.max(0, me.moves[p.slot].pp - 1);

      if (mv.charge && !me.v.charging) {
        me.v.charging = p.id; if (mv.charge === "hide") me.v.hidden = 1;
        push({ t: "charge", side: s, move: p.id, msg: `${me.name} ${p.id === "fly" ? "flew up high" : p.id === "dig" ? "dug a hole" : p.id === "solarbeam" ? "is taking in sunlight" : "is charging up"}!` });
        return;
      }
      delete me.v.charging; delete me.v.hidden;
      push({ t: "use", side: s, move: p.id, msg: `${me.name} used ${mv.name}!` });

      if (mv.splash) { say("But nothing happened!"); return; }
      if (mv.transform) return doTransform(me, foe, s, push);

      // Accuracy.
      const selfTarget = mv.cat === "Status" && !mv.status && !mv.boosts && mv.vol !== "confusion" && mv.vol !== "leechseed";
      if (!selfTarget) {
        // Swift (never misses) still hits a Pokémon that is in the middle of Fly / Dig.
        if (foe.v.hidden && mv.acc !== 0) { push({ t: "miss", side: s, msg: `${foe.name} can't be hit right now!` }); return crashIf(me, mv, s, push); }
        if (mv.needsSleep && foe.status !== "slp") { push({ t: "miss", side: s, msg: `${foe.name} isn't asleep — it failed!` }); return; }
        if (mv.acc) {
          const chance = mv.acc / 100 * accMult(me.boosts.acc) / accMult(foe.boosts.eva);
          if (R() >= Math.min(chance, 255 / 256)) { push({ t: "miss", side: s, msg: `${me.name}'s attack missed!` }); delete me.v.locked; return crashIf(me, mv, s, push); }
        }
      }

      if (mv.cat === "Status") return statusMove(st, s, me, foe, mv, push, say);

      // Damage.
      // Fixed-damage moves (Seismic Toss, Night Shade, Dragon Rage, Super Fang…) ignore the type chart, as in Gen I.
      const mult = mv.fixed ? 1 : eff(mv.type, foe.types);
      if (mult === 0) { push({ t: "immune", side: s, msg: `It doesn't affect ${foe.name}…` }); delete me.v.locked; return crashIf(me, mv, s, push); }
      if (mv.ohko) {
        if (stat(me, "spe") < stat(foe, "spe")) { push({ t: "miss", side: s, msg: "But it failed!" }); return; }
        const d = foe.hp; hurt(foe, d); push({ t: "hit", side: 1 - s, dmg: d, mult: 1, msg: "It's a one-hit KO!", ohko: 1 }); return;
      }
      const hitsN = Array.isArray(mv.hits) ? [2, 2, 2, 3, 3, 3, 4, 5][ri(0, 7)] : (mv.hits || 1);
      let total = 0, n = 0, crit = false;
      for (let h = 0; h < hitsN && foe.hp > 0; h++) {
        let d;
        if (mv.fixed === "level") d = LV; else if (mv.fixed === "half") d = Math.max(1, Math.floor(foe.hp / 2));
        else if (mv.fixed) d = mv.fixed;
        else {
          // Gen I critical hits: chance from base Speed; high-crit moves ×8, Focus Energy ×4.
          let c = Math.floor(me.base.spe / 2); if (mv.highCrit) c *= 8; if (me.v.focus) c *= 4;
          crit = R() < Math.min(255, c) / 256;
          const phys = mv.cat === "Physical", screen = (phys ? fsd.screens.reflect : fsd.screens.lightscreen) ? 2 : 1;
          let power = mv.power;
          const half = mv.selfKO ? .5 : 1;
          d = baseDamage(me, foe, power, phys ? "atk" : "spc", phys ? "def" : "spc", false, screen, half);
          if (crit) d = Math.floor((baseDamage(me, foe, power, phys ? "atk" : "spc", phys ? "def" : "spc", true, 1, half) - 2) * (2 * LV + 5) / (LV + 5)) + 2;
          if (me.types.includes(mv.type)) d = Math.floor(d * 1.5);
          d = Math.floor(d * mult);
          d = Math.max(1, Math.floor(d * ri(217, 255) / 255));
        }
        d = Math.min(d, foe.hp); hurt(foe, d); total += d; n++;
        push({ t: "hit", side: 1 - s, dmg: d, mult: mv.fixed ? 1 : mult, crit, move: p.id, hitNo: h + 1 });
      }
      if (n > 1) say(`Hit ${n} times!`);
      if (!mv.fixed && mult > 1) say("It's super effective!", { flash: "SUPER EFFECTIVE!" }); else if (!mv.fixed && mult < 1) say("It's not very effective…", { flash: "RESISTED" });
      if (crit && n === 1) say("A critical hit!", { flash: "CRITICAL HIT!" });

      if (mv.drain && total) { const h = Math.max(1, Math.floor(total * mv.drain)); me.hp = Math.min(me.maxhp, me.hp + h); push({ t: "heal", side: s, msg: `${foe.name} had its energy drained!` }); }
      if (mv.recoil && total) { hurt(me, Math.max(1, Math.floor(total * mv.recoil))); push({ t: "recoil", side: s, msg: `${me.name} is hit with recoil!` }); }
      if (mv.selfKO) { me.hp = 0; push({ t: "recoil", side: s, msg: `${me.name} fainted from the blast!` }); }
      // Gen I quirk: Hyper Beam needs no recharge if it knocks the target out.
      if (mv.recharge && foe.hp > 0) me.v.recharge = 1;
      if (mv.trap && foe.hp > 0 && !foe.v.trap) foe.v.trap = { move: p.id, turns: ri(2, 5) }; // modern: residual, target can still act
      if (mv.locked) {
        if (!me.v.locked) me.v.locked = { move: p.id, turns: ri(1, 2) };
        else if (--me.v.locked.turns <= 0) { delete me.v.locked; me.v.confusion = ri(2, 5); push({ t: "status", side: s, status: "conf", msg: `${me.name} became confused from fatigue!` }); }
      }
      if (mv.selfBoosts && me.hp > 0) applyBoosts(me, mv.selfBoosts, s, push);

      // Secondary effects.
      const sec = mv.secondary;
      if (sec && foe.hp > 0 && R() * 100 < sec.chance) {
        if (sec.status && !foe.status && !(sec.status === "brn" && foe.types.includes("Fire")) && !(sec.status === "frz" && foe.types.includes("Ice")) && !(sec.status === "par" && mv.type === "Electric" && foe.types.includes("Electric")))
          setStatus(foe, sec.status, 1 - s, push);
        if (sec.vol === "flinch" && movedFirst) foe.v.flinch = 1;
        if (sec.vol === "confusion" && !foe.v.confusion) { foe.v.confusion = ri(2, 5); push({ t: "status", side: 1 - s, status: "conf", msg: `${foe.name} became confused!` }); }
        if (sec.boosts) applyBoosts(foe, sec.boosts, 1 - s, push);
      }
      // A Fire hit thaws a frozen target (Gen I).
      if (foe.status === "frz" && mv.type === "Fire" && foe.hp > 0) { foe.status = null; push({ t: "cure", side: 1 - s, msg: `${foe.name} thawed out!` }); }
    }

    function crashIf(me, mv, s, push) {
      if (mv.selfKO) { me.hp = 0; push({ t: "recoil", side: s, msg: `${me.name} fainted from the blast!` }); return; } // Explosion: the user faints even if it misses
      if (mv.crash) { hurt(me, Math.max(1, Math.floor(me.maxhp / 8))); push({ t: "recoil", side: s, msg: `${me.name} kept going and crashed!` }); }
    }

    function setStatus(m, status, side, push) {
      m.status = status; if (status === "slp") m.sleep = ri(1, 3) + 1; if (status === "tox") m.toxic = 0;
      delete m.v.charging; delete m.v.hidden; delete m.v.locked;
      push({ t: "status", side, status, msg: `${m.name} is ${STATUS_NAME[status]}!` });
    }

    function applyBoosts(m, b, side, push) {
      for (const [k, n] of Object.entries(b)) {
        const before = m.boosts[k]; m.boosts[k] = Math.max(-6, Math.min(6, before + n));
        const diff = m.boosts[k] - before;
        push({ t: "boost", side, stat: k, n: diff, msg: diff === 0 ? `${m.name}'s ${STAT_NAME[k]} won't go any ${n > 0 ? "higher" : "lower"}!`
          : `${m.name}'s ${STAT_NAME[k]} ${diff > 0 ? (diff > 1 ? "rose sharply" : "rose") : (diff < -1 ? "harshly fell" : "fell")}!` });
      }
    }

    function statusMove(st, s, me, foe, mv, push, say) {
      const fail = () => push({ t: "fail", side: s, msg: "But it failed!" });
      if (mv.status) {
        if (foe.status) return fail();
        if ((mv.status === "psn" || mv.status === "tox") && foe.types.includes("Poison")) return fail();
        if (mv.type === "Electric" && (foe.types.includes("Ground") || foe.types.includes("Electric"))) return push({ t: "immune", side: s, msg: `It doesn't affect ${foe.name}…` });
        return setStatus(foe, mv.status, 1 - s, push);
      }
      if (mv.vol === "confusion") { if (foe.v.confusion) return fail(); foe.v.confusion = ri(2, 5); return push({ t: "status", side: 1 - s, status: "conf", msg: `${foe.name} became confused!` }); }
      if (mv.vol === "leechseed") { if (foe.v.seeded || foe.types.includes("Grass")) return fail(); foe.v.seeded = 1; return push({ t: "status", side: 1 - s, status: "seed", msg: `${foe.name} was seeded!` }); }
      if (mv.vol === "focusenergy") { if (me.v.focus) return fail(); me.v.focus = 1; return say(`${me.name} is getting pumped!`); }
      if (mv.boosts) return applyBoosts(foe, mv.boosts, 1 - s, push);
      if (mv.selfBoosts) return applyBoosts(me, mv.selfBoosts, s, push);
      if (mv.heal) { if (me.hp >= me.maxhp) return fail(); me.hp = Math.min(me.maxhp, me.hp + Math.floor(me.maxhp * mv.heal)); return push({ t: "heal", side: s, msg: `${me.name} regained health!` }); }
      if (mv.rest) { if (me.hp >= me.maxhp) return fail(); me.hp = me.maxhp; me.status = "slp"; me.sleep = 3; return push({ t: "heal", side: s, rest: 1, msg: `${me.name} slept and became healthy!` }); }
      if (mv.screen) { const sd = st.sides[s]; if (sd.screens[mv.screen]) return fail(); sd.screens[mv.screen] = 5; return say(`${mv.name} raised Player ${s + 1}'s team's ${mv.screen === "reflect" ? "Defense" : "Special"}!`); }
      if (mv.haze) { for (const m of [me, foe]) { m.boosts = blankBoosts(); delete m.v.confusion; delete m.v.seeded; delete m.v.focus; } return say("All stat changes were eliminated!"); }
      return fail();
    }

    function doTransform(me, foe, s, push) {
      me.types = [...foe.types]; me.base = { ...foe.base }; me.stats = { ...foe.stats, hp: me.stats.hp };
      me.moves = foe.moves.map(x => ({ id: x.id, pp: 5, maxpp: 5 })); me.boosts = { ...foe.boosts };
      me.v.transformed = foe.name;
      push({ t: "transform", side: s, into: foe.name, msg: `${me.name} transformed into ${foe.name}!` });
    }

    // ---------- AI ----------
    // Picks a sensible move: best expected damage, with timely status, healing and setup.
    function aiChoose(st, s) {
      const me = active(st, s), foe = active(st, 1 - s);
      if (forced(st, s)) return 0;
      const opts = me.moves.map((x, i) => ({ i, x, mv: DEX.moves[x.id] })).filter(o => o.x.pp > 0);
      const hpPct = me.hp / me.maxhp, foeHp = foe.hp;
      const score = o => {
        const mv = o.mv;
        if (mv.transform) return 100;
        if (mv.splash) return 1;
        if (mv.cat !== "Status") {
          const mult = mv.fixed ? 1 : eff(mv.type, foe.types); if (mult === 0) return 0;
          if (mv.needsSleep && foe.status !== "slp") return 0;
          let d;
          if (mv.fixed === "level") d = LV; else if (mv.fixed === "half") d = foe.hp / 2; else if (mv.fixed) d = mv.fixed;
          else {
            const phys = mv.cat === "Physical";
            d = baseDamage(me, foe, mv.power, phys ? "atk" : "spc", phys ? "def" : "spc", false) * mult * (me.types.includes(mv.type) ? 1.5 : 1) * .92;
            if (Array.isArray(mv.hits)) d *= 3; else if (mv.hits) d *= mv.hits;
          }
          d *= (mv.acc || 100) / 100;
          if (mv.charge) d *= .55; if (mv.recharge && d < foeHp) d *= .6;
          if (mv.selfKO) d = (d >= foeHp && hpPct < .5) ? d * 1.2 : d * (hpPct < .25 ? .9 : .2);
          if (mv.recoil) d *= .9;
          if (mv.priority && d >= foeHp) d *= 2;
          return Math.min(d, foeHp * 1.05) / foe.maxhp * 100 + (d >= foeHp ? 40 : 0);
        }
        if (mv.status) {
          if (foe.status) return 0;
          if ((mv.status === "psn" || mv.status === "tox") && foe.types.includes("Poison")) return 0;
          if (mv.type === "Electric" && (foe.types.includes("Ground") || foe.types.includes("Electric"))) return 0;
          return (mv.status === "slp" ? 70 : mv.status === "par" ? 55 : 35) * (mv.acc || 100) / 100 * (foe.hp / foe.maxhp > .4 ? 1 : .4);
        }
        if (mv.vol === "confusion") return foe.v.confusion ? 0 : 25;
        if (mv.vol === "leechseed") return foe.v.seeded || foe.types.includes("Grass") ? 0 : 35;
        if (mv.heal || mv.rest) return hpPct < .4 ? 80 : hpPct < .6 ? 30 : 0;
        if (mv.selfBoosts) { const [k, n] = Object.entries(mv.selfBoosts)[0]; return me.boosts[k] >= 2 || hpPct < .6 ? 2 : 30 + n * 5; }
        if (mv.boosts) { const [k] = Object.keys(mv.boosts); return foe.boosts[k] <= -2 ? 2 : 12; }
        if (mv.screen) return st.sides[s].screens[mv.screen] ? 0 : (hpPct > .6 ? 25 : 5);
        if (mv.vol === "focusenergy") return me.v.focus ? 0 : 10;
        if (mv.haze) return (foe.boosts.atk + foe.boosts.spc + foe.boosts.spe > 1) ? 50 : 1;
        return 5;
      };
      const scored = opts.map(o => ({ i: o.i, sc: score(o) * (0.85 + R() * 0.3) })).sort((a, b) => b.sc - a.sc);
      return scored.length ? scored[0].i : 0;
    }

    return { DEX, eff, makeMon, newBattle, runTurn, aiChoose, choices, forced, active, alive, stat, calcStats, species, STATUS_NAME };
  }

  if (typeof module !== "undefined" && module.exports) module.exports = Engine; else root.Engine = Engine;
})(typeof window !== "undefined" ? window : globalThis);
