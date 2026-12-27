'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {randomUUID}=require('node:crypto');
const Y=require('../modules/yarn-warehouse');
const Plans=require('../modules/yarn-issue-plans');
const Moves=require('../modules/yarn-move-actions');
test('plan obejmuje częściowe wydania z wielu LOT-ów i pozostaje aktywny do zamknięcia',()=>{
 const db=new DatabaseSync(':memory:');try{
  db.exec("CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT,active INTEGER); INSERT INTO users VALUES(1,'Kierownik',1),(2,'Magazynier',1)");
  Y.init(db);
  for(const lot of ['L1','L2'])Y.receive(db,{yarn:'PA 22',kind:'cone',qty:10,kg:100,lot},1);
  const post=(path,form,user={id:path==='create'?1:2})=>Plans.handle({db,p:'/magazyn-przedzy/plans/'+path,req:{method:'POST',user},res:{},form,redirect(){}},Y);
  post('create',{token:randomUUID(),recipient:2,lines:JSON.stringify([{stock_id:1,machine:'M1',qty:8,purpose:'Snucie',note:'Zmieszać partie'}])});
  assert.equal(Plans.count(db,{id:2}),1);
  const render=()=>Plans.render(db,{session:{csrf:'x'},user:{id:2}},Y);
  assert.match(render(),/class="yw-plan-summary is-pending"/);
  const line=db.prepare('SELECT * FROM yw_issue_plan_lines').get();
  const token=randomUUID(),form={plan_id:line.plan_id,line_id:line.id,token,lots:JSON.stringify([{stock_id:1,qty:3,kg:30},{stock_id:2,qty:2,kg:20}])};
  assert.throws(()=>post('issue',form,{id:1}),/kierownik/);
  assert.throws(()=>post('complete',{plan_id:line.plan_id},{id:1}),/kierownik/);
  post('issue',form);post('issue',form);
  assert.deepEqual(db.prepare('SELECT DISTINCT purpose FROM yw_moves').all().map(r=>r.purpose),['Snucie']);
  assert.match(db.prepare('SELECT note FROM yw_moves LIMIT 1').get().note,/Zmieszać partie/);
  assert.equal(Y.stocks(db)[0].available_qty,7);assert.equal(Y.stocks(db)[1].available_qty,8);
  assert.equal(Plans.count(db,{id:2}),1);
  const bad={...form,token:randomUUID(),lots:JSON.stringify([{stock_id:1,qty:1,kg:10},{stock_id:2,qty:99,kg:10}])};
  assert.throws(()=>post('issue',bad));
  assert.equal(Y.stocks(db)[0].available_qty,7);
  post('complete',{plan_id:line.plan_id});assert.equal(Plans.count(db,{id:2}),0);
  assert.match(render(),/class="yw-plan-summary"/);assert.doesNotMatch(render(),/class="yw-plan-summary is-pending"/);
 }finally{db.close();}
});
test('plan wybiera konkretne partie i pozwala mieszać przędze bez zmiany stanów',()=>{
 const db=new DatabaseSync(':memory:');try{
  db.exec("CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT,active INTEGER); INSERT INTO users VALUES(1,'Kierownik',1),(2,'Magazynier',1)");
  Y.init(db);
  Y.receive(db,{yarn:'PA 22',kind:'cone',qty:300,kg:900,lot:'L1'},1);
  Y.receive(db,{yarn:'PES 76',kind:'cone',qty:250,kg:1000,lot:'L2'},1);
  const create=lines=>Plans.handle({db,p:'/magazyn-przedzy/plans/create',req:{method:'POST',user:{id:1}},res:{},form:{token:randomUUID(),recipient:2,lines:JSON.stringify(lines)},redirect(){}},Y);
  create([{stock_id:1,machine:'S1',qty:200,kg:600},{stock_id:2,machine:'S1',qty:200,kg:800}]);
  const lines=db.prepare('SELECT * FROM yw_issue_plan_lines ORDER BY id').all();
  assert.deepEqual(lines.map(l=>[l.stock_id,l.qty]),[[1,200],[2,200]]);
  assert.match(lines[0].source_label,/L1/);assert.match(lines[1].source_label,/L2/);
  assert.deepEqual(Y.stocks(db).map(s=>s.available_qty),[300,250]);
  assert.throws(()=>create([{stock_id:1,machine:'S1',qty:200},{stock_id:1,machine:'S1',qty:200}]),/przekracza/);
  assert.throws(()=>create([{stock_id:999,machine:'S1',qty:1}]),/dostępną partię/);
 }finally{db.close();}
});
test('planowanie otwiera pop-up w Wydaniach bez osobnej strony',()=>{
 const db=new DatabaseSync(':memory:');try{
  db.exec("CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT,active INTEGER); INSERT INTO users VALUES(1,'Kierownik',1),(2,'Kamil Rodziewicz',1)");
  Y.init(db);let html='';
  Y.handle({db,p:'/magazyn-przedzy',req:{method:'GET',session:{csrf:'x'},user:{id:1,role:'admin'}},res:{},
   url:new URL('http://localhost/magazyn-przedzy?tab=moves'),send:(a,b,c,body)=>html=body,getFlashes:()=>[]});
  assert.match(html,/data-plan-open-create/);assert.match(html,/<dialog[^>]*data-plan-create-dialog/);
  assert.match(html,/data-plan-issue-dialog/);assert.doesNotMatch(html,/Zaplanuj wydanie \/ Plany wydań/);
  let destination='';Plans.handle({db,p:'/magazyn-przedzy/plans',req:{method:'GET'},res:{},redirect:(a,b,url)=>destination=url},Y);
  assert.match(destination,/tab=moves/);
 }finally{db.close();}
});
test('edycja, usunięcie i wznowienie planu zachowują rzeczywiste wydania',()=>{
 const db=new DatabaseSync(':memory:');try{
  db.exec("CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT,active INTEGER); INSERT INTO users VALUES(1,'Autor',1),(2,'Magazynier',1),(3,'Inny',1)");
  Y.init(db);Y.receive(db,{yarn:'PA 22',kind:'cone',qty:300,kg:900,lot:'L1'},1);
  const post=(path,form,user={id:1})=>Plans.handle({db,p:'/magazyn-przedzy/plans/'+path,req:{method:'POST',user},res:{},form,redirect(){}},Y);
  post('create',{token:randomUUID(),recipient:2,lines:JSON.stringify([{stock_id:1,machine:'S1',qty:200}])});
  let plan=Plans.list(db)[0];const line=plan.lines[0];
  const edit={plan_id:plan.id,version:plan.version,recipient:2,lines:JSON.stringify([{line_id:line.id,stock_id:1,machine:'S2',qty:200,note:'Pilne'}])};
  assert.throws(()=>post('edit',edit,{id:3}),/uprawnień/);post('edit',edit);
  assert.throws(()=>post('edit',edit),/zmieniony/);
  plan=Plans.list(db)[0];assert.equal(plan.lines[0].machine,'S2');
  post('issue',{plan_id:plan.id,line_id:line.id,token:randomUUID(),lots:JSON.stringify([{stock_id:1,qty:200,kg:600}])},{id:2});
  plan=Plans.list(db)[0];
  post('edit',{plan_id:plan.id,version:plan.version,recipient:2,lines:JSON.stringify([{line_id:line.id,stock_id:1,machine:'S3',qty:200,note:'Zmiana planu'}])});
  assert.equal(db.prepare('SELECT destination FROM yw_moves').get().destination,'S2');
  post('complete',{plan_id:plan.id},{id:2});assert.equal(Plans.count(db,{id:2}),0);
  const move=db.prepare('SELECT * FROM yw_moves').get();
  const cancel=()=>Y.handle({db,p:'/magazyn-przedzy/cancel-move',req:{method:'POST',session:{csrf:'x'},user:{id:2}},res:{},form:{id:move.id,version:Moves.version(move)},redirect(){}});
  cancel();assert.equal(Y.stocks(db)[0].available_qty,300);assert.equal(Plans.count(db,{id:2}),1);
  plan=Plans.list(db)[0];assert.equal(plan.lines[0].issued_qty,0);
  post('issue',{plan_id:plan.id,line_id:line.id,token:randomUUID(),lots:JSON.stringify([{stock_id:1,qty:100,kg:300}])},{id:2});
  plan=Plans.list(db)[0];
  assert.throws(()=>post('delete',{plan_id:plan.id,version:plan.version}, {id:1}),/Potwierdź/);
  post('delete',{plan_id:plan.id,version:plan.version,confirm:'1'});
  assert.equal(Plans.list(db).length,0);assert.equal(Plans.count(db,{id:2}),0);assert.equal(Y.stocks(db)[0].available_qty,200);
  assert.equal(db.prepare('SELECT count(*) n FROM yw_moves WHERE cancelled=0').get().n,1);
 }finally{db.close();}
});
test('zakończony plan znika z listy po pięciu dniach, historia pozostaje',()=>{
 const db=new DatabaseSync(':memory:');try{
  db.exec("CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT,active INTEGER); INSERT INTO users VALUES(1,'Autor',1)");Y.init(db);
  Y.receive(db,{yarn:'PA 22',kind:'cone',qty:10,kg:50,lot:'L1'},1);
  const post=(path,form)=>Plans.handle({db,p:'/magazyn-przedzy/plans/'+path,req:{method:'POST',user:{id:1}},res:{},form,redirect(){}},Y);
  post('create',{token:randomUUID(),recipient:1,lines:JSON.stringify([{stock_id:1,machine:'S1',qty:2}])});
  const p=Plans.list(db)[0];post('issue',{plan_id:p.id,line_id:p.lines[0].id,token:randomUUID(),lots:JSON.stringify([{stock_id:1,qty:2,kg:10}])});
  post('complete',{plan_id:p.id});db.exec("UPDATE yw_moves SET date=date('now','-6 days')");
  assert.equal(Plans.list(db).length,0);assert.equal(db.prepare('SELECT count(*) n FROM yw_issue_plans').get().n,1);
  assert.equal(Y.stocks(db)[0].available_qty,8);
 }finally{db.close();}
});
