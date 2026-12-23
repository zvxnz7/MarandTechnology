'use strict';
const Orders=require('./yarn-order-support');
const num=v=>{if(v===null||v===undefined||String(v).trim()==='')return null;const n=Number(String(v).trim().replace(',','.'));return Number.isFinite(n)?n:null;};
const kind=v=>['kopsy','cone','kontenery','container'].includes(v)?'kopsy':['tarczówki','beam'].includes(v)?'tarczówki':'';
const packageKind=v=>['kontenery','container','containers'].includes(v)?'container':kind(v)==='tarczówki'?'beam':kind(v)==='kopsy'?'cone':'';
function compare(db,f){
 if(!f.order_id)return {notes:[],differences:[],fields:[]};
 const row=db.prepare('SELECT * FROM yw_orders WHERE id=?').get(Number(f.order_id));
 if(!row||!['open','partial'].includes(Orders.statusAndEta(db,row).status))throw Object.assign(Error('Wybierz otwarte zamówienie.'),{status:400});
 const order=JSON.parse(row.data),notes=[],differences=[];
 const expectedPrice=num(order.price_value)??num(String(order.price||'').match(/\d+(?:[.,]\d+)?/)?.[0]);
 const actualPrice=num(f.price_value),expectedCurrency=order.currency||String(order.price||'').match(/EUR|PLN|USD|GBP/i)?.[0]?.toUpperCase()||'EUR';
 if(expectedPrice!==null&&actualPrice===null)differences.push('Nie podano ceny dostawy. Sprawdź cenę za kg.');
 else if(expectedPrice===null)notes.push('Cena zamówienia nie została podana.');
 else if(Math.abs(expectedPrice-actualPrice)>0.00001||expectedCurrency!==f.currency)differences.push(`Cena za kg: zamówiono ${expectedPrice} ${expectedCurrency}, przyjęcie ${actualPrice} ${f.currency||'—'}.`);
 else notes.push('Cena za kg zgodna.');
 const schedule=Array.isArray(order.schedule)?order.schedule:[];
 if(f.supplier&&order.supplier&&Orders.norm(f.supplier)!==Orders.norm(order.supplier))differences.push('Dostawca różni się od zamówienia.');
 if(schedule.length&&!schedule.some(s=>packageKind(s.kind)===packageKind(f.kind)))differences.push('Rodzaj opakowania różni się od zamówienia.');
 const normalizeSize=v=>String(v||'').toLowerCase().replace(/\s+/g,'').replace(/×/g,'x');
 if(packageKind(f.kind)==='beam'&&f.size&&schedule.some(s=>s.size)&&!schedule.some(s=>normalizeSize(s.size)===normalizeSize(f.size)))
  differences.push('Rozmiar tarczówki różni się od zamówienia.');
 const samePieces=schedule.length&&schedule.every(s=>s.kind!=='kontenery'&&Number(s.packages)>0&&packageKind(s.kind)===packageKind(f.kind)&&kind(s.kind));
 const qty=num(f.qty),kg=num(f.kg);
 if(samePieces){
  const total=schedule.reduce((n,s)=>n+(Number(s.packages)||0),0),remaining=Math.max(0,total-Orders.receivedQty(db,row.id));
  notes.push(`Pozostało ${remaining} szt. z ${total}.`);
  if(qty!==null){if(qty>remaining)differences.push('Przyjęto więcej sztuk niż pozostało w zamówieniu.');
  else if(qty<remaining)notes.push('Przyjęcie częściowe.');else notes.push('Ilość sztuk zgodna.');}
  if(Number(order.orderedKg)>0&&kg!==null){
   const accumulated=Orders.receivedKg(db,row.id)+kg;
   if(accumulated>Number(order.orderedKg)+0.001)differences.push('Masa przekracza planowaną ilość kg.');
   else if(qty!==null&&qty===remaining&&Math.abs(accumulated-Number(order.orderedKg))>0.001)
    differences.push('Łączna masa dostaw różni się od masy zamówionej.');
  }
 }else if(Number(order.orderedKg)>0){
  const remaining=Math.max(0,Number(order.orderedKg)-Orders.receivedKg(db,row.id));
  notes.push(`Pozostało ${remaining.toLocaleString('pl-PL')} kg.`);
  if(kg!==null){if(kg>remaining+0.001)differences.push('Masa przekracza pozostałą ilość kg.');
  else if(kg<remaining-0.001)notes.push('Przyjęcie częściowe.');else notes.push('Masa zgodna.');}
 }else notes.push('Ilość przyjmowana według rzeczywistej dostawy.');
 if(f.complete==='1'&&notes.includes('Przyjęcie częściowe.'))differences.push('Oznaczasz zamówienie jako całkowicie dostarczone mimo częściowej ilości.');
 const yarnKey=v=>Orders.findYarn(db,v)?.id||Orders.norm(Orders.yarnLabel(v));
 if(f.yarn&&yarnKey(f.yarn)!==yarnKey(order.yarn))differences.push('Rodzaj przędzy różni się od zamówienia.');
 const fields=[];
 for(const d of differences){
  if(d.startsWith('Cena za kg')||d.startsWith('Nie podano ceny'))fields.push('price_value','currency');
  else if(d.startsWith('Dostawca'))fields.push('supplier');
  else if(d.startsWith('Rodzaj opakowania'))fields.push('kind');
  else if(d.startsWith('Rozmiar'))fields.push('size');
  else if(d.startsWith('Przyjęto więcej'))fields.push('qty');
  else if(d.includes('mas')||d.includes('Masa'))fields.push('kg');
  else if(d.startsWith('Rodzaj przędzy'))fields.push('yarn');
 }
 return {notes,differences,fields};
}
module.exports={compare,kind,packageKind,num};
