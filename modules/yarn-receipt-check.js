'use strict';
const Orders=require('./yarn-order-support');
const num=v=>{if(v===null||v===undefined||String(v).trim()==='')return null;const n=Number(String(v).trim().replace(',','.'));return Number.isFinite(n)?n:null;};
const kind=v=>['kopsy','cone','kontenery','container'].includes(v)?'kopsy':['tarczówki','beam'].includes(v)?'tarczówki':'';
function compare(db,f){
 if(!f.order_id)return {notes:[],differences:[]};
 const row=db.prepare('SELECT * FROM yw_orders WHERE id=?').get(Number(f.order_id));
 if(!row||!['open','partial'].includes(Orders.statusAndEta(db,row).status))throw Object.assign(Error('Wybierz otwarte zamówienie.'),{status:400});
 const order=JSON.parse(row.data),notes=[],differences=[];
 const expectedPrice=num(order.price_value)??num(String(order.price||'').match(/\d+(?:[.,]\d+)?/)?.[0]);
 const actualPrice=num(f.price_value),expectedCurrency=order.currency||String(order.price||'').match(/EUR|PLN|USD|GBP/i)?.[0]?.toUpperCase()||'EUR';
 if(expectedPrice===null||actualPrice===null)differences.push('Nie można porównać ceny. Sprawdź cenę za kg.');
 else if(Math.abs(expectedPrice-actualPrice)>0.00001||expectedCurrency!==f.currency)differences.push(`Cena za kg: zamówiono ${expectedPrice} ${expectedCurrency}, przyjęcie ${actualPrice} ${f.currency||'—'}.`);
 else notes.push('Cena za kg zgodna.');
 const schedule=Array.isArray(order.schedule)?order.schedule:[];
 if(schedule.length&&!schedule.some(s=>kind(s.kind)===kind(f.kind)))differences.push('Rodzaj opakowania różni się od zamówienia.');
 const samePieces=schedule.length&&schedule.every(s=>s.kind!=='kontenery'&&kind(s.kind)===kind(f.kind)&&kind(s.kind));
 const qty=num(f.qty),kg=num(f.kg);
 if(samePieces){
  const total=schedule.reduce((n,s)=>n+(Number(s.packages)||0),0),remaining=Math.max(0,total-Orders.receivedQty(db,row.id));
  notes.push(`Pozostało ${remaining} szt. z ${total}.`);
  if(qty!==null){if(qty>remaining)differences.push('Przyjęto więcej sztuk niż pozostało w zamówieniu.');
  else if(qty<remaining)notes.push('Przyjęcie częściowe.');else notes.push('Ilość sztuk zgodna.');}
  if(Number(order.orderedKg)>0&&kg!==null&&Orders.receivedKg(db,row.id)+kg>Number(order.orderedKg)+0.001)differences.push('Masa przekracza planowaną ilość kg.');
 }else if(Number(order.orderedKg)>0){
  const remaining=Math.max(0,Number(order.orderedKg)-Orders.receivedKg(db,row.id));
  notes.push(`Pozostało ${remaining.toLocaleString('pl-PL')} kg.`);
  if(kg!==null){if(kg>remaining+0.001)differences.push('Masa przekracza pozostałą ilość kg.');
  else if(kg<remaining-0.001)notes.push('Przyjęcie częściowe.');else notes.push('Masa zgodna.');}
 }else differences.push('Nie można porównać liczby opakowań z zamówieniem. Sprawdź ilość ręcznie.');
 if(f.complete==='1'&&notes.includes('Przyjęcie częściowe.'))differences.push('Oznaczasz zamówienie jako całkowicie dostarczone mimo częściowej ilości.');
 const yarnKey=v=>Orders.findYarn(db,v)?.id||Orders.norm(Orders.yarnLabel(v));
 if(f.yarn&&yarnKey(f.yarn)!==yarnKey(order.yarn))differences.push('Rodzaj przędzy różni się od zamówienia.');
 return {notes,differences};
}
module.exports={compare,kind,num};
