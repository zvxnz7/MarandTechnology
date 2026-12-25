'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const Y=require('../modules/yarn-warehouse');
const Orders=require('../modules/yarn-order-support');
function post(db,path,form){
 let destination='';
 Y.handle({db,p:'/magazyn-przedzy/'+path,req:{method:'POST',session:{csrf:'x'},user:{id:1}},res:{},form,redirect:(req,res,url)=>{destination=url;},fail:(n,m)=>{throw Error(m);}});
 return destination;
}
test('dostawy mają przyjęcie i edycję, korekta aktualizuje stan oraz zamówienie',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);Orders.addYarn(db,'PA 22f1');
  db.prepare("INSERT INTO yw_orders(id,number,data,status) VALUES(1,'1/2026',?,'open')").run(JSON.stringify({yarn:'PA 22f1',schedule:[{kind:'tarczówki',packages:10}],orderedKg:1000}));
  Y.receive(db,{order_id:1,yarn:'PA 22f1',supplier:'KSO',kind:'beam',qty:10,kg:1000,lot:'L1'},1);
  const delivery=db.prepare('SELECT * FROM yw_deliveries').get(),entry=JSON.parse(delivery.data);
  let html='';Y.handle({db,p:'/magazyn-przedzy',req:{method:'GET',session:{csrf:'x'},user:{id:1,role:'admin'}},res:{},url:new URL('http://localhost/magazyn-przedzy?tab=deliveries'),send:(a,b,c,body)=>{html=body;},getFlashes:()=>[]});
  assert.match(html,/data-open-receipt/);assert.match(html,/data-yw-receipt-dialog/);
  assert.match(html,/aria-label="Edytuj dostawę"/);assert.match(html,/name="return_tab" value="deliveries"/);
  assert.match(html,/data-stock-dialog="edit"/);assert.match(html,/data-edit-unit/);
  assert.match(html,/<datalist id="yw-edit-suppliers"><option value="KSO"/);
  assert.match(html,/<datalist id="yw-edit-yarns"><option value="PA 22f1/);
  assert.match(html,/<datalist id="yw-edit-owners">[\s\S]*?Marand/);
  const target=post(db,'edit-stock',{id:entry.stock_id,version:Y.stocks(db)[0].version,delivery_version:Y.stockVersion(null,delivery),delivery_id:delivery.id,yarn:'PA 22f1',supplier:'KSO',owner:'Marand',lot:'L1',kind:'tarczówki',qty:5,kg:500,wz:'WZ/1',price_value:'3,20',currency:'EUR'});
  assert.match(target,/tab=deliveries/);assert.equal(Y.stocks(db)[0].qty,5);
  assert.equal(db.prepare('SELECT status FROM yw_orders WHERE id=1').get().status,'partial');
  const edited=JSON.parse(db.prepare('SELECT data FROM yw_deliveries WHERE id=?').get(delivery.id).data);
  assert.equal(edited.wz,'WZ/1');assert.equal(edited.price_value,'3,20');assert.equal(Orders.receivedKg(db,1),500);
 }finally{db.close();}
});
test('można poprawić dostawę historyczną bez powiązanej partii',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);
  const id=Number(db.prepare("INSERT INTO yw_deliveries(data,review) VALUES(?,'Historyczne')").run(JSON.stringify({yarn:'PES 22f1',kind:'kopsy',qty:2,kg:20})).lastInsertRowid);
  const delivery=db.prepare('SELECT * FROM yw_deliveries WHERE id=?').get(id);
  post(db,'edit-stock',{id:'',delivery_id:id,delivery_version:Y.stockVersion(null,delivery),yarn:'PES 22f1',kind:'kopsy',qty:3,kg:30,wz:'WZ/2'});
  const d=JSON.parse(db.prepare('SELECT data FROM yw_deliveries WHERE id=?').get(id).data);
  assert.equal(d.qty,3);assert.equal(d.wz,'WZ/2');assert.equal(Y.stocks(db).length,0);
 }finally{db.close();}
});
