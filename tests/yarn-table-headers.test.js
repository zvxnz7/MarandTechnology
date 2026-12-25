'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {DatabaseSync}=require('node:sqlite');
const Y=require('../modules/yarn-warehouse');
test('listy magazynu przędzy mają przewijany obszar z nagłówkiem',()=>{
 const db=new DatabaseSync(':memory:');try{
  db.exec('CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT,active INTEGER)');Y.init(db);
  for(const tab of ['stock','orders','deliveries','moves','settings&section=yarns']){
   let html='';Y.handle({db,p:'/magazyn-przedzy',req:{method:'GET',session:{csrf:'x'},user:{id:1,role:'admin'}},res:{},
    url:new URL('http://localhost/magazyn-przedzy?tab='+tab),send:(a,b,c,body)=>html=body,getFlashes:()=>[]});
   assert.match(html,/class="[^"]*yw-table-scroll[^"]*"><table class="listing compact yw-list"[^>]*><thead>/,tab);
  }
  const css=fs.readFileSync(require.resolve('../static/app.css'),'utf8');
  assert.match(css,/\.yw-module table thead th\{position:sticky;top:0/);
  assert.match(css,/\.yw-module \.yw-table-scroll\{max-height:[^}]*overflow:auto/);
 }finally{db.close();}
});
