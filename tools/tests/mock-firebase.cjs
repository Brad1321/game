// Minimal stand-in for the Firebase Auth + Firestore emulators (REST), enough for firestore/lite + anonymous auth.
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=process.argv[2],PORT=8790;
const docs=new Map(); // full name -> {fields, createTime, updateTime}
let last=0;const now=()=>{last=Math.max(Date.now(),last+1);return new Date(last).toISOString()};
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const uidOf=req=>{const a=req.headers.authorization||'';const t=a.replace(/^Bearer\s+/,'');try{return JSON.parse(Buffer.from(t.split('.')[1],'base64url')).user_id}catch{return null}};
function decode(v){if(!v)return null;if('nullValue'in v)return null;if('booleanValue'in v)return v.booleanValue;if('integerValue'in v)return Number(v.integerValue);if('doubleValue'in v)return v.doubleValue;if('timestampValue'in v)return{ts:v.timestampValue};if('stringValue'in v)return v.stringValue;if('arrayValue'in v)return(v.arrayValue.values||[]).map(decode);if('mapValue'in v){const o={};for(const[k,x]of Object.entries(v.mapValue.fields||{}))o[k]=decode(x);return o}return null}
const cmp=(a,b)=>{const ka=a&&a.timestampValue?Date.parse(a.timestampValue):decode(a),kb=b&&b.timestampValue?Date.parse(b.timestampValue):decode(b);return ka<kb?-1:ka>kb?1:0};
const rel=n=>n.split('/documents/')[1];
function deny(res,msg){res.writeHead(403,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'});res.end(JSON.stringify({error:{code:403,status:'PERMISSION_DENIED',message:msg}}))}
const log=[],queryLog=[];
// A few of the security rules, enough to catch the app writing something the real rules would refuse.
function checkWrite(w,uid,pending){
 const name=w.update?w.update.name:w.delete,p=rel(name).split('/');
 if(!uid)return'not signed in';
 const isMember=code=>docs.has(name.split('/documents/')[0]+`/documents/groups/${code}/players/${uid}`);
 if(p.length===2&&p[0]==='groups'){if(!w.update||docs.has(name))return'groups are create-only';if(!/^[A-HJ-NP-Z2-9]{6}$/.test(p[1]))return'bad code';const f=w.update.fields;if(decode(f.createdBy)!==uid)return'createdBy';return null}
 if(p[2]==='names'){if(w.delete){const d=docs.get(name);return d&&decode(d.fields.uid)===uid?null:'not your name'}if(docs.has(name))return'name exists (update denied)';return decode(w.update.fields.uid)===uid?null:'uid mismatch'}
 if(p[2]==='players'){if(p[3]!==uid)return'not your player doc';if(w.delete)return null;
  if(!docs.has(name)){const nk=decode(w.update.fields.nameKey),nd=pending.get(name.replace(/players\/.*/,'names/'+nk))||docs.get(name.replace(/players\/.*/,'names/'+nk));if(!nd||decode(nd.fields.uid)!==uid)return'name not reserved';if(w.update.fields.team&&!('nullValue'in w.update.fields.team))return'team must start null';return null}
  const keys=(w.updateMask&&w.updateMask.fieldPaths)||[];if(keys.some(k=>!['name','nameKey','appVersion','updatedAt'].includes(k)))return'player field: '+keys;if(keys.includes('name')){const nk=decode(w.update.fields.nameKey),np=name.replace(/players\/.*/,'names/'+nk),nd=pending.get(np)||docs.get(np);if(!nd||decode(nd.fields.uid)!==uid)return'rename: name not reserved';if(nk!==decode(w.update.fields.name).toLowerCase())return'nameKey'}if(!keys.includes('team'))return null;const t=decode(w.update.fields.team);return Array.isArray(t)&&t.length===6?null:'team size'}
 if(p[2]==='battles'){if(!isMember(p[1]))return'not member';const f=w.update.fields,base=name.split('/documents/')[0]+`/documents/groups/${p[1]}/players/`;
  if(decode(f.challengerUid)!==uid)return'challenger';const opp=docs.get(base+decode(f.defenderUid)),mine=docs.get(base+uid);if(!opp)return'no defender';
  if(JSON.stringify(decode(f.challengerTeam))!==JSON.stringify(decode(mine.fields.team)))return'challenger team mismatch';
  if(JSON.stringify(decode(f.defenderTeam))!==JSON.stringify(decode(opp.fields.team)))return'defender team mismatch';
  if(![-1,0,1].includes(decode(f.winner)))return'winner';return null}
 if(p[2]==='games'&&p.length===4){const gname=name,cur=docs.get(gname),f=w.update?w.update.fields:null;if(!isMember(p[1]))return'not member';if(!f)return'no delete';
  if(!cur){if(decode(f.a)!==uid||decode(f.b)===uid)return'game a/b';if(decode(f.status)!=='waiting'||decode(f.choices)!=='')return'game init';if(decode(f.live)!==true||typeof decode(f.legends)!=='boolean')return'live/legends on create';const lp=gname+'/lineups/'+uid;if(!pending.has(lp)&&!docs.has(lp))return'creator lineup missing';return null}
  const cf=cur.fields,keys=(w.updateMask&&w.updateMask.fieldPaths)||[],st=decode(cf.status),ns=f.status?decode(f.status):st,me=uid===decode(cf.a)?'a':uid===decode(cf.b)?'b':null;if(!me)return'not a player';
  if(keys.some(k=>!['status','live','choices','turn','pa','pb','winner','survivors','forfeitBy','updatedAt'].includes(k)))return'game immutable field: '+keys.join(',');
  {const merged={...cf,...f};if(decode(merged.live)!==['waiting','active'].includes(decode(merged.status)))return'live flag wrong for '+decode(merged.status)}
  if(f.choices&&decode(f.choices).length<decode(cf.choices).length)return'choices shrank';
  if(st==='waiting'&&me==='b'&&(ns==='declined'||(ns==='active'&&(pending.has(gname+'/lineups/'+uid)||docs.has(gname+'/lineups/'+uid)))))return null;
  if(st==='waiting'&&me==='a'&&ns==='cancelled')return null;
  if(st==='active'&&['active','done'].includes(ns))return null;
  return'bad game transition '+st+'->'+ns+' by '+me}
 if(p[4]==='lineups'){if(p[5]!==uid)return'not your lineup';if(docs.has(name))return'lineup locked';const gd=docs.get(name.split('/lineups/')[0]);if(gd&&decode(gd.fields.status)!=='waiting')return'game not waiting';const t=decode(w.update.fields.team);return Array.isArray(t)&&t.length===6?null:'team size'}
 return'unknown path';
}
http.createServer(async(req,res)=>{
 const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'*'};
 if(req.method==='OPTIONS'){res.writeHead(204,cors);return res.end()}
 let body='';for await(const c of req)body+=c;let J={};try{J=body?JSON.parse(body):{}}catch{}
 if(req.url.includes('/securetoken.googleapis.com/v1/token')){const rt=new URLSearchParams(body).get('refresh_token')||'',id=rt.slice(1),t=Math.floor(Date.now()/1000);queryLog.push('TOKEN '+id);
  const tok=b64({alg:'none',typ:'JWT'})+'.'+b64({iss:'x',aud:'demo',user_id:id,sub:id,iat:t,exp:t+3600,auth_time:t,firebase:{sign_in_provider:'anonymous',identities:{}}})+'.';
  res.writeHead(200,{...cors,'Content-Type':'application/json'});return res.end(JSON.stringify({access_token:tok,id_token:tok,expires_in:'3600',refresh_token:rt,user_id:id,token_type:'Bearer'}))}
 const send=o=>{res.writeHead(200,{...cors,'Content-Type':'application/json'});res.end(JSON.stringify(o))};
 const u=req.url.split('?')[0];
 if(u.includes('accounts:signUp')){const id='u'+Math.random().toString(36).slice(2,12),t=Math.floor(Date.now()/1000);
  return send({kind:'identitytoolkit#SignupNewUserResponse',idToken:b64({alg:'none',typ:'JWT'})+'.'+b64({iss:'x',aud:'demo',user_id:id,sub:id,iat:t,exp:t+3600,auth_time:t,firebase:{sign_in_provider:'anonymous',identities:{}}})+'.',refreshToken:'r'+id,expiresIn:'3600',localId:id})}
 if(u.includes('accounts:lookup')){const id=JSON.parse(Buffer.from((J.idToken||'').split('.')[1]||'','base64url')||'{}').user_id;return send({users:[{localId:id,providerUserInfo:[],lastLoginAt:String(Date.now()),createdAt:String(Date.now())}]})}
 const uid=uidOf(req);
 if(u.endsWith(':batchGet')){let denied=null;const dn=(r,m)=>{denied=denied||m;return null};const out=J.documents.map(n=>{const d=docs.get(n);
   const p=rel(n).split('/');if(p[2]==='players'&&p[3]!==uid&&!docs.has(n.replace(/players\/.*/,'players/'+uid)))return dn(res,'read players: not member');
   if(p[2]==='games'){const gd=docs.get(n.split('/lineups/')[0]);const gf=gd&&gd.fields;
    if(p.length===4&&gf&&decode(gf.a)!==uid&&decode(gf.b)!==uid){log.push('DENY read game '+p[3]);return dn(res,'read game: not a player')}
    if(p[4]==='lineups'&&p[5]!==uid&&!(gf&&(decode(gf.a)===uid||decode(gf.b)===uid)&&['active','done'].includes(decode(gf.status)))){log.push('DENY read lineup '+p[3]+' '+p[5]);return dn(res,'read lineup')}}
   return d?{found:{name:n,...d},readTime:now()}:{missing:n,readTime:now()}}).filter(Boolean);return denied?deny(res,denied):send(out)}
 if(u.endsWith(':runQuery')){const parent=decodeURIComponent(u.split('/v1/')[1].replace(/:runQuery$/,'')),q=J.structuredQuery,coll=q.from[0].collectionId,prefix=parent+'/'+coll+'/';
  const code=rel(prefix).split('/')[1];if(!docs.has(parent.split('/documents/')[0]+`/documents/groups/${code}/players/${uid}`))return deny(res,'list: not member');
  let rows=[...docs].filter(([n])=>n.startsWith(prefix)&&!n.slice(prefix.length).includes('/')).map(([n,d])=>({name:n,...d}));
  const fl=q.where?(q.where.compositeFilter?q.where.compositeFilter.filters.map(x=>x.fieldFilter):[q.where.fieldFilter]):[];
  for(const f of fl){rows=rows.filter(r=>{const c=cmp(r.fields[f.field.fieldPath],f.value);return f.op==='GREATER_THAN'?c>0:f.op==='EQUAL'?c===0:true})}
  queryLog.push(rel(prefix)+' '+fl.map(f=>f.field.fieldPath+'='+JSON.stringify(decode(f.value))).join('&')+' -> '+rows.length);
  (q.orderBy||[]).slice().reverse().forEach(o=>rows.sort((a,b)=>cmp(a.fields[o.field.fieldPath],b.fields[o.field.fieldPath])*(o.direction==='DESCENDING'?-1:1)));
  if(q.limit)rows=rows.slice(0,q.limit.value||q.limit);
  return send(rows.length?rows.map(r=>({document:r,readTime:now()})):[{readTime:now()}])}
 if(u.endsWith(':commit')){const t=now(),pending=new Map();
  const fail=m=>{res.writeHead(400,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'});res.end(JSON.stringify({error:{code:400,status:'FAILED_PRECONDITION',message:m}}))};
  for(const w of J.writes){const name=w.update?w.update.name:w.delete||w.verify;
   if(w.currentDocument&&w.currentDocument.updateTime&&(!docs.has(name)||Date.parse(docs.get(name).updateTime)!==Date.parse(w.currentDocument.updateTime.replace(/(\.\d{3})\d*Z$/,'$1Z')))){log.push('CONFLICT '+rel(name));return fail('stale')}
   if(w.currentDocument&&'exists'in w.currentDocument&&w.currentDocument.exists!==docs.has(name))return w.verify?fail('exists'):deny(res,'precondition');
   if(w.verify)continue;
   const err=checkWrite(w,uid,pending);if(err){log.push('DENY '+rel(name)+' '+err);return deny(res,err)}
   if(w.update){const f={...(w.updateMask&&docs.has(name)?docs.get(name).fields:{})};for(const[k,v]of Object.entries(w.update.fields||{}))f[k]=v;
    (w.updateTransforms||[]).forEach(tr=>{if(tr.setToServerValue)f[tr.fieldPath]={timestampValue:t}});pending.set(name,{fields:f})}}
  for(const w of J.writes){if(w.verify)continue;const name=w.update?w.update.name:w.delete;if(w.delete)docs.delete(name);else docs.set(name,{fields:pending.get(name).fields,createTime:docs.get(name)?.createTime||t,updateTime:t})}
  return send({writeResults:J.writes.filter(w=>!w.verify).map(()=>({updateTime:t})),commitTime:t})}
 if(u==='/__challenge'){const pl=[...docs.keys()].find(n=>/\/players\/u/.test(n)&&!n.endsWith('/ufriend'));if(!pl)return send({error:'no player'});
  const base=pl.split('/players/')[0],to=pl.split('/').pop(),t=now(),S=v=>({stringValue:v}),N={nullValue:null},T={timestampValue:t},gid='g'+Date.now();
  docs.set(base+'/players/ufriend',{fields:{name:S('Steamy Boy'),nameKey:S('steamy boy'),team:N,appVersion:S('5.0'),joinedAt:T,updatedAt:T},createTime:t,updateTime:t});
  docs.set(base+'/games/'+gid,{fields:{a:S('ufriend'),b:S(to),aName:S('Steamy Boy'),bName:S('Tall Guy'),mode:S('turns'),legends:{booleanValue:false},live:{booleanValue:true},status:S('waiting'),seed:{integerValue:'7'},choices:S(''),turn:{integerValue:'0'},pa:N,pb:N,winner:N,survivors:{integerValue:'0'},forfeitBy:N,appVersion:S('5.0'),createdAt:T,updatedAt:T},createTime:t,updateTime:t});return send({gid,to})}
 if(u==='/__log')return send(log);if(u==='/__queries')return send(queryLog.splice(0));
 if(u==='/__docs')return send([...docs.keys()].map(rel));
 let f=decodeURIComponent(u);if(f==='/')f='/index.html';
 if(f==='/config.js'){res.writeHead(200,{'Content-Type':'text/javascript'});return res.end(`window.SHOWDOWN_CONFIG={firebase:{apiKey:"test",authDomain:"demo.firebaseapp.com",projectId:"demo-showdown",appId:"1:1:web:1"},emulator:"${process.env.EMU_HOST||"localhost:"+PORT}",globalGroup:"PKMN26",suggestedNames:["Tall Guy","Steamy Boy","Sammy Spenny"]}`)}
 fs.readFile(path.join(ROOT,f),(e,d)=>{if(e){res.writeHead(404);return res.end()}res.writeHead(200,{'Content-Type':{'.html':'text/html','.webp':'image/webp','.js':'text/javascript'}[path.extname(f)]||'application/octet-stream'});res.end(d)});
}).listen(PORT,()=>console.log('mock up'));
