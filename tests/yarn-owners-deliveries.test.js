'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const Y=require('../modules/yarn-warehouse');
const Owners=require('../modules/yarn-owners');
const {dateParts}=require('../modules/yarn-deliveries-view');
test('kolory właścicieli są stałe, Baltex jest niebieski',()=>{
 assert.equal(Owners.color(' BALTEX '),215);
 assert.notEqual(Owners.color('Marand'),Owners.color('Baltex'));
 assert.equal(Owners.inLabel('WT Baltex 22'),'Baltex');
 assert.equal(Owners.inLabel('Baltexabc'),'');
 assert.match(Owners.badge('Baltex'),/yw-owner-logo--baltex/);
});
test('przyjęcie bez zamówienia nie tworzy NOK ani ceny',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);
  Y.receive(db,{yarn:'PA test',owner:'__new__',owner_new:'bAlTeX',kind:'cone',qty:4,kg:12,report_nok:'1',price_value:'99',currency:'EUR'},1);
  assert.equal(Y.stocks(db)[0].owner,'Baltex');
  assert.equal(db.prepare('SELECT count(*) n FROM yw_receipt_nok').get().n,0);
  const d=JSON.parse(db.prepare('SELECT data FROM yw_deliveries').get().data);
  assert.equal(d.price_value,undefined);
  assert.equal(d.currency,undefined);
 }finally{db.close();}
});
test('filtry dostaw rozpoznają daty ISO i polskie',()=>{
 assert.deepEqual(dateParts('2026-12-24'),['2026','12']);
 assert.deepEqual(dateParts('24.12.2026'),['2026','12']);
 assert.deepEqual(dateParts(''),['','']);
});
