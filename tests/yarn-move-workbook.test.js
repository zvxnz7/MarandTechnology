'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {workbook}=require('../modules/xlsx');
const Y=require('../modules/yarn-warehouse');
const W=require('../modules/yarn-move-workbook');
test('import wydań zapisuje niezależne rekordy bez zmiany stanów i duplikatów',()=>{
 const bytes=workbook(['Data wywiezienia na snowalnię','Rodzaj przędzy','Dostawca','LOT','Ilość kopsów','Waga kopsa','Waga total','Data dostawy','Miejsce magazynowe','Uwagi','Przeznaczenie'],[
  [46000,'PES 167/48','JarMag','L1',4,6,24,45900,'K4','','S1'],
  [46000,'PES 167/48','JarMag','L1',4,6,24,45900,'K4','','S1']
 ],'Snucie');
 const db=new DatabaseSync(':memory:');try{
  db.exec('CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT,active INTEGER)');
  Y.init(db);Y.receive(db,{yarn:'PES 167/48',supplier:'JarMag',owner:'Kambra',kind:'cone',qty:10,kg:60,lot:'L1'},1);
  const parsed=W.rowsFromWorkbook(bytes);assert.equal(parsed.rows.length,2);
  const call=apply=>{
   let response;Y.handle({db,p:'/magazyn-przedzy/moves-workbook',req:{method:'POST',session:{csrf:'x'},user:{id:1,role:'admin'}},res:{},
    form:{file_base64:bytes.toString('base64'),apply},send:(a,b,c,body)=>{response=JSON.parse(body);},fail:(s,m)=>{throw Error(m);}});
   return response;
  };
  assert.equal(call('').counts['do dodania'],2);assert.equal(call('1').added,2);assert.equal(call('1').added,0);
  assert.equal(db.prepare('SELECT count(*) n FROM yw_moves WHERE stock_id IS NULL').get().n,2);
  assert.equal(Y.stocks(db)[0].available_qty,10);assert.equal(Y.stocks(db)[0].available_kg,60);
  db.prepare("UPDATE yw_moves SET date='2026-12-24'").run();
  let html='';Y.handle({db,p:'/magazyn-przedzy',req:{method:'GET',session:{csrf:'x'},user:{id:1,role:'admin'}},res:{},
   url:new URL('http://localhost/magazyn-przedzy?tab=moves'),send:(a,b,c,body)=>html=body,getFlashes:()=>[]});
  assert.match(html,/<td class="yw-date-cell">24\.12\.26<\/td>/);assert.doesNotMatch(html,/rekord z Excela/);
 }finally{db.close();}
});
test('wydania z Excela są dostępne w interfejsie tylko administratorowi',()=>{
 const db=new DatabaseSync(':memory:');try{
  db.exec('CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT,active INTEGER)');
  Y.init(db);
  for(const role of ['admin','technologist']){
   let html='';Y.handle({db,p:'/magazyn-przedzy',req:{method:'GET',session:{csrf:'x'},user:{id:1,role}},res:{},
    url:new URL('http://localhost/magazyn-przedzy?tab=moves'),send:(a,b,c,body)=>html=body,getFlashes:()=>[]});
   assert.equal(html.includes('Ściągnij wydania z Excela'),role==='admin');
  }
 }finally{db.close();}
});
