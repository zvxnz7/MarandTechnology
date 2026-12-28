'use strict';
const fs=require('node:fs');
const path=require('node:path');
const PDF=require('./yarn-order-pdf');
const Orders=require('./yarn-order-support');
const Settings=require('./yarn-settings');
const Delete=require('./yarn-order-delete');
const PdfStorage=require('./yarn-pdf-storage');
const {packageType}=require('./yarn-packaging');
const ReceiptCheck=require('./yarn-receipt-check');
const ReceiptDialog=require('./yarn-receipt-dialog');
const Nok=require('./yarn-receipt-nok');
const Colors=require('./yarn-colors');
const {unitKg}=require('./yarn-weight-format');
const Counts=require('./yarn-counts');
const StockActions=require('./yarn-stock-actions');
const MoveActions=require('./yarn-move-actions');
const StockWorkbook=require('./yarn-stock-workbook');
const MoveWorkbook=require('./yarn-move-workbook');
const DeliveryWorkbook=require('./yarn-delivery-workbook');
const Owners=require('./yarn-owners');
const DeliveriesView=require('./yarn-deliveries-view');
const IssueReport=require('./yarn-issue-report');
const storage=new WeakMap();
const IssuePlans=require('./yarn-issue-plans');
const {createHash}=require('node:crypto');
function stockVersion(stock,delivery){
 return createHash('sha256').update(JSON.stringify([stock?.id,stock?.data,stock?.qty,stock?.kg,stock?.available_qty,stock?.available_kg,delivery?.id,delivery?.data])).digest('hex');
}
function checkVersion(expected,actual){
 if(!expected||expected!==actual)throw Object.assign(Error('Dane zmieniły się od otwarcia formularza. Skopiuj swoje zmiany i otwórz aktualny wpis.'),{status:409});
}
function orderVersion(db,order){
 const deliveries=db.prepare('SELECT * FROM yw_deliveries WHERE order_id=? ORDER BY id').all(order.id);
 return createHash('sha256').update(JSON.stringify([order,deliveries])).digest('hex');
}
function checkBalance(qty,kg){
 if(qty<0||kg < -0.001||(qty===0&&Math.abs(kg)>0.001)||(qty>0&&kg<=0))
  error('Po operacji ilość i masa muszą pozostać spójne. Sprawdź ilość i rzeczywistą masę.');
}
function savePdf(db,o){
 const year=String(o.number).split('/')[1],dir=path.join(PdfStorage.root(db,storage.get(db)),/^\d{4}$/.test(year||'')?year:'archiwum');
 const name=String(o.number).replace(/[^0-9]/g,'-')+'.pdf',file=path.join(dir,name);
 const pdf=PDF.create({...Orders.profile(db),...o});
 try{fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(file,pdf);}
 catch(cause){throw Object.assign(Error('Nie udało się zapisać PDF zamówienia przędzy w ustawionym folderze. Sprawdź ścieżkę w ustawieniach magazynu przędzy oraz uprawnienia konta serwera do zapisu.'),{status:503,code:'YARN_PDF_WRITE',cause});}
 return file;
}
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw'}).format(new Date());
const error=m=>{throw Object.assign(new Error(m),{status:400});};
const number=v=>Number(String(v??'').replace(',','.'));
const roundMass=v=>Math.round((v+Number.EPSILON)*10)/10;
const fmt=v=>Number(v||0).toLocaleString('pl-PL',{maximumFractionDigits:3});
function stockDateLabel(value){
 const s=String(value||'').trim(),iso=s.match(/^(\d{4})-(\d{2})-(\d{2})/),local=s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})$/);
 const pad=v=>String(v).padStart(2,'0');
 return iso?iso[3]+'.'+iso[2]+'.'+iso[1].slice(-2):local?pad(local[1])+'.'+pad(local[2])+'.'+local[3].slice(-2):s;
}
function moveDateKey(value){
 const s=String(value||'').trim(),iso=s.match(/^(\d{4})-(\d{2})-(\d{2})/),local=s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})$/);
 const pad=v=>String(v).padStart(2,'0');
 return iso?iso[1]+'-'+iso[2]+'-'+iso[3]:local?(local[3].length===2?'20':'')+local[3]+'-'+pad(local[2])+'-'+pad(local[1]):'';
}
function moveFilters(moves){
 const [year,month]=today().split('-');
 const years=[...new Set([year,...moves.map(m=>moveDateKey(m.date).slice(0,4)).filter(Boolean)])].sort().reverse();
 const months=Array.from({length:12},(_,i)=>[String(i+1).padStart(2,'0'),new Intl.DateTimeFormat('pl-PL',{month:'long',timeZone:'UTC'}).format(new Date(Date.UTC(2026,i,1)))]);
 const select=(label,key,items,selected='')=>`<label>${label}<select data-move-filter="${key}"><option value="">Wszystkie</option>${items.map(([v,l])=>`<option value="${esc(v)}"${v===selected?' selected':''}>${esc(l)}</option>`).join('')}</select></label>`;
 return `<div class="yw-form yw-delivery-filters" data-move-filters><label>Szukaj przędzy<input type="search" data-move-filter="q" placeholder="np. PA, PES" autocomplete="off"></label>`+
  select('Rodzaj wydania','purpose',[['Snucie','Snucie'],['Osnowy','Na maszynę']])+select('Rok','year',years.map(y=>[y,y]),year)+select('Miesiąc','month',months,month)+
  '<label>Od<input type="date" data-move-filter="from"></label><label>Do<input type="date" data-move-filter="to"></label>'+
  '<button type="button" class="button" data-move-filter-clear>Wyczyść</button><small data-move-filter-count aria-live="polite"></small></div>';
}
function init(db,dataDir){
 storage.set(db,dataDir||path.dirname(db.prepare("PRAGMA database_list").all().find(x=>x.name==="main")?.file||"."));
 db.exec(`
 CREATE TABLE IF NOT EXISTS yw_meta(key TEXT PRIMARY KEY,value TEXT);
 CREATE TABLE IF NOT EXISTS yw_stock(id INTEGER PRIMARY KEY,data TEXT NOT NULL,qty REAL NOT NULL,kg REAL NOT NULL);
 CREATE TABLE IF NOT EXISTS yw_moves(id INTEGER PRIMARY KEY,stock_id INTEGER REFERENCES yw_stock(id),type TEXT NOT NULL,qty REAL NOT NULL,kg REAL NOT NULL,date TEXT NOT NULL,destination TEXT DEFAULT '',note TEXT DEFAULT '',cancelled INTEGER DEFAULT 0,user_id INTEGER);
 CREATE TABLE IF NOT EXISTS yw_orders(id INTEGER PRIMARY KEY,number TEXT UNIQUE NOT NULL,data TEXT NOT NULL,status TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS yw_order_submissions(token TEXT PRIMARY KEY,user_id INTEGER NOT NULL,order_id INTEGER NOT NULL,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS yw_receipt_submissions(token TEXT PRIMARY KEY,user_id INTEGER NOT NULL,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS yw_move_submissions(token TEXT PRIMARY KEY,user_id INTEGER NOT NULL,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS yw_history(id INTEGER PRIMARY KEY,section TEXT NOT NULL,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS yw_deliveries(id INTEGER PRIMARY KEY,data TEXT NOT NULL,order_id INTEGER REFERENCES yw_orders(id),review TEXT DEFAULT 'Do sprawdzenia',review_by INTEGER,review_at TEXT);
 CREATE TABLE IF NOT EXISTS yw_audit(id INTEGER PRIMARY KEY,entity TEXT,entity_id INTEGER,action TEXT,previous TEXT,user_id INTEGER,at TEXT);
 `);
 if(!db.prepare('PRAGMA table_info(yw_moves)').all().some(c=>c.name==='purpose'))db.exec("ALTER TABLE yw_moves ADD COLUMN purpose TEXT NOT NULL DEFAULT 'Snucie'");
 if(!db.prepare('PRAGMA table_info(yw_moves)').all().some(c=>c.name==='source_key'))db.exec('ALTER TABLE yw_moves ADD COLUMN source_key TEXT');
 if(!db.prepare('PRAGMA table_info(yw_moves)').all().some(c=>c.name==='history_data'))db.exec('ALTER TABLE yw_moves ADD COLUMN history_data TEXT');
 db.exec('CREATE UNIQUE INDEX IF NOT EXISTS yw_moves_source_key ON yw_moves(source_key) WHERE source_key IS NOT NULL');
 if(!db.prepare('PRAGMA table_info(yw_stock)').all().some(c=>c.name==='archived_at'))db.exec('ALTER TABLE yw_stock ADD COLUMN archived_at TEXT');
 if(!db.prepare('PRAGMA table_info(yw_stock)').all().some(c=>c.name==='archived_by'))db.exec('ALTER TABLE yw_stock ADD COLUMN archived_by INTEGER');
 Orders.init(db);
 IssuePlans.init(db);
 Nok.init(db);
 // Recover earlier stock deletions that left their receipts active.
 const archived=db.prepare(`SELECT DISTINCT s.id,s.archived_at,s.archived_by FROM yw_stock s JOIN yw_deliveries d
  ON CAST(json_extract(d.data,'$.stock_id') AS INTEGER)=s.id
  WHERE s.archived_at IS NOT NULL AND coalesce(json_extract(d.data,'$.voided_at'),'')=''`).all();
 if(archived.length){
  db.exec('BEGIN IMMEDIATE');
  try{for(const s of archived)voidStockDeliveries(db,s.id,s.archived_at,s.archived_by);db.exec('COMMIT');}
  catch(e){db.exec('ROLLBACK');throw e;}
 }
}
function importSeed(db,seed){
 if(db.prepare("SELECT 1 FROM yw_meta WHERE key='seed-v1'").get()||db.prepare('SELECT 1 FROM yw_stock LIMIT 1').get()||db.prepare('SELECT 1 FROM yw_orders LIMIT 1').get())error('Import jest dostępny tylko dla pustego magazynu.');
 if(!seed||!['stock','orders','history','deliveries'].every(k=>Array.isArray(seed[k]))||seed.stock.some(s=>!s.yarn||!Number.isInteger(s.qty)||s.qty<=0||!Number.isFinite(s.kg)||s.kg<=0))error('Nieprawidłowy plik danych przędzy.');
 db.exec('BEGIN IMMEDIATE');
 try{
  for(const s of seed.stock) db.prepare('INSERT INTO yw_stock(data,qty,kg) VALUES(?,?,?)').run(JSON.stringify(s),s.qty,s.kg);
  for(const o of seed.orders) {
   const result=db.prepare('INSERT OR IGNORE INTO yw_orders(number,data,status) VALUES(?,?,?)').run(o.number,JSON.stringify(o),o.status);
   if(!result.changes)db.prepare('INSERT INTO yw_history(section,data) VALUES(?,?)').run('Powtórzone numery zamówień',JSON.stringify(o));
  }
  for(const h of seed.history)db.prepare('INSERT INTO yw_history(section,data) VALUES(?,?)').run(h.section,JSON.stringify(h));
  for(const d of seed.deliveries)db.prepare("INSERT INTO yw_deliveries(data,review) VALUES(?,'Historyczne')").run(JSON.stringify(d));
  db.prepare('INSERT INTO yw_meta VALUES(?,?)').run('seed-v1',today());Orders.init(db);db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
}
function stocks(db){
 const owners=Owners.names(db.prepare("SELECT json_extract(data,'$.owner') owner FROM yw_stock ORDER BY id").all().map(r=>r.owner));
 return db.prepare(`SELECT s.*,s.qty+coalesce(sum(CASE WHEN m.cancelled=0 THEN CASE WHEN m.type='wydanie' THEN -m.qty ELSE m.qty END ELSE 0 END),0) available_qty,
 s.kg+coalesce(sum(CASE WHEN m.cancelled=0 THEN CASE WHEN m.type='wydanie' THEN -m.kg ELSE m.kg END ELSE 0 END),0) available_kg
 FROM yw_stock s LEFT JOIN yw_moves m ON m.stock_id=s.id WHERE s.archived_at IS NULL GROUP BY s.id ORDER BY s.id`).all().map(s=>{const d=JSON.parse(s.data);return {...d,...s,threads:Counts.wholeLabel(d.threads),meters:Counts.wholeLabel(d.meters),version:stockVersion(s),owner:owners.find(n=>Owners.key(n)===Owners.key(d.owner))||'Marand',yarn_source:d.yarn,yarn:Orders.findYarn(db,d.yarn)?.label||Orders.yarnLabel(d.yarn)};});
}
function audit(db,entity,id,action,previous,user){
 db.prepare('INSERT INTO yw_audit(entity,entity_id,action,previous,user_id,at) VALUES(?,?,?,?,?,?)').run(entity,id,action,JSON.stringify(previous||{}),user||null,new Date().toISOString());
}
function voidStockDeliveries(db,stockId,at,user){
 const rows=db.prepare(`SELECT * FROM yw_deliveries WHERE CAST(json_extract(data,'$.stock_id') AS INTEGER)=?
  AND coalesce(json_extract(data,'$.voided_at'),'')=''`).all(stockId);
 const orderIds=new Set();
 for(const row of rows){
  const data={...JSON.parse(row.data),voided_at:at,voided_by:user||null};
  db.prepare("UPDATE yw_deliveries SET data=?,review='Wycofano' WHERE id=?").run(JSON.stringify(data),row.id);
  audit(db,'delivery',row.id,'wycofano po usunięciu partii',row,user);
  if(row.order_id)orderIds.add(row.order_id);
 }
 for(const id of orderIds)recalculateOrder(db,id,user);
}
function recalculateOrder(db,id,user){
  const order=db.prepare('SELECT * FROM yw_orders WHERE id=?').get(id);
  if(!order||order.status==='cancelled')return;
  const data=JSON.parse(order.data);
  const status=Orders.complete(db,id,data)?'received':Orders.receivedKg(db,id)>0||Orders.receivedQty(db,id)>0?'partial':'open';
  if(status!==order.status){
   db.prepare('UPDATE yw_orders SET status=? WHERE id=?').run(status,id);
   audit(db,'order',id,'przeliczono po korekcie dostaw',order,user);
  }
}
function move(db,f,user,insideTransaction=false){
 const id=Number(f.stock_id),type=String(f.type),qty=number(f.qty);let kg=number(f.kg);
 if(!['wydanie','zwrot'].includes(type)||!Number.isInteger(qty)||qty<=0||!Number.isFinite(kg)||kg<=0)error('Podaj poprawną liczbę sztuk i wagę.');
 if(type==='wydanie')kg=roundMass(kg);
 if(kg<=0)error('Podaj poprawną wagę.');
 if(!insideTransaction)db.exec('BEGIN IMMEDIATE');
 try{
  const token=String(f.submission_token||'');
  if(token){
   const prior=db.prepare('SELECT user_id FROM yw_move_submissions WHERE token=?').get(token);
   if(prior){if(prior.user_id!==user)error('Nieprawidłowy identyfikator wydania.');if(!insideTransaction)db.exec('COMMIT');return;}
  }
  const s=stocks(db).find(x=>x.id===id);if(!s)error('Nie znaleziono partii.');
  if(type==='wydanie'&&qty===s.available_qty&&kg===roundMass(s.available_kg))kg=s.available_kg;
  if(type==='wydanie'&&(qty>s.available_qty||kg>s.available_kg+0.001))error('Wydanie przekracza dostępny stan.');
  if(type==='wydanie'&&qty===s.available_qty&&Math.abs(kg-s.available_kg)>0.001)error('Przy wydaniu całej partii sprawdź wagę pozostałego stanu.');
  checkBalance(s.available_qty+(type==='wydanie'?-qty:qty),s.available_kg+(type==='wydanie'?-kg:kg));
  const result=db.prepare('INSERT INTO yw_moves(stock_id,type,qty,kg,date,destination,note,user_id,purpose) VALUES(?,?,?,?,?,?,?,?,?)').run(id,type,qty,kg,f.date||today(),String(f.destination||''),String(f.note||''),user,f.purpose==='Osnowy'?'Osnowy':'Snucie');
  audit(db,'move',Number(result.lastInsertRowid),'dodano',{},user);
  if(token)db.prepare('INSERT INTO yw_move_submissions VALUES(?,?,?)').run(token,user,new Date().toISOString());
  if(!insideTransaction)db.exec('COMMIT');
  return Number(result.lastInsertRowid);
 }catch(e){if(!insideTransaction)db.exec('ROLLBACK');throw e;}
}
function receive(db,f,user){
 const qty=number(f.qty),kg=number(f.kg);
 if(!String(f.yarn||'').trim()||!Number.isInteger(qty)||qty<=0||!Number.isFinite(kg)||kg<=0)error('Podaj przędzę, liczbę sztuk i rzeczywistą wagę.');
 if(f.order_id&&!String(f.lot||'').trim())error('Podaj LOT przyjmowanej dostawy.');
 if(['container','kontenery'].includes(f.kind)&&(!Number.isInteger(number(f.container_qty))||number(f.container_qty)<=0))error('Podaj liczbę kontenerów.');
 const kind=ReceiptCheck.kind(f.kind);if(!['tarczówki','kopsy','beam','cone','container','kontenery'].includes(f.kind)||!kind)error('Wybierz beams, cones lub containers.');
 if(f.order_id&&f.price_value!==undefined&&String(f.price_value).trim()!==''&&(!(ReceiptCheck.num(f.price_value)>0)||!['EUR','PLN','USD','GBP'].includes(f.currency)))error('Podaj poprawną cenę i walutę.');
 const token=String(f.submission_token||'');
 const data={};for(const k of ['yarn','supplier','owner','lot','kind','threads','size','meters','date','location','note'])data[k]=String(f[k]||'').trim();
 data.yarn=Orders.yarnLabel(data.yarn);data.kind=kind;data.package_kind=ReceiptCheck.packageKind(f.kind);
 data.threads=kind==='tarczówki'?Counts.ends(data.threads):'';
 const knownOwners=Owners.names(db.prepare("SELECT json_extract(data,'$.owner') owner FROM yw_stock ORDER BY id").all().map(r=>r.owner));
 if(data.owner==='__new__'){data.owner=String(f.owner_new||'').trim();if(!data.owner||data.owner==='__new__')error('Podaj nazwę nowego właściciela.');}
 data.owner=knownOwners.find(n=>Owners.key(n)===Owners.key(data.owner))||Owners.canonical(data.owner)||'Marand';data.date=data.date||today();data.unit_kg=kg/qty;
 db.exec('BEGIN IMMEDIATE');
 try{
  if(token){const prior=db.prepare('SELECT user_id FROM yw_receipt_submissions WHERE token=?').get(token);if(prior){if(prior.user_id!==user)error('Nieprawidłowy identyfikator przyjęcia.');db.exec('COMMIT');return;}}
  const check=ReceiptCheck.compare(db,f);
  const result=db.prepare('INSERT INTO yw_stock(data,qty,kg) VALUES(?,?,?)').run(JSON.stringify(data),qty,kg);
  let deliveryId;
  if(f.order_id){const order=db.prepare('SELECT * FROM yw_orders WHERE id=?').get(Number(f.order_id));if(!order||Orders.statusAndEta(db,order).status==='cancelled')error('Wybierz otwarte zamówienie.');
   const ordered=JSON.parse(order.data);
   const d={...data,qty,kg,wz:f.wz||'',stock_id:Number(result.lastInsertRowid),price_value:f.price_value||'',currency:f.currency||'',differences:check.differences,confirmed_differences:f.confirm_differences==='1'};
   deliveryId=Number(db.prepare("INSERT INTO yw_deliveries(data,order_id,review) VALUES(?,?,'Przyjęto')").run(JSON.stringify(d),order.id).lastInsertRowid);
   const status=Orders.complete(db,order.id,ordered)||f.complete==='1'?'received':'partial';
   db.prepare('UPDATE yw_orders SET status=? WHERE id=?').run(status,order.id);
  }else deliveryId=Number(db.prepare("INSERT INTO yw_deliveries(data,review) VALUES(?,'Przyjęto')").run(JSON.stringify({...data,qty,kg,wz:f.wz||'',stock_id:Number(result.lastInsertRowid)})).lastInsertRowid);
  if(f.order_id&&(check.differences.length||f.report_nok==='1')){
   const row=f.order_id?db.prepare('SELECT number,data FROM yw_orders WHERE id=?').get(Number(f.order_id)):null;
   const ordered=row?JSON.parse(row.data):null;
   Nok.report(db,{deliveryId,orderId:Number(f.order_id)||null,user,comment:f.nok_comment||'Automatyczne zgłoszenie różnic przy przyjęciu.',details:{...data,qty,kg,price_value:f.price_value,currency:f.currency,differences:check.differences,fields:check.fields,ordered:ordered?{number:row.number,supplier:ordered.supplier,yarn:ordered.yarn,price_value:ordered.price_value,currency:ordered.currency,schedule:ordered.schedule,orderedKg:ordered.orderedKg}:null}});
  }
 Orders.addYarn(db,data.yarn,false);Orders.addSupplier(db,data);
  audit(db,'stock',Number(result.lastInsertRowid),'przyjęto',{},user);
  if(token)db.prepare('INSERT INTO yw_receipt_submissions(token,user_id,created_at) VALUES(?,?,?)').run(token,user,new Date().toISOString());
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
}
const field=(label,name,value='',type='text',extra='')=>`<label>${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
const select=(label,name,opts,selected='')=>`<label>${esc(label)}<select name="${name}">${opts.map(([v,l])=>`<option value="${esc(v)}" ${v===selected?'selected':''}>${esc(l)}</option>`).join('')}</select></label>`;
function handle(ctx){
 const {db,req,res,p,url,form,send,redirect,fail}=ctx;
 if(!p.startsWith('/magazyn-przedzy'))return false;
 if(IssuePlans.handle(ctx,{stocks,move}))return true;
 const V=require('../views');
 const base='/magazyn-przedzy',csrf=req.session.csrf,user=req.user.id;
 const post=(action,body,label)=>`<form method="post" action="${base}/${action}" class="yw-form"><input type="hidden" name="csrf" value="${esc(csrf)}">${body}<button class="button">${esc(label)}</button></form>`;
 if(req.method==='POST'){
  if(p===base+'/deliveries-workbook'){
   if(req.user.role!=='admin')fail(403,'Import jest dostępny dla administratora.');
   try{
    const encoded=String(form.file_base64||'');
    if(!encoded||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))error('Wybierz plik XLSX.');
    const {rows,skipped}=DeliveryWorkbook.rowsFromWorkbook(Buffer.from(encoded,'base64'));
    let entries,added=0,updated=0;
    if(form.apply==='1'){
     db.exec('BEGIN IMMEDIATE');
     try{
      entries=DeliveryWorkbook.plan(db,rows);
      for(const entry of entries){
       const r=entry.row;
       if(entry.status==='do dodania'){
        const result=db.prepare("INSERT INTO yw_deliveries(data,review) VALUES(?,'Historyczne')").run(JSON.stringify({...r.data,workbook_source_key:r.source_key}));
        audit(db,'delivery',Number(result.lastInsertRowid),'zaimportowano dostawę Baltexu',{source:r.sheet+':'+r.row},user);added++;
       }else if(entry.status==='uzupełnij właściciela'){
        db.prepare('UPDATE yw_deliveries SET data=? WHERE id=?').run(JSON.stringify({...entry.delivery.entry,owner:'Baltex',workbook_source_key:r.source_key}),entry.delivery.id);
        audit(db,'delivery',entry.delivery.id,'uzupełniono właściciela z arkusza',entry.delivery,user);updated++;
       }
      }
      db.exec('COMMIT');
     }catch(e){db.exec('ROLLBACK');throw e;}
    }else entries=DeliveryWorkbook.plan(db,rows);
    const counts=entries.reduce((a,e)=>(a[e.status]=(a[e.status]||0)+1,a),{});
    send(req,res,200,JSON.stringify({ok:true,applied:form.apply==='1',added,updated,counts,skipped,
     entries:entries.filter(e=>e.status!=='istnieje').map(e=>({source:e.row.sheet+':'+e.row.row,yarn:e.row.data.yarn,owner:'Baltex',lot:e.row.data.lot,qty:e.row.data.qty,kg:e.row.data.kg,status:e.status}))}),'application/json; charset=utf-8');
   }catch(e){send(req,res,400,JSON.stringify({ok:false,error:e.message||'Nie udało się odczytać arkusza.'}),'application/json; charset=utf-8');}
   return true;
  }
  if(p===base+'/moves-workbook'){
   if(req.user.role!=='admin')fail(403,'Import jest dostępny dla administratora.');
   try{
    const encoded=String(form.file_base64||'');
    if(!encoded||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))error('Wybierz plik XLSX.');
    const {rows,skipped}=MoveWorkbook.rowsFromWorkbook(Buffer.from(encoded,'base64'));
    let entries,added=0;
    if(form.apply==='1'){
     db.exec('BEGIN IMMEDIATE');
     try{
      entries=MoveWorkbook.plan(db,rows);
      for(const {row:r} of entries.filter(e=>e.status==='do dodania')){
       const result=db.prepare("INSERT INTO yw_moves(stock_id,type,qty,kg,date,destination,note,user_id,purpose,source_key,history_data) VALUES(NULL,'wydanie',?,?,?,?,?,?,?,?,?)")
        .run(r.qty,r.kg,r.date,r.destination,r.note,user,r.purpose,r.source_key,JSON.stringify({...r.data,source:r.sheet+':'+r.row}));
       audit(db,'move',Number(result.lastInsertRowid),'zaimportowano rekord z arkusza',{source:r.sheet+':'+r.row},user);added++;
      }
      db.exec('COMMIT');
     }catch(e){db.exec('ROLLBACK');throw e;}
    }else entries=MoveWorkbook.plan(db,rows);
    const counts=entries.reduce((a,e)=>(a[e.status]=(a[e.status]||0)+1,a),{});
    send(req,res,200,JSON.stringify({ok:true,applied:form.apply==='1',added,counts,skipped,
     entries:entries.filter(e=>e.status!=='istnieje').map(e=>({source:e.row.sheet+':'+e.row.row,yarn:e.row.data.yarn,lot:e.row.data.lot,qty:e.row.qty,kg:e.row.kg,status:e.status}))}),'application/json; charset=utf-8');
   }catch(e){send(req,res,400,JSON.stringify({ok:false,error:e.message||'Nie udało się odczytać arkusza.'}),'application/json; charset=utf-8');}
   return true;
  }
  if(p===base+'/stock-workbook'){
   if(req.user.role!=='admin')fail(403,'Import jest dostępny dla administratora.');
   try{
    const encoded=String(form.file_base64||'');
    if(!encoded||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))error('Wybierz plik XLSX.');
    const rows=StockWorkbook.rowsFromWorkbook(Buffer.from(encoded,'base64'));
    let entries,added=0;
    if(form.apply==='1'){
     db.exec('BEGIN IMMEDIATE');
     try{
      entries=StockWorkbook.plan(db,rows);
      for(const entry of entries.filter(e=>e.status==='do dodania')){
       const s=entry.row,result=db.prepare('INSERT INTO yw_stock(data,qty,kg) VALUES(?,?,?)').run(JSON.stringify(s),s.qty,s.kg);
       Orders.addYarn(db,s.yarn,false);Orders.addSupplier(db,s);
       audit(db,'stock',Number(result.lastInsertRowid),'uzupełniono z arkusza', {source:s.source},user);
       added++;
      }
      db.exec('COMMIT');
     }catch(e){db.exec('ROLLBACK');throw e;}
    }else entries=StockWorkbook.plan(db,rows);
    const counts=entries.reduce((a,e)=>(a[e.status]=(a[e.status]||0)+1,a),{});
    send(req,res,200,JSON.stringify({ok:true,applied:form.apply==='1',added,counts,entries:entries.filter(e=>e.status!=='istnieje').map(e=>({source:e.row.source,yarn:e.row.yarn,owner:e.row.owner,lot:e.row.lot,qty:e.row.qty,kg:e.row.kg,status:e.status}))}),'application/json; charset=utf-8');
   }catch(e){send(req,res,400,JSON.stringify({ok:false,error:e.message||'Nie udało się odczytać arkusza.'}),'application/json; charset=utf-8');}
   return true;
  }
  if(p===base+'/delete-nok'){
   Nok.deleteNok(db,Number(form.id),req.user,form.confirm);
   return redirect(req,res,base+'/nok','Usunięto zgłoszenie NOK.'),true;
  }
  if(p===base+'/delete-stock'){
   if(form.confirm!=='1')error('Potwierdź usunięcie partii.');
   db.exec('BEGIN IMMEDIATE');
   try{
    const old=db.prepare('SELECT * FROM yw_stock WHERE id=? AND archived_at IS NULL').get(Number(form.id));
    if(!old)error('Nie znaleziono partii.');
    checkVersion(form.version,stocks(db).find(s=>s.id===old.id)?.version);
    if(db.prepare('SELECT 1 FROM yw_moves WHERE stock_id=? AND cancelled=0 LIMIT 1').get(old.id))error('Partia ma aktywne wydania lub zwroty. Najpierw sprawdź historię.');
    const at=new Date().toISOString();
    db.prepare('UPDATE yw_stock SET archived_at=?,archived_by=? WHERE id=?').run(at,user,old.id);
    voidStockDeliveries(db,old.id,at,user);
    audit(db,'stock',old.id,'usunięto ze stanu',old,user);db.exec('COMMIT');
   }catch(e){db.exec('ROLLBACK');throw e;}
   return redirect(req,res,base+'?tab=stock','Usunięto partię ze stanu.'),true;
  }
  if(p===base+'/resolve-nok'){
   Nok.resolve(db,Number(form.id),req.user,form.resolution);
   return redirect(req,res,base+'/nok','Zapisano decyzję NOK.'),true;
  }
  if(p===base+'/receipt-check'){
   try{send(req,res,200,JSON.stringify(ReceiptCheck.compare(db,form)),'application/json; charset=utf-8');}
   catch(e){send(req,res,400,JSON.stringify({error:e.message}),'application/json; charset=utf-8');}return true;
  }
  if(p===base+'/delete-order'){
   if(req.user.role!=='admin')fail(403,'Usuwanie zamówień jest dostępne tylko dla administratora.');
   if(form.confirm!=='1')error('Potwierdź usunięcie zamówienia.');
   Delete.remove(db,Number(form.id),user,storage.get(db),audit,PdfStorage.root(db,storage.get(db)));
   return redirect(req,res,base+'?tab=orders','Usunięto zamówienie. Numer zwolniono.'),true;
  }
  if(p===base+'/settings'){
   if(form.action==='pdf-folder'){
    if(req.user.role!=='admin')fail(403,'Zmiana folderu jest dostępna tylko dla administratora.');
    PdfStorage.save(db,form.folder);
    return redirect(req,res,base+'?tab=settings&section=pdf','Zapisano folder PDF.'),true;
   }
   const section=Settings.save(db,form);
   return redirect(req,res,base+'?tab=settings&section='+section,'Zapisano ustawienia.'),true;
  }
  if(p===base+'/yarn'){
   if(!String(form.yarn||'').trim())error('Podaj nazwę przędzy.');
   const yarn=Orders.addYarn(db,form.yarn);send(req,res,200,JSON.stringify(yarn),'application/json; charset=utf-8');return true;
  }
  if(p===base+'/order'){
   const token=String(form.submission_token||'');
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token))error('Odśwież stronę i otwórz formularz zamówienia ponownie.');
   const data=Orders.parseOrder(form),id=Number(form.id||0);
   const yarn=Orders.findYarn(db,data.yarn);if(!yarn||(!yarn.is_standard&&!id))error('Wybierz przędzę wzorcową lub dodaj nową przędzę.');
   data.yarn=yarn.label;
   db.exec('BEGIN IMMEDIATE');let saved;
   try{
    const previousSubmission=db.prepare('SELECT user_id FROM yw_order_submissions WHERE token=?').get(token);
    if(previousSubmission){
     if(previousSubmission.user_id!==user)error('Nieprawidłowy identyfikator wysłania.');
     db.exec('COMMIT');
     return redirect(req,res,base+'?tab=orders','To zamówienie zostało już zapisane.'),true;
    }
    if(id){
     const old=db.prepare('SELECT * FROM yw_orders WHERE id=?').get(id);if(!old||old.status==='cancelled')error('Nie można poprawić tego zamówienia.');
     checkVersion(form.version,orderVersion(db,old));
     const previous=JSON.parse(old.data);
     if(!yarn.is_standard&&Orders.findYarn(db,previous.yarn)?.id!==yarn.id)error('Wybierz przędzę wzorcową.');
     audit(db,'order',id,'korekta',old,user);
     const next={...previous,...data,date:previous.date||today(),correction:(Number(previous.correction)||0)+1};
     const status=Orders.complete(db,id,next)?'received':Orders.receivedKg(db,id)>0||Orders.receivedQty(db,id)>0?'partial':'open';
     db.prepare('UPDATE yw_orders SET data=?,status=? WHERE id=?').run(JSON.stringify(next),status,id);saved={...next,number:old.number};
    }else{
     const num=Delete.nextNumber(db,today().slice(0,4));data.date=today();db.prepare("INSERT INTO yw_orders(id,number,data,status,created_by) VALUES(?,?,?,'open',?)").run(Delete.nextId(db),num,JSON.stringify(data),user);saved={...data,number:num};
    }
    Orders.addSupplier(db,data);
    if(form.save_profile==='1'){Orders.saveProfile(db,data);Orders.saveBuyer(db,user,data);}
    savePdf(db,{...saved,generatedBy:require('./attribution').initials(req.user.name)});
    const savedId=id||db.prepare('SELECT id FROM yw_orders WHERE number=?').get(saved.number).id;
    db.prepare('INSERT INTO yw_order_submissions(token,user_id,order_id,created_at) VALUES(?,?,?,?)').run(token,user,savedId,new Date().toISOString());
    db.exec('COMMIT');
   }catch(e){db.exec('ROLLBACK');if(e.code==='YARN_PDF_WRITE')e.message+=id?' Korekta nie została zapisana.':' Zamówienie nie zostało zapisane.';throw e;}
   return redirect(req,res,base+'?tab=orders',id?'Zapisano korektę i PDF.':'Zapisano zamówienie i PDF.'),true;
  }
  if(p===base+'/import'){
   if(req.user.role!=='admin')fail(403,'Import jest dostępny dla administratora.');
   let seed;try{seed=JSON.parse(form.seed||'');}catch{error('Nieprawidłowy JSON.');}
   importSeed(db,seed);return redirect(req,res,base,'Wczytano dane magazynu przędzy.'),true;
  }
  if(p===base+'/receive'){
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(form.submission_token||'')))fail(400,'Odśwież stronę i otwórz przyjęcie ponownie.');
   const yarn=Orders.findYarn(db,form.yarn);
   if(!yarn?.is_standard)fail(400,'Wybierz przędzę wzorcową lub dodaj ją do kartoteki.');
   form.yarn=yarn.label;
   try{receive(db,form,user);}catch(e){if(e.status===400)fail(400,e.message);throw e;}
  }
  else if(p===base+'/edit-stock'){
   let qty=number(form.qty),kg=number(form.kg);
   if(!Number.isInteger(qty)||qty<=0||!Number.isFinite(kg)||kg<=0||!form.yarn||!ReceiptCheck.kind(form.kind))error('Podaj przędzę, rodzaj, ilość i wagę.');
   if(form.price_value&&(!(ReceiptCheck.num(form.price_value)>0)||!['EUR','PLN','USD','GBP'].includes(form.currency)))error('Podaj poprawną cenę i walutę.');
   db.exec('BEGIN IMMEDIATE');try{
    const delivery=form.delivery_id?db.prepare('SELECT * FROM yw_deliveries WHERE id=?').get(Number(form.delivery_id)):null;
    const previous=delivery?JSON.parse(delivery.data):null;
    if(form.delivery_id&&(!delivery||previous.voided_at))error('Nie znaleziono aktywnej dostawy.');
    const stockId=previous?Number(previous.stock_id)||0:Number(form.id)||0;
    if(previous&&form.id&&Number(form.id)!==stockId)error('Nie znaleziono powiązanego przyjęcia.');
    const old=stockId?db.prepare('SELECT * FROM yw_stock WHERE id=? AND archived_at IS NULL').get(stockId):null;
    if((stockId&&!old)||(!old&&!delivery))error('Brak przyjęcia.');
    const st=old?stocks(db).find(s=>s.id===old.id):null;
    if(st)checkVersion(form.version,stockVersion(st));
    if(delivery)checkVersion(form.delivery_version,stockVersion(null,delivery));
    if(form.edit_scope==='stock'){
     if(!old||!st||delivery)error('Nie znaleziono stanu do korekty.');
     qty+=old.qty-st.available_qty;kg+=old.kg-st.available_kg;
    }
    if(old&&(!st||st.available_qty-old.qty+qty<0||st.available_kg-old.kg+kg < -0.001))error('Korekta jest mniejsza od już wydanej ilości lub wagi.');
    if(st)checkBalance(st.available_qty-old.qty+qty,st.available_kg-old.kg+kg);
    const data={...(old?JSON.parse(old.data):previous)};
    for(const k of ['yarn','supplier','owner','lot','kind','threads','size','meters','date','location','note'])data[k]=String(form[k]??data[k]??'');
    data.threads=ReceiptCheck.kind(data.kind)==='tarczówki'?Counts.ends(data.threads):'';
    data.unit_kg=kg/qty;data.owner=Owners.canonical(data.owner)||'Marand';data.package_kind=ReceiptCheck.packageKind(data.kind)||data.package_kind;data.kind=ReceiptCheck.kind(data.kind);
    if(old)db.prepare('UPDATE yw_stock SET data=?,qty=?,kg=? WHERE id=?').run(JSON.stringify(data),qty,kg,old.id);
    if(delivery){
     const next={...previous,...data,qty,kg,wz:String(form.wz??previous.wz??''),price_value:String(form.price_value??previous.price_value??''),currency:String(form.currency??previous.currency??'')};
     db.prepare('UPDATE yw_deliveries SET data=? WHERE id=?').run(JSON.stringify(next),delivery.id);
     audit(db,'delivery',delivery.id,'korekta',delivery,user);
     if(delivery.order_id&&(Number(previous.qty)!==qty||Number(previous.kg)!==kg))recalculateOrder(db,delivery.order_id,user);
    }
    if(old)audit(db,'stock',old.id,'korekta',old,user);db.exec('COMMIT');
   }catch(e){db.exec('ROLLBACK');throw e;}
  }
  else if(p===base+'/edit-move'){
   const old=db.prepare('SELECT * FROM yw_moves WHERE id=? AND cancelled=0').get(Number(form.id));if(!old)error('Brak wpisu.');
   if(db.prepare('SELECT 1 FROM yw_issue_plan_moves m JOIN yw_issue_plans p ON p.id=m.plan_id WHERE m.move_id=? AND p.completed_at IS NOT NULL').get(old.id))error('Wydanie należy do zakończonego planu.');
   checkVersion(form.version,MoveActions.version(old));
   const qty=number(form.qty),kg=number(form.kg);
   if(!Number.isInteger(qty)||qty<=0||!Number.isFinite(kg)||kg<=0)error('Podaj poprawną liczbę i wagę.');
   db.exec('BEGIN IMMEDIATE');try{
    db.prepare('UPDATE yw_moves SET cancelled=1 WHERE id=?').run(old.id);
    const st=old.stock_id?stocks(db).find(s=>s.id===old.stock_id):null;
    let history=old.history_data;
    if(old.stock_id&&!st)error('Nie znaleziono partii.');
    if(form.owner!==undefined){
     const owner=Owners.canonical(form.owner);
     if(st&&Owners.key(owner)!==Owners.key(st.owner))error('Właściciel wydania powiązanego ze stanem wynika z partii.');
     if(!st&&history)history=JSON.stringify({...JSON.parse(history),owner});
    }
    if(st&&old.type==='wydanie'&&(qty>st.available_qty||kg>st.available_kg+0.001||qty===st.available_qty&&Math.abs(kg-st.available_kg)>0.001))error('Waga lub ilość przekracza dostępny stan albo nie zgadza się z całą partią.');
    if(st&&old.type==='zwrot'&&(st.available_qty+qty<0||st.available_kg+kg<0))error('Zwrot został wykorzystany.');
    if(st)checkBalance(st.available_qty+(old.type==='wydanie'?-qty:qty),st.available_kg+(old.type==='wydanie'?-kg:kg));
    db.prepare('UPDATE yw_moves SET history_data=?,qty=?,kg=?,date=?,destination=?,note=?,purpose=?,cancelled=0 WHERE id=?').run(history,qty,kg,form.date||today(),form.destination||'',form.note||'',form.purpose==='Osnowy'?'Osnowy':form.purpose==='Snucie'?'Snucie':old.purpose,old.id);
    audit(db,'move',old.id,'korekta',old,user);db.exec('COMMIT');
   }catch(e){db.exec('ROLLBACK');throw e;}
  }
  else if(p===base+'/move'){
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(form.submission_token||'')))fail(400,'Odśwież stronę i otwórz wydanie ponownie.');
   move(db,form,user);
  }
  else if(p===base+'/cancel-move'){
   const m=db.prepare('SELECT * FROM yw_moves WHERE id=? AND cancelled=0').get(Number(form.id));if(!m)error('Nie znaleziono wydania.');
   checkVersion(form.version,MoveActions.version(m));
   db.exec('BEGIN IMMEDIATE');try{
    if(m.type==='zwrot'){const s=stocks(db).find(s=>s.id===m.stock_id);if(!s||s.available_qty<m.qty||s.available_kg<m.kg)error('Zwrot został już wykorzystany w wydaniu.');checkBalance(s.available_qty-m.qty,s.available_kg-m.kg);}
    db.prepare('UPDATE yw_moves SET cancelled=1 WHERE id=?').run(m.id);audit(db,'move',m.id,'anulowano',m,user);
    const plan=db.prepare('SELECT p.* FROM yw_issue_plans p JOIN yw_issue_plan_moves pm ON pm.plan_id=p.id WHERE pm.move_id=? AND p.completed_at IS NOT NULL AND p.deleted_at IS NULL').get(m.id);
    if(plan){db.prepare('UPDATE yw_issue_plans SET completed_at=NULL,completed_by=NULL WHERE id=?').run(plan.id);audit(db,'issue_plan',plan.id,'wznowiono po usunięciu wydania',plan,user);}
    db.exec('COMMIT');
   }catch(e){db.exec('ROLLBACK');throw e;}
  }else if(p===base+'/order-action'){
   const o=db.prepare('SELECT * FROM yw_orders WHERE id=?').get(Number(form.id));if(!o)error('Brak zamówienia.');
   if(form.action==='cancelled'){if(Orders.statusAndEta(db,o).status!=='open')error('Można anulować tylko otwarte zamówienie bez przyjętych dostaw.');audit(db,'order',o.id,form.action,o,user);db.prepare('UPDATE yw_orders SET status=? WHERE id=?').run(form.action,o.id);}
   else error('Nieznana operacja.');
   return redirect(req,res,base+'?tab=orders','Zapisano zmianę.'),true;
  }else if(p===base+'/review'){
   db.prepare("UPDATE yw_deliveries SET review='Potwierdzona',review_by=?,review_at=? WHERE id=?").run(user,new Date().toISOString(),Number(form.id));
   return redirect(req,res,base+'?tab=deliveries','Potwierdzono dostawę.'),true;
  }else fail(404,'Nie znaleziono operacji.');
  return redirect(req,res,base+(p.endsWith('/receive')?(form.return_tab==='deliveries'?'?tab=deliveries':form.return_tab==='moves'?'?tab=moves':'?tab=stock'):p.endsWith('/edit-stock')?(form.edit_scope==='stock'?'?tab=stock':'?tab=deliveries'):'?tab=moves'),'Zapisano zmianę.'),true;
 }
 if(req.method==='GET'&&p===base+'/nok-count'){
  send(req,res,200,JSON.stringify({count:Nok.count(db,req.user)}),'application/json; charset=utf-8');return true;
 }
 if(req.method!=='GET')return false;
 if(p===base&&url.searchParams.get('tab')==='history')return redirect(req,res,base+'?tab=stock'),true;
 const tab=p===base+'/nok'?'nok':url.searchParams.get('tab')||'stock',all=stocks(db),available=all.filter(s=>s.available_qty>0&&s.available_kg>0).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||b.id-a.id);
 const orders=db.prepare('SELECT * FROM yw_orders ORDER BY id DESC').all().map(o=>({...Orders.statusAndEta(db,o),version:orderVersion(db,o)})).sort(Orders.newestFirst);
 const historicalOwners=db.prepare("SELECT json_extract(data,'$.owner') owner FROM yw_deliveries ORDER BY id").all().map(r=>r.owner);
 const ownerNames=Owners.names([...all.map(s=>s.owner),...historicalOwners]).sort((a,b)=>a.localeCompare(b,'pl'));
 const pdfId=Number(url.searchParams.get('pdf')||0);
 if(pdfId){const o=orders.find(o=>o.id===pdfId);if(!o)error('Brak zamówienia.');const file=savePdf(db,{...o,generatedBy:require('./attribution').initials(req.user.name)});send(req,res,200,fs.readFileSync(file),'application/pdf',{'Content-Disposition':'attachment; filename="'+path.basename(file)+'"'});return true;}
 const orderId=Number(url.searchParams.get('print')||0);
 if(orderId){const o=orders.find(o=>o.id===orderId);if(!o)error('Brak zamówienia.');
  const file=savePdf(db,{...o,generatedBy:require('./attribution').initials(req.user.name)});
  send(req,res,200,fs.readFileSync(file),'application/pdf',{'Content-Disposition':'inline; filename="'+path.basename(file)+'"'});return true;
 }
 const tabs=[['stock','Stany'],['orders','Zamówienia'],['deliveries','Dostawy'],['moves','Wydania'],['nok','NOK'],['settings','Ustawienia']];
 const nokCount=Nok.count(db,req.user);
 const yarnAccess=require('./access-policy').permits(req.user,['yarn_warehouse']);
 const nav=`<nav class="module-tabs" aria-label="Magazyn przędzy">${tabs.filter(([k])=>yarnAccess||k==='nok').map(([k,l])=>`<a class="${tab===k?'selected':''}" ${tab===k?'aria-current="page"':''} href="${k==='nok'?base+'/nok':base+'?tab='+k}">${l}${k==='nok'?`<span class="yw-nok-count" data-yarn-nok-bubble aria-label="${nokCount} otwartych zgłoszeń NOK">${nokCount}</span>`:''}</a>`).join('')}</nav>`;
 const table=(headers,rows,options={})=>{
  const sortKeys={'Przędza':'yarn','Dostawca':'supplier','LOT':'lot','Data':'date'};
  const stockTable=headers[0]==='Przędza'&&headers[1]==='Dostawca';
  return `<div class="panel scroll yw-table-scroll${stockTable?' yw-stock-table-scroll':''}"><table class="listing compact yw-list" ${options.moves?'data-yw-move-table':''}><thead><tr>${headers.map(h=>options.moves&&sortKeys[h]?`<th scope="col" aria-sort="${h==='Data'?'descending':'none'}"><button type="button" class="yw-stock-sort" data-yw-move-sort="${sortKeys[h]}">${esc(h)} <span aria-hidden="true">${h==='Data'?'↓':'↕'}</span></button></th>`:stockTable&&sortKeys[h]?`<th scope="col" aria-sort="none"><button type="button" class="yw-stock-sort" data-yw-sort="${sortKeys[h]}">${esc(h)} <span aria-hidden="true">↕</span></button></th>`:`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.length?rows.join(''):`<tr><td colspan="${headers.length}">Brak wpisów</td></tr>`}</tbody></table></div>`;
 };
 let content='';
 if(tab==='nok')content=url.searchParams.has('delete-nok')?Nok.confirmation(db,url.searchParams.get('delete-nok'),req.user,csrf):Nok.render(db,req.user,csrf);
 if(tab==='stock'){
  const activeOwners=Owners.names(available.map(s=>s.owner)).filter(n=>available.some(s=>Owners.key(s.owner)===Owners.key(n))).sort((a,b)=>a.localeCompare(b,'pl'));
  const requestedOwner=url.searchParams.get('owner')||'Marand';
  const owner=requestedOwner==='all'?'all':activeOwners.find(n=>Owners.key(n)===Owners.key(requestedOwner))||(activeOwners.includes('Marand')?'Marand':'all'),family=url.searchParams.get('family')||'',requestedYarn=url.searchParams.get('yarn')||'';
  const familyOf=s=>/^PA/i.test(s)?'PA':/^PES/i.test(s)?'PES':/^LYCRA/i.test(s)?'Lycra':'Pozostałe';
  const yarn=available.some(s=>s.yarn===requestedYarn&&(owner==='all'||s.owner===owner)&&(!family||familyOf(s.yarn)===family))?requestedYarn:'';
  const search=url.searchParams.get('q')||'';
  const norm=v=>String(v||'').toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l');
  const filtered=available.filter(s=>(owner==='all'||s.owner===owner)&&(!family||familyOf(s.yarn)===family)&&(!yarn||s.yarn===yarn)&&(!search||norm([s.yarn,s.supplier,s.lot,s.location,s.note].join(' ')).includes(norm(search))));
  const options=(name,arr,val)=>`<label>${({owner:"Właściciel",family:"Rodzaj",yarn:"Artykuł"})[name]}<select name="${name}">${arr.map(([k,l])=>`<option value="${esc(k)}" ${k===val?'selected':''}>${esc(l)}</option>`).join('')}</select></label>`;
  const receiptForm=`<div class="yw-order-toolbar"><button type="button" class="primary" data-open-receipt>+ Przyjmij dostawę</button></div>`;
  content=receiptForm+(req.user.role==='admin'?StockWorkbook.render(csrf):'')+`<form class="yw-form" method="get" data-yw-filter>${field('Szukaj przędzy, LOT-u, dostawcy lub miejsca','q',search)}${options('owner',[...activeOwners.map(x=>[x,x]),['all','Wszyscy']],owner)}${options('family',[['','Wszystkie rodzaje'],...['PA','PES','Lycra','Pozostałe'].map(x=>[x,x])],family)}${options('yarn',[['','Wszystkie artykuły'],...[...new Set(available.filter(s=>(owner==='all'||s.owner===owner)&&(!family||familyOf(s.yarn)===family)).map(s=>s.yarn))].sort().map(x=>[x,x])],yarn)}<noscript><button class="button">Filtruj</button></noscript></form>
  <p data-yw-totals><strong data-kg>${fmt(filtered.reduce((a,s)=>a+s.available_kg,0))} kg</strong> · <span data-kops>${fmt(filtered.filter(s=>s.kind==='kopsy').reduce((a,s)=>a+s.available_qty,0))} kopsów</span> · <span data-bream>${fmt(filtered.filter(s=>s.kind==='tarczówki').reduce((a,s)=>a+s.available_qty,0))} tarczówek</span></p>`
+table(['Przędza','Dostawca','Właściciel','LOT','Szt.','Rodzaj','Kg / szt.','Kg razem','Ends / rozmiar / metry','Data','Miejsce','Uwagi'],available.map(s=>`<tr${Colors.rowAttr(db,s.yarn)} data-yw-row data-owner="${esc(s.owner)}" data-family="${esc(familyOf(s.yarn))}" data-yarn="${esc(s.yarn)}" data-supplier="${esc(s.supplier)}" data-lot="${esc(s.lot)}" data-date="${esc(s.date)}" data-search="${esc([s.yarn,s.supplier,s.lot,s.location,s.note].join(' '))}" data-kind="${esc(s.kind)}" data-qty="${s.available_qty}" data-kg="${s.available_kg}" ${filtered.includes(s)?'':'hidden'}>${[s.yarn,s.supplier,s.owner,s.lot,s.available_qty,packageType(s.package_kind||s.kind),unitKg(s.available_kg/s.available_qty),fmt(s.available_kg),[s.threads,s.size,s.meters].filter(Boolean).join(' / '),stockDateLabel(s.date),s.location,s.note].map((v,i)=>`<td>${i===3?Colors.lotBadge(v):i===2?Owners.badge(v):esc(v)}</td>`).join('')}<td>${StockActions.stockButtons(s)}</td></tr>`))

 }else if(tab==='orders'){
  const deleting=url.searchParams.get('delete-order');
  if(deleting!==null){
   if(req.user.role!=='admin')fail(403,'Usuwanie zamówień jest dostępne tylko dla administratora.');
   const order=orders.find(o=>o.id===Number(deleting));if(!order)error('Nie znaleziono zamówienia.');
   content=Delete.confirmation(order,base,csrf);
  }else content=Orders.render(db,orders,base,csrf,req.user);
 }else if(tab==='moves'){
  if(url.searchParams.get('report')==='1'){
   const report=IssueReport.build(db,url.searchParams,today());
   if(url.searchParams.get('format')==='csv'&&!report.error){
    send(req,res,200,Buffer.from(IssueReport.csv(report),'utf8'),'text/csv; charset=utf-8',{'Content-Disposition':'attachment; filename="wydania-przedzy-'+report.from+'-'+report.to+'.csv"'});return true;
   }
   content=IssueReport.render(report,base,today());
  }else{
  const moves=db.prepare("SELECT m.*,coalesce(s.data,m.history_data,'{}') AS data FROM yw_moves m LEFT JOIN yw_stock s ON s.id=m.stock_id WHERE m.cancelled=0 ORDER BY m.date DESC,m.id DESC").all();
  const currentMoveMonth=today().slice(0,7);
  content=`<div class="yw-order-toolbar yw-issue-toolbar"><button type="button" class="primary" data-yw-open-issue>+ Wydanie do snucia / na maszynę</button><button type="button" class="button" data-plan-open-create>+ Zaplanuj wydanie</button><button type="button" class="button" data-open-receipt>Cofnij ze snowalni do magazynu</button><a class="button" href="${base}?tab=moves&amp;report=1">Raport wydań</a></div>`
   +IssuePlans.render(db,req,{stocks},url.searchParams.get('plans')==='1')+(req.user.role==='admin'?MoveWorkbook.render(csrf):'')+moveFilters(moves)
   +table(['Data','Przędza','Dostawca','Właściciel','LOT','Typ','Szt.','Kg / szt.','Kg','Rozmiar','Przeznaczenie','Uwagi','Akcje'],moves.map(m=>{
    const s=JSON.parse(m.data);if(m.stock_id&&!s.owner)s.owner='Marand';
    const sort={date:moveDateKey(m.date),yarn:s.yarn||'',supplier:s.supplier||'',lot:s.lot||'',owner:s.owner||''};
    return `<tr data-yw-move-row data-move-purpose="${esc(m.purpose||'Snucie')}" data-move-values="${esc(JSON.stringify(sort))}"${sort.date.slice(0,7)===currentMoveMonth?'':' hidden'}>${[stockDateLabel(m.date)||'—',s.yarn,s.supplier,s.owner,s.lot,m.type+' · '+(m.purpose||'Snucie'),m.qty,m.qty?unitKg(m.kg/m.qty):'—',fmt(m.kg),s.size||'—',m.destination,m.note].map((v,i)=>`<td${i===0?' class="yw-date-cell"':''}>${i===3?Owners.badge(v):i===4?Colors.lotBadge(v):esc(v)}</td>`).join('')}<td>${MoveActions.buttons(m,s)}</td></tr>`;
   }),{moves:true})+'<p data-move-filter-empty hidden>Brak wydań dla wybranych filtrów.</p>'+MoveActions.dialogs(base,csrf,ownerNames);
  }
 }else if(tab==='deliveries'){
  content=(req.user.role==='admin'?DeliveryWorkbook.render(csrf):'')+DeliveriesView.render({db,base,all,table,post,esc,fmt,Colors,StockActions,currentYear:today().slice(0,4)});
 }else if(tab==='settings'){
  const section=url.searchParams.get('section')||'suppliers';
  content=Settings.render(db,base,csrf,['suppliers','delivery','yarns','links'].includes(section)||section==='pdf'&&req.user.role==='admin'?section:'suppliers',req.user.role==='admin',PdfStorage.root(db,storage.get(db)));
 }
 if(['stock','deliveries','moves'].includes(tab))content+=StockActions.dialogs(base,csrf,today(),{
  suppliers:db.prepare('SELECT name FROM yw_suppliers WHERE active=1 ORDER BY name').all().map(s=>s.name),
  yarns:Orders.yarnCatalog(db).map(y=>y.label),owners:ownerNames,stock:available
 });
 if(['stock','orders','deliveries','moves'].includes(tab))content+=ReceiptDialog.render(db,base,csrf,orders,today(),{tab,order:url.searchParams.get('order'),open:url.searchParams.has('return')||url.searchParams.has('order'),owner:url.searchParams.get('owner')||'Marand',owners:ownerNames});
 send(req,res,200,V.layout({title:'Magazyn przędzy',user:req.user,csrf,flashes:ctx.getFlashes(req),body:`<script defer src="/static/yarn-import.js"></script><style>[data-yw-row][hidden]{display:none!important}.yw-module .yw-list{width:100%;border-collapse:collapse;text-align:left}.yw-module .yw-list th{font-size:11px;text-transform:uppercase;letter-spacing:.6px;color:#747a80;background:#fafbfc;font-weight:600;padding:12px;border:0;border-bottom:1px solid var(--line)}.yw-module .yw-list td{padding:12px;font-size:13px;vertical-align:top;border:0;border-bottom:1px solid #eee;max-width:260px;overflow-wrap:anywhere}.yw-module .yw-list tr:last-child td{border-bottom:0}.yw-tabs,.yw-form{display:flex;flex-wrap:wrap;gap:12px;align-items:end;margin:16px 0}.yw-form label{display:flex;flex-direction:column;gap:4px}.yw-form input,.yw-form select{max-width:260px;padding:8px}.yw-tabs .button{margin:0}details.panel{margin:14px 0}details summary{cursor:pointer}</style><div class="yw-module">${nav}<div class="pagehead"><div><span class="eyebrow">MAGAZYN PRZĘDZY</span><h1>${esc(({stock:"Stany przędzy",orders:"Zamówienia przędzy",deliveries:"Dostawy przędzy",moves:"Wydania przędzy",nok:"Zgłoszenia NOK",settings:"Ustawienia magazynu przędzy"})[tab]||"Stany przędzy")}</h1></div></div>${req.user.role==='admin'&&!all.length&&!orders.length?`<details class="panel padded"><summary>Import danych początkowych</summary><p>Wybierz przygotowany plik JSON magazynu przędzy.</p><form method="post" action="${base}/import" class="yw-form"><input type="hidden" name="csrf" value="${esc(csrf)}"><input type="file" accept=".json,application/json" data-yarn-import><textarea name="seed" hidden required></textarea><button class="button">Importuj</button></form></details>`:''}${content}</div>`}));return true;
}
module.exports={init,importSeed,handle,stocks,move,receive,stockVersion,orderVersion};
