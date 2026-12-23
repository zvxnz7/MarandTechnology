'use strict';
const fs=require('node:fs');
const path=require('node:path');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
function released(db,year){
 const row=db.prepare('SELECT value FROM yw_meta WHERE key=?').get('order-released-'+year);
 try{return new Set(JSON.parse(row?.value||'[]'));}catch{return new Set();}
}
function saveReleased(db,year,numbers){
 db.prepare('INSERT INTO yw_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
  .run('order-released-'+year,JSON.stringify([...numbers]));
}
function nextNumber(db,year){
 const key='order-sequence-'+year;
 let last=Number(db.prepare('SELECT value FROM yw_meta WHERE key=?').get(key)?.value)||0;
 const consider=value=>{
  const m=String(value||'').trim().match(/^(\d+)\/(\d{4})$/);
  if(m&&m[2]===year)last=Math.max(last,Number(m[1]));
 };
 const used=new Set();
 for(const r of db.prepare('SELECT number FROM yw_orders').all()){consider(r.number);used.add(r.number);}
 for(const r of db.prepare("SELECT previous FROM yw_audit WHERE entity='order' AND action='usunięto'").all()){
  try{consider(JSON.parse(r.previous).order?.number);}catch{}
 }
 const free=released(db,year);
 const available=[...free].filter(n=>Number.isSafeInteger(n)&&n>0&&!used.has(n+'/'+year)).sort((a,b)=>a-b);
 const next=available.length?available[0]:last+1;
 if(available.length)free.delete(next);
 saveReleased(db,year,free);
 db.prepare('INSERT INTO yw_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,String(Math.max(last,next)));
 return next+'/'+year;
}
function nextId(db){
 return Number(db.prepare("SELECT max(n)+1 AS id FROM (SELECT coalesce(max(id),0) n FROM yw_orders UNION ALL SELECT coalesce(max(entity_id),0) n FROM yw_audit WHERE entity='order')").get().id);
}
function confirmation(order,base,csrf){
 return `<section class="panel padded"><h2>Usuń zamówienie ${esc(order.number)}</h2>
 <p>Numer zostanie zwolniony do ponownego użycia. Powiązane przyjęcia pozostaną w magazynie bez przypisania do zamówienia.</p>
 <form method="post" action="${base}/delete-order"><input type="hidden" name="csrf" value="${esc(csrf)}"><input type="hidden" name="id" value="${order.id}">
 <p><label><input type="checkbox" name="confirm" value="1" required> Potwierdzam trwałe usunięcie zamówienia.</label></p>
 <div class="actions"><a class="button" href="${base}?tab=orders">Wróć</a><button class="primary">Usuń zamówienie</button></div></form></section>`;
}
function remove(db,id,user,storage,audit,pdfRoot=path.join(storage,'zamowienia-przedzy')){
 const originals=[];
 db.exec('BEGIN IMMEDIATE');
 try{
  const o=db.prepare('SELECT * FROM yw_orders WHERE id=?').get(id);
  if(!o)throw Object.assign(Error('Nie znaleziono zamówienia.'),{status:404});
  const deliveries=db.prepare('SELECT * FROM yw_deliveries WHERE order_id=?').all(id);
  const [n,year]=o.number.split('/');
  if(/^\d+$/.test(n)&&/^\d{4}$/.test(year||'')){
   const free=released(db,year);free.add(Number(n));saveReleased(db,year,free);
   const dir=path.join(pdfRoot,year),prefix=n+'-'+year;
   if(fs.existsSync(dir)){
    const files=fs.readdirSync(dir).filter(f=>f===prefix+'.pdf'||(f.startsWith(prefix+'-korekta-')&&/^\d+\.pdf$/.test(f.slice((prefix+'-korekta-').length))));
    if(files.length){
     const archive=path.join(pdfRoot,'usuniete',year,id+'-'+Date.now());
     fs.mkdirSync(archive,{recursive:true});
     for(const f of files){const original=path.join(dir,f);fs.copyFileSync(original,path.join(archive,f));originals.push(original);}
    }
   }
  }
  audit(db,'order',id,'usunięto',{order:o,deliveries},user);
  db.prepare('UPDATE yw_deliveries SET order_id=NULL WHERE order_id=?').run(id);
  db.prepare('DELETE FROM yw_orders WHERE id=?').run(id);
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
 for(const original of originals){try{fs.unlinkSync(original);}catch{}}
}
module.exports={nextNumber,nextId,confirmation,remove};
