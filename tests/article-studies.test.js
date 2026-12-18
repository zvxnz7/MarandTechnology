'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const studies=require('../modules/article-studies');
test('średnia pomija puste wyniki, uwzględnia zero i przecinek',()=>{
  assert.equal(studies.average(['','10,5','0','','']),5.25);
  assert.equal(studies.average(['','','','','']),null);
});
test('niezależne badania z tej samej daty zapisują się i można je edytować',()=>{
  const db=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE articles(id INTEGER PRIMARY KEY,active_spec INTEGER,archived_at TEXT,purged_at TEXT); CREATE TABLE records(id INTEGER PRIMARY KEY); CREATE TABLE users(id INTEGER PRIMARY KEY); INSERT INTO articles VALUES(1,2,NULL,NULL); INSERT INTO records VALUES(2); INSERT INTO users VALUES(1);');
  studies.init(db);
  let form={study_date:'2026-12-18',order_number:'12/26',parameter_0:'Gramatura',value_0_0:'130',value_0_1:'132',unit_0:'g/m²'};
  const ctx={p:'/articles/1/studies',req:{method:'POST',user:{id:1}},db,form,fail:(s,m)=>{throw Error(m)},role:()=>{},transaction:f=>f(),now:()=>new Date().toISOString(),audit:()=>{},redirect:()=>{}};
  studies.handle(ctx);studies.handle(ctx);
  assert.equal(db.prepare('SELECT count(*) n FROM article_studies').get().n,2);
  ctx.form={...form,study_id:'1',value_0_0:'140'};studies.handle(ctx);
  const html=studies.render(db,1,'csrf',true);
  assert.match(html,/136/);assert.match(html,/Badania \(2\)/);
  db.close();
});
