'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
test('panel zachowuje pomiary i przenosi belkę po korekcie daty',()=>{
 const dir=path.join(__dirname,'..','production-local');
 const source=fs.readFileSync(path.join(dir,'server.js'),'utf8').split('const server = http.createServer')[0]
  .replace('new DatabaseSync(DB_PATH,',"new DatabaseSync(':memory:',");
 const previous=process.env.MARAND_KNITTER_DATA;
 process.env.MARAND_KNITTER_DATA=dir;
 let app;
 try{app=new Function('require','__dirname',source+';return {db,updateBale};')(require,dir);}
 finally{if(previous===undefined)delete process.env.MARAND_KNITTER_DATA;else process.env.MARAND_KNITTER_DATA=previous;}
 const {db,updateBale}=app;
 try{
  db.exec("INSERT INTO articles(id,symbol,created_at) VALUES(1,'ABC','x'); INSERT INTO workers(id,code,name,created_at) VALUES(1,'A','Alice','x');");
  db.exec("INSERT INTO bales(id,machine,production_year,serial_number,article_id,production_date,weight_kg,weight_gross_kg,tube_weight_kg,meters,created_at,updated_at) VALUES('b','M1',2025,1,1,'2025-01-02',10,11,1,100,'x','x'); INSERT INTO bale_workers VALUES('b',1,100);");
  db.exec("INSERT INTO daily_production_reports(report_date,starts_at,ends_at,status,created_at,updated_at) VALUES('2025-01-02','x','y','draft','x','x'); INSERT INTO daily_production_report_bales VALUES('2025-01-02','b','included');");
  const edit={articleId:1,machine:'M1',productionDate:'2025-01-02',weightKg:10,meters:100,errors:0,stops:0,notes:'Uwaga',workers:[{workerId:1,meters:100}]};
  updateBale('b',edit);
  assert.equal(db.prepare('SELECT weight_gross_kg FROM bales').get().weight_gross_kg,11);
  updateBale('b',{...edit,productionDate:'2025-01-03'});
  assert.equal(db.prepare("SELECT report_date FROM daily_production_report_bales WHERE state='included'").get().report_date,'2025-01-03');
 }finally{db.close();}
});
