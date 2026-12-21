'use strict';
(()=>{
const search=document.querySelector('[data-sample-search]');
const entries=[...document.querySelectorAll('[data-sample-entry]')];
const normalize=s=>s.toLocaleLowerCase('pl-PL').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l');
function filter(){
  const q=normalize(search.value.trim());
  let visible=0;
  for(const entry of entries){
    const show=q.length<2||normalize(entry.dataset.search||'').includes(q);
    entry.hidden=!show;if(show)visible++;
  }
  document.querySelector('[data-sample-empty]').hidden=q.length<2||visible>0;
}
search?.addEventListener('input',filter);
search?.addEventListener('search',filter);
document.querySelector('[data-sample-import-file]')?.addEventListener('change',async event=>{
  const file=event.target.files?.[0];if(!file)return;
  const target=event.target.form.elements.records;
  try{target.value=await file.text();JSON.parse(target.value);target.setCustomValidity('');}
  catch{target.value='';target.setCustomValidity('Wybierz prawidłowy plik JSON.');target.reportValidity();}
});
document.querySelector('[data-sample-import-file]')?.form.addEventListener('submit',async event=>{
  const form=event.currentTarget,file=form.querySelector('[data-sample-import-file]').files?.[0];
  if(!file)return;
  event.preventDefault();
  try{
    const content=await file.text();JSON.parse(content);form.elements.records.value=content;
    form.submit();
  }catch{form.elements.records.setCustomValidity('Wybierz prawidłowy plik JSON.');form.elements.records.reportValidity();}
});
document.querySelectorAll('[data-sample-form]').forEach(form=>{
  const status=form.querySelector('[data-sample-status]'),entry=form.closest('[data-sample-entry]');
  let timer,busy=false,pending=false;
  const snapshot=()=>JSON.stringify([form.elements.shipment_date.value,form.elements.client.value,form.elements.content.value,form.elements.order_date.value,form.elements.status.value]);
  let saved=snapshot();
  async function save(){
    if(busy){pending=true;return;}
    if(!form.reportValidity())return;
    const current=snapshot();if(current===saved)return;
    busy=true;status.textContent='Zapisywanie…';status.classList.remove('save-error');
    try{
      const response=await fetch(form.action,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8','X-Requested-With':'fetch'},body:new URLSearchParams(new FormData(form))});
      let result={};try{result=await response.json();}catch{}if(!response.ok||!result.ok)throw new Error(result.error||'Nie udało się zapisać. Odśwież stronę po skopiowaniu zmian.');
      form.elements.version.value=result.version;saved=current;
      entry.querySelector('[data-sample-client-label]').textContent=result.client||'Nowy klient';
      entry.querySelector('[data-sample-date-label]').textContent=result.dateLabel;
      const badge=entry.querySelector('[data-sample-status-label]');
      badge.textContent=result.status==='sent'?'Wysłano':'Do wysłania';
      badge.className='badge '+(result.status==='sent'?'approved':'submitted');
      entry.dataset.search=(result.client+' '+JSON.parse(current)[2]).toLocaleLowerCase('pl-PL');filter();
      status.textContent='Zapisano';
    }catch(error){status.textContent=error.message||'Błąd zapisu';status.classList.add('save-error');}
    finally{busy=false;if(pending){pending=false;save();}else if(snapshot()!==saved&&!status.classList.contains('save-error'))save();}
  }
  form.addEventListener('submit',event=>{event.preventDefault();clearTimeout(timer);save();});
  form.addEventListener('input',()=>{status.textContent='Do zapisania…';clearTimeout(timer);timer=setTimeout(save,500);});
  form.addEventListener('change',()=>{clearTimeout(timer);save();});
});
document.querySelectorAll('[data-sample-delete]').forEach(form=>form.addEventListener('submit',event=>{
  event.preventDefault();
  if(window.confirm('Usunąć ten wpis wysyłki?')){
    const confirmation=document.createElement('input');confirmation.type='hidden';confirmation.name='confirm_delete';confirmation.value='1';form.append(confirmation);form.submit();
  }
}));
})();
