'use strict';
const {createHash,randomUUID}=require('node:crypto');
const Workbook=require('./wyklejki-workbook');
const Colors=require('./yarn-colors');
const Nok=require('./yarn-receipt-nok');
const base='/magazyn-przedzy/wyklejki';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clean=v=>String(v??'').trim();
const num=v=>Number(clean(v).replace(',','.'));
const fail=m=>{throw Object.assign(Error(m),{status:400});};
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw'}).format(new Date());
const fmt=v=>v==null?'—':Number(v).toLocaleString('pl-PL',{maximumFractionDigits:3});
const dateLabel=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||'')?v.slice(8,10)+'.'+v.slice(5,7)+'.'+v.slice(2,4):v||'—';
const version=r=>createHash('sha256').update(JSON.stringify([r.id,r.data,r.qty,r.kg,r.archived_at||null])).digest('hex');
function init(db){
 db.exec(`CREATE TABLE IF NOT EXISTS wj_stock(
  id INTEGER PRIMARY KEY,data TEXT NOT NULL,qty INTEGER NOT NULL CHECK(qty>=0),kg REAL,
  source_file TEXT,source_row INTEGER,UNIQUE(source_file,source_row));
 CREATE TABLE IF NOT EXISTS wj_issues(
  id INTEGER PRIMARY KEY,stock_id INTEGER NOT NULL REFERENCES wj_stock(id),data TEXT NOT NULL,
  qty INTEGER NOT NULL,kg REAL,date TEXT NOT NULL,token TEXT UNIQUE,cancelled_at TEXT,user_id INTEGER);
 CREATE TABLE IF NOT EXISTS wj_audit(id INTEGER PRIMARY KEY,stock_id INTEGER,action TEXT NOT NULL,previous TEXT,user_id INTEGER,at TEXT NOT NULL);`);
 const columns=db.prepare('PRAGMA table_info(wj_stock)').all().map(c=>c.name);
 if(!columns.includes('archived_at'))db.exec('ALTER TABLE wj_stock ADD COLUMN archived_at TEXT');
 if(!columns.includes('archived_by'))db.exec('ALTER TABLE wj_stock ADD COLUMN archived_by INTEGER');
}
function stock(db){
 return db.prepare('SELECT * FROM wj_stock ORDER BY id DESC').all().map(r=>({...JSON.parse(r.data),...r,version:version(r)}));
}
function audit(db,id,action,previous,user){
 db.prepare('INSERT INTO wj_audit(stock_id,action,previous,user_id,at) VALUES(?,?,?,?,?)').run(id,action,JSON.stringify(previous||{}),user||null,new Date().toISOString());
}
function transaction(db,fn){
 db.exec('BEGIN IMMEDIATE');
 try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}
}
function validDate(v){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
 const d=new Date(v+'T00:00:00Z');return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===v;
}
function save(db,f,user){
 return transaction(db,()=>{
  const id=Number(f.id)||0,old=id?db.prepare('SELECT * FROM wj_stock WHERE id=?').get(id):null;
  if(id&&(!old||old.archived_at||version(old)!==f.version))fail('Stan zmienił się. Otwórz aktualny wpis.');
  const qty=num(f.qty),kg=clean(f.kg)===''?null:num(f.kg),yarn=clean(f.yarn),date=clean(f.date);
  if(!yarn||clean(f.qty)===''||!Number.isSafeInteger(qty)||qty<0||(!id&&qty===0)||kg!==null&&(!Number.isFinite(kg)||kg<0||qty>0&&kg===0||qty===0&&kg!==0)||!validDate(date))
   fail('Sprawdź symbol, datę, liczbę szpul i masę.');
  const data={...(old?JSON.parse(old.data):{}),yarn,lot:clean(f.lot),size:clean(f.size),ends:clean(f.ends),
   circumference:clean(f.circumference),date,location:clean(f.location),note:clean(f.note)};
  if(old){db.prepare('UPDATE wj_stock SET data=?,qty=?,kg=? WHERE id=?').run(JSON.stringify(data),qty,kg,id);audit(db,id,'korekta',old,user);return id;}
  const r=db.prepare('INSERT INTO wj_stock(data,qty,kg) VALUES(?,?,?)').run(JSON.stringify(data),qty,kg);
  audit(db,Number(r.lastInsertRowid),'dodano',{},user);return Number(r.lastInsertRowid);
 });
}
function issue(db,f,user){
 return transaction(db,()=>{
  const token=clean(f.token);if(!token)fail('Brak identyfikatora wydania.');
  const prior=db.prepare('SELECT user_id FROM wj_issues WHERE token=?').get(token);
  if(prior){if(prior.user_id!==user)fail('Nieprawidłowy identyfikator wydania.');return;}
  const r=db.prepare('SELECT * FROM wj_stock WHERE id=?').get(Number(f.id));
  if(!r||r.archived_at||version(r)!==f.version)fail('Stan zmienił się. Otwórz aktualny wpis.');
  const qty=num(f.qty),kg=clean(f.kg)===''?null:num(f.kg);
  if(!Number.isSafeInteger(qty)||qty<=0||qty>r.qty||!validDate(clean(f.date)))fail('Sprawdź datę i liczbę wydawanych szpul.');
  if(r.kg!=null&&(kg===null||!Number.isFinite(kg)||kg<=0||kg>r.kg+0.000001||
    qty===r.qty&&Math.abs(kg-r.kg)>0.000001||qty<r.qty&&kg>=r.kg))fail('Masa wydania musi być zgodna z dostępną masą.');
  if(kg!==null&&(!Number.isFinite(kg)||kg<=0))fail('Podaj poprawną masę lub pozostaw puste pole.');
  const data=JSON.parse(r.data),snapshot={...data,destination:clean(f.destination),issueNote:clean(f.note),stockKg:r.kg};
  const leftKg=r.kg==null?null:qty===r.qty?0:Math.round((r.kg-kg)*1e6)/1e6;
  db.prepare('UPDATE wj_stock SET qty=?,kg=? WHERE id=?').run(r.qty-qty,leftKg,r.id);
  db.prepare('INSERT INTO wj_issues(stock_id,data,qty,kg,date,token,user_id) VALUES(?,?,?,?,?,?,?)')
   .run(r.id,JSON.stringify(snapshot),qty,kg,clean(f.date),token,user);
  audit(db,r.id,'wydano',r,user);
 });
}
function undo(db,id,user){
 return transaction(db,()=>{
  const m=db.prepare('SELECT * FROM wj_issues WHERE id=?').get(Number(id));
  if(!m||m.cancelled_at)fail('Nie znaleziono aktywnego wydania.');
  const r=db.prepare('SELECT * FROM wj_stock WHERE id=?').get(m.stock_id);
  if(!r)fail('Brak partii wyklejki.');
  if(r.archived_at)fail('Najpierw przywróć wyklejkę z zakładki Usunięte.');
  const kg=r.kg==null||m.kg==null?null:Math.round((r.kg+m.kg)*1e6)/1e6;
  db.prepare('UPDATE wj_stock SET qty=?,kg=? WHERE id=?').run(r.qty+m.qty,kg,r.id);
  db.prepare('UPDATE wj_issues SET cancelled_at=? WHERE id=?').run(new Date().toISOString(),m.id);
  audit(db,r.id,'cofnięto wydanie',r,user);
 });
}
function archive(db,f,user,restore=false){
 return transaction(db,()=>{
  const r=db.prepare('SELECT * FROM wj_stock WHERE id=?').get(Number(f.id));
  if(f.confirm!=='1'||!r||version(r)!==f.version||Boolean(r.archived_at)!==restore)
   fail('Stan zmienił się lub brakuje potwierdzenia. Otwórz aktualny wpis.');
  db.prepare('UPDATE wj_stock SET archived_at=?,archived_by=? WHERE id=?')
   .run(restore?null:new Date().toISOString(),restore?null:user,r.id);
  audit(db,r.id,restore?'przywrócono':'usunięto',r,user);
 });
}
function importFiles(db,files,apply,user){
 if(!Array.isArray(files)||!files.length||files.length>30)fail('Wybierz pliki ODS.');
 const parsed=[];let skipped=0;const names=new Set();
 for(const f of files){
  const name=clean(f.name).replace(/^.*[\\/]/,'');
  if(!/\.ods$/i.test(name)||name.startsWith('~')||names.has(name))fail('Nieprawidłowa lub powtórzona nazwa pliku ODS.');
  names.add(name);
  const b64=clean(f.file_base64);
  if(!b64||b64.length>8*1024*1024||!/^[A-Za-z0-9+/]+={0,2}$/.test(b64))fail('Nieprawidłowe dane pliku ODS.');
  const result=Workbook.rowsFromOds(Buffer.from(b64,'base64'),name);parsed.push(...result.rows);skipped+=result.skipped;
 }
 const run=()=>{
  let added=0,existing=0;
  const find=db.prepare('SELECT 1 FROM wj_stock WHERE source_file=? AND source_row=?');
  const insert=db.prepare('INSERT INTO wj_stock(data,qty,kg,source_file,source_row) VALUES(?,?,?,?,?)');
  for(const r of parsed){
   if(find.get(r.sourceFile,r.sourceRow)){existing++;continue;}
   if(apply){const res=insert.run(JSON.stringify(r),r.qty,r.kg,r.sourceFile,r.sourceRow);audit(db,Number(res.lastInsertRowid),'import ODS',{},user);}
   added++;
  }
  return {added,existing,skipped,applied:apply,rows:parsed.map(({yarn,lot,qty,circumference,sourceFile,sourceRow})=>({yarn,lot,qty,circumference,sourceFile,sourceRow}))};
 };
 return apply?transaction(db,run):run();
}
function nav(db,user,tab){
 const tabs=[['stock','Stany','/magazyn-przedzy?tab=stock'],['orders','Zamówienia','/magazyn-przedzy?tab=orders'],['deliveries','Dostawy','/magazyn-przedzy?tab=deliveries'],['moves','Wydania','/magazyn-przedzy?tab=moves'],['wyklejki','Wyklejki',base],['nok','NOK','/magazyn-przedzy/nok'],['settings','Ustawienia','/magazyn-przedzy?tab=settings']];
 const access=require('./access-policy').permits(user,['yarn_warehouse']);
 return '<nav class="module-tabs" aria-label="Magazyn przędzy">'+tabs.filter(([k])=>access||k==='nok').map(([k,l,h])=>'<a href="'+esc(h)+'"'+(k===tab?' class="selected" aria-current="page"':'')+'>'+l+
  (k==='nok'?'<span class="yw-nok-count" data-yarn-nok-bubble>'+Nok.count(db,user)+'</span>':'')+'</a>').join('')+'</nav>';
}
const input=(label,name,type='text',extra='')=>'<label>'+esc(label)+'<input name="'+name+'" type="'+type+'" '+extra+'></label>';
function dialogs(csrf,available){
 const head=title=>'<div class="yw-dialog-head" data-dialog-drag-handle><div><span class="eyebrow">WYKLEJKI</span><h2>'+title+'</h2></div><button type="button" data-wj-close aria-label="Zamknij">×</button></div>';
 const start=action=>'<form method="post" action="'+base+'/'+action+'"><input type="hidden" name="csrf" value="'+esc(csrf)+'"><input type="hidden" name="id"><input type="hidden" name="version">';
 const end=label=>'<div class="yw-dialog-actions"><button type="button" data-wj-close>Anuluj</button><button class="primary">'+label+'</button></div></form></dialog>';
 const open='<dialog class="form-dialog yw-order-dialog yw-receipt-dialog" data-draggable-dialog ';
 const control=(name,label,type='text',extra='')=>'<input name="'+name+'" type="'+type+'" aria-label="'+esc(label)+'" '+extra+'>';
 const row=(label,content)=>'<tr><th scope="row">'+esc(label)+'</th><td>'+content+'</td></tr>';
 return open+'data-wj-dialog="save">'+head('Wyklejka')+start('save')+
 '<div class="wj-fields">'+input('Symbol przędzy','yarn','text','required')+input('LOT','lot')+
 input('Liczba szpul','qty','number','min="0" step="1" required')+input('Rozmiar szpul','size')+
 input('Ends / nici','ends')+input('Masa łączna [kg]','kg','number','min="0" step="any"')+
 input('Obwód [cm]','circumference')+input('Data','date','date','value="'+today()+'" required')+
 input('Lokalizacja','location')+input('Uwagi','note')+'</div>'+end('Zapisz')+
 open+'data-wj-dialog="issue">'+head('Wydanie wyklejki do snucia')+start('issue')+
 '<input type="hidden" name="token" value="'+randomUUID()+'"><textarea hidden data-wj-stock>'+esc(JSON.stringify(available))+'</textarea>'+
 '<table class="yw-receipt-compare"><thead><tr><th>Parametr</th><th>Dane wydania do snucia</th></tr></thead><tbody>'+
 row('Szukaj wyklejki','<input type="search" data-wj-issue-search aria-label="Szukaj wyklejki" placeholder="Symbol, LOT, obwód, lokalizacja" autocomplete="off">')+
 row('Dostępne partie','<div class="yw-issue-lots" data-wj-issue-lots role="group" aria-label="Dostępne partie"></div>')+
 row('Dostępny stan','<output data-wj-description>—</output>')+
 row('Liczba szpul',control('qty','Liczba szpul','number','min="1" step="1" required'))+
 row('Rzeczywista masa [kg]',control('kg','Rzeczywista masa [kg]','number','min="0" step="any"'))+
 row('Data wydania',control('date','Data wydania','date','value="'+today()+'" required'))+
 row('Maszyna / przeznaczenie',control('destination','Maszyna / przeznaczenie'))+
 row('Uwagi','<textarea name="note" aria-label="Uwagi" rows="2"></textarea>')+'</tbody></table>'+end('Potwierdź wydanie')+
 open+'data-wj-dialog="archive">'+head('Usuń wyklejkę')+start('delete')+
 '<input type="hidden" name="confirm" value="1"><p data-wj-archive-description></p>'+end('Potwierdź usunięcie');
}
const icon=(action,label,row)=>{
 const paths={delete:'<path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
  restore:'<path d="M9 5l-5 5 5 5M4 10h10a6 6 0 0 1 0 12"/>',issue:'<path d="M3 9l9-5 9 5v10l-9 5-9-5zM3 9l9 5 9-5M12 14v10M12 2v7m-3-3 3 3 3-3"/>',
  edit:'<path d="M4 20l4-1 12-12-3-3L5 16zM14 7l3 3"/>',undo:'<path d="M9 5l-5 5 5 5M4 10h10a6 6 0 0 1 0 12"/>'};
 return '<button type="button" class="yw-icon-button" data-wj-action="'+action+'" data-wj-record="'+esc(JSON.stringify(row))+'" title="'+esc(label)+'" aria-label="'+esc(label)+'"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[action]+'</svg></button>';
};
function render(db,req,url){
 const issuesView=url.searchParams.get('view')==='issues',deletedView=url.searchParams.get('view')==='deleted',stockView=!issuesView&&!deletedView;
 const all=stock(db),rows=issuesView?db.prepare('SELECT * FROM wj_issues ORDER BY date DESC,id DESC').all().map(r=>({...JSON.parse(r.data),...r})):
  all.filter(r=>deletedView?Boolean(r.archived_at):!r.archived_at&&r.qty>0).sort((a,b)=>String(b.date).localeCompare(String(a.date))||b.id-a.id);
 const family=y=>/^PA/i.test(y)?'PA':/^PES/i.test(y)?'PES':'Pozostałe';
 const yarns=[...new Set(rows.map(r=>r.yarn))].sort((a,b)=>a.localeCompare(b,'pl'));
 const headers=['Data','Przędza','LOT','Szpule','Rozmiar','Ends','Masa [kg]','Obwód [cm]','Lokalizacja',issuesView?'Dokąd':'Uwagi','Akcje'];
 const keys=['date','yarn','lot','qty','size','ends','kg','circumference','location','note'];
 const body=rows.map(r=>{
  const values=[dateLabel(r.date),r.yarn,r.lot,r.qty,r.size,r.ends,fmt(r.kg),r.circumference,r.location,issuesView?r.destination:r.note];
  const actions=issuesView?(r.cancelled_at?'Cofnięto':icon('undo','Cofnij wydanie',{id:r.id,yarn:r.yarn,qty:r.qty})):
   deletedView?icon('restore','Przywróć wyklejkę',r):
   icon('issue','Wydanie do snucia',r)+icon('edit','Edytuj wyklejkę',r)+icon('delete','Usuń wyklejkę',r);
  return '<tr data-wj-row data-qty="'+r.qty+'" data-kg="'+esc(r.kg??'')+'" data-family="'+family(r.yarn)+'" data-yarn="'+esc(r.yarn)+'" data-search="'+esc([r.yarn,r.lot,r.location,r.note,r.size,r.circumference].join(' '))+'" data-sort="'+esc(JSON.stringify(keys.map(k=>r[k]??'')))+'"'+(Colors.rowAttr(db,r.yarn)||'')+'>'+
   values.map((v,i)=>'<td>'+ (i===2?Colors.lotBadge(v):esc(v))+(i===6&&r.kg==null&&r.sourceMass?' <small title="Zapis z arkusza">'+esc(r.sourceMass)+'</small>':'')+'</td>').join('')+
   '<td><div class="yw-actions">'+actions+'</div></td></tr>';
 }).join('');
 const importer=req.user.role==='admin'&&stockView?'<details class="panel padded" data-wj-import><summary>Import wyklejek z ODS</summary><p>Wybierz arkusze Stan_magazynów. Import dodaje brakujące wiersze, bez nadpisywania istniejących.</p><input type="hidden" data-wj-csrf value="'+esc(req.session.csrf)+'"><label>Pliki ODS <input type="file" accept=".ods" multiple data-wj-files></label> <button type="button" class="button" data-wj-preview>Sprawdź arkusze</button> <button type="button" class="primary" data-wj-apply hidden>Importuj</button><p data-wj-result role="status"></p></details>':'';
 const filters='<div class="yw-form wj-filters" data-wj-filters><label>Szukaj wyklejki<input type="search" data-wj-search placeholder="Symbol, LOT, lokalizacja…" autocomplete="off"></label>'+
 '<label>Rodzaj<select data-wj-family><option value="">Wszystkie rodzaje</option><option>PA</option><option>PES</option><option>Pozostałe</option></select></label>'+
 '<label>Przędza<select data-wj-yarn><option value="">Wszystkie artykuły</option>'+yarns.map(y=>'<option>'+esc(y)+'</option>').join('')+'</select></label>'+
 '<button type="button" class="button" data-wj-clear>Wyczyść</button><small data-wj-count aria-live="polite"></small></div>';
 const table='<div class="panel scroll wj-table-scroll"><table class="listing compact wj-table"><thead><tr>'+
 headers.map((h,i)=>i<3?'<th scope="col" aria-sort="'+(i===0?'descending':'none')+'"><button type="button" class="yw-stock-sort" data-wj-sort="'+i+'">'+esc(h)+' <span aria-hidden="true">'+(i===0?'↓':'↕')+'</span></button></th>':'<th scope="col">'+esc(h)+'</th>').join('')+
 '</tr></thead><tbody>'+body+'</tbody></table><p data-wj-empty'+(rows.length?' hidden':'')+'>Brak wyklejek dla wybranych filtrów.</p></div>';
 return '<div class="yw-module">'+nav(db,req.user,'wyklejki')+'<div class="pagehead"><div><span class="eyebrow">MAGAZYN PRZĘDZY</span><h1>Wyklejki</h1></div></div>'+
 '<div class="wj-tabs"><a class="button '+(stockView?'selected':'')+'" href="'+base+'">Stan wyklejek</a><a class="button '+(issuesView?'selected':'')+'" href="'+base+'?view=issues">Wydania</a><a class="button '+(deletedView?'selected':'')+'" href="'+base+'?view=deleted">Usunięte</a></div>'+
 (stockView?'<div class="yw-order-toolbar"><button class="primary" type="button" data-wj-action="save">+ Dodaj wyklejkę</button> <button class="button" type="button" data-wj-action="issue">+ Wydanie do snucia</button></div>':
  issuesView?'<div class="yw-order-toolbar"><button class="primary" type="button" data-wj-action="issue">+ Wydanie do snucia</button></div>':'')+
 importer+filters+(stockView?'<p class="wj-totals" data-wj-totals aria-live="polite"></p>':'')+table+dialogs(req.session.csrf,all.filter(r=>!r.archived_at&&r.qty>0))+'</div>';
}
function handle(ctx){
 const {db,p,req,res,form,url,send,redirect,fail:deny}=ctx;
 if(p!==base&&!p.startsWith(base+'/'))return false;
 if(req.method==='GET'&&p===base){
  const V=require('../views');
  send(req,res,200,V.layout({title:'Wyklejki',user:req.user,csrf:req.session.csrf,flashes:ctx.getFlashes(req),body:render(db,req,url),
   styles:['/static/yarn-orders.css','/static/wyklejki.css'],scripts:['/static/wyklejki.js']}));return true;
 }
 if(req.method==='POST'){
  if(p===base+'/import'){
   if(req.user.role!=='admin')deny(403,'Import jest dostępny dla administratora.');
   try{const result=importFiles(db,form.files,form.apply==='1',req.user.id);send(req,res,200,JSON.stringify({ok:true,...result}),'application/json; charset=utf-8');}
   catch(e){send(req,res,e.status||400,JSON.stringify({ok:false,error:e.message}),'application/json; charset=utf-8');}
   return true;
  }
  if(p===base+'/save')save(db,form,req.user.id);
  else if(p===base+'/issue')issue(db,form,req.user.id);
  else if(p===base+'/undo')undo(db,form.id,req.user.id);
  else if(p===base+'/delete'||p===base+'/restore')archive(db,form,req.user.id,p===base+'/restore');
  else return false;
  redirect(req,res,base+(p===base+'/undo'?'?view=issues':p===base+'/restore'?'?view=deleted':''),'Zapisano zmianę.');return true;
 }
 return false;
}
module.exports={init,stock,save,issue,undo,archive,importFiles,version,base,dateLabel,esc,nav,render,handle};
