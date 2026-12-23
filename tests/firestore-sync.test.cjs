// Regression tests for the actual inline persistence code. No Firebase credentials or network.
const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const html=fs.readFileSync('index.html','utf8');
function section(start,end){
  const a=html.indexOf(start), b=html.indexOf(end,a);
  assert.ok(a>=0&&b>a,'missing section '+start);
  return html.slice(a,b);
}
test('all inline classic scripts parse',()=>{
  let count=0;
  for(const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
    if(/\bsrc\s*=/.test(match[1])||/type\s*=\s*["'](?:application\/ld\+json|module)/i.test(match[1]))continue;
    new vm.Script(match[2]);count++;
  }
  assert.ok(count>0);
});
const clone=x=>JSON.parse(JSON.stringify(x));
const makeState=()=>({APP_PIN:'test',employees:[{vn:'Test'}],entries:[{ma:0}],fotos:[],firma:{name:'Test'},baustellen:[{name:'Testprojekt'}],timers:{},protokolle:[],komponentenDB:{module:[],wr:[],speicher:[],zsk:[],material:[],wallbox:[],geschosse:[]},arbeitsberichte:[],dokumente:[]});
function harness({local=null,server=makeState()}={}){
  const cache=new Map();
  if(local)cache.set('data',JSON.stringify(local));
  const h={server:clone(server),writes:0,listener:null,failStorage:false,cache};
  const snap=(data,meta={})=>({exists:data!==null,data:()=>clone(data),metadata:{fromCache:false,hasPendingWrites:false,...meta}});
  const ref={onSnapshot:(opts,fn)=>{h.listener=fn;},get:async()=>snap(h.server)};
  ref.firestore={runTransaction:async fn=>{
    let update=null;
    await fn({get:async()=>snap(h.server),update:(_,data)=>{update=clone(data);}});
    if(update){h.server={...h.server,...update};h.writes++;}
  }};
  const ctx=vm.createContext({...makeState(),employees:[],entries:[],baustellen:[],
    STORAGE_KEY:'data',recoveryStorageKey:'recovery',localSavedAt:null,localRecordFound:false,
    cloudBaseline:null,cloudConflict:'',cloudSynced:false,cloudWriteInFlight:false,
    firebaseReady:false,pendingCloudPush:false,applyingSnapshot:false,isOnline:true,
    lastCloudSyncAt:null,lastCloudSavedAt:null,docRef:null,cloudProtDraft:null,cloudBerichtDraft:null,
    editingBerichtIdx:-1,FIREBASE_CONFIG:{},COMPANY_ID:'test',
    firebase:{initializeApp(){},firestore:()=>({collection:()=>({doc:()=>ref})})},
    isFirebaseConfigured:()=>true,updateCloudBadge(){},refreshAll(){},console:{warn(){}},
    localStorage:{getItem:k=>cache.get(k)||null,setItem:(k,v)=>{if(h.failStorage)throw Error('quota');cache.set(k,v);}}
  });
  vm.runInContext(section('var SYNC_FIELDS=','function refreshAll(){')+section('function initFirebase(){','// ============ START ============'),ctx);
  ctx.loadLocal();ctx.initFirebase();
  h.ctx=ctx;h.emit=(data=h.server,meta={})=>h.listener(snap(data,meta));return h;
}
test('server confirmed startup loads data without writing',()=>{
  const h=harness();h.emit();assert.equal(h.ctx.employees.length,1);assert.equal(h.writes,0);assert.equal(h.ctx.cloudSynced,true);
});
test('cache and pending write snapshots do not establish baseline',()=>{
  const h=harness();h.emit(h.server,{fromCache:true});h.emit(h.server,{hasPendingWrites:true});assert.equal(h.ctx.cloudSynced,false);assert.equal(h.writes,0);
});
test('missing server document cannot be created automatically',async()=>{
  const h=harness({server:null});h.emit();assert.equal(await h.ctx.pushToCloud(),false);assert.equal(h.writes,0);
});
test('local/remote mismatch on startup preserves local copy',async()=>{
  const local=makeState();const server=makeState();server.employees=[];server.baustellen=[];
  const h=harness({local,server});h.emit();assert.equal(h.ctx.employees.length,1);assert.equal(h.ctx.cloudSynced,false);assert.equal(await h.ctx.pushToCloud(),false);assert.equal(h.writes,0);
});
test('ordinary transaction saves and retains unrelated draft fields',async()=>{
  const h=harness({server:{...makeState(),protDraft:{value:1}}});h.emit();
  h.ctx.entries.push({ma:0,tag:'test'});assert.equal(await h.ctx.saveData(),true);
  assert.equal(h.server.entries.length,2);assert.equal(h.server.protDraft.value,1);assert.equal(h.writes,1);assert.ok(h.cache.has('recovery'));
});
test('remote modification rejects stale client write',async()=>{
  const h=harness();h.emit();h.server.entries.push({ma:0,tag:'other'});
  h.ctx.entries.push({ma:0,tag:'local'});assert.equal(await h.ctx.saveData(),false);assert.equal(h.writes,0);assert.equal(h.server.entries[1].tag,'other');
});
test('whole-list clearing rejected in either direction',async()=>{
  const h=harness();h.emit();h.ctx.employees=[];assert.equal(await h.ctx.saveData(),false);assert.equal(h.writes,0);
  const j=harness();j.emit();j.server.baustellen=[];j.emit();assert.equal(j.ctx.baustellen.length,1);assert.equal(j.ctx.cloudSynced,false);
});
test('failed local backup prevents cloud write',async()=>{
  const h=harness();h.emit();h.failStorage=true;h.ctx.entries.push({ma:0,tag:'test'});
  assert.equal(await h.ctx.saveData(),false);assert.equal(h.writes,0);
});
test('offline changes never automatically overwrite server',async()=>{
  const h=harness();h.emit();h.ctx.isOnline=false;h.ctx.entries.push({ma:0,tag:'offline'});
  assert.equal(await h.ctx.saveData(),false);assert.equal(h.writes,0);
  h.server.entries.push({ma:0,tag:'remote'});h.ctx.isOnline=true;h.emit();
  assert.equal(h.ctx.cloudSynced,false);assert.equal(h.writes,0);
});
test('leaving the page on a fresh device before the first snapshot stores nothing',()=>{
  const h=harness();
  Object.assign(h.ctx,{document:{getElementById:()=>null,querySelector:()=>null},window:{scrollY:0},saveNavigationState(){}});
  vm.runInContext(section('function saveBeforePageLeave(){',"window.addEventListener('pagehide'"),h.ctx);
  h.ctx.employees=[{vn:'Beispiel'}];h.ctx.entries=[];h.ctx.baustellen=[];
  h.ctx.saveBeforePageLeave();assert.ok(!h.cache.has('data'));
  h.emit();assert.equal(h.ctx.cloudSynced,true);assert.equal(h.ctx.entries.length,1);assert.equal(h.writes,0);
});
