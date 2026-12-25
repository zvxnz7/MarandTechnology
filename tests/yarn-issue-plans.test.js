'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {randomUUID}=require('node:crypto');
const Y=require('../modules/yarn-warehouse');
const Plans=require('../modules/yarn-issue-plans');
test('plan obejmuje częściowe wydania z wielu LOT-ów i pozostaje aktywny do zamknięcia',()=>{
 const db=new DatabaseSync(':memory:');try{
  db.exec("CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT,active INTEGER); INSERT INTO users VALUES(1,'Kierownik',1),(2,'Magazynier',1)");
  Y.init(db);
  for(const lot of ['L1','L2'])Y.receive(db,{yarn:'PA 22',kind:'cone',qty:10,kg:100,lot},1);
  const post=(path,form)=>Plans.handle({db,p:'/magazyn-przedzy/plans/'+path,req:{method:'POST',user:{id:1}},res:{},form,redirect(){}},Y);
  post('create',{token:randomUUID(),recipient:2,lines:JSON.stringify([{yarn:'PA 22',machine:'M1',qty:8}])});
  assert.equal(Plans.count(db,{id:2}),1);
  const line=db.prepare('SELECT * FROM yw_issue_plan_lines').get();
  const token=randomUUID(),form={plan_id:line.plan_id,line_id:line.id,token,lots:JSON.stringify([{stock_id:1,qty:3,kg:30},{stock_id:2,qty:2,kg:20}])};
  post('issue',form);post('issue',form);
  assert.equal(Y.stocks(db)[0].available_qty,7);assert.equal(Y.stocks(db)[1].available_qty,8);
  assert.equal(Plans.count(db,{id:2}),1);
  const bad={...form,token:randomUUID(),lots:JSON.stringify([{stock_id:1,qty:1,kg:10},{stock_id:2,qty:99,kg:10}])};
  assert.throws(()=>post('issue',bad));
  assert.equal(Y.stocks(db)[0].available_qty,7);
  post('complete',{plan_id:line.plan_id});assert.equal(Plans.count(db,{id:2}),0);
 }finally{db.close();}
});
