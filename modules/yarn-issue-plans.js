'use strict';
const {randomUUID}=require('node:crypto');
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
}
function count(db,user){
 if(!db||!user)return 0;
 try{return Number(db.prepare('SELECT count(*) n FROM yw_issue_plans WHERE recipient=? AND completed_at IS NULL').get(user.id).n);}catch{return 0;}
}
function list(db){
 return db.prepare('SELECT p.*,u.name recipient_name,c.name author FROM yw_issue_plans p JOIN users u ON u.id=p.recipient JOIN users c ON c.id=p.created_by ORDER BY (p.completed_at IS NOT NULL),p.id DESC').all().map(p=>({
  ...p,lines:db.prepare('SELECT l.*,coalesce(sum(m.qty),0) issued_qty,coalesce(sum(m.kg),0) issued_kg FROM yw_issue_plan_lines l LEFT JOIN yw_issue_plan_moves pm ON pm.line_id=l.id LEFT JOIN yw_moves m ON m.id=pm.move_id AND m.cancelled=0 WHERE l.plan_id=? GROUP BY l.id ORDER BY l.id').all(p.id)
 }));
}
function amount(v,integer=false){
 if(v===null||v===undefined||String(v).trim()==='')return null;
 const n=Number(String(v).replace(',','.'));
 if(!Number.isFinite(n)||n<=0||integer&&!Number.isSafeInteger(n))fail('Podaj poprawną ilość lub masę.');
 return n;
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
    let rows;try{rows=JSON.parse(form.lines);}catch{fail('Uzupełnij pozycje planu.');}
    if(!Array.isArray(rows)||!rows.length||rows.length>50)fail('Dodaj od 1 do 50 pozycji.');
    const stocks=warehouse.stocks(db),planned=new Map();
    const lines=rows.map(r=>{
     const stock=stocks.find(s=>s.id===Number(r.stock_id)&&s.available_qty>0&&s.available_kg>0);
     if(!stock)fail('Wybierz dostępną partię przędzy ze stanu.');
     const machine=String(r.machine||'').trim();
     if(!machine||machine.length>100)fail('Podaj maszynę docelową.');
     const qty=amount(r.qty,true),kg=amount(r.kg),used=planned.get(stock.id)||{qty:0,kg:0};
     used.qty+=qty||0;used.kg+=kg||0;planned.set(stock.id,used);
     if(used.qty>stock.available_qty||used.kg>Math.round((stock.available_kg+Number.EPSILON)*10)/10+0.001)fail('Plan przekracza dostępny stan wybranej partii.');
     const source=[stock.owner,stock.lot?'LOT '+stock.lot:'Bez LOT',stock.size,stock.location].filter(Boolean).join(' · ');
     const note=String(r.note||'').trim();if(note.length>1000)fail('Dodatkowe informacje mogą mieć do 1000 znaków.');
     return [stock.yarn,machine,qty,kg,r.purpose==='Snucie'?'Snucie':'Osnowy',stock.id,source,note];
    });
    const id=Number(db.prepare('INSERT INTO yw_issue_plans(recipient,created_by,created_at) VALUES(?,?,?)').run(recipient,req.user.id,new Date().toISOString()).lastInsertRowid);
    const insert=db.prepare('INSERT INTO yw_issue_plan_lines(plan_id,yarn,machine,qty,kg,purpose,stock_id,source_label,note) VALUES(?,?,?,?,?,?,?,?,?)');
    for(const line of lines)insert.run(id,...line);
    db.prepare('INSERT INTO yw_issue_plan_requests VALUES(?,?,?)').run(token,id,req.user.id);
   }else{
    const id=Number(form.plan_id),plan=db.prepare('SELECT * FROM yw_issue_plans WHERE id=?').get(id);
    if(!plan||plan.completed_at)fail('Plan nie jest już aktywny.');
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
      const line=db.prepare('SELECT * FROM yw_issue_plan_lines WHERE id=? AND plan_id=?').get(Number(form.line_id),id);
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
 const stocks=warehouse.stocks(db).filter(s=>s.available_qty>0&&s.available_kg>0);
 const hidden=(name,value)=>'<input type="hidden" name="'+name+'" value="'+esc(value)+'">';
 const header=hidden('csrf',req.session.csrf);
 const recipient=users.find(u=>Orders.norm(u.name)===Orders.norm('Kamil Rodziewicz'));
 const base='/magazyn-przedzy/plans';
 const head=title=>'<div class="yw-dialog-head" data-dialog-drag-handle><div><span class="eyebrow">MAGAZYN PRZĘDZY</span><h2>'+title+'</h2></div><button type="button" data-plan-close aria-label="Zamknij">×</button></div>';
 const end=label=>'<div class="yw-dialog-actions"><button type="button" data-plan-close>Anuluj</button><button class="primary">'+label+'</button></div></form></dialog>';
 const active=plans.filter(p=>!p.completed_at).length;
 return '<details class="panel padded" id="zaplanowane-wydania" '+(open?'open':'')+'><summary>Zaplanowane wydania · '+active+' aktywnych</summary>'+
 (plans.length?'':'<p>Brak zaplanowanych wydań.</p>')+
 plans.map(p=>'<section class="yw-plan-card"><h3>Plan #'+p.id+' · '+(p.completed_at?'Wydany':'Do wydania')+'</h3><p>'+esc(p.author)+' → '+esc(p.recipient_name)+' · '+esc(p.created_at.slice(0,10))+'</p>'+
 p.lines.map(l=>'<div class="yw-plan-line"><strong>'+esc(l.yarn)+' → '+esc(l.machine)+'</strong><p>'+esc(l.source_label||'Partia nie została wskazana')+' · '+esc(l.purpose==='Osnowy'?'Na maszynę':l.purpose)+' · Plan: '+esc(l.qty??'—')+' szt. / '+esc(l.kg??'—')+' kg · Wydano: '+l.issued_qty+' szt. / '+Number(l.issued_kg).toLocaleString('pl-PL',{minimumFractionDigits:1,maximumFractionDigits:1})+' kg</p>'+(l.note?'<p>Dodatkowe informacje: '+esc(l.note)+'</p>':'')+
 (!p.completed_at&&(p.recipient===req.user.id||req.user.role==='admin')?'<button type="button" class="button" data-plan-open-issue data-plan-id="'+p.id+'" data-line-id="'+l.id+'" data-yarn="'+esc(l.yarn)+'" data-machine="'+esc(l.machine)+'" data-stock-id="'+esc(l.stock_id)+'" data-remaining="'+esc(l.qty===null?'':Math.max(0,l.qty-l.issued_qty))+'">Wydaj z planu</button>':'')+'</div>').join('')+
 (!p.completed_at&&(p.recipient===req.user.id||req.user.role==='admin')?'<form method="post" action="'+base+'/complete">'+header+hidden('plan_id',p.id)+'<button class="button">Oznacz jako wydane</button></form>':'')+'</section>').join('')+'</details>'+
 '<dialog class="form-dialog yw-order-dialog yw-receipt-dialog" data-draggable-dialog data-plan-create-dialog>'+head('Zaplanuj wydanie')+'<form method="post" action="'+base+'/create" data-plan-create>'+header+hidden('token',randomUUID())+
 '<table class="yw-receipt-compare"><thead><tr><th>Parametr</th><th>Dane planu</th></tr></thead><tbody>'+
 '<tr><th>Kierownik magazynu</th><td><select name="recipient" required><option value="">Wybierz osobę</option>'+users.map(u=>'<option value="'+u.id+'" '+(u.id===recipient?.id?'selected':'')+'>'+esc(u.name)+'</option>').join('')+'</select></td></tr>'+
 '<tr><th>Właściciel</th><td><select data-plan-owner aria-label="Właściciel"></select></td></tr>'+
 '<tr><th>Szukaj artykułu</th><td><input type="search" data-plan-search placeholder="Przędza, LOT lub miejsce" autocomplete="off"><small data-plan-count aria-live="polite"></small></td></tr>'+
 '<tr><th>Dostępne partie</th><td><div class="yw-issue-lots" data-plan-available></div></td></tr>'+
 '<tr><th>Wybrane do wydania</th><td><div data-plan-lines></div><p data-plan-error role="alert" hidden></p></td></tr></tbody></table>'+hidden('lines','')+end('Zapisz plan')+
 '<dialog class="form-dialog yw-order-dialog yw-receipt-dialog" data-draggable-dialog data-plan-issue-dialog>'+head('Wydanie z planu')+
 '<form method="post" action="'+base+'/issue" data-plan-issue>'+header+hidden('plan_id','')+hidden('line_id','')+hidden('token',randomUUID())+hidden('lots','')+
 '<p data-plan-description></p><div data-lot-lines></div><button type="button" class="button" data-add-lot>＋ LOT</button>'+end('Zapisz rzeczywiste wydanie')+
 '<textarea hidden data-plan-stocks>'+esc(JSON.stringify(stocks.map(s=>({id:s.id,yarn:s.yarn,lot:s.lot,owner:s.owner,supplier:s.supplier,size:s.size,location:s.location,qty:s.available_qty,kg:s.available_kg}))))+'</textarea><script defer src="/static/yarn-issue-plans.js"></script>';
}
module.exports={init,handle,count,render};
