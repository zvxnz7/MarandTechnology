'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const samples=require('../modules/sample-shipments');
const access=require('../modules/access-policy');
test('notatnik próbek zapisuje, chroni przed nadpisaniem i usuwa wpis',()=>{
  const db=new DatabaseSync(':memory:');
  db.exec("CREATE TABLE users(id INTEGER PRIMARY KEY); INSERT INTO users VALUES(1);");
  samples.init(db);
  let destination='',response='';
  const ctx={db,p:'/sample-shipments',req:{method:'POST',user:{id:1}},res:{},form:{},
    now:()=> '2026-12-18T12:00:00Z',todayWarsaw:()=> '2026-12-18',
    redirect:(_q,_s,p)=>{destination=p;},send:(_q,_s,_n,b)=>{response=b;},fail:(_s,m)=>{throw Error(m);}};
  samples.handle(ctx);assert.match(destination,/open=1/);
  ctx.p='/sample-shipments/1';ctx.form={shipment_date:'2026-12-19',client:'Klient',content:'WT 140',version:'1'};
  samples.handle(ctx);assert.equal(JSON.parse(response).version,2);
  assert.throws(()=>samples.handle(ctx),/inny użytkownik/);
  assert.equal(db.prepare('SELECT content FROM sample_shipments').get().content,'WT 140');
  ctx.p+='/delete';ctx.form={confirm_delete:'1',version:'1'};
  assert.throws(()=>samples.handle(ctx),/inny użytkownik/);
  ctx.form.version='2';samples.handle(ctx);
  assert.equal(db.prepare('SELECT count(*) n FROM sample_shipments').get().n,0);
  assert.deepEqual(access.required('/sample-shipments'),['sample_shipments']);
  assert.equal(samples.validDate('2026-02-31'),false);db.close();
});
