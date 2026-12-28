'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {randomUUID}=require('node:crypto');
const Y=require('../modules/yarn-warehouse');
const Q=require('../modules/sales-quotes');
const Orders=require('../modules/yarn-order-support');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
function post(db,module,path,form){
 return module.handle({db,p:path,req:{method:'POST',session:{csrf:'x'},user:{id:1,role:'admin',name:'Test'}},
  res:{},form,redirect(){},send(){},transaction(fn){db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}},
  fail(status,message){throw Object.assign(Error(message),{status});}});
}
test('wydania i korekty chronią bilans oraz aktualny stan partii',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);Y.receive(db,{yarn:'PA 22',kind:'cone',qty:10,kg:100,lot:'L1'},1);
  const initial=Y.stocks(db)[0];
  assert.throws(()=>Y.move(db,{stock_id:initial.id,type:'wydanie',qty:9,kg:100},1),/spójne/);
  const form={stock_id:initial.id,type:'wydanie',qty:4,kg:40,submission_token:randomUUID()};
  Y.move(db,form,1);Y.move(db,form,1);
  assert.equal(Y.stocks(db)[0].available_qty,6);
  assert.throws(()=>post(db,Y,'/magazyn-przedzy/edit-stock',{id:initial.id,version:initial.version,edit_scope:'stock',yarn:'PA 22',kind:'kopsy',qty:10,kg:100}),/zmieniły/);
  assert.equal(Y.stocks(db)[0].available_kg,60);
  assert.throws(()=>post(db,Y,'/magazyn-przedzy/delete-stock',{id:initial.id,version:initial.version,confirm:'1'}),/zmieniły/);
 }finally{db.close();}
});
test('częściowo przyjętego zamówienia nie można anulować',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);
  const order={yarn:'PA 22',schedule:[{kind:'tarczówki',packages:10}],orderedKg:100};
  db.prepare("INSERT INTO yw_orders(id,number,data,status) VALUES(1,'1/2026',?,'open')").run(JSON.stringify(order));
  Y.receive(db,{order_id:1,yarn:'PA 22',kind:'beam',qty:2,kg:20,lot:'L1'},1);
  const row=db.prepare('SELECT * FROM yw_orders WHERE id=1').get();
  assert.equal(Orders.statusAndEta(db,row).status,'partial');
  assert.throws(()=>post(db,Y,'/magazyn-przedzy/order-action',{id:1,action:'cancelled'}),/bez przyjętych/);
 }finally{db.close();}
});
test('oferty odrzucają nadmiar pozycji i zapis starszej wersji',()=>{
 const db=new DatabaseSync(':memory:'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'marand-quotes-'));try{
  Q.init(db);
  require('../modules/accounts').init(db);
  db.prepare("INSERT INTO sales_quote_settings VALUES('pdf-folder',?)").run(dir);
  const quote={company:'Alpha',date:'2026-01-01',rows:[{product:'A',price:'10'}]};
  assert.throws(()=>Q.validate(JSON.stringify({...quote,rows:Array(101).fill(quote.rows[0])})),/100/);
  assert.throws(()=>Q.validate(JSON.stringify({...quote,rows:[{price:'10'},...quote.rows]})),/nazwę/);
  post(db,Q,'/sales/quotes',{payload:JSON.stringify(quote)});
  assert.throws(()=>post(db,Q,'/sales/quotes',{id:1,version:'stara',payload:JSON.stringify(quote)}),/zmieniona/);
  assert.equal(db.prepare('SELECT count(*) n FROM sales_quotes').get().n,1);
 }finally{db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
