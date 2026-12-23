'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const Y=require('../modules/yarn-warehouse');
const Nok=require('../modules/yarn-receipt-nok');
const Orders=require('../modules/yarn-order-support');
test('przyjęcie z zamówienia otrzymuje właściciela z danych zamawiającego',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);
  const Dialog=require('../modules/yarn-receipt-dialog');
  const html=Dialog.render(db,'/magazyn-przedzy','test',[{id:1,status:'open',number:'1/2026',buyerCompany:'Baltex'}],'2026-12-23');
  assert.match(html,/&quot;owner&quot;:&quot;Baltex&quot;/);
 }finally{db.close();}
});
test('lista właścicieli nie powiela nazw domyślnych ani różniących się wielkością liter',()=>{
 const Dialog=require('../modules/yarn-receipt-dialog');
 const html=Dialog.render(null,'/magazyn-przedzy','test',[],'2026-12-23',{owners:['Marand','Baltex',' marand ','BALTEX','Klient','klient']});
 const options=html.match(/<datalist id="yw-receipt-owners">([\s\S]*?)<\/datalist>/)[1];
 assert.deepEqual([...options.matchAll(/<option value="([^"]*)"/g)].map(m=>m[1]),['Marand','Baltex','Klient']);
});
test('różnica ceny tworzy jedno NOK dla zamawiającego, bez blokowania stanu',()=>{
 const db=new DatabaseSync(':memory:');try{
  db.exec("CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT); INSERT INTO users VALUES(1,'Zamawiający'),(2,'Magazyn'),(3,'Inny')");
  Y.init(db);
  const data={yarn:'PA test',supplier:'KSO',price_value:4,currency:'EUR',schedule:[{kind:'kopsy',packages:120}],orderedKg:300};
  db.prepare("INSERT INTO yw_orders(id,number,data,status,created_by) VALUES(1,'1/2026',?,'open',1)").run(JSON.stringify(data));
  const f={order_id:1,yarn:'PA test',supplier:'KSO',kind:'cone',qty:100,kg:240,lot:'L1',price_value:'4,35',currency:'EUR'};
  Y.receive(db,f,2);
  assert.equal(Y.stocks(db)[0].available_kg,240);
  assert.equal(Orders.statusAndEta(db,db.prepare('SELECT * FROM yw_orders WHERE id=1').get()).status,'partial');
  assert.equal(Nok.count(db,{id:1,role:'approver'}),1);
  assert.equal(Nok.count(db,{id:3,role:'approver'}),0);
  const row=Nok.list(db,{id:1,role:'approver'})[0];
  assert.equal(JSON.parse(row.details).ordered.price_value,4);
  assert.throws(()=>Nok.resolve(db,row.id,{id:3,role:'approver'},'x'));
  Nok.resolve(db,row.id,{id:1,role:'approver'},'Wyjaśniono');
  assert.equal(Nok.count(db,{id:1,role:'approver'}),0);
 }finally{db.close();}
});
test('kontener o nieznanej masie i liczbie conesów przyjmuje rzeczywiste dane',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);
  const data={yarn:'PA test',supplier:'KSO',price_value:4,currency:'EUR',schedule:[{kind:'kontenery',packages:1}],orderedKg:null};
  db.prepare("INSERT INTO yw_orders(id,number,data,status) VALUES(1,'1/2026',?,'open')").run(JSON.stringify(data));
  Y.receive(db,{order_id:1,yarn:'PA test',kind:'container',container_qty:1,qty:200,kg:480,lot:'L2',price_value:4,currency:'EUR',complete:'1'},1);
  const stock=Y.stocks(db)[0];assert.equal(stock.package_kind,'container');assert.equal(stock.unit_kg,2.4);
  assert.equal(db.prepare('SELECT count(*) n FROM yw_receipt_nok').get().n,0);
  assert.equal(Orders.statusAndEta(db,db.prepare('SELECT * FROM yw_orders WHERE id=1').get()).status,'received');
 }finally{db.close();}
});
