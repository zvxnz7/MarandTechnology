'use strict';
const {randomUUID}=require('node:crypto');
const {createHash}=require('node:crypto');
const Orders=require('./yarn-order-support');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fail=m=>{throw Object.assign(Error(m),{status:400});};
function init(db){
 db.exec("CREATE TABLE IF NOT EXISTS yw_issue_plans(id INTEGER PRIMARY KEY,recipient INTEGER NOT NULL REFERENCES users(id),created_by INTEGER NOT NULL REFERENCES users(id),created_at TEXT NOT NULL,completed_at TEXT,completed_by INTEGER REFERENCES users(id));"+
 "CREATE TABLE IF NOT EXISTS yw_issue_plan_lines(id INTEGER PRIMARY KEY,plan_id INTEGER NOT NULL REFERENCES yw_issue_plans(id),yarn TEXT NOT NULL,machine TEXT NOT NULL,qty REAL,kg REAL);"+
 "CREATE TABLE IF NOT EXISTS yw_issue_plan_moves(plan_id INTEGER NOT NULL REFERENCES yw_issue_plans(id),line_id INTEGER NOT NULL REFERENCES yw_issue_plan_lines(id),move_id INTEGER NOT NULL UNIQUE REFERENCES yw_moves(id),PRIMARY KEY(plan_id,move_id));"+
 "CREATE TABLE IF NOT EXISTS yw_issue_plan_requests(token TEXT PRIMARY KEY,plan_id INTEGER NOT NULL REFERENCES yw_issue_plans(id),user_id INTEGER NOT NULL REFERENCES users(id));");
 if(!db.prepare('PRAGMA table_info(yw_issue_plan_lines)').all().some(c=>c.name==='purpose'))db.exec("ALTER TABLE yw_issue_plan_lines ADD COLUMN purpose TEXT NOT NULL DEFAULT 'Osnowy'");
 const columns=db.prepare('PRAGMA table_info(yw_issue_plan_lines)').all();
 if(!columns.some(c=>c.name==='stock_id'))db.exec('ALTER TABLE yw_issue_plan_lines ADD COLUMN stock_id INTEGER REFERENCES yw_stock(id)');
 if(!columns.some(c=>c.name==='source_label'))db.exec("ALTER TABLE yw_issue_plan_lines ADD COLUMN source_label TEXT NOT NULL DEFAULT ''");
 if(!columns.some(c=>c.name==='note'))db.exec("ALTER TABLE yw_issue_plan_lines ADD COLUMN note TEXT NOT NULL DEFAULT ''");
 if(!columns.some(c=>c.name==='removed_at'))db.exec('ALTER TABLE yw_issue_plan_lines ADD COLUMN removed_at TEXT');
 const plans=db.prepare('PRAGMA table_info(yw_issue_plans)').all();
 if(!plans.some(c=>c.name==='deleted_at'))db.exec('ALTER TABLE yw_issue_plans ADD COLUMN deleted_at TEXT');
 if(!plans.some(c=>c.name==='deleted_by'))db.exec('ALTER TABLE yw_issue_plans ADD COLUMN deleted_by INTEGER REFERENCES users(id)');
}
function count(db,user){
 if(!db||!user)return 0;
 try{return Number(db.prepare('SELECT count(*) n FROM yw_issue_plans WHERE recipient=? AND completed_at IS NULL AND deleted_at IS NULL').get(user.id).n);}catch{return 0;}
}
function linesFor(db,id){
 return db.prepare('SELECT l.*,coalesce(sum(m.qty),0) issued_qty,coalesce(sum(m.kg),0) issued_kg FROM yw_issue_plan_lines l LEFT JOIN yw_issue_plan_moves pm ON pm.line_id=l.id LEFT JOIN yw_moves m ON m.id=pm.move_id AND m.cancelled=0 WHERE l.plan_id=? AND l.removed_at IS NULL GROUP BY l.id ORDER BY l.id').all(id);
}
function version(p,lines){return createHash('sha256').update(JSON.stringify([p.id,p.recipient,p.completed_at,p.deleted_at,lines])).digest('hex');}
function audit(db,id,action,previous,user){
 db.prepare('INSERT INTO yw_audit(entity,entity_id,action,previous,user_id,at) VALUES(?,?,?,?,?,?)').run('issue_plan',id,action,JSON.stringify(previous),user,new Date().toISOString());
}
function list(db){
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw'}).format(new Date());
 return db.prepare(`SELECT p.*,u.name recipient_name,c.name author FROM yw_issue_plans p JOIN users u ON u.id=p.recipient JOIN users c ON c.id=p.created_by
  WHERE p.deleted_at IS NULL AND (p.completed_at IS NULL OR date(coalesce((SELECT max(m.date) FROM yw_issue_plan_moves pm JOIN yw_moves m ON m.id=pm.move_id AND m.cancelled=0 WHERE pm.plan_id=p.id),p.completed_at)) > date(?,'-5 days'))
  ORDER BY (p.completed_at IS NOT NULL),p.id DESC`).all(today).map(p=>{
   const lines=linesFor(db,p.id);return {...p,lines,version:version(p,lines)};
  });
}
function amount(v,integer=false){
 if(v===null||v===undefined||String(v).trim()==='')return null;
 const n=Number(String(v).replace(',','.'));
 if(!Number.isFinite(n)||n<=0||integer&&!Number.isSafeInteger(n))fail('Podaj poprawną ilość lub masę.');
 return n;
}
function parseLines(db,warehouse,raw,existing=[]){
 let rows;try{rows=JSON.parse(raw);}catch{fail('Uzupełnij pozycje planu.');}
 if(!Array.isArray(rows)||!rows.length||rows.length>50)fail('Dodaj od 1 do 50 pozycji.');
 const stocks=warehouse.stocks(db),planned=new Map(),seen=new Set();
 return rows.map(r=>{
  if(!r||typeof r!=='object')fail('Nieprawidłowa pozycja planu.');
  const old=r.line_id?existing.find(l=>l.id===Number(r.line_id)):null;
  if(r.line_id&&(!old||seen.has(old.id)))fail('Nieprawidłowa pozycja planu.');
  if(old){seen.add(old.id);if((old.stock_id??null)!==(r.stock_id?Number(r.stock_id):null))fail('Zmień partię przez dodanie nowej pozycji.');}
  const stock=stocks.find(s=>s.id===Number(r.stock_id));
  if(!old&&(!stock||stock.available_qty<=0||stock.available_kg<=0))fail('Wybierz dostępną partię przędzy ze stanu.');
  const machine=String(r.machine||'').trim();if(!machine||machine.length>100)fail('Podaj maszynę docelową.');
  const qty=amount(r.qty,true),kg=amount(r.kg),key=old?.stock_id??stock?.id;
  const used=planned.get(key)||{qty:0,kg:0};used.qty+=qty||0;used.kg+=kg||0;planned.set(key,used);
  const previous=existing.filter(l=>l.stock_id===key),priorQty=previous.reduce((a,l)=>a+(l.qty||0),0),priorKg=previous.reduce((a,l)=>a+(l.kg||0),0);
  const issuedQty=previous.reduce((a,l)=>a+l.issued_qty,0),issuedKg=previous.reduce((a,l)=>a+l.issued_kg,0);
  if(key!=null&&(used.qty>Math.max(priorQty,(stock?.available_qty||0)+issuedQty)||used.kg>Math.max(priorKg,Math.round(((stock?.available_kg||0)+issuedKg+Number.EPSILON)*10)/10)+0.001))fail('Plan przekracza dostępny stan wybranej partii.');
  const source=old?.source_label||[stock?.owner,stock?.lot?'LOT '+stock.lot:'Bez LOT',stock?.size,stock?.location].filter(Boolean).join(' · ');
  const note=String(r.note||'').trim();if(note.length>1000)fail('Dodatkowe informacje mogą mieć do 1000 znaków.');
  return {id:old?.id||null,values:[old?.yarn||stock.yarn,machine,qty,kg,r.purpose==='Snucie'?'Snucie':'Osnowy',key??null,source,note]};
 });
}
function manage(plan,user){
 if(user.role!=='admin'&&plan.created_by!==user.id&&plan.recipient!==user.id)throw Object.assign(Error('Brak uprawnień do zmiany planu.'),{status:403});
}
function handle(ctx,warehouse){
 const {db,p,req,res,form,send,redirect}=ctx;
 const base='/magazyn-przedzy/plans';
 if(p!==base&&!p.startsWith(base+'/'))return false;
 if(req.method==='GET'&&p===base+'/count'){
  send(req,res,200,JSON.stringify({count:count(db,req.user)}),'application/json; charset=utf-8');return true;
 }
 if(req.method==='POST'){
  db.exec('BEGIN IMMEDIATE');
  try{
   if(p===base+'/create'){
    const token=String(form.token||'');
    if(!/^[0-9a-f-]{36}$/i.test(token))fail('Odśwież formularz planu.');
    const prior=db.prepare('SELECT * FROM yw_issue_plan_requests WHERE token=?').get(token);
    if(prior){
     if(prior.user_id!==req.user.id)fail('Nieprawidłowy identyfikator planu.');
     db.exec('COMMIT');redirect(req,res,'/magazyn-przedzy?tab=moves&plans=1#zaplanowane-wydania','Plan został już zapisany.');return true;
    }
    const recipient=Number(form.recipient);
    if(!db.prepare('SELECT id FROM users WHERE id=? AND active=1').get(recipient))fail('Wybierz aktywnego kierownika magazynu.');
    const lines=parseLines(db,warehouse,form.lines);
    const id=Number(db.prepare('INSERT INTO yw_issue_plans(recipient,created_by,created_at) VALUES(?,?,?)').run(recipient,req.user.id,new Date().toISOString()).lastInsertRowid);
    const insert=db.prepare('INSERT INTO yw_issue_plan_lines(plan_id,yarn,machine,qty,kg,purpose,stock_id,source_label,note) VALUES(?,?,?,?,?,?,?,?,?)');
    for(const line of lines)insert.run(id,...line.values);
    db.prepare('INSERT INTO yw_issue_plan_requests VALUES(?,?,?)').run(token,id,req.user.id);
   }else{
    const id=Number(form.plan_id),plan=db.prepare('SELECT * FROM yw_issue_plans WHERE id=?').get(id);
    if(!plan||plan.deleted_at)fail('Plan nie jest już dostępny.');
    if(p===base+'/edit'||p===base+'/delete'){
     manage(plan,req.user);const existing=linesFor(db,id);
     if(form.version!==version(plan,existing))fail('Plan został zmieniony. Odśwież stronę.');
     audit(db,id,p===base+'/edit'?'korekta planu':'usunięto plan',{...plan,lines:existing},req.user.id);
     if(p===base+'/delete'){
      if(form.confirm!=='1')fail('Potwierdź usunięcie planu.');
      db.prepare('UPDATE yw_issue_plans SET deleted_at=?,deleted_by=? WHERE id=?').run(new Date().toISOString(),req.user.id,id);
     }else{
      const recipient=Number(form.recipient);
      if(!db.prepare('SELECT id FROM users WHERE id=? AND active=1').get(recipient))fail('Wybierz aktywnego kierownika magazynu.');
      const lines=parseLines(db,warehouse,form.lines,existing),kept=new Set(lines.map(l=>l.id).filter(Boolean));
      const update=db.prepare('UPDATE yw_issue_plan_lines SET yarn=?,machine=?,qty=?,kg=?,purpose=?,stock_id=?,source_label=?,note=? WHERE id=?');
      const insert=db.prepare('INSERT INTO yw_issue_plan_lines(plan_id,yarn,machine,qty,kg,purpose,stock_id,source_label,note) VALUES(?,?,?,?,?,?,?,?,?)');
      for(const line of lines)if(line.id)update.run(...line.values,line.id);else insert.run(id,...line.values);
      for(const old of existing)if(!kept.has(old.id))db.prepare('UPDATE yw_issue_plan_lines SET removed_at=? WHERE id=?').run(new Date().toISOString(),old.id);
      db.prepare('UPDATE yw_issue_plans SET recipient=? WHERE id=?').run(recipient,id);
     }
    }else{
    if(plan.completed_at)fail('Plan nie jest już aktywny.');
    if(plan.recipient!==req.user.id&&req.user.role!=='admin')throw Object.assign(Error('Tylko wyznaczony kierownik magazynu może realizować plan.'),{status:403});
    if(p===base+'/complete'){
     if(!db.prepare('SELECT 1 FROM yw_issue_plan_moves pm JOIN yw_moves m ON m.id=pm.move_id WHERE pm.plan_id=? AND m.cancelled=0').get(id))fail('Najpierw zapisz rzeczywiste wydanie.');
     db.prepare('UPDATE yw_issue_plans SET completed_at=?,completed_by=? WHERE id=?').run(new Date().toISOString(),req.user.id,id);
    }else if(p===base+'/issue'){
     const token=String(form.token||'');
     if(!/^[0-9a-f-]{36}$/i.test(token))fail('Odśwież formularz wydania.');
     const prior=db.prepare('SELECT * FROM yw_issue_plan_requests WHERE token=?').get(token);
     if(prior){if(prior.plan_id!==id||prior.user_id!==req.user.id)fail('Nieprawidłowy identyfikator wydania.');}
     else{
      const line=db.prepare('SELECT * FROM yw_issue_plan_lines WHERE id=? AND plan_id=? AND removed_at IS NULL').get(Number(form.line_id),id);
      if(!line)fail('Nie znaleziono pozycji planu.');
      let lots;try{lots=JSON.parse(form.lots);}catch{fail('Uzupełnij LOT-y.');}
      if(!Array.isArray(lots)||!lots.length||lots.length>50)fail('Dodaj od 1 do 50 LOT-ów.');
      for(const lot of lots){
       const stock=warehouse.stocks(db).find(s=>s.id===Number(lot.stock_id));
       if(!stock||Orders.norm(stock.yarn)!==Orders.norm(line.yarn))fail('Wybierz LOT tej samej przędzy.');
       const moveId=warehouse.move(db,{stock_id:stock.id,type:'wydanie',qty:lot.qty,kg:lot.kg,destination:line.machine,note:'Plan wydania #'+id+(line.note?' · '+line.note:''),purpose:line.purpose},req.user.id,true);
       db.prepare('INSERT INTO yw_issue_plan_moves VALUES(?,?,?)').run(id,line.id,moveId);
      }
      db.prepare('INSERT INTO yw_issue_plan_requests VALUES(?,?,?)').run(token,id,req.user.id);
     }
    }else fail('Nieznana operacja.');
    }
   }
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
  redirect(req,res,'/magazyn-przedzy?tab=moves&plans=1#zaplanowane-wydania','Zapisano plan wydania.');return true;
 }
 if(req.method!=='GET'||p!==base)return false;
 redirect(req,res,'/magazyn-przedzy?tab=moves&plans=1#zaplanowane-wydania');return true;
}
function render(db,req,warehouse,open=false){
 const plans=list(db);
 const users=db.prepare('SELECT id,name FROM users WHERE active=1 ORDER BY name').all();
 const referenced=new Set(plans.flatMap(p=>p.lines.map(l=>l.stock_id)));
 const stocks=warehouse.stocks(db).filter(s=>s.available_qty>0&&s.available_kg>0||referenced.has(s.id));
 const hidden=(name,value)=>'<input type="hidden" name="'+name+'" value="'+esc(value)+'">';
 const header=hidden('csrf',req.session.csrf);
 const recipient=users.find(u=>Orders.norm(u.name)===Orders.norm('Kamil Rodziewicz'));
 const base='/magazyn-przedzy/plans';
 const head=title=>'<div class="yw-dialog-head" data-dialog-drag-handle><div><span class="eyebrow">MAGAZYN PRZĘDZY</span><h2>'+title+'</h2></div><button type="button" data-plan-close aria-label="Zamknij">×</button></div>';
 const end=label=>'<div class="yw-dialog-actions"><button type="button" data-plan-close>Anuluj</button><button class="primary">'+label+'</button></div></form></dialog>';
 const active=plans.filter(p=>!p.completed_at).length;
 const canManage=p=>req.user.role==='admin'||p.created_by===req.user.id||p.recipient===req.user.id;
 const editData=p=>esc(JSON.stringify({id:p.id,version:p.version,recipient:p.recipient,lines:p.lines}));
 return '<details class="panel padded" id="zaplanowane-wydania" '+(open?'open':'')+'><summary class="yw-plan-summary'+(active?' is-pending':'')+'">Zaplanowane wydania · '+active+' aktywnych</summary>'+
 (plans.length?'':'<p>Brak zaplanowanych wydań.</p>')+
 plans.map(p=>'<section class="yw-plan-card"><h3>Plan #'+p.id+' · '+(p.completed_at?'Wydany':'Do wydania')+'</h3><p>'+esc(p.author)+' → '+esc(p.recipient_name)+' · '+esc(p.created_at.slice(0,10))+'</p>'+
 p.lines.map(l=>'<div class="yw-plan-line"><strong>'+esc(l.yarn)+' → '+esc(l.machine)+'</strong><p>'+esc(l.source_label||'Partia nie została wskazana')+' · '+esc(l.purpose==='Osnowy'?'Na maszynę':l.purpose)+' · Plan: '+esc(l.qty??'—')+' szt. / '+esc(l.kg??'—')+' kg · Wydano: '+l.issued_qty+' szt. / '+Number(l.issued_kg).toLocaleString('pl-PL',{minimumFractionDigits:1,maximumFractionDigits:1})+' kg</p>'+(l.note?'<p>Dodatkowe informacje: '+esc(l.note)+'</p>':'')+
 (!p.completed_at&&(p.recipient===req.user.id||req.user.role==='admin')?'<button type="button" class="button" data-plan-open-issue data-plan-id="'+p.id+'" data-line-id="'+l.id+'" data-yarn="'+esc(l.yarn)+'" data-machine="'+esc(l.machine)+'" data-stock-id="'+esc(l.stock_id)+'" data-remaining="'+esc(l.qty===null?'':Math.max(0,l.qty-l.issued_qty))+'">Wydaj z planu</button>':'')+'</div>').join('')+
 (!p.completed_at&&(p.recipient===req.user.id||req.user.role==='admin')?'<form method="post" action="'+base+'/complete">'+header+hidden('plan_id',p.id)+'<button class="button">Oznacz jako wydane</button></form>':'')+
 (canManage(p)?'<div class="yw-plan-manage"><button type="button" class="button" data-plan-edit="'+editData(p)+'">Edytuj plan</button><button type="button" class="button" data-plan-delete="'+p.id+'" data-version="'+esc(p.version)+'">Usuń plan</button></div>':'')+'</section>').join('')+'</details>'+
 '<dialog class="form-dialog yw-order-dialog yw-receipt-dialog" data-draggable-dialog data-plan-create-dialog>'+head('Zaplanuj wydanie')+'<form method="post" action="'+base+'/create" data-plan-create>'+header+hidden('token',randomUUID())+
 hidden('plan_id','')+hidden('version','')+
 '<table class="yw-receipt-compare"><thead><tr><th>Parametr</th><th>Dane planu</th></tr></thead><tbody>'+
 '<tr><th>Kierownik magazynu</th><td><select name="recipient" required><option value="">Wybierz osobę</option>'+users.map(u=>'<option value="'+u.id+'" '+(u.id===recipient?.id?'selected':'')+'>'+esc(u.name)+'</option>').join('')+'</select></td></tr>'+
 '<tr><th>Właściciel</th><td><select data-plan-owner aria-label="Właściciel"></select></td></tr>'+
 '<tr><th>Szukaj artykułu</th><td><input type="search" data-plan-search placeholder="Przędza, LOT lub miejsce" autocomplete="off"><small data-plan-count aria-live="polite"></small></td></tr>'+
 '<tr><th>Dostępne partie</th><td><div class="yw-issue-lots" data-plan-available></div></td></tr>'+
 '<tr><th>Wybrane do wydania</th><td><div data-plan-lines></div><p data-plan-error role="alert" hidden></p></td></tr></tbody></table>'+hidden('lines','')+end('Zapisz plan')+
 '<dialog class="form-dialog yw-order-dialog yw-receipt-dialog" data-draggable-dialog data-plan-issue-dialog>'+head('Wydanie z planu')+
 '<form method="post" action="'+base+'/issue" data-plan-issue>'+header+hidden('plan_id','')+hidden('line_id','')+hidden('token',randomUUID())+hidden('lots','')+
 '<p data-plan-description></p><div data-lot-lines></div><button type="button" class="button" data-add-lot>＋ LOT</button>'+end('Zapisz rzeczywiste wydanie')+
 '<dialog class="form-dialog yw-small-dialog" data-plan-delete-dialog>'+head('Usuń plan wydania')+'<form method="post" action="'+base+'/delete" data-plan-delete-form>'+header+hidden('plan_id','')+hidden('version','')+hidden('confirm','1')+
 '<p>Plan zniknie z listy i powiadomień. Rzeczywiste wydania pozostaną w magazynie i historii.</p>'+end('Potwierdź usunięcie')+
 '<textarea hidden data-plan-stocks>'+esc(JSON.stringify(stocks.map(s=>({id:s.id,yarn:s.yarn,lot:s.lot,owner:s.owner,supplier:s.supplier,size:s.size,location:s.location,qty:s.available_qty,kg:s.available_kg}))))+'</textarea><script defer src="/static/yarn-issue-plans.js"></script>';
}
module.exports={init,handle,count,render,list};
