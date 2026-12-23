'use strict';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const Access=require('./access-policy');
function init(db){
 db.exec(`CREATE TABLE IF NOT EXISTS yw_receipt_nok(id INTEGER PRIMARY KEY,delivery_id INTEGER NOT NULL UNIQUE,order_id INTEGER,recipient_id INTEGER,reported_by INTEGER NOT NULL,created_at TEXT NOT NULL,comment TEXT NOT NULL,details TEXT NOT NULL,resolved_by INTEGER,resolved_at TEXT,resolution TEXT DEFAULT '');`);
 const columns=db.prepare('PRAGMA table_info(yw_receipt_nok)').all().map(c=>c.name);
 if(!columns.includes('deleted_at'))db.exec('ALTER TABLE yw_receipt_nok ADD COLUMN deleted_at TEXT');
 if(!columns.includes('deleted_by'))db.exec('ALTER TABLE yw_receipt_nok ADD COLUMN deleted_by INTEGER');
 if(!db.prepare('PRAGMA table_info(yw_orders)').all().some(c=>c.name==='created_by'))db.exec('ALTER TABLE yw_orders ADD COLUMN created_by INTEGER');
 db.exec("UPDATE yw_orders SET created_by=(SELECT user_id FROM yw_order_submissions s WHERE s.order_id=yw_orders.id ORDER BY created_at,token LIMIT 1) WHERE created_by IS NULL AND EXISTS(SELECT 1 FROM yw_order_submissions s WHERE s.order_id=yw_orders.id)");
}
function report(db,{deliveryId,orderId,user,comment,details}){
 const order=orderId?db.prepare('SELECT created_by FROM yw_orders WHERE id=?').get(orderId):null;
 db.prepare('INSERT INTO yw_receipt_nok(delivery_id,order_id,recipient_id,reported_by,created_at,comment,details) VALUES(?,?,?,?,?,?,?)')
  .run(deliveryId,orderId||null,order?.created_by||null,user,new Date().toISOString(),String(comment||'').trim().slice(0,3000),JSON.stringify(details));
 db.prepare("UPDATE yw_deliveries SET review='NOK do wyjaśnienia' WHERE id=?").run(deliveryId);
}
function canApprove(db,user){try{return Boolean(user?.id&&Access.canApproveYarnNok(db,user.id));}catch{return false;}}
function canSee(db,row,user){return user?.role==='admin'||canApprove(db,user)||row.recipient_id===user?.id;}
function visibleAt(row,now=new Date()){
 if(!row.resolved_at)return true;
 const date=new Date(row.resolved_at);if(!Number.isFinite(date.getTime()))return true;
 const day=date.getUTCDate();date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()+2);
 const last=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();
 date.setUTCDate(Math.min(day,last));return now<date;
}
function list(db,user){
 if(!db||!user)return [];
 try{return db.prepare(`SELECT n.*,u.name reporter,r.name resolver,o.number order_number FROM yw_receipt_nok n LEFT JOIN users u ON u.id=n.reported_by LEFT JOIN users r ON r.id=n.resolved_by LEFT JOIN yw_orders o ON o.id=n.order_id WHERE n.deleted_at IS NULL ORDER BY n.id DESC`).all().filter(r=>canSee(db,r,user)&&visibleAt(r));}catch{return [];}
}
function count(db,user){
 if(!db||!user)return 0;
 try{return Number((user.role==='admin'||canApprove(db,user)?db.prepare('SELECT count(*) n FROM yw_receipt_nok WHERE resolved_at IS NULL AND deleted_at IS NULL').get():db.prepare('SELECT count(*) n FROM yw_receipt_nok WHERE resolved_at IS NULL AND deleted_at IS NULL AND recipient_id=?').get(user.id)).n);}catch{return 0;}
}
function resolve(db,id,user,comment){
 const row=db.prepare('SELECT * FROM yw_receipt_nok WHERE id=?').get(id);
 if(!row||row.deleted_at||!canApprove(db,user)||!visibleAt(row))throw Object.assign(Error('Brak uprawnienia do zatwierdzania NOK.'),{status:403});
 const resolution=String(comment||'').trim().slice(0,3000);
 if(!resolution)throw Object.assign(Error('Wpisz decyzję lub działania.'),{status:400});
 db.prepare('INSERT INTO yw_audit(entity,entity_id,action,previous,user_id,at) VALUES(?,?,?,?,?,?)')
  .run('receipt-nok',id,row.resolved_at?'zmieniono decyzję':'zamknięto',JSON.stringify({resolved_by:row.resolved_by,resolved_at:row.resolved_at,resolution:row.resolution}),user.id,new Date().toISOString());
 db.prepare('UPDATE yw_receipt_nok SET resolved_by=?,resolved_at=coalesce(resolved_at,?),resolution=? WHERE id=?').run(user.id,new Date().toISOString(),resolution,id);
 db.prepare("UPDATE yw_deliveries SET review='Wyjaśniono' WHERE id=?").run(row.delivery_id);
}
function deletable(db,id,user){
 const row=db.prepare('SELECT * FROM yw_receipt_nok WHERE id=? AND deleted_at IS NULL').get(Number(id));
 if(!row||!canApprove(db,user)||!visibleAt(row))throw Object.assign(Error('Brak uprawnienia do usunięcia NOK.'),{status:403});
 return row;
}
function deleteNok(db,id,user,confirmed){
 if(confirmed!=='1')throw Object.assign(Error('Potwierdź usunięcie NOK.'),{status:400});
 db.exec('BEGIN IMMEDIATE');
 try{
  const row=deletable(db,id,user),at=new Date().toISOString();
  db.prepare('INSERT INTO yw_audit(entity,entity_id,action,previous,user_id,at) VALUES(?,?,?,?,?,?)')
   .run('receipt-nok',row.id,'usunięto',JSON.stringify(row),user.id,at);
  db.prepare('UPDATE yw_receipt_nok SET deleted_at=?,deleted_by=? WHERE id=?').run(at,user.id,row.id);
  db.prepare("UPDATE yw_deliveries SET review='NOK usunięte' WHERE id=?").run(row.delivery_id);
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
}
function confirmation(db,id,user,csrf){
 const row=deletable(db,id,user);
 return '<section class="panel padded"><h2>Usuń zgłoszenie NOK</h2><p>Potwierdź usunięcie zgłoszenia nr '+row.id+'. Historia przyjęcia pozostanie bez zmian.</p>'+
  '<form method="post" action="/magazyn-przedzy/delete-nok"><input type="hidden" name="csrf" value="'+esc(csrf)+'"><input type="hidden" name="id" value="'+row.id+'">'+
  '<label class="account-check"><input type="checkbox" name="confirm" value="1" required> Potwierdzam usunięcie zgłoszenia NOK</label>'+
  '<div class="actions"><a class="button" href="/magazyn-przedzy/nok">Anuluj</a><button class="primary">Usuń NOK</button></div></form></section>';
}
function comparison(d){
 if(!d.ordered)return '';
 const o=d.ordered,schedule=Array.isArray(o.schedule)?o.schedule:[];
 const fields=new Set(d.fields||[]);
 if(!d.fields)for(const message of d.differences||[]){
  if(message.startsWith('Cena za kg')||message.startsWith('Nie podano ceny'))fields.add('price_value');
  else if(message.startsWith('Dostawca'))fields.add('supplier');
  else if(message.startsWith('Rodzaj opakowania'))fields.add('kind');
  else if(message.startsWith('Rozmiar'))fields.add('size');
  else if(message.startsWith('Przyjęto więcej'))fields.add('qty');
  else if(message.includes('mas')||message.includes('Masa'))fields.add('kg');
  else if(message.startsWith('Rodzaj przędzy'))fields.add('yarn');
 }
 const fmt=v=>v===undefined||v===null||v===''?'—':String(v);
 const quantity=schedule.length&&schedule.every(s=>s.kind===schedule[0].kind&&s.kind!=='kontenery')?schedule.reduce((n,s)=>n+(Number(s.packages)||0),0):null;
 const price=(v,c)=>v===undefined||v===null||v===''?'—':fmt(v)+' '+(c||'');
 const rows=[
  ['Dostawca',o.supplier,d.supplier,'supplier'],
  ['Przędza',o.yarn,d.yarn,'yarn'],
  ['Rodzaj',schedule[0]?.kind,d.package_kind||d.kind,'kind'],
  ['Liczba sztuk',quantity,d.qty,'qty'],
  ['Rozmiar tarczówki',schedule[0]?.size,d.size,'size'],
  ['Masa łączna [kg]',o.orderedKg,d.kg,'kg'],
  ['Cena za 1 kg',price(o.price_value,o.currency),price(d.price_value,d.currency),'price_value']
 ].filter(([,a,b])=>fmt(a)!=='—'||fmt(b)!=='—');
 return '<table class="yw-nok-comparison"><thead><tr><th>Parametr</th><th>Zamówiono</th><th>Przyjęto</th></tr></thead><tbody>'+
  rows.map(([label,ordered,actual,key])=>'<tr><th>'+esc(label)+'</th><td>'+esc(fmt(ordered))+'</td><td'+(fields.has(key)?' class="yw-nok-difference"':'')+'>'+esc(fmt(actual))+'</td></tr>').join('')+'</tbody></table>';
}
function render(db,user,csrf){
 const rows=list(db,user);
 const approver=canApprove(db,user);
 if(!rows.length)return '<p>Brak zgłoszeń NOK.</p>';
 return rows.map(r=>{
  let d={};try{d=JSON.parse(r.details);}catch{}
  const date=new Intl.DateTimeFormat('pl-PL',{timeZone:'Europe/Warsaw',dateStyle:'short',timeStyle:'short'}).format(new Date(r.created_at));
  const decision=r.resolved_at?`<p>Decyzja ${esc(r.resolver||'')} · ${esc(r.resolution)}</p>`:'';
  const form=approver?`<form method="post" action="/magazyn-przedzy/resolve-nok"><input type="hidden" name="csrf" value="${esc(csrf)}"><input type="hidden" name="id" value="${r.id}"><label>Decyzja / działania<input name="resolution" maxlength="3000" value="${esc(r.resolution||'')}" required></label><button class="button">${r.resolved_at?'Zmień decyzję':'Zamknij zgłoszenie'}</button></form>`:'';
  const remove=approver?`<a class="button" href="/magazyn-przedzy/nok?delete-nok=${r.id}" aria-label="Usuń NOK">Usuń NOK</a>`:'';
  return `<section class="panel padded yw-nok-card"><h3>${esc(r.order_number||d.ordered?.number||'Dostawa bez zamówienia')} · ${esc(d.supplier||'')} · ${r.resolved_at?'Zamknięte':'Do wyjaśnienia'}</h3><p class="muted">${esc(date)} · ${esc(r.reporter||'Kierownik magazynu')}</p>${comparison(d)||`<p>${esc(d.yarn)} · ${esc(d.qty)} szt. · ${esc(d.kg)} kg</p><p>Cena przyjęcia ${esc(d.price_value||'—')} ${esc(d.currency||'')}</p>`}${(d.differences||[]).map(x=>`<p class="yw-nok-difference yw-nok-message">${esc(x)}</p>`).join('')}<p>${esc(r.comment)}</p>${decision}${form}${remove}</section>`;
 }).join('');
}
module.exports={init,report,list,count,resolve,render,visibleAt,deleteNok,confirmation};
