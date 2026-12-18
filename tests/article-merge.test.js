'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs');
const path=require('node:path');
const M=require('../modules/article-merge');
const DB=require('../modules/database');
const P=require('../modules/production');
const W=require('../modules/warehouse');
const Studies=require('../modules/article-studies');

test('a merged target can take its source symbol while preserving the previous alias',()=>{
  const db=new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');DB.migrate(db);P.initialize(db);W.initialize(db);Studies.init(db);
  const add=db.prepare('INSERT INTO articles(symbol,symbol_key,created_at,updated_at) VALUES(?,?,?,?)');
  const a=Number(add.run('BT 56-8','BT56-8','2026','2026').lastInsertRowid);
  const b=Number(add.run('BT 56-8 PGT','BT56-8PGT','2026','2026').lastInsertRowid);
  db.exec('BEGIN');M.merge(db,a,b,null,'2026-12-18');
  M.renameWithAlias(db,db.prepare('SELECT * FROM articles WHERE id=?').get(b),'BT 56-8','2026-12-19',null,(_s,m)=>{throw Error(m);});
  db.exec('COMMIT');
  assert.equal(M.bySymbol(db,'BT 56-8').id,b);
  assert.equal(M.bySymbol(db,'BT 56-8 PGT').id,b);
  const c=Number(add.run('OTHER','OTHER','2026','2026').lastInsertRowid);
  assert.throws(()=>M.renameWithAlias(db,db.prepare('SELECT * FROM articles WHERE id=?').get(b),'OTHER','2026-12-20',null,(_s,m)=>{throw Error(m);}),/już istnieje/);
  assert.notEqual(c,b);db.close();
});

test('manual preview retains both choices on validation and accepts distinct IDs',async()=>{
  const db=new DatabaseSync(':memory:');
  DB.migrate(db);P.initialize(db);W.initialize(db);Studies.init(db);
  const add=db.prepare('INSERT INTO articles(symbol,symbol_key,created_at,updated_at) VALUES(?,?,?,?)');
  const a=Number(add.run('A','A','2026','2026').lastInsertRowid);
  const b=Number(add.run('B','B','2026','2026').lastInsertRowid);
  let html='';
  const ctx={p:'/admin/article-merge/preview',req:{method:'POST',user:{},session:{csrf:'test'}},res:{},db,
    role:()=>{},send:(_req,_res,_status,body)=>{html=body;},getFlashes:()=>[],fail:(_status,msg)=>{throw Error(msg);}};
  await M.handle({...ctx,form:{source_id:String(a),target_id:String(a)}});
  assert.match(html,/Wybierz dwa różne artykuły/);
  assert.equal((html.match(new RegExp('value="'+a+'" selected','g'))||[]).length,2);
  await M.handle({...ctx,form:{source_id:String(a),target_id:String(b)}});
  assert.match(html,/Podgląd scalenia/);
  db.close();
});
test('merge moves stock and keeps an alias without changing bale identity',()=>{
  const db=new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  DB.migrate(db);P.initialize(db);W.initialize(db);Studies.init(db);
  const add=db.prepare('INSERT INTO articles(symbol,symbol_key,created_at,updated_at) VALUES(?,?,?,?)');
  const a=Number(add.run('AA 101/108-5','AA101/108-5','2026','2026').lastInsertRowid);
  const b=Number(add.run("AA 101'108-5","AA101'108-5",'2026','2026').lastInsertRowid);
  db.prepare('INSERT INTO production_bales(local_id,article_id,article_symbol,bale_number,production_date,weight_kg,local_created_at,uploaded_at) VALUES(?,?,?,?,?,?,?,?)').run('bale',a,'AA 101/108-5','M1/1','2026-12-10',20,'2026','2026');
  db.exec('BEGIN');M.merge(db,a,b,null,'2026-12-18');db.exec('COMMIT');
  assert.equal(M.resolve(db,a),b);
  assert.equal(M.bySymbol(db,'AA 101/108-5').id,b);
  assert.equal(db.prepare('SELECT article_id FROM production_bales WHERE local_id=?').get('bale').article_id,b);
  assert.equal(db.prepare('SELECT weight_kg FROM production_stock_snapshots WHERE article_id=?').get(b).weight_kg,20);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
  db.close();
});
