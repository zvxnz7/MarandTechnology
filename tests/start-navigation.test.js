'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const V=require('../views');
const nav=require('../modules/navigation');
const access=require('../modules/access-policy');
const fs=require('node:fs');
const path=require('node:path');

test('strona startowa pokazuje wyłącznie dostępne moduły',()=>{
 const user={name:'Test',role:'approver',moduleAccess:['projects']};
 const html=V.startPage({user,csrf:'test',flashes:[]});
 const cards=html.split('<div class="start-grid">')[1].split('</main>')[0];
 assert.match(cards,/href="\/projects"/);
 assert.match(cards,/PRODUKCJA/);
 assert.doesNotMatch(cards,/href="\/articles"|MAGAZYN SUROWEJ/);
 assert.equal(access.required('/'),null);
 assert.equal(access.home(user),'/');
});

test('zakładki produkcji zachowują wybór i uprawnienia',()=>{
 const user={role:'approver',moduleAccess:['articles','projects']};
 const tabs=nav.productionTabs('/projects/12',user);
 assert.match(tabs,/href="\/projects" class="selected"/);
 assert.match(tabs,/href="\/articles"/);
 assert.doesNotMatch(nav.productionTabs('/projects',{role:'approver',moduleAccess:['projects']}),/href="\/articles"/);
});

test('grafika strony startowej jest uwzględniona w paczce aktualizacji',()=>{
 const builder=fs.readFileSync(path.join(__dirname,'../tools/build-release.js'),'utf8');
 const appearance=require('../modules/start-appearance');
 for(const theme of appearance.themes){
  const file=theme.image.slice(1);
  assert.ok(builder.includes(`'${file}'`));
  assert.ok(fs.existsSync(path.join(__dirname,'..',file)));
 }
});
test('okno wyboru przędz jest uwzględnione w paczce aktualizacji',()=>{
 const builder=fs.readFileSync(path.join(__dirname,'../tools/build-release.js'),'utf8');
 for(const file of ['static/yarn-settings.js','static/yarn-settings.css']){
  assert.ok(builder.includes("'"+file+"'"));
  assert.ok(fs.existsSync(path.join(__dirname,'..',file)));
 }
});

test('Jasna stal jest ustawiana wszystkim raz, a późniejszy wybór pozostaje osobisty',()=>{
 const {DatabaseSync}=require('node:sqlite');
 const appearance=require('../modules/start-appearance');
 const db=new DatabaseSync(':memory:');try{
  db.exec('CREATE TABLE users(id INTEGER PRIMARY KEY); INSERT INTO users VALUES(1),(2); CREATE TABLE start_appearance(user_id INTEGER PRIMARY KEY,theme TEXT NOT NULL); INSERT INTO start_appearance VALUES(1,\'ocean\');');
  appearance.init(db);
  assert.equal(appearance.get(db,1).id,'steel');
  assert.equal(appearance.get(db,2).id,'steel');
  appearance.save(db,1,'graphite');
  appearance.init(db);
  assert.equal(appearance.get(db,1).id,'graphite');
 }finally{db.close();}
});
