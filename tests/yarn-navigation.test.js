'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const nav=require('../modules/navigation');
const access=require('../modules/access-policy');
test('menu przędzy zawiera plany wydań i respektuje dostęp',()=>{
 const group=nav.find(x=>x.id==='yarn-warehouse');
 assert.deepEqual(group.children.map(x=>x.label),['Stany','Zamówienia','Dostawy','Wydania','Plany wydań']);
 for(const child of group.children){
  assert.deepEqual(access.required(child.href),['yarn_warehouse']);
  assert.equal(nav.visible(child,{role:'approver',moduleAccess:[]}),false);
  assert.equal(nav.visible(child,{role:'approver',moduleAccess:['yarn_warehouse']}),true);
 }
});
