'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const Quotes=require('../modules/sales-quotes');
const Clients=require('../modules/sales-clients');
const Storage=require('../modules/sales-quote-storage');

function context(db,p,method,form={}){
 return {db,p,form,req:{method,user:{id:1,name:'Test Admin',role:'admin'},session:{csrf:'x'}},res:{},
  url:new URL('http://localhost'+p),todayWarsaw:()=> '2026-12-23',getFlashes:()=>[],
  transaction(fn){db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}},
  send(req,res,status,body,type){Object.assign(res,{status,body,type});},redirect(req,res,location,message,category){Object.assign(res,{location,message,category});},
  fail(status,message){throw Object.assign(Error(message),{status});}};
}
test('klient jest dodawany wyłącznie jawnie, a oferta może pozostać tekstowa',()=>{
 const db=new DatabaseSync(':memory:'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'marand-clients-'));
 try{
  Quotes.init(db);require('../modules/accounts').init(db);db.prepare("INSERT INTO sales_quote_settings VALUES('pdf-folder',?)").run(dir);
  const q={company:'Firma próbna',date:'2026-12-23',rows:[{product:'A',price:'12'}]};
  const first=context(db,'/sales/quotes','POST',{payload:JSON.stringify(q)});Quotes.handle(first);
  assert.equal(first.res.category,undefined);assert.equal(db.prepare('SELECT count(*) n FROM sales_clients').get().n,0);
  assert.equal(db.prepare('SELECT client_id FROM sales_quotes').get().client_id,null);
  assert.ok(fs.existsSync(path.join(dir,'2026','Oferta-2026-1-FIRMA PRÓBNA.pdf')));
  const add=context(db,'/sales/quotes/clients','POST',{company:'Firma próbna',address:'Łódź',email:'a@example.com'});Quotes.handle(add);
  const client=JSON.parse(add.res.body);assert.equal(client.clientNumber,'K000001');
  const duplicate=context(db,'/sales/quotes/clients','POST',{company:'  FIRMA   próbna '});Quotes.handle(duplicate);assert.equal(duplicate.res.status,409);
  Quotes.handle(context(db,'/sales/quotes','POST',{payload:JSON.stringify({...q,clientId:client.id})}));
  assert.equal(db.prepare('SELECT client_id FROM sales_quotes WHERE sequence=2').get().client_id,client.id);
  Quotes.handle(context(db,'/sales/clients','POST',{id:client.id,company:'Nowa nazwa',email:'b@example.com'}));
  assert.equal(db.prepare('SELECT name FROM sales_clients').get().name,'Nowa nazwa');
  assert.equal(db.prepare('SELECT company FROM sales_quotes WHERE sequence=2').get().company,'Firma próbna');
  const list=context(db,'/sales/clients','GET');Quotes.handle(list);assert.match(list.res.body,/K000001/);
  const offers=context(db,'/sales/quotes','GET');Quotes.handle(offers);assert.match(offers.res.body,/data-quote-filter="month"/);
 }finally{db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test('migracja zachowuje starsze oferty bez automatycznego tworzenia klientów',()=>{
 const db=new DatabaseSync(':memory:');try{
  db.exec('CREATE TABLE sales_quotes(id INTEGER PRIMARY KEY,year INTEGER NOT NULL,sequence INTEGER NOT NULL,number TEXT NOT NULL UNIQUE,company TEXT NOT NULL,date TEXT NOT NULL,data TEXT NOT NULL,created_by INTEGER,updated_at TEXT NOT NULL, UNIQUE(year,sequence))');
  const data=JSON.stringify({company:'Stara firma',date:'2025-01-01',rows:[{product:'A'}]});
  db.prepare('INSERT INTO sales_quotes VALUES(1,2025,1,?,?,?,?,NULL,?)').run('1/STARA FIRMA/2025','Stara firma','2025-01-01',data,'2025-01-01');
  Quotes.init(db);Quotes.init(db);
  assert.equal(db.prepare('SELECT data FROM sales_quotes').get().data,data);
  assert.equal(db.prepare('SELECT client_id FROM sales_quotes').get().client_id,null);
  assert.equal(db.prepare('SELECT count(*) n FROM sales_clients').get().n,0);
 }finally{db.close();}
});

test('wybór klienta ma osobne okna, a usunięcie oferty archiwizuje PDF i zachowuje numer',()=>{
 const db=new DatabaseSync(':memory:'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'marand-delete-'));try{
  Quotes.init(db);require('../modules/accounts').init(db);
  db.prepare("INSERT INTO sales_quote_settings VALUES('pdf-folder',?)").run(dir);
  const q={company:'Test',date:'2026-12-23',rows:[{product:'A'}]};
  Quotes.handle(context(db,'/sales/quotes','POST',{payload:JSON.stringify(q)}));
  const list=context(db,'/sales/quotes','GET');Quotes.handle(list);
  assert.match(list.res.body,/Klient z katalogu/);assert.match(list.res.body,/Klient wpisany ręcznie/);
  assert.match(list.res.body,/Dodaj klienta/);assert.match(list.res.body,/Potwierdź usunięcie/);
  const original=path.join(dir,'2026','Oferta-2026-1-TEST.pdf');assert.ok(fs.existsSync(original));
  Quotes.handle(context(db,'/sales/quotes/delete','POST',{id:1}));
  assert.ok(db.prepare('SELECT deleted_at FROM sales_quotes WHERE id=1').get().deleted_at);
  assert.equal(fs.existsSync(original),false);assert.equal(fs.readdirSync(path.join(dir,'usunięte','2026')).length,1);
  assert.throws(()=>Quotes.handle(context(db,'/sales/quotes/pdf/1','GET')),/Nie znaleziono/);
  Quotes.handle(context(db,'/sales/quotes','POST',{payload:JSON.stringify(q)}));
  assert.equal(db.prepare('SELECT max(sequence) n FROM sales_quotes').get().n,2);
  db.prepare("UPDATE sales_quote_settings SET value=? WHERE key='pdf-folder'").run(path.join(dir,'missing'));
  const blocked=context(db,'/sales/quotes/delete','POST',{id:2});Quotes.handle(blocked);
  assert.equal(blocked.res.category,'warning');assert.equal(db.prepare('SELECT deleted_at FROM sales_quotes WHERE id=2').get().deleted_at,null);
 }finally{db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test('PDF zachowuje ścieżkę roku, bezpieczną nazwę i zgłasza brak dostępu',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'marand-pdf-'));try{
  const file=Storage.save('12/ŁÓDŹ: A/2026',Buffer.from('%PDF-test'),dir);
  assert.equal(path.basename(file),'Oferta-2026-12-ŁÓDŹ- A.pdf');
  Storage.save('12/ŁÓDŹ: A/2026',Buffer.from('%PDF-now'),dir);assert.equal(fs.readFileSync(file,'utf8'),'%PDF-now');
  assert.throws(()=>Storage.save('1/A/2026',Buffer.alloc(0),path.join(dir,'missing')),/Nie udało/);
  assert.equal(Storage.DEFAULT_FOLDER,'\\\\Marand-serwer\\wspólne\\oferty z marandtech');
  assert.equal(Clients.number(42),'K000042');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('folder ofert jest osobną kartą obok klientów, a edycja jest dla administratora',()=>{
 const db=new DatabaseSync(':memory:');try{
  Quotes.init(db);
  const nav=require('../modules/navigation').salesTabs('/sales/quotes/folder');
  assert.match(nav,/Klienci/);assert.match(nav,/selected[^>]*>Folder ofert PDF/);
  const admin=context(db,'/sales/quotes/folder','GET');Quotes.handle(admin);
  assert.match(admin.res.body,/Sprawdź i zapisz/);assert.match(admin.res.body,/Marand-serwer/);
  const reader=context(db,'/sales/quotes/folder','GET');reader.req.user.role='employee';Quotes.handle(reader);
  assert.doesNotMatch(reader.res.body,/Sprawdź i zapisz/);
  const post=context(db,'/sales/quotes/folder','POST',{folder:'C:\\test'});post.req.user.role='employee';
  assert.throws(()=>Quotes.handle(post),/tylko dla administratora/);
 }finally{db.close();}
});
test('nowa oferta pobiera autora i kontakt z konta, a edycja zachowuje autora',()=>{
 const db=new DatabaseSync(':memory:'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'marand-author-'));try{
  db.exec('CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT); INSERT INTO users VALUES(1,\'Test Admin\')');
  const Accounts=require('../modules/accounts');Accounts.init(db);Quotes.init(db);
  db.prepare('INSERT INTO user_contact_details VALUES(?,?,?)').run(1,'123','admin@example.com');
  db.prepare("INSERT INTO sales_quote_settings VALUES('pdf-folder',?)").run(dir);
  const q={company:'Test',date:'2026-12-23',author:'Obcy',authorPhone:'999',rows:[{product:'A'}]};
  Quotes.handle(context(db,'/sales/quotes','POST',{payload:JSON.stringify(q)}));
  const row=db.prepare('SELECT * FROM sales_quotes').get(),data=JSON.parse(row.data);
  assert.equal(data.author,'Test Admin');assert.equal(data.authorPhone,'123');assert.equal(data.authorEmail,'admin@example.com');
  const list=context(db,'/sales/quotes','GET');list.url.searchParams.set('edit',String(row.id));Quotes.handle(list);
  const version=list.res.body.match(/name="version" value="([a-f0-9]+)"/)[1];
  const edit=context(db,'/sales/quotes','POST',{id:row.id,version,payload:JSON.stringify({...q,author:'Inny'})});
  edit.req.user.name='Inny';Quotes.handle(edit);
  assert.equal(JSON.parse(db.prepare('SELECT data FROM sales_quotes').get().data).author,'Test Admin');
 }finally{db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
