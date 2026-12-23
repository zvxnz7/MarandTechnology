'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
function configured(db){return db.prepare("SELECT value FROM yw_meta WHERE key='pdf-folder'").get()?.value||'';}
function root(db,dataDir){return configured(db)||path.join(dataDir,'zamowienia-przedzy');}
function save(db,value){
 const folder=String(value||'').trim();
 if(!folder||!(/^[a-zA-Z]:[\\/]/.test(folder)||/^\\\\[^\\/]+[\\/][^\\/]+/.test(folder)))throw Object.assign(Error('Podaj pełną ścieżkę Windows lub ścieżkę sieciową UNC.'),{status:400});
 try{
  if(!fs.statSync(folder).isDirectory())throw Error('To nie jest folder.');
  const probe=path.join(folder,'.marand-write-check-'+randomUUID()+'.tmp');
  const fd=fs.openSync(probe,'wx');
  try{fs.closeSync(fd);}finally{fs.unlinkSync(probe);}
 }catch{throw Object.assign(Error('Serwer nie ma dostępu do folderu lub uprawnień do zapisu. Sprawdź ścieżkę i konto usługi.'),{status:400});}
 db.prepare("INSERT INTO yw_meta(key,value) VALUES('pdf-folder',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(folder);
}
module.exports={configured,root,save};
