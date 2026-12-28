'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const Y=require('../modules/yarn-warehouse');
const O=require('../modules/yarn-order-support');
const Report=require('../modules/yarn-issue-report');
test('raport sumuje rzeczywiste wydania według wzorców i okresu, pomija zwroty i anulowane',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);const standard=O.addYarn(db,'PA 22f1');O.linkYarn(db,'Stary zapis',standard.id);
  const stock=Number(db.prepare('INSERT INTO yw_stock(data,qty,kg) VALUES(?,10,1000)').run(JSON.stringify({yarn:'PA 22f1',owner:'Marand'})).lastInsertRowid);
  const insert=db.prepare('INSERT INTO yw_moves(stock_id,type,qty,kg,date,purpose,cancelled,history_data) VALUES(?,?,1,?,?,?,?,?)');
  insert.run(stock,'wydanie',100.1,'2026-12-01','Snucie',0,null);
  insert.run(null,'wydanie',25.2,'15.12.26','Osnowy',0,JSON.stringify({yarn:'Stary zapis',owner:'Baltex'}));
  insert.run(null,'wydanie',50,'2026-12-31','Snucie',0,JSON.stringify({yarn:'PES 76f1',owner:'Baltex'}));
  insert.run(stock,'zwrot',20,'2026-12-10','Snucie',0,null);
  insert.run(stock,'wydanie',99,'2026-12-10','Snucie',1,null);
  insert.run(stock,'wydanie',40,'2027-01-01','Snucie',0,null);
  insert.run(stock,'wydanie',15,'','Snucie',0,null);
  const query=new URLSearchParams({from:'2026-12-01',to:'2026-12-31'}),r=Report.build(db,query,'2026-12-23');
  assert.equal(r.count,3);assert.ok(Math.abs(r.total-175.3)<0.0001);assert.equal(r.undated,1);
  assert.equal(r.rows.length,2);assert.equal(r.rows[0].label,'PA 22f1 dtex');assert.equal(r.rows[0].count,2);
  query.set('owner','Baltex');query.set('purpose','Osnowy');const filtered=Report.build(db,query,'2026-12-23');
  assert.equal(filtered.count,1);assert.equal(filtered.total,25.2);assert.match(Report.csv(filtered),/25,2/);
  query.set('from','2027-01-01');assert.ok(Report.build(db,query,'2026-12-23').error);
  assert.equal(Report.dateKey('31.02.26'),'');assert.deepEqual(Report.periods('2026-01-15').previous,['2025-12-01','2025-12-31']);
  const month=Report.build(db,new URLSearchParams({period_year:'2026',period_month:'12'}),'2026-12-23');
  assert.equal(month.from,'2026-12-01');assert.equal(month.to,'2026-12-31');assert.equal(month.count,3);
  const year=Report.build(db,new URLSearchParams({period_year:'2027',period_month:'all'}),'2026-12-23');
  assert.equal(year.from,'2027-01-01');assert.equal(year.to,'2027-12-31');assert.equal(year.count,1);
  assert.deepEqual(Report.selectedPeriod('2028','02'),['2028-02-01','2028-02-29']);
 }finally{db.close();}
});
test('raport jest dostępny z wydań i można pobrać CSV',()=>{
 const db=new DatabaseSync(':memory:');try{
  db.exec('CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT,active INTEGER)');Y.init(db);
  const request=url=>{const res={};Y.handle({db,req:{method:'GET',session:{csrf:'x'},user:{id:1,role:'admin'}},res,p:'/magazyn-przedzy',url:new URL('http://localhost/magazyn-przedzy?'+url),getFlashes:()=>[],send:(a,b,status,body,type,headers)=>Object.assign(res,{status,body,type,headers})});return res;};
  assert.match(request('tab=moves').body,/Raport wydań/);
  assert.match(request('tab=moves&report=1').body,/Raport wydań przędzy/);
  assert.match(request('tab=moves&report=1').body,/data-report-month/);
  assert.doesNotMatch(request('tab=moves&report=1').body,/Bieżący miesiąc|Poprzedni miesiąc|Bieżący rok|yw-report-shortcuts/);
  const csv=request('tab=moves&report=1&format=csv');assert.match(csv.type,/text\/csv/);assert.match(csv.body.toString(),/Masa \[kg\]/);
 }finally{db.close();}
});
