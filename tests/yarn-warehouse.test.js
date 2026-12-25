'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const Y=require('../modules/yarn-warehouse');
const PDF=require('../modules/yarn-order-pdf');
const O=require('../modules/yarn-order-support');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
function fixture(db){db.exec('CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT,active INTEGER)');Y.init(db);Y.importSeed(db,{stock:[{yarn:'PA test',supplier:'Test',owner:'Marand',kind:'tarczówki',qty:10,kg:1052.5}],orders:[],history:[],deliveries:[]});}

test('przyjęcie pozwala potwierdzić różnice i obsługuje cudzą przędzę bez zamówienia',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);O.addYarn(db,'PA 22f1');
  const order={yarn:'PA 22f1 dtex',supplier:'KSO',price_value:3,currency:'EUR',schedule:[{kind:'tarczówki',packages:10}],orderedKg:1000};
  db.prepare("INSERT INTO yw_orders(id,number,data,status) VALUES(1,'1/2026',?,'open')").run(JSON.stringify(order));
  Y.receive(db,{order_id:1,yarn:order.yarn,kind:'beam',qty:11,kg:1100,lot:'LOT1',price_value:'4',currency:'EUR'},1);
  const d=JSON.parse(db.prepare('SELECT data FROM yw_deliveries').get().data);assert.equal(d.differences.length,3);assert.equal(db.prepare('SELECT count(*) n FROM yw_receipt_nok').get().n,1);
  Y.receive(db,{yarn:'PES test',kind:'cone',owner:'Inny klient',qty:2,kg:15},1);
  assert.equal(Y.stocks(db).at(-1).owner,'Inny klient');assert.equal(Y.stocks(db).at(-1).kind,'kopsy');
 }finally{db.close();}
});

test('wybór artykułów uwzględnia rodzaj i właściciela',()=>{
 const db=new DatabaseSync(':memory:');try{
  fixture(db);const insert=db.prepare('INSERT INTO yw_stock(data,qty,kg) VALUES(?,1,100)');
  insert.run(JSON.stringify({yarn:'PES 22f1',owner:'Marand'}));insert.run(JSON.stringify({yarn:'PA Baltex',owner:'Baltex'}));
  let html='';Y.handle({db,req:{method:'GET',session:{csrf:'x'},user:{id:1,role:'admin'}},res:{},p:'/magazyn-przedzy',url:new URL('http://localhost/magazyn-przedzy?tab=stock&family=PA&yarn=PES%2022f1'),send:(a,b,c,body)=>{html=body;},getFlashes:()=>[]});
  const options=html.match(/<select name="yarn">([\s\S]*?)<\/select>/)[1];
  assert.match(html,/Wszystkie rodzaje/);assert.match(options,/PA test/);assert.doesNotMatch(options,/PES 22f1|PA Baltex/);
 }finally{db.close();}
});

test('brak dostępu do folderu PDF wyświetla komunikat i wycofuje zamówienie',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'marand-pdf-failure-')),db=new DatabaseSync(':memory:');try{
  Y.init(db,dir);O.addYarn(db,'PES 22f1');
  const blocked=path.join(dir,'plik');fs.writeFileSync(blocked,'test');
  db.prepare("INSERT INTO yw_meta(key,value) VALUES('pdf-folder',?)").run(blocked);
  const form={submission_token:randomUUID(),supplier:'Test',yarn:'PES 22f1',price_value:'3',currency:'EUR',schedule:JSON.stringify([{kind:'tarczówki',packages:1}])};
  assert.throws(()=>Y.handle({db,p:'/magazyn-przedzy/order',req:{method:'POST',session:{csrf:'x'},user:{id:1,name:'Test'}},res:{},form,redirect:()=>{}}),e=>e.code==='YARN_PDF_WRITE'&&/Zamówienie nie zostało zapisane/.test(e.message));
  assert.equal(db.prepare('SELECT count(*) n FROM yw_orders').get().n,0);
  assert.equal(db.prepare('SELECT count(*) n FROM yw_order_submissions').get().n,0);
 }finally{db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test('magazyn przędzy: import jest jednorazowy i wydanie zachowuje resztę',()=>{
 const db=new DatabaseSync(':memory:');try{
  fixture(db);const first=Y.stocks(db)[0];Y.init(db);
  assert.throws(()=>Y.importSeed(db,{stock:[],orders:[],history:[],deliveries:[]}));
  Y.move(db,{stock_id:first.id,type:'wydanie',qty:8,kg:842,destination:'S1'},1);
  let row=Y.stocks(db)[0];assert.equal(row.available_qty,2);assert.equal(row.available_kg,210.5);
  assert.throws(()=>Y.move(db,{stock_id:first.id,type:'wydanie',qty:3,kg:300},1));
  Y.receive(db,{yarn:'PES test',owner:'Baltex',kind:'kopsy',qty:2,kg:8,lot:'',location:'K3 i K4'},1);
  row=Y.stocks(db).at(-1);assert.equal(row.owner,'Baltex');assert.equal(row.available_kg,8);assert.equal(row.lot,'');
 }finally{db.close();}
});
test('PDF zamówienia ma poprawną strukturę',()=>{
 const pdf=PDF.create({number:'1/2026',yarn:'Przędza',supplier:'Test'});
 assert.equal(pdf.subarray(0,8).toString(),'%PDF-1.4');assert.match(pdf.toString(),/startxref/);
});
test('widoki modułu renderują się',()=>{
 const db=new DatabaseSync(':memory:');try{fixture(db);
 for(const tab of ['stock','orders','deliveries','moves','nok']){
  let html='';const handled=Y.handle({db,req:{method:'GET',session:{csrf:'test'},user:{id:1,role:'admin'}},res:{},p:'/magazyn-przedzy',url:new URL('http://localhost/magazyn-przedzy?tab='+tab),send:(a,b,c,body)=>{html=body;},getFlashes:()=>[]});
  assert.equal(handled,true);assert.match(html,/class="eyebrow">MAGAZYN PRZĘDZY/);assert.match(html,/data-yarn-nok-bubble/);if(tab==="orders")assert.match(html,/<h1>Zamówienia przędzy<\/h1>/);
 }
 let target='';assert.equal(Y.handle({db,req:{method:'GET',session:{csrf:'test'},user:{id:1,role:'admin'}},res:{},
  p:'/magazyn-przedzy',url:new URL('http://localhost/magazyn-przedzy?tab=history'),redirect:(req,res,url)=>{target=url;}}),true);
 assert.equal(target,'/magazyn-przedzy?tab=stock');
 }finally{db.close();}
});

test('zamówienia: kartoteka, korekta, częściowe i pełne przyjęcie oraz anulowanie',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'marand-yw-test-')),db=new DatabaseSync(':memory:');
 try{
  Y.init(db,dir);
  assert.equal(O.addYarn(db,'pes22f1 dtex').id,O.addYarn(db,'PES 22f1').id);
  const submit=(p,form)=>Y.handle({db,p:'/magazyn-przedzy/'+p,req:{method:'POST',session:{csrf:'test'},user:{id:1,name:'Test Osoba',role:'admin'}},res:{},form:p==='order'?{submission_token:randomUUID(),...form}:form,redirect:()=>{},send:()=>{},fail:(n,m)=>{throw Error(m);}});
  const form={supplier:'Dostawca testowy',yarn:'pes22f1',price_value:'3,40',currency:'EUR',schedule:JSON.stringify([{kind:'tarczówki',packages:9,kg:1400,size:'30x21',eta:'2027-01-15',info:'580 ends'}])};
  const submission_token=randomUUID();
  for(let i=0;i<5;i++)submit('order',{...form,submission_token});
  assert.equal(db.prepare('SELECT count(*) n FROM yw_orders').get().n,1);
  let order=db.prepare('SELECT * FROM yw_orders').get();assert.equal(JSON.parse(order.data).yarn,'PES 22f1 dtex');
  assert.ok(fs.existsSync(path.join(dir,'zamowienia-przedzy',order.number.split('/')[1])));
  const receipt={order_id:order.id,yarn:'PES 22f1 dtex',supplier:'Dostawca testowy',kind:'tarczówki',qty:4,kg:600,lot:'LOT1',price_value:'3,40',currency:'EUR',submission_token:randomUUID()};
  Y.receive(db,receipt,1);Y.receive(db,receipt,1);
  assert.equal(db.prepare('SELECT count(*) n FROM yw_deliveries').get().n,1);
  assert.equal(O.statusAndEta(db,order).status,'partial');
  Y.receive(db,{order_id:order.id,yarn:'PES 22f1 dtex',supplier:'Dostawca testowy',kind:'tarczówki',qty:5,kg:805,lot:'LOT2',price_value:'4',currency:'EUR'},1);
  assert.equal(db.prepare('SELECT count(*) n FROM yw_receipt_nok').get().n,1);
  order=db.prepare('SELECT * FROM yw_orders WHERE id=?').get(order.id);assert.equal(O.statusAndEta(db,order).status,'received');
  const correctionToken=randomUUID();
  const version=Y.orderVersion(db,order);
  for(let i=0;i<3;i++)submit('order',{...form,id:order.id,version,note:'Korekta',submission_token:correctionToken});
  order=db.prepare('SELECT * FROM yw_orders WHERE id=?').get(order.id);assert.equal(JSON.parse(order.data).correction,1);
  submit('order',form);const second=db.prepare('SELECT * FROM yw_orders ORDER BY id DESC LIMIT 1').get();submit('order-action',{id:second.id,action:'cancelled'});
  assert.equal(O.statusAndEta(db,db.prepare('SELECT * FROM yw_orders WHERE id=?').get(second.id)).status,'cancelled');
 }finally{db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
