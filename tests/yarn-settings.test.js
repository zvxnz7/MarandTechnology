'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const Y=require('../modules/yarn-warehouse');
const O=require('../modules/yarn-order-support');
const S=require('../modules/yarn-settings');
test('rodzaj w stanach ma angielską nazwę opakowania',()=>{
 const {packageType}=require('../modules/yarn-packaging');
 assert.equal(packageType('tarczówki'),'beam');assert.equal(packageType('kopsy'),'cone');assert.equal(packageType('kontenery'),'container');
});
test('PDF zamówienia przędzy pokazuje godziny pracy po polsku i angielsku',()=>{
 const pdf=require('../modules/yarn-order-pdf').create({number:'1/2026',deliveryHours:'6:00-14:00'});
 const label=require('../modules/pdf-truetype').loadFont(true).encode('Godziny pracy magazynu / Warehouse working hours:');
 assert.ok(pdf.toString('binary').includes('<'+label+'>'));
});

test('PDF używa ends, pogrubia uwagi i nie dodaje pustych wierszy',()=>{
 const pdf=require('../modules/yarn-order-pdf').create({number:'1/2026',yarn:'PA 22',note:'Sprawdzić',schedule:[{kind:'tarczówki',packages:1,threads:'600'}]}).toString('binary');
 const fonts=require('../modules/pdf-truetype'),regular=fonts.loadFont(false),bold=fonts.loadFont(true);
 assert.ok(pdf.includes('<'+bold.encode('600 ends')+'>'));
 assert.ok(pdf.includes('BT /F2 10 Tf')&&pdf.includes('<'+bold.encode('Uwagi / Additional information:')+'>'));
 assert.ok(!pdf.includes('<'+regular.encode('2')+'> Tj ET'));
});
test('kilka terminów jednego artykułu pozostaje w jednym wierszu PDF',()=>{
 const pdf=require('../modules/yarn-order-pdf').create({number:'1/2026',yarn:'PA 22',schedule:[
  {kind:'tarczówki',packages:2,eta:'styczeń'},{kind:'tarczówki',packages:3,eta:'luty'}
 ]}).toString('binary');
 const fonts=require('../modules/pdf-truetype'),regular=fonts.loadFont(false),bold=fonts.loadFont(true);
 assert.ok(pdf.includes('<'+bold.encode('styczeń')+'>'));assert.ok(pdf.includes('<'+bold.encode('luty')+'>'));
 assert.ok(!pdf.includes('<'+regular.encode('2')+'> Tj ET'));
});
test('usunięty dostawca znika z wyboru także po ponownym uruchomieniu',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);O.saveSupplier(db,{supplier:'KSO',tax:'123',email:'a@example.com'});
  const id=db.prepare('SELECT id FROM yw_suppliers').get().id;
  db.prepare("INSERT INTO yw_orders(number,data,status) VALUES('1/2026',?,'open')").run(JSON.stringify({supplier:'KSO'}));
  S.save(db,{action:'supplier',id,supplier:'KSO',email:'b@example.com'});
  assert.equal(db.prepare('SELECT tax FROM yw_suppliers').get().tax,'123');
  S.save(db,{action:'remove-supplier',id});
  O.init(db);
  assert.equal(db.prepare('SELECT active FROM yw_suppliers').get().active,0);
  assert.equal(JSON.parse(db.prepare('SELECT data FROM yw_orders').get().data).supplier,'KSO');
  const html=S.render(db,'/magazyn-przedzy','x','suppliers');
  assert.match(html,/Przywróć/);assert.doesNotMatch(html,/name="tax"/);
  S.save(db,{action:'restore-supplier',id});
  assert.equal(db.prepare('SELECT active FROM yw_suppliers').get().active,1);
 }finally{db.close();}
});
test('PDF używa angielskich nazw opakowań w odpowiedniej liczbie',()=>{
 const P=require('../modules/yarn-order-pdf');
 for(const [kind,singular,plural] of [['tarczówki','beam','beams'],['kopsy','cone','cones'],['kontenery','container','containers']]){
  assert.equal(P.packageLabel(1,kind),'1 '+singular);
  assert.equal(P.packageLabel(9,kind),'9 '+plural);
 }
 assert.equal(P.legacyQuantity('1 tarczówka, 9 kopsów, 2 kontenery'),'1 beam, 9 cones, 2 containers');
});
test('lista zamówień pokazuje angielskie nazwy opakowań',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);
  const html=O.render(db,[{id:1,number:'1/2026',status:'open',quantity:'1 tarczówka · 9 kopsów · 2 kontenery'}],'/magazyn-przedzy','x',{id:1});
  assert.match(html,/<td>1 beam · 9 cones · 2 containers<\/td>/);
 }finally{db.close();}
});
test('korekta nie zmienia oznaczenia numeru na PDF',()=>{
 const PDF=require('../modules/yarn-order-pdf');
 const order={number:'40/2026',date:'2026-12-17',yarn:'PES 22f1 dtex',quantity:'9 tarczówek'};
 assert.deepEqual(PDF.create({...order,correction:1}),PDF.create(order));
});
test('numeracja pomija luki i pamięta najwyższy wydany numer',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);
  const N=require('../modules/yarn-order-delete');
  for(const n of [1,5,8,15])db.prepare("INSERT INTO yw_orders(number,data,status) VALUES(?,'{}','open')").run(n+'/2026');
  assert.equal(N.nextNumber(db,'2026'),'16/2026');
  assert.equal(N.nextNumber(db,'2026'),'17/2026');
  assert.equal(N.nextNumber(db,'2027'),'1/2027');
 }finally{db.close();}
});
test('podpowiedź dostarczono pokazuje datę ostatniego przyjęcia',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);
  db.prepare("INSERT INTO yw_orders(number,data,status) VALUES('1/2026','{}','received')").run();
  const row=db.prepare('SELECT * FROM yw_orders').get();
  for(const date of ['2026-12-05','12.12.2026'])db.prepare('INSERT INTO yw_deliveries(data,order_id) VALUES(?,?)').run(JSON.stringify({date}),row.id);
  const order=O.statusAndEta(db,row);
  assert.equal(order.deliveredDate,'12.12.2026');
  assert.match(O.render(db,[order],'/magazyn-przedzy','x',{id:1}),/title="Dostarczono, data: 12\.12\.2026"/);
 }finally{db.close();}
});
test('kg i tekstowe ETA są opcjonalne w zamówieniu',()=>{
 const base={supplier:'KSO',yarn:'PA 22f1',price_value:'3,20',currency:'EUR'};
 const schedule=[{kind:'tarczówki',packages:10,kg:'',eta:'w połowie stycznia'},{kind:'tarczówki',packages:2,kg:'',eta:''}];
 const order=O.parseOrder({...base,schedule:JSON.stringify(schedule)});
 assert.equal(order.orderedKg,null);
 assert.equal(order.schedule[0].eta,'w połowie stycznia');
 assert.equal(order.schedule[1].eta,'');
 assert.doesNotMatch(order.quantity,/null|0 kg/);
 assert.ok(require('../modules/yarn-order-pdf').create({...order,number:'1/2026',date:'2026-12-01'}).length);
 assert.throws(()=>O.parseOrder({...base,schedule:JSON.stringify([{...schedule[0],kg:'abc'}])}),/wagę/);
});
test('lista zamówień sortuje numery malejąco niezależnie od daty i statusu',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);O.addYarn(db,'PA 22f1');
  const orders=[
   {id:3,number:'3/2026',date:'01.12.2026',status:'open',yarn:'PA 22f1',supplier:'KSO'},
   {id:1,number:'1/2026',date:'2026-12-20',status:'received',yarn:'PA 22f1',supplier:'KSO'},
   {id:2,number:'2/2026',date:'2026-12-20',status:'partial',yarn:'PA 22f1',supplier:'KSO'},
   {id:4,number:'10/2026',date:'2026-01-01',status:'received',yarn:'PA 22f1',supplier:'KSO'},
   {id:5,number:'1/2027',date:'2026-01-01',status:'open',yarn:'PA 22f1',supplier:'KSO'},
   {id:6,number:'99/2025',date:'2026-12-31',status:'open',yarn:'PA 22f1',supplier:'KSO'}
  ];
  const html=O.render(db,orders,'/magazyn-przedzy','x',{id:1,name:'Test'});
  const positions=['1/2027','10/2026','3/2026','2/2026','1/2026','99/2025'].map(n=>html.indexOf('<strong>'+n+'</strong>'));
  assert.ok(positions.every((p,i)=>p>=0&&(i===0||p>positions[i-1])));
  for(const key of ['yarn','status','supplier'])assert.ok(html.includes('data-yw-order-filter="'+key+'"'));
  assert.ok(html.includes('data-yw-order-search'));
  assert.match(html,/data-search="[^"]*KSO/);
  assert.ok(html.includes('data-yw-no-results'));
 }finally{db.close();}
});
test('kartoteka wzorcowa łączy nazwy bez zmiany danych źródłowych',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);
  const source='stary zapis PA',data=JSON.stringify({yarn:source});
  db.prepare('INSERT INTO yw_stock(data,qty,kg) VALUES(?,2,200)').run(data);
  const target=O.addYarn(db,'PA 22f1');
  S.save(db,{action:'link',label:source,yarn_id:String(target.id)});
  assert.equal(O.findYarn(db,source).id,target.id);
  assert.equal(Y.stocks(db)[0].yarn,target.label);
  assert.equal(JSON.parse(db.prepare('SELECT data FROM yw_stock').get().data).yarn,source);
  assert.ok(S.sources(db).includes(source));
  S.save(db,{action:'link',label:source,yarn_id:''});
  assert.equal(O.findYarn(db,source),undefined);
  S.save(db,{action:'supplier',supplier:'KSO',email:'a@example.com'});
  const supplier=db.prepare('SELECT * FROM yw_suppliers').get();
  S.save(db,{action:'supplier',id:supplier.id,supplier:'KSO',email:''});
  assert.equal(db.prepare('SELECT email FROM yw_suppliers').get().email,'');
  S.save(db,{action:'profile',deliveryAddress:'Nowy adres'});
  assert.equal(O.profile(db).deliveryAddress,'Nowy adres');
 }finally{db.close();}
});
test('usunięcie wymaga administratora i potwierdzenia, zwalnia numer i zachowuje przyjęcia',()=>{
 const db=new DatabaseSync(':memory:'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'yw-delete-'));
 try{
  Y.init(db,dir);O.addYarn(db,'PA 22f1');
  db.prepare("INSERT INTO yw_orders(number,data,status) VALUES('1/2026','{}','open')").run();
  const id=db.prepare('SELECT id FROM yw_orders').get().id;
  db.prepare("INSERT INTO yw_deliveries(data,order_id) VALUES('{}',?)").run(id);
  const call=(method,role,form,url='')=>Y.handle({db,p:method==='POST'?'/magazyn-przedzy/delete-order':'/magazyn-przedzy',req:{method,session:{csrf:'x'},user:{id:1,role}},res:{},form,url:new URL('http://localhost/magazyn-przedzy?'+url),send:()=>{},redirect:()=>{},getFlashes:()=>[],fail:(status,message)=>{throw Object.assign(Error(message),{status});}});
  assert.throws(()=>call('POST','user',{id,confirm:'1'}),/administrator/);
  assert.throws(()=>call('POST','admin',{id}),/Potwierdź/);
  call('GET','admin',{},'tab=orders&delete-order='+id);
  call('POST','admin',{id,confirm:'1'});
  assert.equal(db.prepare('SELECT count(*) n FROM yw_orders').get().n,0);
  assert.equal(db.prepare('SELECT order_id FROM yw_deliveries').get().order_id,null);
  const N=require('../modules/yarn-order-delete');
  assert.equal(N.nextNumber(db,'2026'),'1/2026');
  assert.equal(N.nextNumber(db,'2026'),'2/2026');
  assert.equal(N.nextNumber(db,'2027'),'1/2027');
  assert.ok(db.prepare("SELECT 1 FROM yw_audit WHERE action='usunięto'").get());
 }finally{db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test('anulowanie zachowuje numer zamówienia',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);
  db.prepare("INSERT INTO yw_orders(number,data,status) VALUES('7/2026','{}','open')").run();
  const id=db.prepare('SELECT id FROM yw_orders').get().id;
  Y.handle({db,p:'/magazyn-przedzy/order-action',req:{method:'POST',session:{csrf:'x'},user:{id:1,role:'admin'}},res:{},form:{id,action:'cancelled'},redirect:()=>{}});
  assert.equal(db.prepare('SELECT status FROM yw_orders').get().status,'cancelled');
  assert.equal(require('../modules/yarn-order-delete').nextNumber(db,'2026'),'8/2026');
 }finally{db.close();}
});
