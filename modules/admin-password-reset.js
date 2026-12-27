'use strict';
const crypto=require('node:crypto');
const Access=require('./access-policy');
const Accounts=require('./accounts');
const Mail=require('./reset-mail');
const V=require('../views');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const TTL=20*60*1000,WINDOW=15*60*1000;
function init(db){
 db.exec(`CREATE TABLE IF NOT EXISTS admin_reset_emails(user_id INTEGER PRIMARY KEY REFERENCES users(id),email TEXT NOT NULL UNIQUE);
 CREATE TABLE IF NOT EXISTS admin_reset_tokens(token_hash TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS admin_reset_attempts(key TEXT PRIMARY KEY,count INTEGER NOT NULL,until INTEGER NOT NULL);`);
}
function saveEmail(db,id,value){
 const address=Mail.email(value);
 if(!address)throw Object.assign(Error('Podaj poprawny adres e-mail administratora.'),{status:400});
 if(!db.prepare("SELECT 1 FROM users WHERE id=? AND role='admin' AND active=1").get(id))throw Object.assign(Error('Nie znaleziono aktywnego administratora.'),{status:400});
 if(db.prepare('SELECT 1 FROM admin_reset_emails WHERE lower(email)=lower(?) AND user_id<>?').get(address,id))throw Object.assign(Error('Ten adres jest już przypisany do innego administratora.'),{status:400});
 db.prepare('INSERT INTO admin_reset_emails(user_id,email) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET email=excluded.email').run(id,address);
 db.prepare('DELETE FROM admin_reset_tokens WHERE user_id=?').run(id);
}
function allowed(db,key,limit,time){
 const row=db.prepare('SELECT * FROM admin_reset_attempts WHERE key=?').get(key);
 if(!row||row.until<=time){db.prepare('INSERT OR REPLACE INTO admin_reset_attempts VALUES(?,1,?)').run(key,time+WINDOW);return true;}
 if(row.count>=limit)return false;
 db.prepare('UPDATE admin_reset_attempts SET count=count+1 WHERE key=?').run(key);return true;
}
function issue(db,login,ip,cfg,time=Date.now()){
 db.prepare('DELETE FROM admin_reset_tokens WHERE expires<=?').run(time);
 db.prepare('DELETE FROM admin_reset_attempts WHERE until<=?').run(time);
 const ipOk=allowed(db,'ip:'+hash(ip),8,time),userOk=allowed(db,'user:'+hash(login),3,time);
 if(!ipOk||!userOk||!cfg)return null;
 const user=db.prepare("SELECT u.id,e.email FROM users u JOIN admin_reset_emails e ON e.user_id=u.id WHERE u.login=? AND u.role='admin' AND u.active=1").get(login);
 if(!user)return null;
 const token=crypto.randomBytes(32).toString('base64url');
 db.prepare('INSERT INTO admin_reset_tokens VALUES(?,?,?)').run(hash(token),user.id,time+TTL);
 return {token,to:user.email,link:cfg.base+'/password-reset#'+token};
}
function confirm(db,token,password,repeat,time=Date.now()){
 if(!/^[A-Za-z0-9_-]{43}$/.test(String(token||''))||String(password||'').length<12||password.length>256||password!==repeat)
  throw Object.assign(Error('Podaj dwa jednakowe hasła o długości od 12 do 256 znaków i użyj ważnego linku.'),{status:400});
 const digest=hash(token);
 if(!db.prepare('SELECT 1 FROM admin_reset_tokens WHERE token_hash=? AND expires>?').get(digest,time))throw Object.assign(Error('Link jest nieważny lub wygasł. Poproś o nowy.'),{status:400});
 const passwordHash=Accounts.hash(password);
 db.exec('BEGIN IMMEDIATE');try{
  const user=db.prepare("SELECT u.id,u.login FROM admin_reset_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=? AND t.expires>? AND u.role='admin' AND u.active=1").get(digest,time);
  if(!user)throw Object.assign(Error('Link jest nieważny lub wygasł. Poproś o nowy.'),{status:400});
  db.prepare('UPDATE users SET password=? WHERE id=?').run(passwordHash,user.id);Access.revoke(db,user.id);
  db.prepare('DELETE FROM admin_reset_tokens WHERE user_id=?').run(user.id);
  db.prepare("DELETE FROM login_attempts WHERE substr(key,1,?)=?").run(user.login.length+1,user.login+'|');
  db.prepare('INSERT INTO audit(at,action,detail) VALUES(?,?,?)').run(new Date(time).toISOString(),'Zresetowano hasło administratora przez e-mail',JSON.stringify({id:user.id}));
  db.exec('COMMIT');return user.id;
 }catch(error){db.exec('ROLLBACK');throw error;}
}
async function handle(ctx){
 const {db,p,req,res,form,send,redirect}=ctx;
 if(p!=='/password-reset'&&p!=='/password-reset/confirm')return false;
 const cfg=Mail.config();
 if(p==='/password-reset'&&req.method==='GET'){
  const csrf=V.esc(req.session.csrf),body='<div class="login"><h1>Reset hasła administratora</h1>'+
   (cfg?'<form method="post" action="/password-reset"><input type="hidden" name="csrf" value="'+csrf+'"><label>Login administratora<input name="login" autocomplete="username" required maxlength="120"></label><button class="primary">Wyślij link</button></form>':'<p>Reset pocztą nie jest skonfigurowany. Skontaktuj się z administratorem serwera.</p>')+
   '<section data-reset-confirm hidden><form method="post" action="/password-reset/confirm"><input type="hidden" name="csrf" value="'+csrf+'"><input type="hidden" name="token"><label>Nowe hasło<input type="password" name="password" minlength="12" maxlength="256" autocomplete="new-password" required></label><label>Powtórz hasło<input type="password" name="repeat" minlength="12" maxlength="256" autocomplete="new-password" required></label><button class="primary">Ustaw hasło</button></form></section><p><a href="/login">Wróć do logowania</a></p><script defer src="/static/password-reset.js"></script></div>';
  const flashes=req.session.flashes||[];req.session.flashes=[];
  send(req,res,200,V.layout({title:'Reset hasła',csrf:req.session.csrf,flashes,body}),'text/html; charset=utf-8',{'Referrer-Policy':'no-referrer'});return true;
 }
 if(p==='/password-reset'&&req.method==='POST'){
  if(!cfg){redirect(req,res,'/password-reset');return true;}
  const started=Date.now(),login=String(form.login||'').trim().toLowerCase().slice(0,120),ip=String(req.socket.remoteAddress||'');
  const result=issue(db,login,ip,cfg);
  if(result)void Mail.sendReset(cfg,result.to,result.link).catch(()=>{db.prepare('DELETE FROM admin_reset_tokens WHERE token_hash=?').run(hash(result.token));console.error('Nie udało się wysłać wiadomości resetującej hasło. Sprawdź konfigurację SMTP.');});
  await new Promise(resolve=>setTimeout(resolve,Math.max(0,350+crypto.randomInt(100)-(Date.now()-started))));
  redirect(req,res,'/password-reset','Jeśli konto administratora ma skonfigurowany adres, otrzyma wiadomość z linkiem.');return true;
 }
 if(p==='/password-reset/confirm'&&req.method==='POST'){
  if(!allowed(db,'confirm-ip:'+hash(String(req.socket.remoteAddress||'')),20,Date.now()))throw Object.assign(Error('Za dużo prób. Spróbuj ponownie za 15 minut.'),{status:429});
  confirm(db,form.token,form.password,form.repeat);
  req.session={csrf:crypto.randomBytes(32).toString('base64url')};
  redirect(req,res,'/login','Hasło zostało zmienione. Zaloguj się ponownie.');return true;
 }
 return false;
}
module.exports={init,saveEmail,issue,confirm,handle};
