/* Pokémon Showdown — online play (Firebase). Uses globals from game.js. */
/* ---------- Toast ---------- */
let toastT;
function toast(msg,bad){const t=$("toast");t.textContent=msg;t.classList.toggle("bad",!!bad);t.classList.remove("hidden");clearTimeout(toastT);toastT=setTimeout(()=>t.classList.add("hidden"),3200)}

/* ---------- Online: Firebase ---------- */
const CFG=window.SHOWDOWN_CONFIG||{};
const onlineReady=()=>!!(window.FB&&CFG.firebase&&CFG.firebase.apiKey&&CFG.firebase.projectId);
let fbApp,fbAuth,fdb,authReady;
function fbInit(){
 if(fbApp)return;
 const F=window.FB;fbApp=F.initializeApp(CFG.firebase);
 let pers;try{pers=[F.indexedDBLocalPersistence,F.browserLocalPersistence,F.inMemoryPersistence]}catch{pers=[F.inMemoryPersistence]}
 fbAuth=F.initializeAuth(fbApp,{persistence:pers});fdb=F.getFirestore(fbApp);
 if(CFG.emulator){F.connectAuthEmulator(fbAuth,"http://"+CFG.emulator,{disableWarnings:true});const[h,p]=CFG.emulator.split(":");F.connectFirestoreEmulator(fdb,h,+p)}
 authReady=new Promise(res=>{const off=F.onAuthStateChanged(fbAuth,u=>{off();res(u)})});
}
function friendly(e){
 const c=(e&&e.code)||"",m=(e&&e.message)||String(e);
 if(/unavailable|network|offline|failed to fetch/i.test(c+m))return new Error("Can't reach the server. Check your internet connection.");
 if(/admin-restricted-operation|operation-not-allowed/.test(c))return new Error("Online sign-in isn't switched on yet (Anonymous sign-in in Firebase).");
 if(/permission-denied/.test(c))return new Error("The server refused that. Pull down to refresh and try again.");
 if(/resource-exhausted/.test(c))return new Error("The free daily limit is used up. Try again tomorrow.");
 return e instanceof Error&&!c?e:new Error(m.replace(/^Firebase:\s*/,"").replace(/\s*\(.*\)\.?$/,""));
}
async function uid(){
 fbInit();let u=await authReady;
 if(!u||!fbAuth.currentUser){try{u=(await FB.signInAnonymously(fbAuth)).user}catch(e){throw friendly(e)}}
 return fbAuth.currentUser.uid;
}
const D=(...p)=>FB.doc(fdb,...p);
const cleanName=n=>(n||"").replace(/[^\p{L}\p{N} '\-_.]/gu,"").replace(/\s+/g," ").trim().slice(0,20);
const nameKey=n=>{const k=n.toLowerCase();return k==="."||k===".."?k+"_":k};
const cleanCode=c=>(c||"").toUpperCase().replace(/[^A-Z0-9]/g,"");
const ALPH="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const toMs=t=>t&&t.toMillis?t.toMillis():typeof t==="number"?t:Date.parse(t)||0;
const OFFLINE="Can't reach the server. Check your internet connection.";
async function fbCall(fn){if(navigator.onLine===false)throw new Error(OFFLINE);try{return await fn()}catch(e){throw friendly(e)}}

async function apiJoin(code,name){
 const me_=await uid();code=cleanCode(code);name=cleanName(name);
 if(!name)throw new Error("Enter your name (letters and numbers)");
 if(code.length!==6)throw new Error("Invite codes are 6 letters and numbers");
 return fbCall(async()=>{
  const g=await FB.getDoc(D("groups",code));if(!g.exists())throw new Error("No group found with that invite code");
  const mine=await FB.getDoc(D("groups",code,"players",me_));
  if(mine.exists())return{code,group_name:g.data().name,player_id:me_,player_name:mine.data().name};
  const nk=nameKey(name),taken=await FB.getDoc(D("groups",code,"names",nk));
  if(taken.exists()&&taken.data().uid!==me_)throw new Error(`Someone in this group already uses the name ${name}`);
  const b=FB.writeBatch(fdb);
  if(!taken.exists())b.set(D("groups",code,"names",nk),{uid:me_});
  b.set(D("groups",code,"players",me_),{name,nameKey:name.toLowerCase(),team:null,appVersion:APP_VERSION,joinedAt:FB.serverTimestamp(),updatedAt:FB.serverTimestamp()});
  await b.commit();
  return{code,group_name:g.data().name,player_id:me_,player_name:name};
 });
}
// Everyone who installs the app shares one global player list.
const GLOBAL=CFG.globalGroup||"PKMN26";
async function apiJoinGlobal(name){
 const me_=await uid();name=cleanName(name);
 if(!name)throw new Error("Pick a username (letters and numbers)");
 const g=await fbCall(()=>FB.getDoc(D("groups",GLOBAL)));
 if(g.exists()){
  try{return await apiJoin(GLOBAL,name)}catch(e){throw new Error(/already uses|refused/.test(e.message)?`The username ${name} is taken. Try another.`:e.message)}
 }
 return fbCall(async()=>{
  const b=FB.writeBatch(fdb);
  b.set(D("groups",GLOBAL),{name:"Pokémon Showdown",createdBy:me_,createdAt:FB.serverTimestamp()});
  b.set(D("groups",GLOBAL,"names",nameKey(name)),{uid:me_});
  b.set(D("groups",GLOBAL,"players",me_),{name,nameKey:name.toLowerCase(),team:null,appVersion:APP_VERSION,joinedAt:FB.serverTimestamp(),updatedAt:FB.serverTimestamp()});
  await b.commit();
  return{code:GLOBAL,group_name:"Pokémon Showdown",player_id:me_,player_name:name};
 });
}
async function apiRename(newName){
 const me_=await uid();newName=cleanName(newName);
 if(!newName)throw new Error("Pick a username (letters and numbers)");
 return fbCall(async()=>{
  const p=await FB.getDoc(D("groups",me.code,"players",me_)),old=p.data().name,ok=nameKey(old),nk=nameKey(newName);
  if(old===newName)return newName;
  const b=FB.writeBatch(fdb);
  if(nk!==ok){
   const t=await FB.getDoc(D("groups",me.code,"names",nk));
   if(t.exists()&&t.data().uid!==me_)throw new Error(`The username ${newName} is taken. Try another.`);
   if(!t.exists())b.set(D("groups",me.code,"names",nk),{uid:me_});
   const o=await FB.getDoc(D("groups",me.code,"names",ok));if(o.exists()&&o.data().uid===me_)b.delete(D("groups",me.code,"names",ok));
  }
  b.update(D("groups",me.code,"players",me_),{name:newName,nameKey:newName.toLowerCase(),updatedAt:FB.serverTimestamp()});
  await b.commit();return newName;
 }).catch(e=>{throw /refused/.test(e.message)?new Error(`The username ${newName} was just taken. Try another.`):e});
}

/* ---------- Challenge games ---------- */
// games/{id}: a = challenger, b = opponent, mode 'turns' | 'auto', status waiting → active → done
// (or declined / cancelled). seed + choices (2 digits per turn: a's move, b's move) rebuild the battle exactly.
// pa / pb hold the move each player has picked for the current turn.
// live = still waiting or being played (lets the app download only games in progress).
// legends = whether legendary Pokémon are allowed in this game (the challenger decides).
// games/{id}/lineups/{uid}: each player's 6 Pokémon — written once, hidden from the other player until both are locked in.
const G=gid=>D("groups",me.code,"games",gid);
const L=(gid,u)=>D("groups",me.code,"games",gid,"lineups",u);
const gameData=d=>({id:d.id,...d.data(),createdAt:toMs(d.data().createdAt),updatedAt:toMs(d.data().updatedAt)});
const MAX_TURNS=900;

// Plays saved moves from the start; tells you whether the battle is over.
function simFromChoices(teams,seed,choices){
 const BE_=Engine(DEX,mulberry32(seed)),st=BE_.newBattle(teams[0],teams[1]);
 for(let t=0;2*t+1<choices.length&&!st.over;t++)BE_.runTurn(st,[+choices[2*t],+choices[2*t+1]]);
 return{st,over:st.over,winner:st.winner,alive:[BE_.alive(st,0),BE_.alive(st,1)],forced:[0,1].map(s=>!!BE_.forced(st,s))};
}
// Auto battle: the CPU picks for both sides (same seeds the battle screen uses).
function simAuto(teams,seed){
 const BE_=Engine(DEX,mulberry32(seed)),AI_=Engine(DEX,mulberry32((seed^0x9E3779B9)>>>0)),st=BE_.newBattle(teams[0],teams[1]);let c="";
 while(!st.over&&c.length<2*MAX_TURNS){const p=[0,1].map(s=>BE_.forced(st,s)?0:AI_.aiChoose(st,s));c+=p.join("");BE_.runTurn(st,p)}
 const al=[BE_.alive(st,0),BE_.alive(st,1)];
 return{choices:c,winner:st.over?st.winner:al[0]===al[1]?-1:al[0]>al[1]?0:1,alive:al};
}
const survivorsOf=(w,al)=>w<0?0:al[w];

// Only games still in progress are downloaded each refresh; finished games are kept on the phone,
// so the number of reads stays small however many games you play.
const gamesKey=code=>"ks_games_"+code;
async function apiState(){
 const me_=await uid();const code=me.code;
 return fbCall(async()=>{
  const [g,mine]=await Promise.all([FB.getDoc(D("groups",code)),FB.getDoc(D("groups",code,"players",me_))]);
  if(!g.exists())throw new Error("This group no longer exists.");
  if(!mine.exists())throw new Error("You are not in this group any more. Join again with the invite code.");
  const games=FB.collection(fdb,"groups",code,"games"),q=(f,live,n)=>FB.query(games,FB.where(f,"==",me_),FB.where("live","==",live),...(n?[FB.limit(n)]:[]));
  const cache=read(gamesKey(code),null),first=!Array.isArray(cache);
  const reqs=[FB.getDocs(FB.collection(fdb,"groups",code,"players")),FB.getDocs(q("a",true)),FB.getDocs(q("b",true))];
  if(first)reqs.push(FB.getDocs(q("a",false,30)),FB.getDocs(q("b",false,30))); // new phone: fetch some history once
  const [ps,...gs]=await Promise.all(reqs);
  if(mine.data().appVersion!==APP_VERSION){const b=FB.writeBatch(fdb);b.update(D("groups",code,"players",me_),{appVersion:APP_VERSION,updatedAt:FB.serverTimestamp()});b.commit().catch(()=>{})}
  const byId=new Map((first?[]:cache).map(x=>[x.id,x]));
  const fresh=gs.flatMap(r=>r.docs).map(gameData),freshIds=new Set(fresh.map(x=>x.id));
  fresh.forEach(x=>byId.set(x.id,x));
  // A game that was in progress last time but isn't now has just finished (or was declined/cancelled): fetch its final state.
  const ended=[...byId.values()].filter(x=>x.live!==false&&!freshIds.has(x.id)&&["waiting","active"].includes(x.status));
  const finals=await Promise.all(ended.map(x=>FB.getDoc(G(x.id)).then(d=>d.exists()?gameData(d):null).catch(()=>null)));
  finals.forEach((d,i)=>{if(d)byId.set(d.id,d);else byId.delete(ended[i].id)});
  const list=[...byId.values()].sort((a,b)=>b.updatedAt-a.updatedAt);
  const keep=list.filter(x=>["waiting","active"].includes(x.status)).concat(list.filter(x=>!["waiting","active"].includes(x.status)).slice(0,60));
  write(gamesKey(code),keep);
  const members=ps.docs.map(d=>({id:d.id,name:d.data().name,app_version:d.data().appVersion})).sort((a,b)=>a.name.localeCompare(b.name));
  return{group:{name:g.data().name,code},members,games:keep.sort((a,b)=>b.updatedAt-a.updatedAt)};
 });
}
async function apiChallenge(oppId,oppName,mode,team,legends){
 const me_=await uid();
 return fbCall(async()=>{
  const ref=FB.doc(FB.collection(fdb,"groups",me.code,"games")),b=FB.writeBatch(fdb);
  b.set(L(ref.id,me_),{team});
  b.set(ref,{a:me_,b:oppId,aName:me.player_name,bName:oppName,mode,legends:!!legends,live:true,status:"waiting",seed:newSeed(),choices:"",turn:0,pa:null,pb:null,
   winner:null,survivors:0,forfeitBy:null,appVersion:APP_VERSION,createdAt:FB.serverTimestamp(),updatedAt:FB.serverTimestamp()});
  await b.commit();return ref.id;
 });
}
async function apiRespond(gid,accept,team){
 const me_=await uid();
 return fbCall(async()=>{
  const b=FB.writeBatch(fdb);
  if(accept)b.set(L(gid,me_),{team});
  b.update(G(gid),{status:accept?"active":"declined",live:!!accept,updatedAt:FB.serverTimestamp()});
  await b.commit();
 });
}
async function apiCancel(gid){return fbCall(async()=>{const b=FB.writeBatch(fdb);b.update(G(gid),{status:"cancelled",live:false,updatedAt:FB.serverTimestamp()});await b.commit()})}
async function apiGame(gid){return fbCall(async()=>{const d=await FB.getDoc(G(gid));if(!d.exists())throw new Error("That game no longer exists.");const g=gameData(d);cacheGame(g);return g})}
function cacheGame(g){
 if(!me)return;
 if(gstate&&gstate.games){const j=gstate.games.findIndex(x=>x.id===g.id);if(j>=0)gstate.games[j]=g;else gstate.games.unshift(g);renderBadge();window.notifySync&&notifySync()}
 const k=gamesKey(me.code),c=read(k,null);if(!Array.isArray(c))return;const i=c.findIndex(x=>x.id===g.id);if(i>=0)c[i]=g;else c.unshift(g);write(k,c)}
async function apiLineups(g){
 return fbCall(async()=>{
  const [a,b]=await Promise.all([FB.getDoc(L(g.id,g.a)),FB.getDoc(L(g.id,g.b))]);
  const t=[a.exists()?a.data().team:null,b.exists()?b.data().team:null];
  if(!validTeam(t[0])||!validTeam(t[1]))throw new Error("This game's lineups couldn't be loaded.");
  return t;
 });
}
// Auto battle: whoever gets there first runs the whole fight (it comes out the same for everyone).
async function apiResolveAuto(gid,teams,seed){
 return fbCall(()=>FB.runTransaction(fdb,async tx=>{
  const snap=await tx.get(G(gid)),g=snap.data();
  if(g.status!=="active"||g.mode!=="auto")return{id:gid,...g};
  const r=simAuto(teams,seed),upd={status:"done",live:false,choices:r.choices,turn:r.choices.length/2,winner:r.winner,survivors:survivorsOf(r.winner,r.alive),updatedAt:FB.serverTimestamp()};
  tx.update(G(gid),upd);return{id:gid,...g,...upd};
 }));
}
// Turn by turn: save my move; if the other player already picked, play the turn and save it.
async function apiSubmitPick(gid,turn,mySide,pick,teams,seed){
 return fbCall(()=>FB.runTransaction(fdb,async tx=>{
  const snap=await tx.get(G(gid)),g=snap.data();
  if(g.status!=="active")throw new Error("This game is already over.");
  if(g.turn!==turn-1)throw new Error("The game moved on — reopen it to catch up.");
  const pa=mySide===0?pick:g.pa,pb=mySide===1?pick:g.pb,upd={updatedAt:FB.serverTimestamp()};
  if(pa==null||pb==null){upd[mySide===0?"pa":"pb"]=pick}
  else{
   upd.choices=g.choices+pa+pb;upd.turn=g.turn+1;upd.pa=null;upd.pb=null;
   const r=simFromChoices(teams,seed,upd.choices);
   if(r.over||upd.turn>=MAX_TURNS){const w=r.over?r.winner:r.alive[0]===r.alive[1]?-1:r.alive[0]>r.alive[1]?0:1;upd.status="done";upd.live=false;upd.winner=w;upd.survivors=survivorsOf(w,r.alive)}
  }
  tx.update(G(gid),upd);return{id:gid,...g,...upd};
 }));
}
async function apiForfeit(gid,mySide){
 const me_=await uid();
 return fbCall(()=>FB.runTransaction(fdb,async tx=>{
  const g=(await tx.get(G(gid))).data();if(g.status!=="active")return;
  tx.update(G(gid),{status:"done",live:false,winner:1-mySide,survivors:0,forfeitBy:me_,pa:null,pb:null,updatedAt:FB.serverTimestamp()});
 }));
}

/* ---------- State ---------- */
let me=read("ks_online",null),gstate=read("ks_online_state",null),onTab="join",onLoading=false,onError="",onTimer=null;
const validTeam=t=>Array.isArray(t)&&t.length===6&&t.every(n=>!!spById[n]);
function forget(){me=null;gstate=null;write("ks_online",null);write("ks_online_state",null)}
async function refreshOnline(quiet){
 if(!me||!onlineReady())return;
 onLoading=true;if(!quiet)renderOnline();
 try{gstate=await apiState();write("ks_online_state",gstate);onError=""}
 catch(e){onError=e&&e.message||"";if(/not in this group|no longer exists/.test(onError))forget()}
 // First time on this version: don't flag every old result as new.
 if(gstate&&gstate.games&&!read("ks_resinit",false)){gstate.games.filter(g=>g.status==="done").forEach(g=>onlineResultSeen(g.id));write("ks_resinit",true)}
 onLoading=false;renderBadge();if(!$("online").classList.contains("hidden"))renderOnline();
 window.notifySync&&notifySync();
 resolveStuckAuto();
}
function openOnline(){
 show("online");if(gstate&&!gstate.members)gstate=null;renderOnline();refreshOnline(true);
 clearInterval(onTimer);onTimer=setInterval(()=>{if($("online").classList.contains("hidden")){clearInterval(onTimer);return}refreshOnline(true)},20000);
}
// An auto battle that was accepted but never played (app closed mid-way) gets finished here.
let resolving=false;
async function resolveStuckAuto(){
 if(resolving||!gstate)return;const g=gstate.games.find(x=>x.mode==="auto"&&x.status==="active");if(!g)return;
 resolving=true;try{const t=await apiLineups(g);await apiResolveAuto(g.id,t,g.seed);await refreshOnline(true)}catch{}finally{resolving=false}
}

/* ---------- Screens ---------- */
function ago(ts){const s=(Date.now()-ts)/1000;if(s<60)return"just now";if(s<3600)return Math.floor(s/60)+"m ago";if(s<86400)return Math.floor(s/3600)+"h ago";return Math.floor(s/86400)+"d ago"}
const modeTxt=(m,g)=>(m==="auto"?"Auto battle":"Take turns")+(g&&g.legends?" · Legendaries":"");
const nameOf=(id,fallback)=>{const m=gstate&&gstate.members&&gstate.members.find(x=>x.id===id);return m?m.name:fallback};
const resSeen=gid=>!!read("ks_res_"+gid,false);
function onlineResultSeen(gid){if(gid)write("ks_res_"+gid,true)}
// What's waiting for you: battle requests, your moves, and results you haven't looked at.
function pendingCount(){
 if(!me||!gstate||!gstate.games)return 0;
 return gstate.games.filter(g=>{const mine=g.a===me.player_id?0:1;
  return(g.status==="waiting"&&mine===1)||(g.status==="active"&&g.mode==="turns"&&(mine===0?g.pa:g.pb)==null)||(g.status==="done"&&!resSeen(g.id))}).length;
}
function renderBadge(){const n=pendingCount(),el=$("onBadge");el.textContent=n>9?"9+":n;el.classList.toggle("hidden",!n)}
function gameView(g){
 const mine=g.a===me.player_id?0:1,opp=mine===0?nameOf(g.b,g.bName):nameOf(g.a,g.aName),myPick=mine===0?g.pa:g.pb;
 let group,line,btns;
 if(g.status==="waiting"&&mine===1){group="invite";line=`<b>${esc(opp)}</b> challenged you`;btns=`<button class="btn tint sm" data-decline="${g.id}">Decline</button><button class="btn primary sm" data-accept="${g.id}">Accept</button>`}
 else if(g.status==="waiting"){group="waiting";line=`Waiting for <b>${esc(opp)}</b> to accept`;btns=`<button class="btn tint sm" data-cancel="${g.id}">Cancel</button>`}
 else if(g.status==="active"&&g.mode==="auto"){group="waiting";line=`Auto battle vs <b>${esc(opp)}</b> is starting…`;btns=""}
 else if(g.status==="active"&&myPick==null){group="yourturn";line=`Your move vs <b>${esc(opp)}</b> · turn ${g.turn+1}`;btns=`<button class="btn primary sm" data-open="${g.id}">Play</button>`}
 else if(g.status==="active"){group="waiting";line=`Waiting for <b>${esc(opp)}</b>'s move · turn ${g.turn+1}`;btns=`<button class="btn tint sm" data-open="${g.id}">Open</button>`}
 else if(g.status==="done"){
  group="done";const fb=g.forfeitBy,won=g.winner===mine;
  line=fb?(fb===me.player_id?`You forfeited to <b>${esc(opp)}</b>`:`<b>${esc(opp)}</b> forfeited`):g.winner<0?`You drew with <b>${esc(opp)}</b>`:won?`You beat <b>${esc(opp)}</b>`:`<b>${esc(opp)}</b> beat you`;
  const fresh=!resSeen(g.id);if(fresh)line+=` <span class="tag new">New</span>`;
  btns=`<button class="btn ${fresh?"primary":"tint"} sm" data-watch="${g.id}">${fresh?"See result":"Replay"}</button>`;
 }
 else{group="done";const mineSent=mine===0; // declined / cancelled challenges are listed with the results so nothing vanishes silently
  line=g.status==="declined"?(mineSent?`<b>${esc(opp)}</b> declined your challenge`:`You declined <b>${esc(opp)}</b>`):(mineSent?`You cancelled your challenge to <b>${esc(opp)}</b>`:`<b>${esc(opp)}</b> cancelled their challenge`);btns=""}
 return{group,html:`<div class="bat"><div class="fmain">${line}<div class="wl">${modeTxt(g.mode,g)} · ${ago(g.updatedAt)}</div></div><div class="row" style="gap:6px">${btns}</div></div>`};
}
function renderOnline(){
 const b=$("onBody");$("onRefresh").classList.toggle("invis",!me);$("onRefresh").classList.toggle("spin",onLoading);
 if(!onlineReady()){b.innerHTML=`<div class="ocard center"><div class="big">🌐</div><h2>Online play isn't set up yet</h2><p class="sub">This copy of the app hasn't been connected to an online group server.</p></div>`;return}
 if(!me){
  b.innerHTML=`<div class="ocard center"><div class="big">👋</div><h2>Choose a username</h2><p class="sub" style="margin-top:0">Pick the name your friends will see on the players list.</p><button id="onPick" class="btn primary" style="width:100%;margin-top:6px">Choose username</button>${onError?`<p class="err">${esc(onError)}</p>`:""}</div>`;
  $("onPick").onclick=()=>openNameSheet(false);
  return;
 }
 if(!gstate&&!onError){b.innerHTML=`<div class="ocard"><div class="loading"><i></i>Loading battles…</div></div>`;return}
 const g=gstate||{group:{name:me.group_name,code:me.code},members:[],games:[]};renderBadge();
 const views=g.games.map(gameView),sec=(key,title,limit=50)=>{const r=views.filter(v=>v.group===key).slice(0,limit);return r.length?`<div class="gsec">${title}</div>${r.map(v=>v.html).join("")}`:""};
 const gamesHtml=sec("invite","Battle requests")+sec("yourturn","Your move")+sec("waiting","Waiting for a friend")+sec("done","Results",10);
 const members=g.members.map(p=>{const isMe=p.id===me.player_id,old=p.app_version&&p.app_version!==APP_VERSION;
  return `<div class="frow"><div class="avatar">${esc(p.name.slice(0,1).toUpperCase())}</div><div class="fmain"><div class="fname">${esc(p.name)}${isMe?' <span class="tag">You</span>':""}${old&&!isMe?` <span class="tag warn">${p.app_version.localeCompare(APP_VERSION,undefined,{numeric:true})>0?"Newer app":"Older app"}</span>`:""}</div></div>${isMe?"":`<button class="btn primary sm" data-challenge="${p.id}">Challenge</button>`}</div>`}).join("");
 b.innerHTML=`
 <div class="ocard"><div class="row" style="justify-content:space-between"><div class="row" style="gap:12px;min-width:0"><div class="avatar lg">${esc(me.player_name.slice(0,1).toUpperCase())}</div><div style="min-width:0"><div class="lbl" style="margin:0">Your username</div><h2 style="margin:0;overflow:hidden;text-overflow:ellipsis">${esc(me.player_name)}</h2></div></div><button id="onRename" class="btn tint sm">Edit</button></div></div>
 <div class="ocard"><h3>Battles</h3>${gamesHtml||'<p class="sub" style="margin:0">No battles yet. Tap <b>Challenge</b> next to a player below — you each pick a secret lineup for that one battle.</p>'}</div>
 ${window.notifyCard?notifyCard():""}
 <div class="ocard"><h3>Players</h3>${members||'<p class="sub">Nobody here yet.</p>'}${g.members.length<2?`<p class="sub">Send your friends the app — they'll appear here once they pick a username.</p>`:""}</div>
 ${onError?`<p class="err">${esc(onError)}</p>`:""}
 <p class="sub" style="text-align:center;font-size:12px">App version ${esc(APP_VERSION)} · ${esc(window.appBuildLabel?appBuildLabel():"")}</p>`;
 $("onRename").onclick=()=>openNameSheet(true);
 window.notifyBind&&notifyBind();
 const on=(sel,fn)=>b.querySelectorAll(`[data-${sel}]`).forEach(x=>x.onclick=()=>fn(x.dataset[sel],x));
 on("challenge",id=>onlineChallenge(id));
 on("accept",id=>acceptChallenge(id));
 on("decline",async(id,x)=>{if(!await ask("Decline this challenge?","","Decline",true))return;x.disabled=true;try{await apiRespond(id,false)}catch(e){toast(e.message,true)}refreshOnline(true)});
 on("cancel",async(id,x)=>{x.disabled=true;try{await apiCancel(id)}catch(e){toast(e.message,true)}refreshOnline(true)});
 on("open",id=>openGame(id));
 on("watch",id=>openGame(id));
}
// Username sheet: first-time setup (rename=false) or changing your name.
function openNameSheet(rename){
 $("nameTitle").textContent=rename?"Edit username":"Choose a username";
 $("nameSub").textContent=rename?"Your friends will see the new name straight away.":"Pick the name your friends will see. You can change it later.";
 $("nameInput").value=rename&&me?me.player_name:read("ks_myname","");$("nameErr").textContent="";
 $("nameLater").textContent=rename?"Cancel":"Not now — just play on this phone";
 $("nameGo").textContent=rename?"Save":"Continue";$("nameGo").disabled=false;
 renderNameSuggestions(rename);
 $("nameSheet").dataset.rename=rename?"1":"";$("nameSheet").classList.remove("hidden");
 setTimeout(()=>$("nameInput").focus(),150);
}
// One-tap suggested usernames (from config.js); hidden once someone has taken them.
async function renderNameSuggestions(rename){
 const box=$("nameChips"),list=(CFG.suggestedNames||[]).map(cleanName).filter(Boolean);
 box.innerHTML="";if(rename||!list.length)return;
 box.innerHTML=list.map(n=>`<button class="chip" data-sug="${esc(n)}">${esc(n)}</button>`).join("");
 box.querySelectorAll("[data-sug]").forEach(c=>c.onclick=()=>{$("nameInput").value=c.dataset.sug;box.querySelectorAll(".chip").forEach(x=>x.classList.toggle("on",x===c))});
 try{await uid();for(const c of box.querySelectorAll("[data-sug]")){const t=await FB.getDoc(D("groups",GLOBAL,"names",nameKey(c.dataset.sug)));if(t.exists())c.remove()}}catch{}
}
async function submitName(){
 const rename=!!$("nameSheet").dataset.rename,name=cleanName($("nameInput").value);
 if(!name){$("nameErr").textContent="Use letters and numbers (up to 20).";return}
 const btn=$("nameGo");btn.disabled=true;btn.textContent=rename?"Saving…":"Checking…";$("nameErr").textContent="";
 try{
  if(rename){const n=await apiRename(name);me.player_name=n;write("ks_online",me);toast("Username updated")}
  else{me=await apiJoinGlobal(name);write("ks_online",me);write("ks_myname",name);gstate=null;toast(`Welcome, ${me.player_name}!`)}
  $("nameSheet").classList.add("hidden");onError="";await refreshOnline(true);
 }catch(e){$("nameErr").textContent=e.message;btn.disabled=false;btn.textContent=rename?"Save":"Continue"}
}
$("nameGo").onclick=submitName;
$("nameInput").addEventListener("keydown",e=>{if(e.key==="Enter")submitName()});
$("nameLater").onclick=()=>{$("nameSheet").classList.add("hidden");try{sessionStorage.setItem("ks_namelater","1")}catch{}};

/* ---------- Challenge flow ---------- */
// Both phones must run the same battle rules, or a turn-by-turn game plays out differently on each.
function versionBlock(otherVersion,name){
 if(!otherVersion||otherVersion===APP_VERSION)return false;
 const newer=otherVersion.localeCompare(APP_VERSION,undefined,{numeric:true})>0;
 toast(newer?`${name} has a newer version of the app. Update yours first${window.updateInfo&&updateInfo()?" — tap Update at the top":""}.`:`${name} is on an older version of the app. Ask them to update and open it, then try again.`,true);
 return true;
}
function onlineChallenge(oppId){
 const opp=gstate&&gstate.members.find(m=>m.id===oppId);if(!opp)return;
 if(versionBlock(opp.app_version,opp.name))return;
 let mode=read("ks_lastmode","turns"),legends=!!read("ks_lastlegends",false);
 const draw=()=>{$("chBody").innerHTML=`<h2>Challenge ${esc(opp.name)}</h2>
  <div class="seg" id="chSeg" style="margin:4px 0 10px"><div data-m="turns" class="${mode==="turns"?"on":""}">Take turns</div><div data-m="auto" class="${mode==="auto"?"on":""}">Auto battle</div></div>
  <p class="sub" style="margin:0 0 16px">${mode==="turns"?`You each pick a move every turn, whenever you open the app. The turn plays out once you've both picked.`:`The CPU battles both lineups as soon as ${esc(opp.name)} locks theirs in. You both watch the same result.`}<br><br>Pick a lineup for this game only. ${esc(opp.name)} won't see it, and it can't be changed once sent.</p>
  <label class="toggle" style="margin:0 0 16px"><span><b>Allow legendary Pokémon</b><small>Mewtwo, Mew and the legendary birds</small></span><input type="checkbox" id="chLegends" ${legends?"checked":""}></label>
  <button id="chGo" class="btn primary" style="width:100%">Pick your lineup</button>`;
  $("chLegends").onchange=e=>{legends=e.target.checked};
  $("chSeg").onclick=e=>{const d=e.target.closest("[data-m]");if(d){mode=d.dataset.m;draw()}};
  $("chGo").onclick=()=>{write("ks_lastmode",mode);write("ks_lastlegends",legends);$("chSheet").classList.add("hidden");pickLineup({kind:"challenge",opp,mode,legends},`Lineup vs ${opp.name}`,"Send challenge")};
 };
 draw();$("chSheet").classList.remove("hidden");
}
function acceptChallenge(gid){
 const g=gstate&&gstate.games.find(x=>x.id===gid);if(!g)return;
 if(versionBlock(g.appVersion,nameOf(g.a,g.aName)))return;
 pickLineup({kind:"accept",g,legends:!!g.legends},`Lineup vs ${nameOf(g.a,g.aName)}${g.legends?" · legendaries on":""}`,"Lock in lineup");
}
let stash=null,lineupCtx=null;
function pickLineup(ctx,label,cta){
 lineupCtx=ctx;stash={teams:[[...teams[0]],[...teams[1]]],active};
 draftMode="online";lineupLegends=!!ctx.legends;active=0;teams[0]=(read("ks_lastlineup",[])||[]).filter(n=>roster().includes(n)).slice(0,6);teams[1]=[];
 $("editBar").querySelector("b").textContent=label;window.onlineCtaText=cta;
 $("search").value="";favOnly=false;typeFilter=null;buildChips();show("draft");buildGrid();renderDock();
}
function exitOnlineEdit(){
 draftMode="local";lineupCtx=null;
 if(stash){teams[0]=stash.teams[0];teams[1]=stash.teams[1];active=stash.active;stash=null}
 buildGrid();renderDock();openOnline();
}
async function saveOnlineTeam(){
 const t=[...teams[0]],ctx=lineupCtx;if(t.length!==6||!ctx)return;
 if(!ctx.legends&&t.some(n=>spById[n].legendary)){toast("Legendary Pokémon aren't allowed in this game.",true);return}
 if(!await ask("Lock in this lineup?","It can't be changed for this game.","Lock in"))return;
 const btn=$("cta");btn.disabled=true;btn.textContent="Sending…";write("ks_lastlineup",t);
 try{
  if(ctx.kind==="challenge"){await apiChallenge(ctx.opp.id,ctx.opp.name,ctx.mode,t,ctx.legends);toast(`Challenge sent to ${ctx.opp.name}`);exitOnlineEdit();return}
  await apiRespond(ctx.g.id,true,t);
  exitOnlineEdit();await openGame(ctx.g.id);
 }catch(e){toast(e.message,true);renderDock()}
}

/* ---------- Playing a game ---------- */
const seenKey=gid=>"ks_seen_"+gid;
const seenTurns=gid=>read(seenKey(gid),0)||0;
function onlineSeen(gid,turns){if(turns>seenTurns(gid))write(seenKey(gid),turns)}
async function openGame(gid){
 let g;
 try{g=await apiGame(gid)}catch(e){toast(e.message,true);return}
 if(g.status==="waiting"||g.status==="declined"||g.status==="cancelled"){refreshOnline(true);return}
 let t;try{t=await apiLineups(g)}catch(e){toast(e.message,true);return}
 if(g.status==="active"&&g.mode==="auto"){try{g=await apiResolveAuto(g.id,t,g.seed)}catch(e){toast(e.message,true);return}}
 const mine=g.a===me.player_id?0:1,names=mine===0?["You",nameOf(g.b,g.bName)]:[nameOf(g.a,g.aName),"You"];
 if(g.appVersion!==APP_VERSION&&g.status==="done")toast("This game was played on a different app version, so the replay may differ.");
 const base={teams:t,seed:Number(g.seed),names,mySide:mine,gid:g.id,oppId:mine===0?g.b:g.a,choices:g.choices,winner:g.winner,forfeitSide:g.forfeitBy?(g.forfeitBy===g.a?0:1):undefined,
  done:g.status==="done",myPickSent:g.status==="active"&&(mine===0?g.pa:g.pb)!=null};
 if(g.status==="done"&&(g.mode==="auto"||seenTurns(g.id)>=g.turn)){startBattle({...base,mode:"replay",ff:0});return}
 startBattle({...base,mode:"turns",ff:seenTurns(g.id)});
 onlineWait(); // keep checking for the other player's move (or a forfeit) while the game is open
}
async function onlineSubmitPick(gid,turn,mySide,pick,t,seed){
 const d=await apiSubmitPick(gid,turn,mySide,pick,t,seed);
 cacheGame({...d,createdAt:toMs(d.createdAt),updatedAt:Date.now()});return d;
}
let waitTimer=null;
function onlineWait(){
 if(waitTimer||!game||game.mode!=="turns")return;
 const gid=game.gid;
 waitTimer=setInterval(async()=>{
  if(!game||game.gid!==gid||game.mode!=="turns"){onlineStopWait();return}
  if(busy||document.hidden)return;
  try{const d=await apiGame(gid);if(applyGameDoc(d)&&!busy)newTurn()}catch{}
 },4000);
}
function onlineStopWait(){clearInterval(waitTimer);waitTimer=null}
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&game&&game.mode==="turns"&&waitTimer){apiGame(game.gid).then(d=>{if(applyGameDoc(d)&&!busy)newTurn()}).catch(()=>{})}});
$("forfeitBtn").onclick=async()=>{
 if(!game||game.mode!=="turns"||game.done)return;
 if(!await ask("Forfeit this game?",`${game.names[1-game.mySide]} wins.`,"Forfeit",true))return;
 try{await apiForfeit(game.gid,game.mySide);const d=await apiGame(game.gid);applyGameDoc(d);if(!busy)newTurn()}catch(e){toast(e.message,true)}
};
$("chClose").onclick=()=>$("chSheet").classList.add("hidden");
$("chSheet").addEventListener("click",e=>{if(e.target.id==="chSheet")$("chSheet").classList.add("hidden")});
$("onlineBtn").onclick=openOnline;
(function startOnline(){
 if(!onlineReady())return;
 if(me&&me.code!==GLOBAL)forget(); // older test groups → the global list
 let later=false;try{later=!!sessionStorage.getItem("ks_namelater")}catch{}
 if(!me&&!later)setTimeout(()=>openNameSheet(false),400);
 renderBadge();refreshOnline(true);
 setInterval(()=>{if(!document.hidden&&me&&$("online").classList.contains("hidden")&&(!game||game.mode==="local"))refreshOnline(true)},60000);
 document.addEventListener("visibilitychange",()=>{if(!document.hidden&&me)refreshOnline(true)});
})();
$("onBack").onclick=()=>show("draft");
$("onRefresh").onclick=()=>refreshOnline();
$("editBack").onclick=exitOnlineEdit;
