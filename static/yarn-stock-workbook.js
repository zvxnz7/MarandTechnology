(()=>{
'use strict';
const panel=document.querySelector('[data-stock-workbook]');if(!panel)return;
const file=panel.querySelector('[data-workbook-file]'),preview=panel.querySelector('[data-workbook-preview]'),
 apply=panel.querySelector('[data-workbook-apply]'),result=panel.querySelector('[data-workbook-result]'),
 csrf=panel.querySelector('[data-workbook-csrf]').value;
const moves=panel.dataset.workbookTarget==='moves';
const deliveries=panel.dataset.workbookTarget==='deliveries';
let verifiedFile=null,busy=false;
function read(selected){
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);
  reader.onerror=()=>reject(Error('Nie udało się odczytać pliku.'));reader.readAsDataURL(selected);
 });
}
function show(data){
 result.replaceChildren();
 const p=document.createElement('p'),c=data.counts||{};
 if(deliveries){
  p.textContent=data.applied?'Dodano dostaw: '+(data.added||0)+' · Uzupełniono właścicieli: '+(data.updated||0)+' · Do sprawdzenia: '+(c['do sprawdzenia']||0):
   'Do dodania: '+(c['do dodania']||0)+' · Do uzupełnienia: '+(c['uzupełnij właściciela']||0)+' · Istniejące: '+(c.istnieje||0)+' · Do sprawdzenia: '+(c['do sprawdzenia']||0);
  result.append(p);
 }else{
 p.textContent=(data.applied
  ?(moves?'Dodano rekordów: ':'Dodano partii: ')+data.added+' · Do sprawdzenia: '+(c['do sprawdzenia']||0)
  :'Do dodania: '+(c['do dodania']||0)+' · Istniejące: '+(c.istnieje||0)+' · Do sprawdzenia: '+(c['do sprawdzenia']||0))+
  (moves?' · Pominięte niepełne wiersze: '+(data.skipped||0):'');
 result.append(p);
 }
 if(data.applied||!c['do dodania']&&!c['uzupełnij właściciela']){
  const link=document.createElement('a');link.className='button';link.href=deliveries?'/magazyn-przedzy?tab=deliveries':moves?'/magazyn-przedzy?tab=moves':'/magazyn-przedzy?tab=stock&owner=all';
  link.textContent=deliveries?'Pokaż dostawy':moves?'Pokaż wydania':'Pokaż stany wszystkich właścicieli';result.append(link);
 }
 if(!data.applied&&data.entries?.length){
  const list=document.createElement('ul');
  for(const entry of data.entries){
   const li=document.createElement('li');
   li.textContent=[entry.status,entry.source,entry.yarn,entry.owner,entry.lot,entry.qty+' szt.',entry.kg+' kg'].filter(Boolean).join(' · ');
   list.append(li);
  }
  result.append(list);
 }
}
async function run(commit){
 if(busy)return;
 const selected=file.files[0];if(!selected||commit&&selected!==verifiedFile)return;
 if(selected.size>18*1024*1024){result.textContent='Plik przekracza limit 18 MB.';return;}
 busy=true;preview.disabled=true;apply.disabled=true;file.disabled=true;
 try{
  result.textContent='Sprawdzanie arkusza…';
  const response=await fetch(panel.dataset.workbookEndpoint||'/magazyn-przedzy/stock-workbook',{method:'POST',headers:{'content-type':'application/json'},
   body:JSON.stringify({csrf,file_base64:await read(selected),apply:commit?'1':''})});
  const data=await response.json().catch(()=>{throw Error('Serwer nie zapisał zmian. Odśwież stronę i sprawdź sesję.');});
  if(!response.ok||!data.ok)throw Error(data.error||'Nie udało się zapisać arkusza.');
  show(data);verifiedFile=commit?null:selected;apply.hidden=commit||!(data.counts?.['do dodania']||data.counts?.['uzupełnij właściciela']);
 }catch(e){result.textContent=e.message;verifiedFile=null;apply.hidden=true;}
 finally{busy=false;preview.disabled=false;apply.disabled=false;file.disabled=false;}
}
file.addEventListener('change',()=>{verifiedFile=null;apply.hidden=true;result.replaceChildren();});
preview.addEventListener('click',()=>run(false));
apply.addEventListener('click',()=>run(true));
})();
