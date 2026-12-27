'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const Y=require('../modules/yarn-warehouse');
const Orders=require('../modules/yarn-order-support');

test('zamówienia domyślnie pokazują bieżący rok, a wydania bieżący miesiąc',()=>{
 const db=new DatabaseSync(':memory:');try{
  db.exec('CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT,active INTEGER)');Y.init(db);
  const date=Orders.today(),year=date.slice(0,4),previousYear=String(Number(year)-1);
  const previousMonth=new Date(Date.UTC(Number(year),Number(date.slice(5,7))-2,1)).toISOString().slice(0,10);
  const insert=db.prepare('INSERT INTO yw_orders(number,data,status) VALUES(?,?,?)');
  for(const [number,d] of [['1/'+year,date],['1/'+previousYear,previousYear+'-12-10']])insert.run(number,JSON.stringify({number,date:d,yarn:'PA 22',supplier:'KSO'}),'open');
  Y.receive(db,{yarn:'PA 22',kind:'cone',qty:10,kg:100,lot:'L1'},1);
  for(const d of [date,previousMonth])Y.move(db,{stock_id:1,type:'wydanie',qty:1,kg:10,date:d},1);
  function page(tab){let html='';Y.handle({db,p:'/magazyn-przedzy',req:{method:'GET',session:{csrf:'x'},user:{id:1,role:'admin'}},res:{},url:new URL('http://localhost/magazyn-przedzy?tab='+tab),send:(a,b,c,body)=>html=body,getFlashes:()=>[]});return html;}
  const orders=page('orders'),moves=page('moves');
  assert.match(orders,new RegExp('data-yw-order-filter="year"[\\s\\S]*?value="'+year+'" selected'));
  const orderRows=[...orders.matchAll(/<tr[^>]*data-yw-order-row[^>]*>/g)].map(m=>m[0]);
  assert.equal(orderRows.length,2);assert.ok(orderRows.find(r=>r.includes('data-year="'+previousYear+'"')).includes(' hidden'));
  assert.match(moves,new RegExp('data-move-filter="year"[\\s\\S]*?value="'+year+'" selected'));
  assert.match(moves,new RegExp('data-move-filter="month"[\\s\\S]*?value="'+date.slice(5,7)+'" selected'));
  const moveRows=[...moves.matchAll(/<tr[^>]*data-yw-move-row[^>]*>/g)].map(m=>m[0]);
  assert.equal(moveRows.length,2);assert.equal(moveRows.filter(r=>r.includes(' hidden')).length,1);
 }finally{db.close();}
});
