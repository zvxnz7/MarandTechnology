'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {workbook}=require('../modules/xlsx');
const Y=require('../modules/yarn-warehouse');
const W=require('../modules/yarn-delivery-workbook');
const headers=['Data dostawy','Dostawca','Przędza','Ilość nici','Ilość [szt.]','Ilość [kg]','LOT','Nr osnowy'];
test('import rozpoznaje Ends oraz starszą nazwę Ilość nici',()=>{
 for(const label of ['Ends','Ilość ends','Ilość nici']){
  const bytes=workbook(headers.map(h=>h==='Ilość nici'?label:h),[['2026-12-24','Baltex','PES 22/1 dtex',600,'10T 30x21',100,'L1','']],'Rejestr Dostaw');
  assert.equal(W.rowsFromWorkbook(bytes).rows[0].data.threads,'600');
 }
});
test('import Baltexu uzupełnia historyczne dostawy i dodaje brakujące bez zmiany stanów',()=>{
 const bytes=workbook(headers,[
  ['2026-12-24','KSO (Baltex)','PES 22/1 dtex',600,'10T 30x21',100,'L1',''],
  ['2026-12-25','Baltex','PES 56/12 dtex','',20,160,'L2',''],
  ['2026-12-26','KSO','PA 22/1 dtex',600,'2T 30x21',20,'L3','']
 ],'Rejestr Dostaw');
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);
  db.prepare("INSERT INTO yw_deliveries(data,review) VALUES(?,'Historyczne')").run(JSON.stringify({date:'2026-12-24',supplier:'KSO (Baltex)',yarn:'PES 22/1 dtex',quantity:'10T 30x21',kg:100,lot:'L1'}));
  const call=apply=>{let response;Y.handle({db,p:'/magazyn-przedzy/deliveries-workbook',req:{method:'POST',session:{csrf:'x'},user:{id:1,role:'admin'}},res:{},
   form:{file_base64:bytes.toString('base64'),apply},send:(a,b,c,body)=>response=JSON.parse(body),fail:(s,m)=>{throw Error(m);}});return response;};
  assert.equal(W.rowsFromWorkbook(bytes).rows.length,2);
  const preview=call('');assert.equal(preview.counts['uzupełnij właściciela'],1);assert.equal(preview.counts['do dodania'],1);
  const applied=call('1');assert.equal(applied.added,1);assert.equal(applied.updated,1);
  assert.equal(call('1').counts.istnieje,2);
  assert.equal(db.prepare("SELECT count(*) n FROM yw_deliveries WHERE json_extract(data,'$.owner')='Baltex'").get().n,2);
  assert.equal(db.prepare('SELECT count(*) n FROM yw_stock').get().n,0);
  assert.equal(db.prepare('SELECT count(*) n FROM yw_orders').get().n,0);
 }finally{db.close();}
});
test('import dostaw Baltexu jest dostępny wyłącznie administratorowi',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);
  for(const role of ['admin','technologist']){
   let html='';Y.handle({db,p:'/magazyn-przedzy',req:{method:'GET',session:{csrf:'x'},user:{id:1,role}},res:{},
    url:new URL('http://localhost/magazyn-przedzy?tab=deliveries'),send:(a,b,c,body)=>html=body,getFlashes:()=>[]});
   assert.equal(html.includes('Ściągnij dostawy Baltexu z Excela'),role==='admin');
  }
  assert.throws(()=>Y.handle({db,p:'/magazyn-przedzy/deliveries-workbook',req:{method:'POST',session:{csrf:'x'},user:{id:2,role:'technologist'}},res:{},form:{},fail:(s,m)=>{assert.equal(s,403);throw Error(m);}}),/administrator/);
 }finally{db.close();}
});
