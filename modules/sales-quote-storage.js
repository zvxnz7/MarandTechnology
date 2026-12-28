'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');

const DEFAULT_FOLDER='\\\\Marand-serwer\\wspólne\\oferty z marandtech';
function folder(db){return db.prepare("SELECT value FROM sales_quote_settings WHERE key='pdf-folder'").get()?.value||DEFAULT_FOLDER;}
function configure(db,value){
 const dir=String(value||'').trim();
 if(!/^[a-zA-Z]:[\\/]/.test(dir)&&!/^\\\\[^\\/]+[\\/][^\\/]+/.test(dir))
  throw Object.assign(Error('Podaj pełną ścieżkę Windows lub ścieżkę sieciową UNC.'),{status:400});
 let probe;
 try{
  if(!fs.statSync(dir).isDirectory())throw Error('To nie jest folder.');
  probe=path.join(dir,'.marand-write-check-'+randomUUID()+'.tmp');
  fs.writeFileSync(probe,'',{flag:'wx'});fs.unlinkSync(probe);
 }catch{
  if(probe){try{fs.unlinkSync(probe);}catch{}}
  throw Object.assign(Error('Serwer nie ma dostępu do folderu lub uprawnień do zapisu.'),{status:400});
 }
 db.prepare("INSERT INTO sales_quote_settings(key,value) VALUES('pdf-folder',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(dir);
}
function filename(number){
 const [seq,company,year]=String(number).split('/');
 const safe=String(company||'klient').replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').replace(/[. ]+$/g,'').slice(0,140);
 return 'Oferta-'+year+'-'+seq+'-'+safe+'.pdf';
}
function save(number,bytes,directory){
 let temporary;
 try{
  if(!fs.statSync(directory).isDirectory())throw Error('To nie jest folder.');
  const year=String(number).split('/').at(-1);
  if(!/^\d{4}$/.test(year))throw Error('Nieprawidłowy rok oferty.');
  const dir=path.join(directory,year);fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,filename(number));
  temporary=path.join(dir,'.oferta-'+randomUUID()+'.tmp');
  fs.writeFileSync(temporary,bytes,{flag:'wx'});
  fs.renameSync(temporary,file);
  return file;
 }catch(cause){
  if(temporary){try{fs.unlinkSync(temporary);}catch{}}
  throw Object.assign(Error('Nie udało się zapisać PDF w folderze '+directory+'. Sprawdź dostęp i uprawnienia konta usługi. Ofertę można zapisać ponownie ikoną PDF.'),{cause,code:'SALES_QUOTE_PDF_WRITE'});
 }
}
function archive(number,directory){
 try{
  if(!fs.statSync(directory).isDirectory())throw Error('To nie jest folder.');
  const year=String(number).split('/').at(-1);
  if(!/^\d{4}$/.test(year))throw Error('Nieprawidłowy rok oferty.');
  const original=path.join(directory,year,filename(number));
  try{fs.statSync(original);}catch(error){if(error.code==='ENOENT')return null;throw error;}
  const dir=path.join(directory,'usunięte',year);fs.mkdirSync(dir,{recursive:true});
  const archived=path.join(dir,randomUUID()+'-'+filename(number));fs.renameSync(original,archived);
  return {original,archived};
 }catch(cause){throw Object.assign(Error('Nie udało się przenieść PDF do folderu usuniętych ofert. Sprawdź dostęp serwera do folderu.'),{cause,code:'SALES_QUOTE_PDF_ARCHIVE'});}
}
function restoreArchive(entry){if(entry)fs.renameSync(entry.archived,entry.original);}
module.exports={DEFAULT_FOLDER,folder,configure,filename,save,archive,restoreArchive};
