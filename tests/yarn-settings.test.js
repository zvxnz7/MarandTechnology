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
  assert.equal(require('../modules/yarn-order-delete').nextNumber(db,'2026'),'1/2026');
  assert.ok(db.prepare("SELECT 1 FROM yw_audit WHERE action='usunięto'").get());
 }finally{db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
