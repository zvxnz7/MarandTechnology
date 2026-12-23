'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const V=require('../views');
const nav=require('../modules/navigation');
const access=require('../modules/access-policy');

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
