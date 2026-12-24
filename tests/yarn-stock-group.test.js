'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {stockGroup}=require('../modules/yarn-stock-group');
const Y=require('../modules/yarn-warehouse');

test('grupy rozróżniają rodzinę i numer przędzy',()=>{
 assert.equal(stockGroup('PA 22f1 dtex'),'PA 22');
 assert.equal(stockGroup('pa22 dtex f12 FDY SD'),'PA 22');
 assert.equal(stockGroup('PA 44f1'),'PA 44');
 assert.equal(stockGroup('PES 22f1'),'PES 22');
 assert.notEqual(stockGroup('PA 220f1'),stockGroup('PA 22f1'));
 assert.equal(stockGroup('Lycra 20'),'name:Lycra 20');
});

test('stany udostępniają linki i filtr grupy',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);
  const insert=db.prepare('INSERT INTO yw_stock(data,qty,kg) VALUES(?,1,100)');
  for(const yarn of ['PA 22f1','PA 22f12','PA 44f1','PES 22f1'])insert.run(JSON.stringify({yarn,owner:'Marand'}));
  let html='';
  Y.handle({db,req:{method:'GET',session:{csrf:'x'},user:{id:1,role:'admin'}},res:{},p:'/magazyn-przedzy',url:new URL('http://localhost/magazyn-przedzy?tab=stock&group=PA%2022'),send:(a,b,c,body)=>{html=body;},getFlashes:()=>[]});
  const rows=[...html.matchAll(/<tr[^>]*data-yw-row[^>]*>/g)].map(m=>m[0]);
  assert.equal(rows.length,4);
  assert.equal(rows.filter(r=>!r.includes(' hidden')).length,2);
  assert.match(html,/data-yw-group-link="PA 22"/);
  assert.match(html,/data-yw-group-label>PA 22/);
 }finally{db.close();}
});
