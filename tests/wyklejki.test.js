'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {crc32}=require('node:zlib');
const W=require('../modules/wyklejki');
const Ods=require('../modules/wyklejki-workbook');
const Yarn=require('../modules/yarn-warehouse');
test('paczka aktualizacji zawiera style i obsługę przycisków wyklejek',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const builder=fs.readFileSync(path.join(__dirname,'../tools/build-release.js'),'utf8');
 for(const file of ['static/wyklejki.css','static/wyklejki.js']){
  assert.ok(builder.includes("'"+file+"'"));
  assert.ok(fs.existsSync(path.join(__dirname,'..',file)));
 }
});
function zip(name,text){
 const n=Buffer.from(name),b=Buffer.from(text),crc=crc32(b),local=Buffer.alloc(30),central=Buffer.alloc(46),end=Buffer.alloc(22);
 local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt32LE(crc,14);local.writeUInt32LE(b.length,18);local.writeUInt32LE(b.length,22);local.writeUInt16LE(n.length,26);
 central.writeUInt32LE(0x02014b50);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt32LE(crc,16);central.writeUInt32LE(b.length,20);central.writeUInt32LE(b.length,24);central.writeUInt16LE(n.length,28);
 end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(central.length+n.length,12);end.writeUInt32LE(local.length+n.length+b.length,16);
 return Buffer.concat([local,n,b,central,n,end]);
}
const cell=v=>'<table:table-cell office:value-type="string"><text:p>'+v+'</text:p></table:table-cell>';
const row=a=>'<table:table-row>'+a.map(cell).join('')+'</table:table-row>';
function fixture(){
 return zip('content.xml','<office:spreadsheet><table:table table:name="Stan_magazynów">'+
  row(['PA 22/1'])+row(['Data','Symbol','LOT','Ilość szpul','Nici','Masa [kg]','Obwód [cm]','Uwagi','Lokalizacja'])+
  row(['24.12.2026','PA 22/1','L1','8szt 21*21','600','80,5','124,5','po maszynie','K3'])+
  row(['25.12.2026','PES 56/24','','3szt 30*21','500 - 10/2','','110','','K4'])+
  '</table:table></office:spreadsheet>');
}
function database(){const db=new DatabaseSync(':memory:');Yarn.init(db);W.init(db);return db;}
test('ODS zachowuje obwód, rozmiar, brak masy i opis nici',()=>{
 const {rows,skipped}=Ods.rowsFromOds(fixture(),'PA.ods');
 assert.equal(skipped,0);assert.equal(rows.length,2);
 assert.deepEqual([rows[0].qty,rows[0].kg,rows[0].circumference,rows[0].date],[8,80.5,'124,5','2026-12-24']);
 assert.deepEqual([rows[1].kg,rows[1].ends,rows[1].size],[null,'500 - 10/2','30*21']);
 assert.throws(()=>Ods.rowsFromOds(Buffer.from('bad'),'bad.ods'),/odczytać/);
});
test('podgląd i ponowny import nie zmieniają istniejących stanów',()=>{
 const db=database();try{
  const files=[{name:'PA.ods',file_base64:fixture().toString('base64')}];
  assert.equal(W.importFiles(db,files,false,1).added,2);assert.equal(W.stock(db).length,0);
  assert.equal(W.importFiles(db,files,true,1).added,2);
  assert.equal(W.importFiles(db,files,true,1).existing,2);assert.equal(W.stock(db).length,2);
 }finally{db.close();}
});
test('wydanie częściowe, zabezpieczenie przed powtórzeniem i cofnięcie',()=>{
 const db=database();try{
  W.importFiles(db,[{name:'PA.ods',file_base64:fixture().toString('base64')}],true,1);
  const s=W.stock(db).find(r=>r.yarn==='PA 22/1');
  const f={id:s.id,version:s.version,qty:'2',kg:'20',date:'2026-12-26',token:'abc',destination:'Maszyna 2'};
  W.issue(db,f,1);W.issue(db,f,1);
  assert.deepEqual(W.stock(db).find(r=>r.id===s.id).qty,6);
  assert.equal(W.stock(db).find(r=>r.id===s.id).kg,60.5);
  assert.throws(()=>W.issue(db,{...f,token:'def'},1),/zmienił/);
  const m=db.prepare('SELECT * FROM wj_issues').get();W.undo(db,m.id,1);
  assert.equal(W.stock(db).find(r=>r.id===s.id).kg,80.5);
  assert.throws(()=>W.undo(db,m.id,1),/aktywnego/);
 }finally{db.close();}
});
test('wydanie bez znanej masy i korekta obwodu',()=>{
 const db=database();try{
  W.importFiles(db,[{name:'PA.ods',file_base64:fixture().toString('base64')}],true,1);
  let s=W.stock(db).find(r=>r.yarn==='PES 56/24');
  W.issue(db,{id:s.id,version:s.version,qty:'1',kg:'',date:'2026-12-26',token:'xyz'},1);
  s=W.stock(db).find(r=>r.id===s.id);assert.equal(s.qty,2);assert.equal(s.kg,null);
  W.save(db,{...s,qty:'2',kg:'',circumference:'98,5'},1);
  assert.equal(W.stock(db).find(r=>r.id===s.id).circumference,'98,5');
 }finally{db.close();}
});
test('widok zawiera filtry, obwód, wydanie i import tylko dla administratora',()=>{
 const db=database();try{
  W.save(db,{yarn:'PA 22/1',qty:'4',kg:'40',date:'2026-12-24',circumference:'120'},1);
  for(const role of ['admin','technologist']){
   const html=W.render(db,{user:{id:1,role},session:{csrf:'x'}},new URL('http://localhost'+W.base));
   assert.match(html,/Obwód \[cm\]/);assert.match(html,/data-wj-search/);assert.match(html,/data-wj-action="issue"/);
   assert.equal(html.includes('Import wyklejek z ODS'),role==='admin');
  }
 }finally{db.close();}
});
test('usunięcie wymaga potwierdzenia, zachowuje wydania i pozwala przywrócić',()=>{
 const db=database();try{
  W.importFiles(db,[{name:'PA.ods',file_base64:fixture().toString('base64')}],true,1);
  let s=W.stock(db).find(r=>r.yarn==='PA 22/1');
  W.issue(db,{id:s.id,version:s.version,qty:2,kg:20,date:'2026-12-26',token:'archive-test'},1);
  s=W.stock(db).find(r=>r.id===s.id);
  assert.throws(()=>W.archive(db,{id:s.id,version:s.version},1),/potwierdzenia/);
  W.archive(db,{id:s.id,version:s.version,confirm:'1'},1);
  const removed=W.stock(db).find(r=>r.id===s.id),move=db.prepare('SELECT * FROM wj_issues').get();
  assert.ok(removed.archived_at);assert.throws(()=>W.undo(db,move.id,1),/przywróć/);
  assert.throws(()=>W.issue(db,{id:s.id,version:removed.version,qty:1,kg:1,date:'2026-12-26',token:'other'},1),/zmienił/);
  assert.equal(W.importFiles(db,[{name:'PA.ods',file_base64:fixture().toString('base64')}],true,1).existing,2);
  W.archive(db,{id:s.id,version:removed.version,confirm:'1'},1,true);
  W.undo(db,move.id,1);
  assert.equal(W.stock(db).find(r=>r.id===s.id).qty,8);
 }finally{db.close();}
});
test('wydanie do snucia ma listę partii i style są w nagłówku strony',()=>{
 const db=database();try{
  W.save(db,{yarn:'PA 22/1',qty:4,kg:40,date:'2026-12-24',circumference:'120'},1);
  let html='';
  W.handle({db,p:W.base,req:{method:'GET',user:{id:1,role:'admin'},session:{csrf:'x'}},res:{},
   url:new URL('http://localhost'+W.base+'?view=issues'),getFlashes:()=>[],send:(a,b,c,body)=>html=body});
  const head=html.slice(0,html.indexOf('</head>'));
  assert.match(head,/\/static\/wyklejki.css/);assert.match(head,/\/static\/wyklejki.js/);
  assert.match(html,/data-wj-issue-search/);assert.match(html,/data-wj-issue-lots/);
  assert.match(html,/Wydanie do snucia/);
  const stock=W.render(db,{user:{id:1,role:'admin'},session:{csrf:'x'}},new URL('http://localhost'+W.base));
  assert.match(stock,/data-wj-action="delete"/);
  assert.deepEqual([...stock.matchAll(/data-wj-sort="(\d+)"/g)].map(m=>m[1]),['0','1','2']);
 }finally{db.close();}
});
test('migracja starszej tabeli wyklejek jest bezpieczna przy ponownym uruchomieniu',()=>{
 const db=new DatabaseSync(':memory:');try{
  db.exec('CREATE TABLE wj_stock(id INTEGER PRIMARY KEY,data TEXT NOT NULL,qty INTEGER NOT NULL,kg REAL,source_file TEXT,source_row INTEGER,UNIQUE(source_file,source_row))');
  W.init(db);W.init(db);
  assert.ok(db.prepare('PRAGMA table_info(wj_stock)').all().some(c=>c.name==='archived_at'));
 }finally{db.close();}
});
