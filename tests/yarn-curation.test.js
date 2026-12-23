'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const Y=require('../modules/yarn-warehouse');
const O=require('../modules/yarn-order-support');
const S=require('../modules/yarn-settings');
test('sekcje wzorców przędz są domyślnie zwinięte',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);const html=S.render(db,'/magazyn-przedzy','x','yarns');
  for(const title of ['Powiązane nazwy','Nowa przędza wzorcowa','Przędze wzorcowe','Używane nazwy bez przypisania'])
   assert.ok(html.includes(`<details class="panel padded yw-settings-section"><summary><h2>${title}</h2></summary>`));
  assert.match(html,/<details class="panel padded"><summary>Ukryte nazwy<\/summary>/);
 }finally{db.close();}
});
test('cofnięcie przywraca poprzedni wzorzec lub odłącza starsze powiązanie',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);const a=O.addYarn(db,'Wzorzec A'),b=O.addYarn(db,'Wzorzec B');
  O.linkMany(db,a.id,['Nazwa źródłowa']);O.linkMany(db,b.id,['Nazwa źródłowa']);
  O.undoLink(db,'Nazwa źródłowa',b.id);assert.equal(O.findYarn(db,'Nazwa źródłowa').id,a.id);
  assert.throws(()=>O.undoLink(db,'Nazwa źródłowa',b.id),/już się zmieniło/);
  O.undoLink(db,'Nazwa źródłowa',a.id);assert.equal(O.findYarn(db,'Nazwa źródłowa'),undefined);
  db.prepare('INSERT INTO yw_yarn_aliases VALUES(?,?,?)').run(O.norm('Stare powiązanie'),'Stare powiązanie',b.id);
  O.undoLink(db,'Stare powiązanie',b.id);assert.equal(O.findYarn(db,'Stare powiązanie'),undefined);
  assert.match(S.render(db,'/magazyn-przedzy','x','yarns'),/Powiązane nazwy/);
 }finally{db.close();}
});
test('edycja wzorca zachowuje powiązania, a przypisana nazwa znika z listy',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);
  const standard=O.addYarn(db,'PA 22f1');
  O.addYarn(db,'PA22f1',false);
  O.linkMany(db,standard.id,['PA22f1']);
  let html=S.render(db,'/magazyn-przedzy','x','yarns');
  assert.doesNotMatch(html.split('Używane nazwy bez przypisania')[1].split('</section>')[0],/PA22f1/);
  O.renameStandard(db,standard.id,'PES 33f2');
  assert.equal(O.findYarn(db,'PA22f1').id,standard.id);
  assert.equal(O.findYarn(db,standard.label).label,'PES 33f2 dtex');
  O.linkYarn(db,'PA22f1','');
  html=S.render(db,'/magazyn-przedzy','x','yarns');
  assert.match(html.split('Używane nazwy bez przypisania')[1].split('</section>')[0],/PA22f1/);
 }finally{db.close();}
});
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
