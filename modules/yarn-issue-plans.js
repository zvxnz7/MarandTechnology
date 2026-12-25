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
 if(!p.startsWith(base))return false;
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
     db.exec('COMMIT');redirect(req,res,base,'Plan został już zapisany.');return true;
    }
    const recipient=Number(form.recipient);
    if(!db.prepare('SELECT id FROM users WHERE id=? AND active=1').get(recipient))fail('Wybierz aktywnego kierownika magazynu.');
    let rows;try{rows=JSON.parse(form.lines);}catch{fail('Uzupełnij pozycje planu.');}
    if(!Array.isArray(rows)||!rows.length||rows.length>50)fail('Dodaj od 1 do 50 pozycji.');
    const lines=rows.map(r=>{
     const yarn=Orders.findYarn(db,String(r.yarn||''));
     if(!yarn)fail('Wybierz przędzę z kartoteki.');
     const machine=String(r.machine||'').trim();
     if(!machine||machine.length>100)fail('Podaj maszynę docelową.');
     return [yarn.label,machine,amount(r.qty,true),amount(r.kg)];
    });
    const id=Number(db.prepare('INSERT INTO yw_issue_plans(recipient,created_by,created_at) VALUES(?,?,?)').run(recipient,req.user.id,new Date().toISOString()).lastInsertRowid);
    const insert=db.prepare('INSERT INTO yw_issue_plan_lines(plan_id,yarn,machine,qty,kg) VALUES(?,?,?,?,?)');
    for(const line of lines)insert.run(id,...line);
    db.prepare('INSERT INTO yw_issue_plan_requests VALUES(?,?,?)').run(token,id,req.user.id);
   }else{
    const id=Number(form.plan_id),plan=db.prepare('SELECT * FROM yw_issue_plans WHERE id=?').get(id);
    if(!plan||plan.completed_at)fail('Plan nie jest już aktywny.');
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
       const moveId=warehouse.move(db,{stock_id:stock.id,type:'wydanie',qty:lot.qty,kg:lot.kg,destination:line.machine,note:'Plan wydania #'+id,purpose:'Osnowy'},req.user.id,true);
       db.prepare('INSERT INTO yw_issue_plan_moves VALUES(?,?,?)').run(id,line.id,moveId);
      }
      db.prepare('INSERT INTO yw_issue_plan_requests VALUES(?,?,?)').run(token,id,req.user.id);
     }
    }else fail('Nieznana operacja.');
   }
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
  redirect(req,res,base,'Zapisano plan wydania.');return true;
 }
 if(req.method!=='GET'||p!==base)return false;
 const V=require('../views'),csrf=esc(req.session.csrf),plans=list(db);
 const users=db.prepare('SELECT id,name FROM users WHERE active=1 ORDER BY name').all();
 const yarns=Orders.yarnCatalog(db).map(y=>y.label);
 const stocks=warehouse.stocks(db).filter(s=>s.available_qty>0&&s.available_kg>0);
 const hidden=(name,value)=>'<input type="hidden" name="'+name+'" value="'+esc(value)+'">';
 const header=hidden('csrf',req.session.csrf);
 const recipient=users.find(u=>Orders.norm(u.name)===Orders.norm('Kamil Rodziewicz'));
 const body='<div class="pagehead"><h1>Plany wydań przędzy</h1></div><p><a class="button" href="/magazyn-przedzy?tab=stock">← Magazyn przędzy</a></p>'+
 '<section class="panel padded"><details><summary>＋ Zaplanuj wydanie</summary><form method="post" action="'+base+'/create" data-plan-create>'+header+hidden('token',randomUUID())+
 '<label>Kierownik magazynu<select name="recipient" required><option value="">Wybierz osobę</option>'+users.map(u=>'<option value="'+u.id+'" '+(u.id===recipient?.id?'selected':'')+'>'+esc(u.name)+'</option>').join('')+'</select></label>'+
 '<datalist id="plan-yarns">'+yarns.map(y=>'<option value="'+esc(y)+'"></option>').join('')+'</datalist><div data-plan-lines></div>'+hidden('lines','')+
 '<button type="button" data-add-plan-line>＋ Przędza i maszyna</button> <button class="primary">Zapisz plan</button></form></details></section>'+
 plans.map(p=>'<section class="panel padded"><h2>Plan #'+p.id+' · '+(p.completed_at?'Wydany':'Do wydania')+'</h2><p>'+esc(p.author)+' → '+esc(p.recipient_name)+' · '+esc(p.created_at.slice(0,10))+'</p>'+
 p.lines.map(l=>'<div class="panel padded"><strong>'+esc(l.yarn)+' → '+esc(l.machine)+'</strong><p>Plan: '+esc(l.qty??'—')+' szt. / '+esc(l.kg??'—')+' kg · Wydano: '+l.issued_qty+' szt. / '+l.issued_kg+' kg</p>'+
 (p.completed_at?'':'<form method="post" action="'+base+'/issue" data-plan-issue data-yarn="'+esc(l.yarn)+'">'+header+hidden('plan_id',p.id)+hidden('line_id',l.id)+hidden('token',randomUUID())+hidden('lots','')+
 '<div data-lot-lines></div><button type="button" data-add-lot>＋ LOT</button> <button class="primary">Zapisz rzeczywiste wydanie</button></form>')+'</div>').join('')+
 (p.completed_at?'':'<form method="post" action="'+base+'/complete">'+header+hidden('plan_id',p.id)+'<button class="button">Oznacz plan jako wydany</button></form>')+'</section>').join('')+
 '<textarea hidden data-plan-stocks>'+esc(JSON.stringify(stocks.map(s=>({id:s.id,yarn:s.yarn,lot:s.lot,owner:s.owner,qty:s.available_qty,kg:s.available_kg}))))+'</textarea><script defer src="/static/yarn-issue-plans.js"></script>';
 send(req,res,200,V.layout({title:'Plany wydań',user:req.user,csrf:req.session.csrf,flashes:ctx.getFlashes(req),body}));return true;
}
module.exports={init,handle,count};
