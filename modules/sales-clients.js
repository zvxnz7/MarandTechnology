'use strict';

const fields=['contact','address','phone','email'];
const key=name=>String(name||'').normalize('NFC').trim().replace(/\s+/g,' ').toLocaleLowerCase('pl');
const number=id=>'K'+String(id).padStart(6,'0');

function register(db,quote){
 const name=String(quote.company||'').trim();
 if(!name)return null;
 const nameKey=key(name);
 let client=db.prepare('SELECT * FROM sales_clients WHERE name_key=?').get(nameKey);
 if(!client){
  db.prepare('INSERT INTO sales_clients(name,name_key,contact,address,phone,email) VALUES(?,?,?,?,?,?)')
   .run(name,nameKey,...fields.map(f=>String(quote[f]||'').trim()));
  return db.prepare('SELECT * FROM sales_clients WHERE name_key=?').get(nameKey);
 }
 throw Object.assign(Error('Klient o tej nazwie jest już na liście. Wybierz go z listy klientów.'),{status:409});
}

function update(db,id,quote){
 const name=String(quote.company||'').trim();
 if(!name)throw Object.assign(Error('Podaj nazwę klienta.'),{status:400});
 if(!db.prepare('SELECT 1 FROM sales_clients WHERE id=?').get(id))throw Object.assign(Error('Nie znaleziono klienta.'),{status:404});
 if(db.prepare('SELECT 1 FROM sales_clients WHERE name_key=? AND id<>?').get(key(name),id))throw Object.assign(Error('Klient o tej nazwie jest już na liście.'),{status:409});
 db.prepare('UPDATE sales_clients SET name=?,name_key=?,contact=?,address=?,phone=?,email=? WHERE id=?')
  .run(name,key(name),...fields.map(f=>String(quote[f]||'').trim()),id);
}

function init(db){
 db.exec(`CREATE TABLE IF NOT EXISTS sales_clients(
  id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,name_key TEXT NOT NULL UNIQUE,
  contact TEXT NOT NULL DEFAULT '',address TEXT NOT NULL DEFAULT '',phone TEXT NOT NULL DEFAULT '',email TEXT NOT NULL DEFAULT '');`);
 if(!db.prepare('PRAGMA table_info(sales_quotes)').all().some(c=>c.name==='client_id'))
  db.exec('ALTER TABLE sales_quotes ADD COLUMN client_id INTEGER REFERENCES sales_clients(id)');
 db.exec('CREATE INDEX IF NOT EXISTS sales_quotes_client ON sales_quotes(client_id)');
}

module.exports={init,register,update,number,key};
