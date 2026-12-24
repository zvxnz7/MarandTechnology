'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const Y=require('../modules/yarn-warehouse');
const Orders=require('../modules/yarn-order-support');
const Receipt=require('../modules/yarn-receipt-dialog');

test('przyjęcie sugeruje aktywnych dostawców z kartoteki',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);
  const active=Orders.addSupplier(db,{supplier:'KSO & Partner'}),inactive=Orders.addSupplier(db,{supplier:'Stary'});
  Orders.setSupplierActive(db,inactive.id,false);
  const html=Receipt.render(db,'/magazyn-przedzy','test',[],'2026-12-24');
  assert.match(html,/name="supplier"[^>]*list="yw-receipt-suppliers"/);
  const list=html.match(/<datalist id="yw-receipt-suppliers">([\s\S]*?)<\/datalist>/)[1];
  assert.match(list,/KSO &amp; Partner/);assert.doesNotMatch(list,/Stary/);
  assert.ok(active.id);
 }finally{db.close();}
});
