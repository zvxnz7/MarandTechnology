'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const Y=require('../modules/yarn-warehouse');
const Orders=require('../modules/yarn-order-support');
test('wydania udostępniają okno wydania i zwrotu z bieżącym stanem',()=>{
 const db=new DatabaseSync(':memory:');try{
  db.exec('CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT,active INTEGER)');
  Y.init(db);Orders.addYarn(db,'PA 22f1');
  Y.receive(db,{yarn:'PA 22f1',supplier:'KSO',owner:'Marand',kind:'cone',qty:10,kg:25,lot:'L1'},1);
  let html='';Y.handle({db,p:'/magazyn-przedzy',req:{method:'GET',session:{csrf:'x'},user:{id:1,role:'admin'}},res:{},url:new URL('http://localhost/magazyn-przedzy?tab=moves'),send:(a,b,c,body)=>{html=body;},getFlashes:()=>[]});
  assert.match(html,/data-yw-open-issue/);assert.match(html,/data-stock-dialog="send"/);
  assert.match(html,/data-issue-stock-data/);assert.match(html,/type="hidden" name="stock_id"/);
  assert.match(html,/data-issue-lots/);assert.match(html,/data-issue-search/);
  assert.match(html,/data-open-receipt/);assert.match(html,/name="return_tab" value="moves"/);
  for(const name of ['owner_filter','purpose','qty','kg','date','destination','note'])assert.match(html,new RegExp('name="'+name+'"'));
  const stock=Y.stocks(db)[0];Y.move(db,{type:'wydanie',stock_id:stock.id,qty:4,kg:10,purpose:'Osnowy',destination:'S2'},1);
  assert.equal(Y.stocks(db)[0].available_qty,6);
  assert.equal(db.prepare('SELECT purpose FROM yw_moves').get().purpose,'Osnowy');
 }finally{db.close();}
});
