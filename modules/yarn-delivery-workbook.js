'use strict';
const {createHash}=require('node:crypto');
const {readWorkbook,normalizeHeader:norm}=require('./xlsx-reader');
const Owners=require('./yarn-owners');
const Orders=require('./yarn-order-support');
const Counts=require('./yarn-counts');
const clean=v=>String(v??'').trim();
const num=v=>Number(clean(v).replace(/\s/g,'').replace(',','.'));
const esc=v=>clean(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function date(v){
 const s=clean(v);
 if(/^\d+(?:\.0+)?$/.test(s)&&num(s)>=20000&&num(s)<=90000)return new Date(Date.UTC(1899,11,30)+num(s)*86400000).toISOString().slice(0,10);
 if(/^\d{4}-\d{2}-\d{2}/.test(s))return s.slice(0,10);
 const m=s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})$/);
 return m?(m[3].length===2?'20':'')+m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0'):'';
}
function rowsFromWorkbook(bytes){
 const sheets=readWorkbook(bytes),monthly=sheets.filter(s=>/^(styczen|luty|marzec|kwiecien|maj|czerwiec|lipiec|sierpien|wrzesien|pazdziernik|listopad|grudzien) \d{4}$/.test(norm(s.name)));
 const selected=monthly.length?monthly:sheets.filter(s=>norm(s.name)==='rejestr dostaw');
 if(!selected.length)throw Error('Nie znaleziono arkuszy rejestru dostaw.');
 const rows=[],occurrences=new Map();let skipped=0;
 for(const sheet of selected){
 const header=sheet.rows.find(r=>r.map(norm).includes('data dostawy')&&r.map(norm).includes('dostawca'));
 if(!header)continue;
 const h=header.map(norm),col=(...names)=>h.findIndex(x=>names.includes(x));
 const c={date:col('data dostawy'),supplier:col('dostawca'),yarn:col('przedza','rodzaj przedzy'),qty:col('ilosc [szt.]','ilosc sztuk'),kg:col('ilosc [kg]','waga total'),lot:col('lot'),threads:col('ends','ilosc ends','liczba ends','ilosc nici'),warp:col('nr osnowy'),note:col('uwagi')};
 if(c.yarn<0||c.qty<0||c.kg<0)throw Error('Brak kolumn przędzy, ilości lub masy.');
 for(const r of sheet.rows){
  if(Owners.inLabel(r[c.supplier])!=='Baltex')continue;
  const quantity=clean(r[c.qty]),beam=quantity.match(/^(\d+)\s*T(?:\s+(\S+))?/i);
  const qty=beam?Number(beam[1]):num(quantity),kg=num(r[c.kg]),day=date(r[c.date]),yarn=clean(r[c.yarn]);
  if(!day||!yarn||!Number.isInteger(qty)||qty<=0||!Number.isFinite(kg)||kg<=0){skipped++;continue;}
  if(beam)Counts.ends(r[c.threads]);
  const data={date:day,supplier:clean(r[c.supplier]),owner:'Baltex',yarn,qty,quantity,kg,lot:clean(r[c.lot]),
   kind:beam?'tarczówki':'kopsy',size:beam?.[2]||'',threads:clean(r[c.threads]),warp:clean(r[c.warp]),note:clean(r[c.note])};
  const hash=createHash('sha256').update(JSON.stringify(data)).digest('hex'),n=(occurrences.get(hash)||0)+1;occurrences.set(hash,n);
  rows.push({data,source_key:'baltex:'+hash+':'+n,row:r.number,sheet:sheet.name});
 }
 }
 if(!rows.length)throw Error('Nie znaleziono kompletnych dostaw Baltexu.');
 return {rows,skipped};
}
function plan(db,rows){
 const existing=db.prepare("SELECT * FROM yw_deliveries WHERE coalesce(json_extract(data,'$.voided_at'),'')=''").all()
  .map(r=>({...r,entry:JSON.parse(r.data)})),used=new Set();
 const key=v=>norm(v).replace(/\s+/g,'');
 const yarn=v=>key(Orders.findYarn(db,v)?.label||Orders.yarnLabel(v));
 const count=d=>Number(d.qty)||Number(clean(d.quantity).match(/^\d+/)?.[0])||0;
 return rows.map(row=>{
  const d=row.data,byKey=existing.find(r=>r.entry.workbook_source_key===row.source_key);
  if(byKey){used.add(byKey.id);return {row,status:'istnieje'};}
  const match=existing.find(r=>!used.has(r.id)&&date(r.entry.date)===d.date&&yarn(r.entry.yarn)===yarn(d.yarn)&&
   key(r.entry.lot)===key(d.lot)&&Math.abs(Number(r.entry.kg)-d.kg)<0.0001&&count(r.entry)===d.qty&&
   (key(r.entry.supplier)===key(d.supplier)||Owners.inLabel(r.entry.supplier)==='Baltex'));
  if(!match)return {row,status:'do dodania'};
  used.add(match.id);
  if(Owners.key(match.entry.owner)==='baltex')return {row,status:'istnieje'};
  if(match.entry.stock_id||match.entry.owner)return {row,status:'do sprawdzenia'};
  return {row,status:'uzupełnij właściciela',delivery:match};
 });
}
function render(csrf){
 return '<details class="panel padded" data-stock-workbook data-workbook-endpoint="/magazyn-przedzy/deliveries-workbook" data-workbook-target="deliveries">'+
 '<summary>Ściągnij dostawy Baltexu z Excela</summary><p>Wybierz Rejestr dostaw. Import uzupełni rekordy dostaw bez zmiany stanów i zamówień.</p>'+
 '<input type="hidden" data-workbook-csrf value="'+esc(csrf)+'"><label>Plik XLSX <input type="file" accept=".xlsx" data-workbook-file></label>'+
 '<button type="button" class="button" data-workbook-preview>Sprawdź arkusz</button> <button type="button" class="primary" data-workbook-apply hidden>Uzupełnij dostawy</button>'+
 '<div data-workbook-result role="status"></div></details><script defer src="/static/yarn-stock-workbook.js"></script>';
}
module.exports={rowsFromWorkbook,plan,render};
