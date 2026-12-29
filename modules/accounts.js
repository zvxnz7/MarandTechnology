'use strict';
const V=require('../views');
const P=require('./access-policy');
const crypto=require('node:crypto');
const e=V.esc;
function init(db){
  db.exec(`CREATE TABLE IF NOT EXISTS user_contact_details(user_id INTEGER PRIMARY KEY REFERENCES users(id),phone TEXT NOT NULL DEFAULT '',email TEXT NOT NULL DEFAULT '');`);
}
function contact(db,id){return db.prepare('SELECT phone,email FROM user_contact_details WHERE user_id=?').get(id)||{phone:'',email:''};}
function saveContact(db,id,form,fail){
  const phone=String(form.phone||'').trim(),email=String(form.email||'').trim();
  if(phone.length>60||email.length>250||(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))fail(400,'Podaj poprawny telefon i adres e-mail.');
  db.prepare('INSERT INTO user_contact_details(user_id,phone,email) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET phone=excluded.phone,email=excluded.email').run(id,phone,email);
}
const contactFields=c=>'<label>Telefon służbowy<input name="phone" maxlength="60" value="'+e(c.phone||'')+'"></label><label>E-mail służbowy<input type="email" name="email" maxlength="250" value="'+e(c.email||'')+'"></label>';
function hash(password){
  const salt=crypto.randomBytes(16).toString('hex');
  const value=crypto.scryptSync(password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024}).toString('hex');
  return 'scrypt:32768:8:1$'+salt+'$'+value;
}
function handle(ctx){
  const {p,req,res,db,form,fail,role,transaction,now,audit,send,redirect,getFlashes,verifyPassword}=ctx;
  if(p!=='/account'&&!/^\/admin\/users(?:\/\d+\/(access|reset|edit|yarn-nok))?$/.test(p))return false;
  const csrf='<input type="hidden" name="csrf" value="'+e(req.session.csrf)+'">';
  const page=(title,body)=>send(req,res,200,V.layout({title,user:req.user,csrf:req.session.csrf,flashes:getFlashes(req),body}));
  const minimum=role=>role==='admin'?12:8;
  const passwordFields=(min=8)=>'<label>Nowe hasło<input type="password" name="password" minlength="'+min+'" maxlength="256" autocomplete="new-password" required></label>'+
    '<label>Powtórz hasło<input type="password" name="repeat" minlength="'+min+'" maxlength="256" autocomplete="new-password" required></label>';
  const newPassword=(min=8)=>{
    const pass=String(form.password||'');
    if(pass.length<min||pass.length>256||pass!==form.repeat)fail(400,'Hasła muszą być jednakowe i mieć co najmniej '+min+' znaków.');
    return pass;
  };
  if(p==='/account'){
    if(req.method==='GET'){
      page('Moje konto','<h1>Moje konto</h1><section class="panel padded"><h2>Dane kontaktowe</h2><form method="post" action="/account">'+csrf+'<input type="hidden" name="action" value="contact">'+contactFields(contact(db,req.user.id))+'<button class="primary">Zapisz dane</button></form></section><section class="panel padded"><h2>Zmień hasło</h2><form method="post" action="/account">'+csrf+
        '<label>Obecne hasło<input type="password" name="current" autocomplete="current-password" required></label>'+passwordFields(minimum(req.user.role))+'<button class="primary">Zmień hasło</button></form></section>');
      return true;
    }
    if(req.method==='POST'){
      if(form.action==='contact'){
        transaction(()=>{saveContact(db,req.user.id,form,fail);audit(req.user,'Zmieniono dane kontaktowe',null,'');});
        redirect(req,res,'/account','Zapisano dane kontaktowe.');return true;
      }
      const current=db.prepare('SELECT password FROM users WHERE id=?').get(req.user.id);
      if(!verifyPassword(form.current||'',current.password))fail(400,'Nieprawidłowe obecne hasło.');
      const password=hash(newPassword(minimum(req.user.role)));
      transaction(()=>{db.prepare('UPDATE users SET password=? WHERE id=?').run(password,req.user.id);P.revoke(db,req.user.id);audit(req.user,'Zmieniono hasło',null,'');});
      req.session.authVersion=P.state(db,req.user.id).version;
      redirect(req,res,'/account','Hasło zostało zmienione.');return true;
    }
    return false;
  }
  role(req.user,'admin');
  const match=p.match(/^\/admin\/users\/(\d+)\/(access|reset|edit|yarn-nok)$/);
  if(p==='/admin/users'&&req.method==='GET'){
    const users=db.prepare('SELECT u.id,u.name,u.login,u.role,u.active,coalesce(c.phone,\'\') phone,coalesce(c.email,\'\') email FROM users u LEFT JOIN user_contact_details c ON c.user_id=u.id ORDER BY u.name,u.id').all();
    const entries=users.map(u=>{
      const access=P.state(db,u.id).denied;
      const checks=P.MODULES.map(([key,label])=>'<label class="account-check"><input type="checkbox" name="allow_'+key+'" value="1"'+(access.includes(key)&&u.role!=='admin'?'':' checked')+(u.role==='admin'?' disabled':'')+'> '+e(label)+'</label>').join('');
      const testPlanAccess='<label class="account-check"><input type="checkbox" name="allow_plan_production_test" value="1"'+(P.canUseTestProductionPlan(db,u.id)?' checked':'')+'> Plan produkcji - beta</label>';
      return '<details class="panel padded account-entry"><summary><strong>'+e(u.name)+'</strong> · '+e(u.login)+(u.role==='admin'?' · Administrator':'')+'</summary>'+
        (u.role==='admin'?'<p>Administrator ma pełny dostęp.</p>':'<form method="post" action="/admin/users/'+u.id+'/access">'+csrf+'<h3>Dostęp do modułów</h3><div class="account-checks">'+checks+testPlanAccess+'</div><button class="primary">Zapisz dostęp</button></form>')+
        '<form method="post" action="/admin/users/'+u.id+'/yarn-nok">'+csrf+'<label class="account-check"><input type="checkbox" name="approve_yarn_nok" value="1"'+(P.canApproveYarnNok(db,u.id)?' checked':'')+'> Zatwierdzanie NOK przędzy</label><button class="primary">Zapisz uprawnienie NOK</button></form>'+
        '<details><summary>Edytuj pracownika</summary><form method="post" action="/admin/users/'+u.id+'/edit">'+csrf+'<label>Imię i nazwisko<input name="name" maxlength="120" required value="'+e(u.name)+'"></label><label>Login<input name="login" maxlength="120" required value="'+e(u.login)+'"></label>'+contactFields(u)+'<button class="primary">Zapisz dane</button></form></details>'+
        '<details><summary>Resetuj hasło</summary><form method="post" action="/admin/users/'+u.id+'/reset">'+csrf+passwordFields(minimum(u.role))+'<button class="primary">Ustaw nowe hasło</button></form></details></details>';
    }).join('');
    page('Użytkownicy','<h1>Użytkownicy</h1>'+entries+'<section class="panel padded"><h2>Dodaj pracownika</h2><form method="post" action="/admin/users">'+csrf+
      '<label>Imię i nazwisko<input name="name" maxlength="120" required></label>'+contactFields({})+passwordFields()+'<button class="primary">Dodaj użytkownika</button></form></section>');
    return true;
  }
  if(p==='/admin/users'&&req.method==='POST'){
    const name=String(form.name||'').trim();
    if(name.length<3||name.length>120)fail(400,'Podaj imię i nazwisko.');
    const password=hash(newPassword());
    const stem=name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/gi,'l').toLowerCase().replace(/[^a-z0-9]+/g,'.').replace(/^\.|\.$/g,'')||'pracownik';
    transaction(()=>{
      let login=stem,i=1;
      while(db.prepare('SELECT 1 FROM users WHERE login=?').get(login))login=stem+'.'+(++i);
      const id=Number(db.prepare("INSERT INTO users(login,name,password,role) VALUES(?,?,?,'approver')").run(login,name,password).lastInsertRowid);
      saveContact(db,id,form,fail);
      audit(req.user,'Dodano użytkownika',null,JSON.stringify({id,name,login}));
    });
    redirect(req,res,'/admin/users','Dodano pracownika z pełnym dostępem.');return true;
  }
  if(match&&req.method==='POST'){
    const id=Number(match[1]),user=db.prepare('SELECT id,role FROM users WHERE id=?').get(id);
    if(!user)fail(404,'Nie znaleziono użytkownika.');
    if(match[2]==='edit'){
      const name=String(form.name||'').trim(),login=String(form.login||'').trim().toLowerCase();
      if(name.length<3||name.length>120||! /^[a-z0-9._-]{1,120}$/.test(login))fail(400,'Podaj imię i nazwisko oraz poprawny login.');
      if(db.prepare('SELECT 1 FROM users WHERE lower(login)=? AND id<>?').get(login,id))fail(409,'Ten login jest już zajęty.');
      transaction(()=>{db.prepare('UPDATE users SET name=?,login=? WHERE id=?').run(name,login,id);if(form.phone!==undefined||form.email!==undefined)saveContact(db,id,form,fail);P.revoke(db,id);audit(req.user,'Edytowano użytkownika',null,JSON.stringify({id,name,login}));});
      if(id===req.user.id)req.session.authVersion=P.state(db,id).version;
    }else if(match[2]==='yarn-nok'){
      const allowed=form.approve_yarn_nok==='1';
      transaction(()=>{P.setNokApprover(db,id,allowed);audit(req.user,'Zmieniono uprawnienie NOK przędzy',null,JSON.stringify({id,allowed}));});
    }else if(match[2]==='access'){
      if(user.role==='admin')fail(400,'Administrator ma pełny dostęp.');
      const denied=P.MODULES.filter(([key])=>form['allow_'+key]!=='1').map(([key])=>key);
      const planProductionTest=form.allow_plan_production_test==='1';
      transaction(()=>{P.save(db,id,denied);P.setTestProductionPlanAccess(db,id,planProductionTest);audit(req.user,'Zmieniono dostęp użytkownika',null,JSON.stringify({id,denied,planProductionTest}));});
    }else{
      const password=hash(newPassword(minimum(user.role)));
      transaction(()=>{db.prepare('UPDATE users SET password=? WHERE id=?').run(password,id);P.revoke(db,id);audit(req.user,'Zresetowano hasło użytkownika',null,JSON.stringify({id}));});
    }
    redirect(req,res,'/admin/users','Zapisano ustawienia użytkownika.');return true;
  }
  return false;
}
module.exports={init,contact,handle,hash};
