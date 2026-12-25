'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {workbook}=require('../modules/xlsx');
const W=require('../modules/yarn-stock-workbook');
const Y=require('../modules/yarn-warehouse');
const bytes=()=>workbook(['','PES 167/48 dtex - KAMBRA'],[
 ['','Rodzaj przędzy','Dostawca','LOT','Ilość [szt.]','Kops [kg]','Ilość [kg]','Data dostawy','Miejsce magazynowe','Uwagi'],
 ['','PES 167/48 dtex','JarMag','L1',400,6,2400,46000,'K4',''],
 ['','','','','','Total:',2400]
],'Poliester');
test('odczyt PES z nagłówkiem właściciela i bez podwójnego importu',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);const rows=W.rowsFromWorkbook(bytes());
  assert.equal(rows.length,1);assert.equal(rows[0].owner,'Kambra');assert.equal(rows[0].source,'Poliester:3');
  assert.equal(rows[0].qty,400);assert.equal(rows[0].kg,2400);assert.equal(W.plan(db,rows)[0].status,'do dodania');
  const call=apply=>{
   let response;Y.handle({db,p:'/magazyn-przedzy/stock-workbook',req:{method:'POST',session:{csrf:'x'},user:{id:1,role:'admin'}},res:{},
    form:{file_base64:bytes().toString('base64'),apply},send:(a,b,c,body)=>{response=JSON.parse(body);},fail:(s,m)=>{throw Error(m);}});
   return response;
  };
  assert.equal(call('').counts['do dodania'],1);assert.equal(Y.stocks(db).length,0);
  const saved=call('1');assert.equal(saved.added,1);assert.equal(Y.stocks(db)[0].owner,'Kambra');
  const repeated=call('1');assert.equal(repeated.added,0);assert.equal(repeated.counts.istnieje,1);assert.equal(Y.stocks(db).length,1);
  db.prepare("UPDATE yw_stock SET archived_at='2026-01-01'").run();
  assert.equal(W.plan(db,rows)[0].status,'istnieje');
 }finally{db.close();}
});
test('wydania mają akcje edycji i usunięcia',()=>{
 const db=new DatabaseSync(':memory:');try{
  db.exec('CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT,active INTEGER)');
  Y.init(db);Y.receive(db,{yarn:'PES 167/48 dtex',supplier:'JarMag',owner:'Kambra',kind:'cone',qty:10,kg:60,lot:'L1'},1);
  Y.move(db,{type:'wydanie',stock_id:Y.stocks(db)[0].id,qty:2,kg:12},1);
  let html='';Y.handle({db,p:'/magazyn-przedzy',req:{method:'GET',session:{csrf:'x'},user:{id:1,role:'admin'}},res:{},
   url:new URL('http://localhost/magazyn-przedzy?tab=moves'),send:(a,b,c,body)=>{html=body;},getFlashes:()=>[]});
  assert.match(html,/data-move-action="edit"/);assert.match(html,/data-move-action="delete"/);assert.match(html,/data-issue-search/);
 }finally{db.close();}
});
