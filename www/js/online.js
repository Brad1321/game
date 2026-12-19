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
async function fbCall(fn){try{return await fn()}catch(e){throw friendly(e)}}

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
async function apiCreate(groupName,name){
 const me_=await uid();name=cleanName(name);groupName=cleanName(groupName)||"Showdown crew";
 if(!name)throw new Error("Enter your name (letters and numbers)");
 return fbCall(async()=>{
  for(let tries=0;tries<5;tries++){
   const a=new Uint32Array(6);crypto.getRandomValues(a);const code=[...a].map(x=>ALPH[x%ALPH.length]).join("");
   if((await FB.getDoc(D("groups",code))).exists())continue;
   const b=FB.writeBatch(fdb);
   b.set(D("groups",code),{name:groupName,createdBy:me_,createdAt:FB.serverTimestamp()});
   b.set(D("groups",code,"names",nameKey(name)),{uid:me_});
   b.set(D("groups",code,"players",me_),{name,nameKey:name.toLowerCase(),team:null,appVersion:APP_VERSION,joinedAt:FB.serverTimestamp(),updatedAt:FB.serverTimestamp()});
   await b.commit();
   return{code,group_name:groupName,player_id:me_,player_name:name};
  }
  throw new Error("Couldn't make a new invite code. Try again.");
 });
}
async function apiLeave(){
 const me_=await uid();
 return fbCall(async()=>{
  const p=await FB.getDoc(D("groups",me.code,"players",me_));const b=FB.writeBatch(fdb);
  if(p.exists()){const nk=nameKey(p.data().name),n=await FB.getDoc(D("groups",me.code,"names",nk));if(n.exists()&&n.data().uid===me_)b.delete(D("groups",me.code,"names",nk));b.delete(D("groups",me.code,"players",me_))}
  await b.commit();
 });
}

/* ---------- Challenge games ---------- */
// games/{id}: a = challenger, b = opponent, mode 'turns' | 'auto', status waiting → active → done
// (or declined / cancelled). seed + choices (2 digits per turn: a's move, b's move) rebuild the battle exactly.
// pa / pb hold the move each player has picked for the current turn.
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

async function apiState(){
 const me_=await uid();const code=me.code;
 return fbCall(async()=>{
  const [g,mine]=await Promise.all([FB.getDoc(D("groups",code)),FB.getDoc(D("groups",code,"players",me_))]);
  if(!g.exists())throw new Error("This group no longer exists.");
  if(!mine.exists())throw new Error("You are not in this group any more. Join again with the invite code.");
  const games=FB.collection(fdb,"groups",code,"games");
  const [ps,ga,gb]=await Promise.all([FB.getDocs(FB.collection(fdb,"groups",code,"players")),
   FB.getDocs(FB.query(games,FB.where("a","==",me_))),FB.getDocs(FB.query(games,FB.where("b","==",me_)))]);
  if(mine.data().appVersion!==APP_VERSION){const b=FB.writeBatch(fdb);b.update(D("groups",code,"players",me_),{appVersion:APP_VERSION,updatedAt:FB.serverTimestamp()});b.commit().catch(()=>{})}
  const members=ps.docs.map(d=>({id:d.id,name:d.data().name,app_version:d.data().appVersion})).sort((a,b)=>a.name.localeCompare(b.name));
  const list=[...ga.docs,...gb.docs].map(gameData).sort((a,b)=>b.updatedAt-a.updatedAt);
  return{group:{name:g.data().name,code},members,games:list};
 });
}
async function apiChallenge(oppId,oppName,mode,team){
 const me_=await uid();
 return fbCall(async()=>{
  const ref=FB.doc(FB.collection(fdb,"groups",me.code,"games")),b=FB.writeBatch(fdb);
  b.set(L(ref.id,me_),{team});
  b.set(ref,{a:me_,b:oppId,aName:me.player_name,bName:oppName,mode,status:"waiting",seed:newSeed(),choices:"",turn:0,pa:null,pb:null,
   winner:null,survivors:0,forfeitBy:null,appVersion:APP_VERSION,createdAt:FB.serverTimestamp(),updatedAt:FB.serverTimestamp()});
  await b.commit();return ref.id;
 });
}
async function apiRespond(gid,accept,team){
 const me_=await uid();
 return fbCall(async()=>{
  const b=FB.writeBatch(fdb);
  if(accept)b.set(L(gid,me_),{team});
  b.update(G(gid),{status:accept?"active":"declined",updatedAt:FB.serverTimestamp()});
  await b.commit();
 });
}
async function apiCancel(gid){return fbCall(async()=>{const b=FB.writeBatch(fdb);b.update(G(gid),{status:"cancelled",updatedAt:FB.serverTimestamp()});await b.commit()})}
async function apiGame(gid){return fbCall(async()=>{const d=await FB.getDoc(G(gid));if(!d.exists())throw new Error("That game no longer exists.");return gameData(d)})}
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
  const r=simAuto(teams,seed),upd={status:"done",choices:r.choices,turn:r.choices.length/2,winner:r.winner,survivors:survivorsOf(r.winner,r.alive),updatedAt:FB.serverTimestamp()};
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
   if(r.over||upd.turn>=MAX_TURNS){const w=r.over?r.winner:r.alive[0]===r.alive[1]?-1:r.alive[0]>r.alive[1]?0:1;upd.status="done";upd.winner=w;upd.survivors=survivorsOf(w,r.alive)}
  }
  tx.update(G(gid),upd);return{id:gid,...g,...upd};
 }));
}
async function apiForfeit(gid,mySide){
 const me_=await uid();
 return fbCall(()=>FB.runTransaction(fdb,async tx=>{
  const g=(await tx.get(G(gid))).data();if(g.status!=="active")return;
  tx.update(G(gid),{status:"done",winner:1-mySide,survivors:0,forfeitBy:me_,pa:null,pb:null,updatedAt:FB.serverTimestamp()});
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
 onLoading=false;if(!$("online").classList.contains("hidden"))renderOnline();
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
const modeTxt=m=>m==="auto"?"Auto battle":"Take turns";
function gameView(g){
 const mine=g.a===me.player_id?0:1,opp=mine===0?g.bName:g.aName,myPick=mine===0?g.pa:g.pb;
 let group,line,btns;
 if(g.status==="waiting"&&mine===1){group="invite";line=`<b>${esc(opp)}</b> challenged you`;btns=`<button class="btn tint sm" data-decline="${g.id}">Decline</button><button class="btn primary sm" data-accept="${g.id}">Accept</button>`}
 else if(g.status==="waiting"){group="waiting";line=`Waiting for <b>${esc(opp)}</b> to accept`;btns=`<button class="btn tint sm" data-cancel="${g.id}">Cancel</button>`}
 else if(g.status==="active"&&g.mode==="auto"){group="waiting";line=`Auto battle vs <b>${esc(opp)}</b> is starting…`;btns=""}
 else if(g.status==="active"&&myPick==null){group="yourturn";line=`Your move vs <b>${esc(opp)}</b> · turn ${g.turn+1}`;btns=`<button class="btn primary sm" data-open="${g.id}">Play</button>`}
 else if(g.status==="active"){group="waiting";line=`Waiting for <b>${esc(opp)}</b>'s move · turn ${g.turn+1}`;btns=`<button class="btn tint sm" data-open="${g.id}">Open</button>`}
 else if(g.status==="done"){
  group="done";const fb=g.forfeitBy,won=g.winner===mine;
  line=fb?(fb===me.player_id?`You forfeited to <b>${esc(opp)}</b>`:`<b>${esc(opp)}</b> forfeited`):g.winner<0?`You drew with <b>${esc(opp)}</b>`:won?`You beat <b>${esc(opp)}</b>`:`<b>${esc(opp)}</b> beat you`;
  btns=`<button class="btn tint sm" data-watch="${g.id}">${g.mode==="auto"&&!seenTurns(g.id)?"Watch":"Replay"}</button>`;
 }
 else{group="closed";line=g.status==="declined"?`<b>${esc(opp)}</b> declined`:`Challenge to <b>${esc(opp)}</b> cancelled`;btns=""}
 return{group,html:`<div class="bat"><div class="fmain">${line}<div class="wl">${modeTxt(g.mode)} · ${ago(g.updatedAt)}</div></div><div class="row" style="gap:6px">${btns}</div></div>`};
}
function renderOnline(){
 const b=$("onBody");$("onRefresh").classList.toggle("invis",!me);$("onRefresh").classList.toggle("spin",onLoading);
 if(!onlineReady()){b.innerHTML=`<div class="ocard center"><div class="big">🌐</div><h2>Online play isn't set up yet</h2><p class="sub">This copy of the app hasn't been connected to an online group server.</p></div>`;return}
 if(!me){
  b.innerHTML=`<div class="ocard"><div class="big" style="text-align:center">🌐</div><h2 style="text-align:center">Battle your friends</h2><p class="sub" style="text-align:center;margin-top:0">Join your friends' group with their invite code, or start a new one.</p>
  <div class="seg" id="onSeg" style="margin:16px 0"><div data-t="join" class="${onTab==="join"?"on":""}">Join a group</div><div data-t="create" class="${onTab==="create"?"on":""}">Create a group</div></div>
  <label class="lbl">Your name</label><input id="onName" class="field" maxlength="20" placeholder="e.g. Krista" autocomplete="off" value="${esc(read("ks_myname",""))}">
  ${onTab==="join"?`<label class="lbl">Invite code</label><input id="onCode" class="field mono" maxlength="8" placeholder="ABC123" autocomplete="off" autocapitalize="characters">`:`<label class="lbl">Group name</label><input id="onGroup" class="field" maxlength="20" placeholder="e.g. Showdown crew" autocomplete="off">`}
  <button id="onGo" class="btn primary" style="width:100%;margin-top:16px">${onTab==="join"?"Join group":"Create group"}</button>
  ${onError?`<p class="err">${esc(onError)}</p>`:""}</div>`;
  $("onSeg").onclick=e=>{const d=e.target.closest("[data-t]");if(d){onTab=d.dataset.t;onError="";renderOnline()}};
  $("onGo").onclick=joinOrCreate;
  return;
 }
 const g=gstate||{group:{name:me.group_name,code:me.code},members:[],games:[]};
 const views=g.games.map(gameView),sec=(key,title,limit=50)=>{const r=views.filter(v=>v.group===key).slice(0,limit);return r.length?`<div class="gsec">${title}</div>${r.map(v=>v.html).join("")}`:""};
 const gamesHtml=sec("invite","Challenges for you")+sec("yourturn","Your move")+sec("waiting","Waiting")+sec("done","Finished",10);
 const members=g.members.map(p=>{const isMe=p.id===me.player_id,old=p.app_version&&p.app_version!==APP_VERSION;
  return `<div class="frow"><div class="avatar">${esc(p.name.slice(0,1).toUpperCase())}</div><div class="fmain"><div class="fname">${esc(p.name)}${isMe?' <span class="tag">You</span>':""}${old&&!isMe?' <span class="tag warn">Older app</span>':""}</div></div>${isMe?"":`<button class="btn primary sm" data-challenge="${p.id}">Challenge</button>`}</div>`}).join("");
 b.innerHTML=`
 <div class="ocard"><div class="row" style="justify-content:space-between;align-items:flex-start"><div><div class="lbl" style="margin:0">Group</div><h2 style="margin:2px 0 0">${esc(g.group.name)}</h2></div><button id="onShare" class="btn tint sm">Share code</button></div>
  <div class="codebox"><span class="lbl" style="margin:0">Invite code</span><span class="code">${esc(g.group.code)}</span></div></div>
 <div class="ocard"><h3>Games</h3>${gamesHtml||'<p class="sub" style="margin:0">No games yet. Challenge a member below — you each lock in a lineup for that one game.</p>'}</div>
 <div class="ocard"><h3>Members</h3>${members||'<p class="sub">Nobody here yet.</p>'}${g.members.length<2?`<p class="sub">Share the invite code so friends can join.</p>`:""}</div>
 ${onError?`<p class="err">${esc(onError)}</p>`:""}
 <p class="sub" style="text-align:center">Signed in as <b>${esc(me.player_name)}</b> · <button id="onLeave" class="linkbtn">Leave group</button></p>`;
 $("onShare").onclick=()=>shareCode(g.group);
 $("onLeave").onclick=leaveGroup;
 const on=(sel,fn)=>b.querySelectorAll(`[data-${sel}]`).forEach(x=>x.onclick=()=>fn(x.dataset[sel],x));
 on("challenge",id=>onlineChallenge(id));
 on("accept",id=>acceptChallenge(id));
 on("decline",async(id,x)=>{if(!confirm("Decline this challenge?"))return;x.disabled=true;try{await apiRespond(id,false)}catch(e){toast(e.message,true)}refreshOnline(true)});
 on("cancel",async(id,x)=>{x.disabled=true;try{await apiCancel(id)}catch(e){toast(e.message,true)}refreshOnline(true)});
 on("open",id=>openGame(id));
 on("watch",id=>openGame(id));
}
async function joinOrCreate(){
 const name=$("onName").value.trim();if(!name){onError="Enter your name";renderOnline();return}
 write("ks_myname",name);
 const btn=$("onGo");btn.disabled=true;btn.textContent="Connecting…";
 try{
  const r=onTab==="join"?await apiJoin($("onCode").value,name):await apiCreate($("onGroup").value,name);
  me=r;write("ks_online",me);onError="";gstate=null;
  await refreshOnline();
  toast(onTab==="create"?"Group created! Share the invite code with friends.":"You're in! Challenge someone from the members list.");
 }catch(e){onError=e.message;renderOnline()}
}
async function shareCode(g){
 const text=`Join my Pokémon Showdown group "${g.name}" — invite code: ${g.code}`;
 try{if(navigator.share){await navigator.share({text});return}}catch{return}
 try{await navigator.clipboard.writeText(g.code);toast("Invite code copied")}catch{toast("Invite code: "+g.code)}
}
async function leaveGroup(){
 if(!confirm("Leave this group? You'll lose access to your games in it."))return;
 try{await apiLeave()}catch(e){toast(e.message,true);return}
 forget();renderOnline();
}

/* ---------- Challenge flow ---------- */
function onlineChallenge(oppId){
 const opp=gstate&&gstate.members.find(m=>m.id===oppId);if(!opp)return;
 let mode=read("ks_lastmode","turns");
 const draw=()=>{$("chBody").innerHTML=`<h2>Challenge ${esc(opp.name)}</h2>
  <div class="seg" id="chSeg" style="margin:4px 0 10px"><div data-m="turns" class="${mode==="turns"?"on":""}">Take turns</div><div data-m="auto" class="${mode==="auto"?"on":""}">Auto battle</div></div>
  <p class="sub" style="margin:0 0 16px">${mode==="turns"?`You each pick a move every turn, whenever you open the app. The turn plays out once you've both picked.`:`The CPU battles both lineups as soon as ${esc(opp.name)} locks theirs in. You both watch the same result.`}<br><br>Pick a lineup for this game only. ${esc(opp.name)} won't see it, and it can't be changed once sent.</p>
  <button id="chGo" class="btn primary" style="width:100%">Pick your lineup</button>`;
  $("chSeg").onclick=e=>{const d=e.target.closest("[data-m]");if(d){mode=d.dataset.m;draw()}};
  $("chGo").onclick=()=>{write("ks_lastmode",mode);$("chSheet").classList.add("hidden");pickLineup({kind:"challenge",opp,mode},`Lineup vs ${opp.name}`,"Send challenge")};
 };
 draw();$("chSheet").classList.remove("hidden");
}
function acceptChallenge(gid){
 const g=gstate&&gstate.games.find(x=>x.id===gid);if(!g)return;
 pickLineup({kind:"accept",g},`Lineup vs ${g.aName}`,"Lock in lineup");
}
let stash=null,lineupCtx=null;
function pickLineup(ctx,label,cta){
 lineupCtx=ctx;stash={teams:[[...teams[0]],[...teams[1]]],active};
 draftMode="online";active=0;teams[0]=(read("ks_lastlineup",[])||[]).filter(n=>roster().includes(n)).slice(0,6);teams[1]=[];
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
 if(!confirm("Lock in this lineup? It can't be changed for this game."))return;
 const btn=$("cta");btn.disabled=true;btn.textContent="Sending…";write("ks_lastlineup",t);
 try{
  if(ctx.kind==="challenge"){await apiChallenge(ctx.opp.id,ctx.opp.name,ctx.mode,t);toast(`Challenge sent to ${ctx.opp.name}`);exitOnlineEdit();return}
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
 const mine=g.a===me.player_id?0:1,names=mine===0?["You",g.bName]:[g.aName,"You"];
 if(g.appVersion!==APP_VERSION&&g.status==="done")toast("This game was played on a different app version, so the replay may differ.");
 const base={teams:t,seed:Number(g.seed),names,mySide:mine,gid:g.id,oppId:mine===0?g.b:g.a,choices:g.choices,winner:g.winner,forfeitSide:g.forfeitBy?(g.forfeitBy===g.a?0:1):undefined,
  done:g.status==="done",myPickSent:g.status==="active"&&(mine===0?g.pa:g.pb)!=null};
 if(g.status==="done"&&(g.mode==="auto"||seenTurns(g.id)>=g.turn)){startBattle({...base,mode:"replay",ff:0});return}
 startBattle({...base,mode:"turns",ff:seenTurns(g.id)});
 onlineWait(); // keep checking for the other player's move (or a forfeit) while the game is open
}
async function onlineSubmitPick(gid,turn,mySide,pick,t,seed){return apiSubmitPick(gid,turn,mySide,pick,t,seed)}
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
 if(!confirm(`Forfeit this game? ${game.names[1-game.mySide]} wins.`))return;
 try{await apiForfeit(game.gid,game.mySide);const d=await apiGame(game.gid);applyGameDoc(d);if(!busy)newTurn()}catch(e){toast(e.message,true)}
};
$("chClose").onclick=()=>$("chSheet").classList.add("hidden");
$("chSheet").addEventListener("click",e=>{if(e.target.id==="chSheet")$("chSheet").classList.add("hidden")});
$("onlineBtn").onclick=openOnline;
$("onBack").onclick=()=>show("draft");
$("onRefresh").onclick=()=>refreshOnline();
$("editBack").onclick=exitOnlineEdit;
