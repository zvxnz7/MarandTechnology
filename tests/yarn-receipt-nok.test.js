'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const Y=require('../modules/yarn-warehouse');
const Nok=require('../modules/yarn-receipt-nok');
const Orders=require('../modules/yarn-order-support');
const Access=require('../modules/access-policy');
test('uprawnienie NOK jest przypisane pracownikowi i można je odebrać',()=>{
 const db=new DatabaseSync(':memory:');try{
  db.exec("CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT); INSERT INTO users VALUES(1,'Ewa Szulc'),(2,'Wojtek Mantusz'),(3,'Inny')");
  Access.init(db);
  assert.equal(Access.canApproveYarnNok(db,1),true);
  assert.equal(Access.canApproveYarnNok(db,2),true);
  assert.equal(Access.canApproveYarnNok(db,3),false);
  Access.setNokApprover(db,1,false);Access.setNokApprover(db,3,true);Access.init(db);
  assert.equal(Access.canApproveYarnNok(db,1),false);
  assert.equal(Access.permits({canApproveYarnNok:true,moduleAccess:[]},Access.required('/magazyn-przedzy/nok')),true);
  assert.equal(Access.permits({canApproveYarnNok:false,moduleAccess:[]},Access.required('/magazyn-przedzy/nok')),false);
 }finally{db.close();}
});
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
 const options=html.match(/<select name="owner">([\s\S]*?)<\/select>/)[1];
 assert.deepEqual([...options.matchAll(/<option value="([^"]*)"/g)].map(m=>m[1]),['Marand','Kambra','Martis','Baltex','Klient','__new__']);
 const sizes=html.match(/<select name="size">([\s\S]*?)<\/select>/)[1];
 assert.deepEqual([...sizes.matchAll(/<option value="([^"]*)"/g)].map(m=>m[1]),['','21x21','30x21','21x42','30x42']);
});
test('przyjęcie oferuje wyłącznie przędze wzorcowe i przycisk dodawania',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);Orders.addYarn(db,'PA wzorcowa');Orders.addYarn(db,'PA używana',false);
  const html=require('../modules/yarn-receipt-dialog').render(db,'/magazyn-przedzy','test',[],'2026-12-23');
  const options=html.match(/<select name="yarn" required>([\s\S]*?)<\/select>/)[1];
  assert.match(options,/PA wzorcowa/);assert.doesNotMatch(options,/PA używana/);
  assert.match(html,/data-receipt-add-yarn/);
 }finally{db.close();}
});
test('różnica ceny tworzy jedno NOK dla zamawiającego, bez blokowania stanu',()=>{
 const db=new DatabaseSync(':memory:');try{
  db.exec("CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT); INSERT INTO users VALUES(1,'Zamawiający'),(2,'Magazyn'),(3,'Inny')");
  Access.init(db);Access.setNokApprover(db,1,true);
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
  const html=Nok.render(db,{id:1,role:'approver'},'csrf');
  assert.match(html,/class="yw-nok-difference">4,35 EUR/);
  assert.match(html,/Zamówiono<\/th><th>Przyjęto/);
  assert.throws(()=>Nok.resolve(db,row.id,{id:3,role:'approver'},'x'));
  assert.throws(()=>Nok.resolve(db,row.id,{id:3,role:'admin'},'x'));
  Nok.resolve(db,row.id,{id:1,role:'approver'},'Wyjaśniono');
  assert.equal(Nok.count(db,{id:1,role:'approver'}),0);
 }finally{db.close();}
});
test('zamknięte NOK są widoczne przez dwa miesiące, otwarte bez limitu',()=>{
 assert.equal(Nok.visibleAt({resolved_at:null},new Date('2030-01-01')),true);
 assert.equal(Nok.visibleAt({resolved_at:'2026-12-31T12:00:00Z'},new Date('2027-02-28T11:59:59Z')),true);
 assert.equal(Nok.visibleAt({resolved_at:'2026-12-31T12:00:00Z'},new Date('2027-02-28T12:00:00Z')),false);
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
