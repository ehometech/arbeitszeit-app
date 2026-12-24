const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {test}=require('node:test');
const html=fs.readFileSync('index.html','utf8');
const section=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i);assert.ok(i>=0&&j>i,a);return html.slice(i,j);};
const ctx=vm.createContext({});
vm.runInContext(section('function impNorm','function impEl'),ctx);
vm.runInContext(section('var TRASH_LISTS=','function restoreTrash(id)').replace(/function toTrash[\s\S]*?\n}\n/,''),ctx);
const plain=x=>JSON.parse(JSON.stringify(x));
const current=()=>({employees:[{vn:'Test',nl:'Alt',pin:'9999'}],baustellen:[{name:'P1'}],entries:[],arbeitsberichte:[]});
const file={employees:[{vn:'Anna',nl:'Eins'},{vn:'Bert',nl:'Zwei'}],baustellen:[{name:'p1 '},{name:'P2'}],
  entries:[{ma:1,dat:'2026-01-02',typ:'arbeit',start:'08:00',end:'16:00',h:8},{ma:1,dat:'2026-01-02',typ:'arbeit',start:'08:00',end:'16:00',h:8}],
  arbeitsberichte:[{id:1,datum:'2026-01-02',baustelle:'P2',mitarbeiterIds:[0,1],zeiten:[{ma:1}]}]};
const run=(cur,data,pick)=>{const plan=ctx.buildImportPlan(cur,data);const sel={};
  Object.values(plan).slice(1).flat().forEach(x=>{if(!pick||pick(x))sel[x.id]=true;});
  return plain(ctx.applyImportPlan(cur,plan,sel));};
test('merge adds only missing records and remaps employee indices',()=>{
  const cur=current(),before=plain(cur),out=run(cur,file);
  assert.deepEqual(plain(cur),before);
  assert.deepEqual(out.added,{employees:2,projects:1,entries:1,reports:1,fotos:0,protokolle:0,dokumente:0});
  assert.equal(out.employees[0].pin,'9999');
  assert.equal(out.employees[out.entries[0].ma].vn,'Bert');
  assert.deepEqual(out.arbeitsberichte[0].mitarbeiterIds,[1,2]);
});
test('importing the same file twice adds nothing',()=>{
  const once=run(current(),file);const twice=run(once,file);
  assert.deepEqual(twice.added,{employees:0,projects:0,entries:0,reports:0,fotos:0,protokolle:0,dokumente:0});
});
test('a single selected time entry brings only its employee',()=>{
  const out=run(current(),file,x=>x.id==='en0');
  assert.deepEqual(out.added,{employees:1,projects:0,entries:1,reports:0,fotos:0,protokolle:0,dokumente:0});
  assert.equal(out.employees[1].vn,'Bert');
});
test('trash restore is additive and idempotent',()=>{
  const state={entries:[{a:1}],arbeitsberichte:[],baustellen:[],fotos:[],protokolle:[],dokumente:[]};
  const daten={entries:[{a:1},{a:2}]};ctx.restoreTrashData(state,daten);ctx.restoreTrashData(state,daten);
  assert.deepEqual(plain(state.entries),[{a:1},{a:2}]);
});
test('photos, protocols and documents are merged once with remapped employees',()=>{
  const data={...file,fotos:[{ma:1,url:'u1'}],protokolle:[{id:5,nr:'P-1'}],dokumente:[{ma:1,name:'a.pdf',url:'u2'}]};
  const once=run(current(),data);
  assert.equal(once.employees[once.fotos[0].ma].vn,'Bert');
  assert.equal(once.protokolle.length,1);assert.equal(once.dokumente.length,1);
  const twice=run(once,data);assert.equal(twice.added.fotos+twice.added.protokolle+twice.added.dokumente,0);
});
