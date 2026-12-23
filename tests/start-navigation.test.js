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
