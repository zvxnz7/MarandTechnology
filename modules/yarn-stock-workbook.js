'use strict';
const {readWorkbook,normalizeHeader:norm}=require('./xlsx-reader');
const Owners=require('./yarn-owners');
const Orders=require('./yarn-order-support');
const Counts=require('./yarn-counts');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clean=v=>String(v??'').trim();
const num=v=>Number(clean(v).replace(',','.'));
const key=v=>norm(v).replace(/\s+/g,'');
function date(v){
 const s=clean(v);
 if(/^\d+(?:\.0+)?$/.test(s)&&num(s)>=20000&&num(s)<=90000){
  const d=new Date(Date.UTC(1899,11,30)+num(s)*86400000);
  return d.toISOString().slice(0,10);
 }
 return /^\d{4}-\d{2}-\d{2}$/.test(s)?s:'';
}
function rowsFromWorkbook(bytes){
 const sheets=readWorkbook(bytes),result=[];
 for(const sheet of sheets){
  if(!['poliester','baltex'].includes(norm(sheet.name)))continue;
  let columns=null,heading='',owner=norm(sheet.name)==='baltex'?'Baltex':'Marand';
  for(const row of sheet.rows){
   const cells=row.map(norm),start=cells.indexOf('rodzaj przedzy');
   if(start>=0){
    const index=(...names)=>cells.findIndex(v=>names.includes(v));
    const beam=index('ilosc tarczowek')>=0;
    columns={yarn:start,supplier:index('dostawca'),lot:index('lot'),qty:beam?index('ilosc tarczowek'):index('ilosc kopsow','ilosc [szt.]'),
     kg:beam?index('kg total'):index('waga total','ilosc [kg]'),threads:index('ends','ilosc ends','liczba ends','ilosc nici'),size:index('rozmiar tarczowki'),
     meters:index('metry'),date:index('data dostawy'),location:index('miejsce magazynowe'),note:index('uwagi'),beam};
    owner=Owners.inLabel(heading)||(norm(sheet.name)==='baltex'?'Baltex':'Marand');
    continue;
   }
   if(!columns||cells.some(v=>v==='total:')){columns=null;heading=clean(row[1]||row[2]||row[0]);continue;}
   const c=columns,yarn=clean(row[c.yarn]),qty=num(row[c.qty]),kg=num(row[c.kg]);
   if(!/^PES\b/i.test(yarn)||!Number.isInteger(qty)||qty<=0||!Number.isFinite(kg)||kg<=0)continue;
   if(c.beam)Counts.ends(row[c.threads]);
   result.push({yarn,supplier:clean(row[c.supplier]),lot:clean(row[c.lot]),owner,kind:c.beam?'tarczówki':'kopsy',
    qty,kg,unit_kg:kg/qty,threads:clean(row[c.threads]),size:clean(row[c.size]),meters:clean(row[c.meters]),
    date:date(row[c.date]),location:clean(row[c.location]),note:clean(row[c.note]),source:sheet.name+':'+row.number});
  }
 }
 if(!result.length)throw Error('Nie znaleziono stanów PES w arkuszach Poliester lub Baltex.');
 return result;
}
function plan(db,rows){
 const existing=db.prepare('SELECT * FROM yw_stock').all().map(s=>({...JSON.parse(s.data),id:s.id,qty:s.qty,kg:s.kg,archived_at:s.archived_at}));
 const cache=new Map();
 const yarnKey=v=>{
  const raw=key(v);
  if(!cache.has(raw))cache.set(raw,key(Orders.findYarn(db,v)?.label||Orders.yarnLabel(v)));
  return cache.get(raw);
 };
 const sameBase=(a,b)=>yarnKey(a.yarn)===yarnKey(b.yarn)&&Owners.key(a.owner||'Marand')===Owners.key(b.owner||'Marand');
 const sameAmount=(a,b)=>Number(a.qty)===Number(b.qty)&&Math.abs(Number(a.kg)-Number(b.kg))<0.0001;
 const entries=rows.map(row=>{
  const source=existing.find(s=>s.source===row.source);
  if(source)return {row,status:'istnieje'};
  const exact=existing.find(s=>sameBase(s,row)&&key(s.lot)===key(row.lot)&&sameAmount(s,row)&&
   (row.lot||key(s.supplier)===key(row.supplier)));
  if(exact)return {row,status:'istnieje'};
  const conflict=row.lot&&existing.some(s=>key(s.lot)===key(row.lot)&&
   (sameBase(s,row)&&!String(s.source||'').startsWith(row.source.split(':')[0]+':')||
    yarnKey(s.yarn)===yarnKey(row.yarn)&&sameAmount(s,row)&&!s.source&&Owners.key(s.owner||'Marand')!==Owners.key(row.owner)));
  return {row,status:conflict?'do sprawdzenia':'do dodania'};
 });
 return entries;
}
function render(csrf){
 return '<details class="panel padded" data-stock-workbook><summary>Uzupełnij brakujące stany PES z arkusza Excel</summary>'+
 '<p>Wybierz oryginalny arkusz stanów. Podgląd pokaże brakujące pozycje i możliwe konflikty. Istniejące partie pozostaną bez zmian.</p>'+
 '<input type="hidden" data-workbook-csrf value="'+esc(csrf)+'"><label>Plik XLSX <input type="file" accept=".xlsx" data-workbook-file></label>'+
 '<button type="button" class="button" data-workbook-preview>Sprawdź arkusz</button> <button type="button" class="primary" data-workbook-apply hidden>Uzupełnij brakujące stany</button>'+
 '<div data-workbook-result role="status"></div></details><script defer src="/static/yarn-stock-workbook.js"></script>';
}
module.exports={rowsFromWorkbook,plan,render};
