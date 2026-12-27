'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const Access=require('../modules/access-policy');
const Reset=require('../modules/admin-password-reset');
const Mail=require('../modules/reset-mail');
function fixture(){
 const db=new DatabaseSync(':memory:');
 db.exec("CREATE TABLE users(id INTEGER PRIMARY KEY,login TEXT,name TEXT,role TEXT,active INTEGER,password TEXT);"+
  "INSERT INTO users VALUES(1,'admin','Administrator','admin',1,'old'),(2,'worker','Pracownik','approver',1,'old');"+
  'CREATE TABLE login_attempts(key TEXT PRIMARY KEY,count INTEGER,until REAL);'+
  'CREATE TABLE audit(id INTEGER PRIMARY KEY,at TEXT,user_id INTEGER,action TEXT,record_id INTEGER,detail TEXT);');
 Access.init(db);Reset.init(db);return db;
}
test('reset działa tylko dla administratora z zapisanym adresem i jednorazowego linku',()=>{
 const db=fixture();try{
  assert.throws(()=>Reset.saveEmail(db,2,'worker@example.com'));
  assert.throws(()=>Reset.saveEmail(db,1,'bad\r\nBcc: other@example.com'));
  Reset.saveEmail(db,1,'admin@example.com');
  const cfg={base:'https://marand.example.com'},t=Date.now();
  assert.equal(Reset.issue(db,'worker','ip1',cfg,t),null);
  assert.equal(Reset.issue(db,'missing','ip2',cfg,t),null);
  const first=Reset.issue(db,'admin','ip3',cfg,t),second=Reset.issue(db,'admin','ip4',cfg,t);
  assert.equal(first.to,'admin@example.com');assert.match(first.link,/^https:\/\/marand\.example\.com\/password-reset#[\w-]{43}$/);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM admin_reset_tokens').all()).includes(first.token));
  assert.throws(()=>Reset.confirm(db,first.token,'long-password-123','different',t));
  assert.equal(Reset.confirm(db,first.token,'long-password-123','long-password-123',t),1);
  assert.match(db.prepare('SELECT password FROM users WHERE id=1').get().password,/^scrypt:/);
  assert.equal(Access.state(db,1).version,1);
  assert.throws(()=>Reset.confirm(db,first.token,'long-password-123','long-password-123',t),/nieważny/);
  assert.throws(()=>Reset.confirm(db,second.token,'long-password-123','long-password-123',t),/nieważny/);
 }finally{db.close();}
});
test('link wygasa, zmiana adresu unieważnia linki, a żądania są ograniczane',()=>{
 const db=fixture();try{
  Reset.saveEmail(db,1,'admin@example.com');const cfg={base:'https://marand.example.com'},t=Date.now();
  const a=Reset.issue(db,'admin','ip',cfg,t);
  assert.throws(()=>Reset.confirm(db,a.token,'long-password-123','long-password-123',t+21*60*1000),/nieważny/);
  Reset.saveEmail(db,1,'new@example.com');
  assert.throws(()=>Reset.confirm(db,a.token,'long-password-123','long-password-123',t),/nieważny/);
  Reset.issue(db,'admin','ip',cfg,t);Reset.issue(db,'admin','ip',cfg,t);
  assert.equal(Reset.issue(db,'admin','ip',cfg,t),null);
 }finally{db.close();}
});
test('konfiguracja SMTP wymaga HTTPS i poprawnego nadawcy',()=>{
 const env={MARAND_SMTP_HOST:'smtp.example.com',MARAND_SMTP_FROM:'app@example.com',MARAND_RESET_BASE_URL:'https://marand.example.com'};
 assert.equal(Mail.config(env).port,587);
 assert.equal(Mail.config({...env,MARAND_RESET_BASE_URL:'http://marand.example.com'}),null);
 assert.equal(Mail.config({...env,MARAND_SMTP_PASSWORD:'secret'}),null);
 assert.equal(Mail.config({...env,MARAND_SMTP_FROM:'bad\r\nBcc: x@example.com'}),null);
});
