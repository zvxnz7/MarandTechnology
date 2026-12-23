'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const Y=require('../modules/yarn-warehouse');
const P=require('../modules/yarn-pdf-storage');
const S=require('../modules/yarn-settings');
test('folder PDF jest ustawieniem administratora i zachowuje domyślną ścieżkę',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);assert.equal(P.root(db,'data'),path.join('data','zamowienia-przedzy'));
  assert.throws(()=>P.save(db,'relative'),/pełną ścieżkę/);
  assert.doesNotMatch(S.render(db,'/magazyn-przedzy','x','suppliers'),/Folder do zapisywania zamówień/);
  assert.match(S.render(db,'/magazyn-przedzy','x','pdf',true,'data'),/Folder do zapisywania zamówień/);
 }finally{db.close();}
});
test('folder PDF jest sprawdzany przed zapisaniem',{skip:process.platform!=='win32'},()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'marand-pdf-')),db=new DatabaseSync(':memory:');try{
  Y.init(db);P.save(db,dir);assert.equal(P.root(db,'data'),dir);assert.deepEqual(fs.readdirSync(dir),[]);
  assert.throws(()=>P.save(db,path.join(dir,'missing')),/Serwer nie ma dostępu/);assert.equal(P.configured(db),dir);
 }finally{db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
