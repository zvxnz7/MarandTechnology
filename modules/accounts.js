'use strict';
const V=require('../views');
const P=require('./access-policy');
const crypto=require('node:crypto');
const e=V.esc;
function hash(password){
  const salt=crypto.randomBytes(16).toString('hex');
  const value=crypto.scryptSync(password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024}).toString('hex');
  return 'scrypt:32768:8:1$'+salt+'$'+value;
}
function handle(ctx){
  const {p,req,res,db,form,fail,role,transaction,now,audit,send,redirect,getFlashes,verifyPassword}=ctx;
  if(p!=='/account'&&!/^\/admin\/users(?:\/\d+\/(access|reset))?$/.test(p))return false;
  const csrf='<input type="hidden" name="csrf" value="'+e(req.session.csrf)+'">';
  const page=(title,body)=>send(req,res,200,V.layout({title,user:req.user,csrf:req.session.csrf,flashes:getFlashes(req),body}));
  const passwordFields='<label>Nowe hasło<input type="password" name="password" minlength="12" maxlength="256" autocomplete="new-password" required></label>'+
    '<label>Powtórz hasło<input type="password" name="repeat" minlength="12" maxlength="256" autocomplete="new-password" required></label>';
  const newPassword=()=>{
    const pass=String(form.password||'');
    if(pass.length<12||pass.length>256||pass!==form.repeat)fail(400,'Hasła muszą być jednakowe i mieć co najmniej 12 znaków.');
    return pass;
  };
  if(p==='/account'){
    if(req.method==='GET'){
      page('Moje konto','<h1>Moje konto</h1><section class="panel padded"><h2>Zmień hasło</h2><form method="post" action="/account">'+csrf+
        '<label>Obecne hasło<input type="password" name="current" autocomplete="current-password" required></label>'+passwordFields+'<button class="primary">Zmień hasło</button></form></section>');
      return true;
    }
    if(req.method==='POST'){
      const current=db.prepare('SELECT password FROM users WHERE id=?').get(req.user.id);
      if(!verifyPassword(form.current||'',current.password))fail(400,'Nieprawidłowe obecne hasło.');
      const password=hash(newPassword());
      transaction(()=>{db.prepare('UPDATE users SET password=? WHERE id=?').run(password,req.user.id);P.revoke(db,req.user.id);audit(req.user,'Zmieniono hasło',null,'');});
      req.session.authVersion=P.state(db,req.user.id).version;
      redirect(req,res,'/account','Hasło zostało zmienione.');return true;
    }
    return false;
  }
  role(req.user,'admin');
  const match=p.match(/^\/admin\/users\/(\d+)\/(access|reset)$/);
  if(p==='/admin/users'&&req.method==='GET'){
    const users=db.prepare('SELECT id,name,login,role,active FROM users ORDER BY name,id').all();
    const entries=users.map(u=>{
      const access=P.state(db,u.id).denied;
      const checks=P.MODULES.map(([key,label])=>'<label class="account-check"><input type="checkbox" name="allow_'+key+'" value="1"'+(access.includes(key)&&u.role!=='admin'?'':' checked')+(u.role==='admin'?' disabled':'')+'> '+e(label)+'</label>').join('');
      return '<details class="panel padded account-entry"><summary><strong>'+e(u.name)+'</strong> · '+e(u.login)+(u.role==='admin'?' · Administrator':'')+'</summary>'+
        (u.role==='admin'?'<p>Administrator ma pełny dostęp.</p>':'<form method="post" action="/admin/users/'+u.id+'/access">'+csrf+'<h3>Dostęp do modułów</h3><div class="account-checks">'+checks+'</div><button class="primary">Zapisz dostęp</button></form>')+
        '<details><summary>Resetuj hasło</summary><form method="post" action="/admin/users/'+u.id+'/reset">'+csrf+passwordFields+'<button class="primary">Ustaw nowe hasło</button></form></details></details>';
    }).join('');
    page('Użytkownicy','<h1>Użytkownicy</h1>'+entries+'<section class="panel padded"><h2>Dodaj pracownika</h2><form method="post" action="/admin/users">'+csrf+
      '<label>Imię i nazwisko<input name="name" maxlength="120" required></label>'+passwordFields+'<button class="primary">Dodaj użytkownika</button></form></section>');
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
      audit(req.user,'Dodano użytkownika',null,JSON.stringify({id,name,login}));
    });
    redirect(req,res,'/admin/users','Dodano pracownika z pełnym dostępem.');return true;
  }
  if(match&&req.method==='POST'){
    const id=Number(match[1]),user=db.prepare('SELECT id,role FROM users WHERE id=?').get(id);
    if(!user)fail(404,'Nie znaleziono użytkownika.');
    if(match[2]==='access'){
      if(user.role==='admin')fail(400,'Administrator ma pełny dostęp.');
      const denied=P.MODULES.filter(([key])=>form['allow_'+key]!=='1').map(([key])=>key);
      transaction(()=>{P.save(db,id,denied);audit(req.user,'Zmieniono dostęp użytkownika',null,JSON.stringify({id,denied}));});
    }else{
      const password=hash(newPassword());
      transaction(()=>{db.prepare('UPDATE users SET password=? WHERE id=?').run(password,id);P.revoke(db,id);audit(req.user,'Zresetowano hasło użytkownika',null,JSON.stringify({id}));});
    }
    redirect(req,res,'/admin/users','Zapisano ustawienia użytkownika.');return true;
  }
  return false;
}
module.exports={handle,hash};
