'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const Y=require('../modules/yarn-warehouse');
const O=require('../modules/yarn-order-support');
const S=require('../modules/yarn-settings');
test('stare wzorce stają się używanymi nazwami, nowe powstają ręcznie',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);
  const old=O.addYarn(db,'Stara nazwa'),other=O.addYarn(db,'Druga nazwa');
  O.linkYarn(db,'Nazwa z magazynu',old.id);
  db.prepare("DELETE FROM yw_meta WHERE key='yarn-curation-reset-v1'").run();
  O.init(db);
  assert.equal(O.yarnCatalog(db).length,0);
  assert.ok(S.sources(db).includes(old.label));
  assert.ok(S.sources(db).includes(other.label));
  assert.ok(S.sources(db).includes('Nazwa z magazynu'));
  assert.equal(db.prepare('SELECT count(*) n FROM yw_yarn_previous_links').get().n,1);
  const standard=O.addYarn(db,'Nowy wzorzec');
  O.linkMany(db,standard.id,[old.label,'Nazwa z magazynu']);
  O.init(db);
  assert.deepEqual(O.yarnCatalog(db).map(y=>y.id),[standard.id]);
  assert.equal(O.findYarn(db,old.label).id,standard.id);
  const html=S.render(db,'/magazyn-przedzy','x','yarns');
  assert.match(html,/data-choose-yarns/);
  assert.match(html,/id="yw-link-dialog"/);
 }finally{db.close();}
});
test('używane nazwy można przypisać do wzorca i ukryć bez zmiany stanów',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);
  const raw='stara nazwa przędzy',data=JSON.stringify({yarn:raw});
  db.prepare('INSERT INTO yw_stock(data,qty,kg) VALUES(?,2,200)').run(data);
  O.init(db);
  assert.equal(O.yarnCatalog(db).length,0);
  assert.ok(S.sources(db).includes(raw));
  const standard=O.addYarn(db,'PA 22f1');
  S.save(db,{action:'link',label:raw,yarn_id:standard.id});
  assert.equal(Y.stocks(db)[0].yarn,standard.label);
  S.save(db,{action:'hide-source',label:raw});
  assert.ok(!S.sources(db).includes(raw));
  assert.equal(JSON.parse(db.prepare('SELECT data FROM yw_stock').get().data).yarn,raw);
  S.save(db,{action:'restore-source',label:raw});
  assert.ok(S.sources(db).includes(raw));
  S.save(db,{action:'remove-standard',id:standard.id});
  O.init(db);
  assert.equal(O.yarnCatalog(db).length,0);
  assert.equal(db.prepare('SELECT count(*) n FROM yw_yarn_aliases').get().n,0);
 }finally{db.close();}
});
