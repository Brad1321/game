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
// Battles are cached on the phone; each refresh only downloads battles newer than the last one seen.
async function apiState(){
 await uid();const code=me.code;
 return fbCall(async()=>{
  const [g,mine]=await Promise.all([FB.getDoc(D("groups",code)),FB.getDoc(D("groups",code,"players",me.player_id))]);
  if(!g.exists())throw new Error("This group no longer exists.");
  if(!mine.exists())throw new Error("You are not in this group any more. Join again with the invite code.");
  const ps=await FB.getDocs(FB.collection(fdb,"groups",code,"players"));
  const ck="ks_battles_"+code;let cache=read(ck,[]);if(!Array.isArray(cache))cache=[];
  const last=cache.length?Math.max(...cache.map(b=>b.t)):0;
  const bq=last?FB.query(FB.collection(fdb,"groups",code,"battles"),FB.where("createdAt",">",FB.Timestamp.fromMillis(last)),FB.orderBy("createdAt"),FB.limit(500))
               :FB.query(FB.collection(fdb,"groups",code,"battles"),FB.orderBy("createdAt"),FB.limit(2000));
  const nb=await FB.getDocs(bq);
  nb.docs.forEach(d=>{const x=d.data();if(!cache.some(c=>c.id===d.id))cache.push({id:d.id,t:toMs(x.createdAt),cu:x.challengerUid,du:x.defenderUid,cn:x.challengerName,dn:x.defenderName,ct:x.challengerTeam,dt:x.defenderTeam,s:x.seed,c:typeof x.choices==="string"?x.choices:null,f:!!x.forfeit,n:x.turns||0,w:x.winner,sv:x.survivors,v:x.appVersion})});
  cache.sort((a,b)=>a.t-b.t);write(ck,cache);
  const stat={};cache.forEach(b=>{
   const c=stat[b.cu]=stat[b.cu]||{w:0,l:0,d:0},d=stat[b.du]=stat[b.du]||{w:0,l:0,d:0};
   if(b.w===0){c.w++;d.l++}else if(b.w===1){d.w++;c.l++}else{c.d++;d.d++}
  });
  const players=ps.docs.map(d=>{const x=d.data(),s=stat[d.id]||{w:0,l:0,d:0};return{id:d.id,name:x.name,team:x.team,app_version:x.appVersion,wins:s.w,losses:s.l,draws:s.d}})
   .sort((a,b)=>b.wins-a.wins||a.losses-b.losses||a.name.localeCompare(b.name));
  const battles=cache.slice(-40).reverse().map(b=>({id:b.id,challenger_id:b.cu,defender_id:b.du,challenger_name:b.cn,defender_name:b.dn,challenger_team:b.ct,defender_team:b.dt,seed:b.s,choices:b.c,forfeit:b.f,turns:b.n,winner:b.w,survivors:b.sv,app_version:b.v,created_at:b.t}));
  return{group:{name:g.data().name,code},players,battles};
 });
}
async function apiSetTeam(team){
 const me_=await uid();
 return fbCall(async()=>{const b=FB.writeBatch(fdb);b.update(D("groups",me.code,"players",me_),{team,appVersion:APP_VERSION,updatedAt:FB.serverTimestamp()});await b.commit()});
}
// Reads both players' latest teams before a battle.
async function apiStartBattle(oppId){
 const me_=await uid();
 return fbCall(async()=>{
  const [a,o]=await Promise.all([FB.getDoc(D("groups",me.code,"players",me_)),FB.getDoc(D("groups",me.code,"players",oppId))]);
  if(!o.exists())throw new Error("That player has left the group.");
  const mine=a.data().team,theirs=o.data().team;
  if(!validTeam(mine))throw new Error("Set your team first.");
  if(!validTeam(theirs))throw new Error(`${o.data().name} hasn't set a team yet.`);
  return{mine,theirs,myName:a.data().name,opp:{id:oppId,name:o.data().name}};
 });
}
// Saves a finished battle: seed + every move choice, so anyone in the group can replay it exactly.
async function apiRecordBattle(r){
 const me_=await uid();
 return fbCall(async()=>{
  const b=FB.writeBatch(fdb);
  b.set(FB.doc(FB.collection(fdb,"groups",me.code,"battles")),{challengerUid:me_,defenderUid:r.opp.id,challengerName:r.myName,defenderName:r.opp.name,
   challengerTeam:r.mine,defenderTeam:r.theirs,seed:r.seed,choices:r.choices,turns:r.turns,forfeit:r.forfeit,winner:r.winner,survivors:r.survivors,appVersion:APP_VERSION,createdAt:FB.serverTimestamp()});
  await b.commit();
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
let me=read("ks_online",null),gstate=read("ks_online_state",null),onTab="join",onLoading=false,onError="";
const myRow=()=>gstate&&me?gstate.players.find(p=>p.id===me.player_id):null;
const validTeam=t=>Array.isArray(t)&&t.length===6&&t.every(n=>!!spById[n]);
function forget(){if(me)write("ks_battles_"+me.code,null);me=null;gstate=null;write("ks_online",null);write("ks_online_state",null)}
async function refreshOnline(quiet){
 if(!me||!onlineReady())return;
 onLoading=true;if(!quiet)renderOnline();
 try{gstate=await apiState();write("ks_online_state",gstate);onError=""}
 catch(e){onError=e.message;if(/not in this group|no longer exists/.test(e.message))forget()}
 onLoading=false;renderOnline();
}
function openOnline(){show("online");renderOnline();refreshOnline(true)}
/* ---------- Online: screens ---------- */
const minis=(t,cls="")=>`<div class="minis ${cls}">${(t||[]).map(n=>`<img src="${art(n)}" alt="${esc(n)}" title="${esc(n)}">`).join("")}</div>`;
function ago(ts){const s=(Date.now()-new Date(ts).getTime())/1000;if(s<60)return"just now";if(s<3600)return Math.floor(s/60)+"m ago";if(s<86400)return Math.floor(s/3600)+"h ago";return Math.floor(s/86400)+"d ago"}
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
 const g=gstate||{group:{name:me.group_name,code:me.code},players:[],battles:[]},mine=myRow(),myTeam=mine&&validTeam(mine.team)?mine.team:null;
 const friends=g.players.map((p,i)=>{
  const isMe=p.id===me.player_id,ok=validTeam(p.team),old=p.app_version&&p.app_version!==APP_VERSION;
  return `<div class="frow"><div class="rank">${i+1}</div><div class="fmain"><div class="fname">${esc(p.name)}${isMe?' <span class="tag">You</span>':""}${old&&!isMe?' <span class="tag warn">Older app</span>':""}</div><div class="wl">${p.wins}W · ${p.losses}L${p.draws?` · ${p.draws}D`:""}</div>${ok?minis(p.team):`<div class="wl">No team yet</div>`}</div>${isMe?"":`<button class="btn primary sm" data-fight="${p.id}" ${ok&&myTeam?"":"disabled"}>Battle</button>`}</div>`}).join("");
 const battles=g.battles.slice(0,20).map(x=>{
  const w=x.winner===0?x.challenger_name:x.defender_name,l=x.winner===0?x.defender_name:x.challenger_name;
  const line=x.forfeit?`<b>${esc(x.challenger_name)}</b> forfeited to <b>${esc(x.defender_name)}</b>`:x.winner<0?`<b>${esc(x.challenger_name)}</b> and <b>${esc(x.defender_name)}</b> drew`:`<b>${esc(w)}</b> beat <b>${esc(l)}</b>`;
  return `<div class="bat"><div class="fmain">${line}<div class="wl">${x.winner<0||x.forfeit?"":x.survivors+" left · "}${ago(x.created_at)}</div></div><button class="btn tint sm" data-replay="${x.id}">Replay</button></div>`}).join("");
 b.innerHTML=`
 <div class="ocard"><div class="row" style="justify-content:space-between;align-items:flex-start"><div><div class="lbl" style="margin:0">Group</div><h2 style="margin:2px 0 0">${esc(g.group.name)}</h2></div><button id="onShare" class="btn tint sm">Share code</button></div>
  <div class="codebox"><span class="lbl" style="margin:0">Invite code</span><span class="code">${esc(g.group.code)}</span></div></div>
 <div class="ocard"><div class="row" style="justify-content:space-between"><h3>Your team</h3><button id="onEdit" class="btn ${myTeam?"tint":"primary"} sm">${myTeam?"Change":"Set your team"}</button></div>
  ${myTeam?minis(myTeam,"lg"):`<p class="sub" style="margin:4px 0 0">Pick the 6 Pokémon your friends will battle against. You also fight with this team.</p>`}</div>
 <div class="ocard"><h3>Leaderboard</h3>${friends||'<p class="sub">Nobody here yet.</p>'}${g.players.length<2?`<p class="sub">Share the invite code so friends can join.</p>`:""}</div>
 <div class="ocard"><h3>Recent battles</h3>${battles||'<p class="sub" style="margin:0">No battles yet.</p>'}</div>
 ${onError?`<p class="err">${esc(onError)}</p>`:""}
 <p class="sub" style="text-align:center">Signed in as <b>${esc(me.player_name)}</b> · <button id="onLeave" class="linkbtn">Leave group</button></p>`;
 $("onShare").onclick=()=>shareCode(g.group);
 $("onEdit").onclick=editOnlineTeam;
 $("onLeave").onclick=leaveGroup;
 b.querySelectorAll("[data-fight]").forEach(x=>x.onclick=()=>battleFriend(x.dataset.fight));
 b.querySelectorAll("[data-replay]").forEach(x=>x.onclick=()=>replay(x.dataset.replay));
}
async function joinOrCreate(){
 const name=$("onName").value.trim();if(!name){onError="Enter your name";renderOnline();return}
 write("ks_myname",name);
 const btn=$("onGo");btn.disabled=true;btn.textContent="Connecting…";
 try{
  const r=onTab==="join"?await apiJoin($("onCode").value,name):await apiCreate($("onGroup").value,name);
  me=r;write("ks_online",me);onError="";gstate=null;
  await refreshOnline();
  if(!myRow()||!validTeam(myRow().team))toast(onTab==="create"?"Group created! Now set your team.":"You're in! Now set your team.");
 }catch(e){onError=e.message;renderOnline()}
}
async function shareCode(g){
 const text=`Join my Pokémon Showdown group "${g.name}" — invite code: ${g.code}`;
 try{if(navigator.share){await navigator.share({text});return}}catch{return}
 try{await navigator.clipboard.writeText(g.code);toast("Invite code copied")}catch{toast("Invite code: "+g.code)}
}
async function leaveGroup(){
 if(!confirm("Leave this group? Your wins and losses will be removed."))return;
 try{await apiLeave()}catch(e){toast(e.message,true);return}
 forget();renderOnline();
}

/* ---------- Online: editing my team (reuses the draft screen) ---------- */
let stash=null;
function editOnlineTeam(){
 stash={teams:[[...teams[0]],[...teams[1]]],active};
 draftMode="online";active=0;const mine=myRow();teams[0]=mine&&validTeam(mine.team)?[...mine.team]:[];teams[1]=[];
 $("search").value="";favOnly=false;typeFilter=null;buildChips();show("draft");buildGrid();renderDock();
}
function exitOnlineEdit(){
 draftMode="local";if(stash){teams[0]=stash.teams[0];teams[1]=stash.teams[1];active=stash.active;stash=null}
 buildGrid();renderDock();openOnline();
}
async function saveOnlineTeam(){
 const t=[...teams[0]];if(t.length!==6)return;
 const btn=$("cta");btn.disabled=true;btn.textContent="Saving…";
 try{await apiSetTeam(t);toast("Team saved — friends can battle it now");exitOnlineEdit()}
 catch(e){toast(e.message,true);renderDock()}
}

/* ---------- Online: battles ---------- */
let pendingRecord=null;
async function battleFriend(oppId){
 const btns=document.querySelectorAll("[data-fight]");btns.forEach(b=>b.disabled=true);
 let r;
 try{r=await apiStartBattle(oppId)}
 catch(e){toast(e.message,true);btns.forEach(b=>b.disabled=false);if(!$("battle").classList.contains("hidden"))leaveBattle();refreshOnline(true);return}
 const seed=newSeed();pendingRecord={...r,seed};
 startBattle({teams:[r.mine,r.theirs],seed,names:["You",r.opp.name],mode:"online",opp:r.opp});
}
// Called by the battle screen when an online battle ends (or is forfeited).
async function recordOnline(winner,survivors,forfeit){
 const r=pendingRecord;pendingRecord=null;if(!r)return;
 try{await apiRecordBattle({...r,choices:game.choices,turns:bs.turn-1,forfeit,winner,survivors});refreshOnline(true)}
 catch(e){toast(/refused/.test(e.message)?`Result not saved — ${r.opp.name} changed their team during the battle.`:"Result not saved: "+e.message,true)}
}
function replay(bid){
 const x=gstate&&gstate.battles.find(b=>b.id===bid);if(!x)return;
 if(!validTeam(x.challenger_team)||!validTeam(x.defender_team)){toast("This battle can't be replayed",true);return}
 if(typeof x.choices!=="string"||(x.app_version&&x.app_version!==APP_VERSION)){toast("This battle was recorded on a different app version, so it can't be replayed.",true);return}
 const youC=me&&x.challenger_id===me.player_id,youD=me&&x.defender_id===me.player_id;
 startBattle({teams:[x.challenger_team,x.defender_team],seed:Number(x.seed),names:[youC?"You":x.challenger_name,youD?"You":x.defender_name],mode:"replay",choices:x.choices,forfeit:x.forfeit,winner:x.winner});
}
$("onlineBtn").onclick=openOnline;
$("onBack").onclick=()=>show("draft");
$("onRefresh").onclick=()=>refreshOnline();
$("editBack").onclick=exitOnlineEdit;
