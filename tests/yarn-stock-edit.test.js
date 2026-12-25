'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const Y=require('../modules/yarn-warehouse');
const Moves=require('../modules/yarn-move-actions');
function post(db,path,form){
 Y.handle({db,p:'/magazyn-przedzy/'+path,req:{method:'POST',session:{csrf:'x'},user:{id:1,role:'admin'}},
  res:{},form,redirect:()=>{},send:()=>{},fail:(n,m)=>{throw Error(m);}});
}
test('masa wydania jest zaokrąglana, a pełne wydanie zeruje stan',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);Y.receive(db,{yarn:'PA 22',kind:'beam',qty:4,kg:100.16,lot:'L1'},1);
  const id=Y.stocks(db)[0].id;
  Y.move(db,{type:'wydanie',stock_id:id,qty:1,kg:25.04},1);
  assert.equal(db.prepare('SELECT kg FROM yw_moves').get().kg,25);
  Y.move(db,{type:'wydanie',stock_id:id,qty:3,kg:75.2},1);
  assert.ok(Math.abs(Y.stocks(db)[0].available_kg)<0.00001);
 }finally{db.close();}
});
test('korekta stanu dotyczy dostępnej ilości po wydaniach',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);Y.receive(db,{yarn:'PES 22/1',supplier:'KSO',owner:'Marand',kind:'cone',qty:10,kg:60,lot:'L1'},1);
  const id=Y.stocks(db)[0].id;Y.move(db,{type:'wydanie',stock_id:id,qty:4,kg:24},1);
  post(db,'edit-stock',{id,version:Y.stocks(db)[0].version,edit_scope:'stock',yarn:'PES 22/1',kind:'kopsy',qty:5,kg:30});
  assert.equal(Y.stocks(db)[0].available_qty,5);assert.equal(Y.stocks(db)[0].available_kg,30);
 }finally{db.close();}
});
test('właściciela można zmienić tylko w wydaniu bez powiązania ze stanem',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);
  for(const owner of ['Marand','Kambra'])Y.receive(db,{yarn:'PES 22/1',supplier:'KSO',owner,kind:'cone',qty:10,kg:60,lot:'L1'},1);
  const stocks=Y.stocks(db);Y.move(db,{type:'wydanie',stock_id:stocks[0].id,qty:4,kg:24},1);
  const move=db.prepare('SELECT * FROM yw_moves').get();
  assert.throws(()=>post(db,'edit-move',{id:move.id,version:Moves.version(move),owner:'Kambra',qty:4,kg:24,date:'2026-12-24'}),/powiązanego/);
  const after=Y.stocks(db);assert.equal(after[0].available_qty,6);assert.equal(after[1].available_qty,10);
  const id=Number(db.prepare("INSERT INTO yw_moves(stock_id,type,qty,kg,date,history_data,source_key) VALUES(NULL,'wydanie',4,24,'2026-12-24',?,'test')").run(JSON.stringify({yarn:'PES 22/1',owner:''})).lastInsertRowid);
  post(db,'edit-move',{id,version:Moves.version(db.prepare('SELECT * FROM yw_moves WHERE id=?').get(id)),owner:'Kambra',qty:4,kg:24,date:'2026-12-24'});
  const saved=db.prepare('SELECT stock_id,history_data FROM yw_moves WHERE id=?').get(id);
  assert.equal(saved.stock_id,null);assert.equal(JSON.parse(saved.history_data).owner,'Kambra');
 }finally{db.close();}
});
