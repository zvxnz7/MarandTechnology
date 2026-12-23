'use strict';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function init(db){
 db.exec(`CREATE TABLE IF NOT EXISTS yw_receipt_nok(id INTEGER PRIMARY KEY,delivery_id INTEGER NOT NULL UNIQUE,order_id INTEGER,recipient_id INTEGER,reported_by INTEGER NOT NULL,created_at TEXT NOT NULL,comment TEXT NOT NULL,details TEXT NOT NULL,resolved_by INTEGER,resolved_at TEXT,resolution TEXT DEFAULT '');`);
 if(!db.prepare('PRAGMA table_info(yw_orders)').all().some(c=>c.name==='created_by'))db.exec('ALTER TABLE yw_orders ADD COLUMN created_by INTEGER');
 db.exec("UPDATE yw_orders SET created_by=(SELECT user_id FROM yw_order_submissions s WHERE s.order_id=yw_orders.id ORDER BY created_at,token LIMIT 1) WHERE created_by IS NULL AND EXISTS(SELECT 1 FROM yw_order_submissions s WHERE s.order_id=yw_orders.id)");
}
function report(db,{deliveryId,orderId,user,comment,details}){
 const order=orderId?db.prepare('SELECT created_by FROM yw_orders WHERE id=?').get(orderId):null;
 db.prepare('INSERT INTO yw_receipt_nok(delivery_id,order_id,recipient_id,reported_by,created_at,comment,details) VALUES(?,?,?,?,?,?,?)')
  .run(deliveryId,orderId||null,order?.created_by||null,user,new Date().toISOString(),String(comment||'').trim().slice(0,3000),JSON.stringify(details));
 db.prepare("UPDATE yw_deliveries SET review='NOK do wyjaśnienia' WHERE id=?").run(deliveryId);
}
function canSee(row,user){return user?.role==='admin'||row.recipient_id===user?.id;}
function list(db,user){
 if(!db||!user)return [];
 try{return db.prepare(`SELECT n.*,u.name reporter,r.name resolver,o.number order_number FROM yw_receipt_nok n LEFT JOIN users u ON u.id=n.reported_by LEFT JOIN users r ON r.id=n.resolved_by LEFT JOIN yw_orders o ON o.id=n.order_id ORDER BY n.id DESC`).all().filter(r=>canSee(r,user));}catch{return [];}
}
function count(db,user){
 if(!db||!user)return 0;
 try{return Number((user.role==='admin'?db.prepare('SELECT count(*) n FROM yw_receipt_nok WHERE resolved_at IS NULL').get():db.prepare('SELECT count(*) n FROM yw_receipt_nok WHERE resolved_at IS NULL AND recipient_id=?').get(user.id)).n);}catch{return 0;}
}
function resolve(db,id,user,comment){
 const row=db.prepare('SELECT * FROM yw_receipt_nok WHERE id=?').get(id);
 if(!row||!canSee(row,user))throw Object.assign(Error('Brak dostępu do zgłoszenia.'),{status:403});
 if(row.resolved_at)return;
 db.prepare('UPDATE yw_receipt_nok SET resolved_by=?,resolved_at=?,resolution=? WHERE id=? AND resolved_at IS NULL').run(user.id,new Date().toISOString(),String(comment||'').trim().slice(0,3000),id);
 db.prepare("UPDATE yw_deliveries SET review='Wyjaśniono' WHERE id=?").run(row.delivery_id);
}
function render(db,user,csrf){
 const rows=list(db,user);
 if(!rows.length)return '<p>Brak zgłoszeń NOK.</p>';
 return rows.map(r=>{
  let d={};try{d=JSON.parse(r.details);}catch{}
  const date=new Intl.DateTimeFormat('pl-PL',{timeZone:'Europe/Warsaw',dateStyle:'short',timeStyle:'short'}).format(new Date(r.created_at));
  return `<section class="panel padded yw-nok-card"><h3>${esc(r.order_number||d.ordered?.number||'Dostawa bez zamówienia')} · ${esc(d.supplier||'')} · ${r.resolved_at?'Zamknięte':'Do wyjaśnienia'}</h3><p class="muted">${esc(date)} · ${esc(r.reporter||'Kierownik magazynu')}</p><p>${esc(d.yarn)} · ${esc(d.qty)} szt. · ${esc(d.kg)} kg</p><p>Cena przyjęcia ${esc(d.price_value||'—')} ${esc(d.currency||'')}</p>${(d.differences||[]).map(x=>`<p class="yw-receipt-warning">${esc(x)}</p>`).join('')}<p>${esc(r.comment)}</p>${r.resolved_at?`<p>Decyzja ${esc(r.resolver||'')} · ${esc(r.resolution)}</p>`:`<form method="post" action="/magazyn-przedzy/resolve-nok"><input type="hidden" name="csrf" value="${esc(csrf)}"><input type="hidden" name="id" value="${r.id}"><label>Decyzja / działania<input name="resolution" maxlength="3000" required></label><button class="button">Zamknij zgłoszenie</button></form>`}</section>`;
 }).join('');
}
module.exports={init,report,list,count,resolve,render};
