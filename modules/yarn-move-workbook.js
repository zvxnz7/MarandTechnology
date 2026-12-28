'use strict';
const {createHash}=require('node:crypto');
const Counts=require('./yarn-counts');
const {readWorkbook,normalizeHeader:norm}=require('./xlsx-reader');
const clean=v=>String(v??'').trim();
const num=v=>Number(clean(v).replace(/\s/g,'').replace(',','.'));
const esc=v=>clean(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function date(v){
 const s=clean(v);
 if(/^\d+(?:\.0+)?$/.test(s)&&num(s)>=20000&&num(s)<=90000)return new Date(Date.UTC(1899,11,30)+num(s)*86400000).toISOString().slice(0,10);
 if(/^\d{4}-\d{2}-\d{2}$/.test(s))return s;
 const m=s.match(/^(\d{2})[.-](\d{2})[.-](\d{4})$/);
 return m?m[3]+'-'+m[2]+'-'+m[1]:'';
}
function rowsFromWorkbook(bytes){
 const sheets=readWorkbook(bytes),rows=[],occurrences=new Map();let skipped=0;
 for(const sheet of sheets){
  const name=norm(sheet.name);
  if(!['snucie','osnowy'].includes(name))continue;
  const beam=name==='osnowy',purpose=beam?'Osnowy':'Snucie';
  for(const cells of sheet.rows){
   if(cells.number===1)continue;
   const yarn=clean(cells[1]),qty=num(cells[beam?5:4]),kg=num(cells[beam?9:6]);
   if(!yarn||!/[\p{L}]/u.test(yarn)||norm(yarn)==='rodzaj przedzy')continue;
   if(!Number.isInteger(qty)||qty<=0||!Number.isFinite(kg)||kg<=0){skipped++;continue;}
   if(beam)Counts.ends(cells[4]);
   const data={yarn,supplier:clean(cells[2]),lot:clean(cells[3]),owner:'',kind:beam?'tarczówki':'kopsy',
    size:beam?clean(cells[6]):'',threads:beam?clean(cells[4]):'',meters:beam?clean(cells[7]):'',
    location:clean(cells[beam?11:8]),delivery_date:clean(cells[beam?10:7]),warp:beam?clean(cells[13]):''};
   const record={data,qty,kg,date:date(cells[0]),purpose,destination:clean(cells[beam?14:10]),note:clean(cells[beam?12:9]),sheet:sheet.name,row:cells.number};
   const fingerprint=createHash('sha256').update(JSON.stringify([name,data,qty,kg,record.date,record.destination,record.note])).digest('hex');
   const occurrence=(occurrences.get(fingerprint)||0)+1;occurrences.set(fingerprint,occurrence);
   record.source_key=name+':'+fingerprint+':'+occurrence;rows.push(record);
  }
 }
 if(!rows.length)throw Error('Nie znaleziono wydań w arkuszach Snucie lub Osnowy.');
 return {rows,skipped};
}
function plan(db,rows){
 const exists=db.prepare('SELECT 1 FROM yw_moves WHERE source_key=?');
 const occupied=db.prepare("SELECT 1 FROM yw_moves WHERE json_extract(history_data,'$.source')=? AND source_key IS NOT NULL");
 return rows.map(row=>({row,status:exists.get(row.source_key)?'istnieje':
  occupied.get(row.sheet+':'+row.row)?'do sprawdzenia':'do dodania'}));
}
function render(csrf){
 return '<details class="panel padded" data-stock-workbook data-workbook-endpoint="/magazyn-przedzy/moves-workbook" data-workbook-target="moves">'+
 '<summary>Ściągnij wydania z Excela</summary><p>Import zapisze wyłącznie rekordy z arkuszy Snucie i Osnowy. Nie połączy ich z partiami i nie zmieni stanów magazynowych.</p>'+
 '<input type="hidden" data-workbook-csrf value="'+esc(csrf)+'"><label>Plik XLSX <input type="file" accept=".xlsx" data-workbook-file></label>'+
 '<button type="button" class="button" data-workbook-preview>Sprawdź arkusz</button> <button type="button" class="primary" data-workbook-apply hidden>Dodaj rekordy wydań</button>'+
 '<div data-workbook-result role="status"></div></details><script defer src="/static/yarn-stock-workbook.js"></script>';
}
module.exports={rowsFromWorkbook,plan,render};
