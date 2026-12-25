'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const Y=require('../modules/yarn-warehouse');
const O=require('../modules/yarn-order-support');
function setup(db){
 Y.init(db);
 db.prepare("INSERT INTO yw_orders(id,number,data,status) VALUES(1,'1/2026',?,'open')")
  .run(JSON.stringify({yarn:'PA 22f1',supplier:'KSO',schedule:[{kind:'tarczówki',packages:10}],orderedKg:1000}));
 for(const [qty,lot] of [[4,'L1'],[6,'L2']])Y.receive(db,{order_id:1,yarn:'PA 22f1',supplier:'KSO',kind:'beam',qty,kg:qty*100,lot},1);
}
function remove(db,id){
 Y.handle({db,p:'/magazyn-przedzy/delete-stock',req:{method:'POST',session:{csrf:'x'},user:{id:1}},res:{},form:{id,version:Y.stocks(db).find(s=>s.id===id).version,confirm:'1'},redirect:()=>{}});
}
test('usunięcie partii wycofuje dostawę i przelicza zamówienie',()=>{
 const db=new DatabaseSync(':memory:');try{
  setup(db);
  const status=()=>db.prepare('SELECT status FROM yw_orders WHERE id=1').get().status;
  assert.equal(status(),'received');
  remove(db,2);
  assert.equal(status(),'partial');assert.equal(O.receivedQty(db,1),4);assert.equal(O.receivedKg(db,1),400);
  assert.equal(db.prepare("SELECT count(*) n FROM yw_deliveries WHERE coalesce(json_extract(data,'$.voided_at'),'')=''").get().n,1);
  remove(db,1);
  assert.equal(status(),'open');assert.equal(O.receivedQty(db,1),0);assert.equal(O.receivedKg(db,1),0);
  assert.equal(Y.stocks(db).length,0);
  let html='';Y.handle({db,p:'/magazyn-przedzy',req:{method:'GET',session:{csrf:'x'},user:{id:1,role:'admin'}},res:{},url:new URL('http://localhost/magazyn-przedzy?tab=deliveries'),send:(a,b,c,body)=>{html=body;},getFlashes:()=>[]});
  assert.doesNotMatch(html,/data-delivery-row/);
  assert.equal(db.prepare('SELECT count(*) n FROM yw_deliveries').get().n,2);
 }finally{db.close();}
});
test('wcześniej usunięta partia jest rozliczana po uruchomieniu',()=>{
 const db=new DatabaseSync(':memory:');try{
  setup(db);
  db.prepare("UPDATE yw_stock SET archived_at='2026-12-01',archived_by=1 WHERE id=2").run();
  Y.init(db);Y.init(db);
  assert.equal(db.prepare('SELECT status FROM yw_orders WHERE id=1').get().status,'partial');
  assert.equal(O.receivedQty(db,1),4);
 }finally{db.close();}
});
