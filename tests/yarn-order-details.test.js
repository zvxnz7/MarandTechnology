'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const Orders=require('../modules/yarn-order-support');
const Y=require('../modules/yarn-warehouse');
const base={supplier:'KSO',yarn:'PA 22f1',price_value:'3,20',currency:'EUR'};
const parse=rows=>Orders.parseOrder({...base,schedule:JSON.stringify(rows)});
test('beam zachowuje rozmiar, nici, metry, ETA i info',()=>{
 const o=parse([{kind:'tarczówki',packages:4,size:'30x42',threads:'600',meters:'81000',eta:'styczeń',info:'taped'}]);
 assert.equal(o.schedule[0].size,'30x42');assert.equal(o.schedule[0].threads,'600');
 assert.equal(o.schedule[0].meters,'81000');assert.equal(o.schedule[0].eta,'styczeń');
 assert.equal(o.schedule[0].info,'taped');assert.equal(o.orderedKg,null);
});
test('cone dopuszcza puste dane i wylicza trzecią wartość z dwóch',()=>{
 assert.equal(parse([{kind:'kopsy'}]).schedule[0].packages,null);
 const a=parse([{kind:'kopsy',packages:10,unitKg:'2,5'}]).schedule[0];
 assert.equal(a.kg,25);
 const b=parse([{kind:'kopsy',packages:10,kg:24}]).schedule[0];
 assert.equal(b.unitKg,2.4);
 const c=parse([{kind:'kopsy',kg:24,unitKg:2.4}]).schedule[0];
 assert.equal(c.packages,10);
 assert.throws(()=>parse([{kind:'kopsy',kg:'abc'}]),/wagę/);
});
test('starszy kontener przy korekcie przechodzi na cone z informacją',()=>{
 const o=parse([{kind:'kontenery',packages:2,kg:500,info:'ASAP'}]);
 assert.equal(o.schedule[0].kind,'kopsy');assert.equal(o.schedule[0].packages,null);
 assert.match(o.schedule[0].info,/kontener/);assert.match(o.schedule[0].info,/ASAP/);
});
test('container jest opcjonalną informacją dla cone',()=>{
 const o=parse([{kind:'kopsy',packages:10,unitKg:2,container:'MSCU 1234567'}]);
 assert.equal(o.schedule[0].container,'MSCU 1234567');
 assert.equal(o.schedule[0].kg,20);
 assert.equal(parse([{kind:'tarczówki',packages:2,container:'MSCU'}]).schedule[0].container,'');
});
test('ilość cone może być podana jako liczba kontenerów',()=>{
 const o=parse([{kind:'kopsy',packages:'2 containers',kg:480}]);
 assert.equal(o.schedule[0].packages,null);assert.equal(o.schedule[0].containerQty,2);
 assert.equal(o.orderedKg,480);assert.match(o.quantity,/2 containers/);
 assert.throws(()=>parse([{kind:'kopsy',packages:'0 container'}]),/kontenerów/);
 assert.match(Orders.orderQuantityLabel(o),/2 containers/);
 assert.doesNotMatch(Orders.orderQuantityLabel(o),/cone/);
});
test('lista zachowuje container także w starszych zamówieniach',()=>{
 assert.match(Orders.orderQuantityLabel({schedule:[{kind:'kopsy',container:'1 container',packages:null,kg:120}],quantity:'cone'}),/1 container/);
 assert.match(Orders.orderQuantityLabel({schedule:[{kind:'kontenery',packages:2}],quantity:'cone'}),/2 containers/);
 assert.match(Orders.orderQuantityLabel({schedule:[{kind:'kopsy',packages:10}],quantity:'10 kopsy'}),/10 cones/);
});

test('container z rozmiarem bez liczby cone można zapisać i wyświetlić',()=>{
 const o=parse([{kind:'kopsy',packages:"container 40'"}]);
 assert.equal(o.schedule[0].containerQty,1);
 assert.equal(o.schedule[0].packages,null);
 assert.equal(o.schedule[0].containerLabel,"container 40'");
 assert.equal(o.orderedKg,null);
 assert.match(Orders.orderQuantityLabel(o),/container 40'/);
 const twenty=parse([{kind:'kopsy',packages:"container 20'"}]);
 assert.equal(twenty.schedule[0].containerLabel,"container 20'");
 assert.match(Orders.orderQuantityLabel(twenty),/container 20'/);
 const polish=parse([{kind:'kopsy',packages:"kontener 20'"}]);
 assert.equal(polish.schedule[0].containerQty,1);
 assert.equal(polish.schedule[0].containerLabel,"container 20'");
 const two=parse([{kind:'kopsy',packages:"2 containers 40'",kg:480}]);
 assert.equal(two.schedule[0].containerQty,2);
 assert.match(two.quantity,/2 containers 40'/);
});
test('zamówienie cone bez ilości może zakończyć się według masy',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);
  const o=parse([{kind:'kopsy',kg:24}]);
  db.prepare("INSERT INTO yw_orders(id,number,data,status) VALUES(1,'1/2026',?,'open')").run(JSON.stringify(o));
  assert.equal(Orders.complete(db,1,o),false);
  Y.receive(db,{order_id:1,yarn:'PA 22f1',kind:'cone',qty:10,kg:24,lot:'L1',price_value:3.2,currency:'EUR'},1);
  assert.equal(Orders.complete(db,1,o),true);
 }finally{db.close();}
});
