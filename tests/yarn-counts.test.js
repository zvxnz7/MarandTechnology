'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const Counts=require('../modules/yarn-counts');
const Y=require('../modules/yarn-warehouse');
const Orders=require('../modules/yarn-order-support');
test('Ends wyświetla całe jednostki bez zer po przecinku i odrzuca ułamki',()=>{
 assert.equal(Counts.wholeLabel('580.0'),'580');assert.equal(Counts.wholeLabel('83000.0'),'83000');
 assert.equal(Counts.ends('600,00'),'600');assert.equal(Counts.ends(''),'');
 assert.throws(()=>Counts.ends('580.5'),/liczbą całkowitą/);
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);db.prepare('INSERT INTO yw_stock(data,qty,kg) VALUES(?,1,100)').run(JSON.stringify({yarn:'PA test',kind:'tarczówki',threads:'580.0',meters:'83000.0'}));
  const stock=Y.stocks(db)[0];assert.equal(stock.threads,'580');assert.equal(stock.meters,'83000');
  assert.throws(()=>Y.receive(db,{yarn:'PA test',kind:'beam',qty:1,kg:100,threads:'580.5'},1),/liczbą całkowitą/);
  const order={supplier:'KSO',yarn:'PA test',price_value:'3',currency:'EUR',schedule:JSON.stringify([{kind:'tarczówki',packages:1,threads:'600.0'}])};
  assert.equal(Orders.parseOrder(order).schedule[0].threads,'600');
  order.schedule=JSON.stringify([{kind:'tarczówki',packages:1,threads:'600.5'}]);assert.throws(()=>Orders.parseOrder(order),/liczbą całkowitą/);
 }finally{db.close();}
});
