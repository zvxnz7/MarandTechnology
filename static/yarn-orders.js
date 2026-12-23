(()=>{
'use strict';
const dialog=document.querySelector('[data-yw-order-dialog]');if(!dialog)return;
const form=dialog.querySelector('[data-yw-order-form]'),defaults=JSON.parse(dialog.querySelector('[data-yw-defaults]').value),suppliers=JSON.parse(dialog.querySelector('[data-yw-supplier-data]').value);
const yarnDialog=document.querySelector('[data-yw-yarn-dialog]'),yarnForm=yarnDialog.querySelector('form'),schedule=dialog.querySelector('[data-yw-schedule]');
const norm=v=>String(v||'').toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l').replace(/\s+/g,'');
const yarnKey=v=>{const s=String(v||'').trim().replace(/\s+/g,' '),m=s.match(/^(pes|pa)\s*(\d+(?:[.,]\d+)?)\s*f\s*(\d+)\s*(?:dtex)?\s*(.*)$/i);return norm(m?`${m[1]} ${m[2].replace(',','.')}f${m[3]} dtex ${m[4]}`:s);};
const number=v=>Number(String(v||'').replace(',','.'))||0;
function total(){
 const rows=[...schedule.children],kg=rows.reduce((n,r)=>n+number(r.querySelector('[data-kg]').value),0);
 dialog.querySelector('[data-yw-total]').textContent='Łącznie: '+kg.toLocaleString('pl-PL',{maximumFractionDigits:3})+' kg · Pozycje dostaw: '+rows.length;
}
function row(data={}){
 const el=document.createElement('div');el.className='yw-schedule-row';
 el.innerHTML='<select data-kind aria-label="Rodzaj opakowania"><option>tarczówki</option><option>kontenery</option><option>kopsy</option></select><input data-packages type="number" min="1" step="1" required aria-label="Liczba opakowań"><input data-size aria-label="Rozmiar"><input data-kg inputmode="decimal" required aria-label="Kilogramy"><input data-eta type="date" required aria-label="ETA"><input data-info aria-label="Informacje"><button type="button" class="yw-icon-button" data-remove aria-label="Usuń termin">×</button>';
 for(const key of ['kind','packages','size','kg','eta','info'])if(data[key]!==undefined)el.querySelector('[data-'+key+']').value=data[key];
 el.querySelector('[data-remove]').addEventListener('click',()=>{if(schedule.children.length>1){el.remove();total();}});
 el.addEventListener('input',total);schedule.append(el);total();
}
function open(order){
 form.reset();schedule.replaceChildren();
 const data={...defaults,...(order||{})};
 for(const [key,value] of Object.entries(data)){
  const input=form.elements.namedItem(key);if(input&&'value' in input&&typeof value!=='object')input.value=value??'';
 }
 form.elements.namedItem('id').value=order?.id||'';
 let price=order?.price_value;if(price===undefined&&order?.price)price=String(order.price).match(/\d+(?:[.,]\d+)?/)?.[0]||'';
 form.elements.namedItem('price_value').value=price??'';
 const cur=order?.currency||(/PLN|zł/i.test(order?.price||'')?'PLN':/USD|\$/i.test(order?.price||'')?'USD':/GBP|£/i.test(order?.price||'')?'GBP':'EUR');
 form.elements.namedItem('currency').value=cur;
 const rows=order?.schedule?.length?order.schedule:[{kind:'tarczówki',eta:/^\d{4}-\d\d-\d\d$/.test(order?.eta||'')?order.eta:'',info:order?.quantity||''}];
 rows.forEach(row);dialog.querySelector('[data-yw-dialog-title]').textContent=order?'Popraw zamówienie '+order.number:'Nowe zamówienie';
 dialog.showModal();form.elements.namedItem('supplier').focus();
}
document.querySelector('[data-yw-new]').addEventListener('click',()=>open());
document.querySelectorAll('[data-yw-edit]').forEach(b=>b.addEventListener('click',()=>open(JSON.parse(b.dataset.ywEdit))));
dialog.querySelectorAll('[data-yw-close]').forEach(b=>b.addEventListener('click',()=>dialog.close()));
dialog.querySelector('[data-yw-add-delivery]').addEventListener('click',()=>row());
form.elements.namedItem('supplier').addEventListener('input',()=>{
 const supplier=suppliers.find(s=>norm(s.name)===norm(form.elements.namedItem('supplier').value));
 if(supplier)for(const k of ['contact','address','phone','email','tax'])form.elements.namedItem(k).value=supplier[k]||'';
});
form.elements.namedItem('yarn').addEventListener('input',e=>e.target.setCustomValidity(''));
dialog.querySelector('[data-yw-profile-file]').addEventListener('change',async e=>{
 const input=e.target,message=dialog.querySelector('[data-yw-profile-message]');if(!input.files[0])return;
 try{
  const data=JSON.parse(await input.files[0].text());
  const keys=['buyerCompany','buyerAddress','buyerPhone','buyerEmail','buyerTax','deliveryName','deliveryAddress','deliveryContact','deliveryHours'];
  for(const key of keys)if(typeof data[key]==='string')form.elements.namedItem(key).value=data[key];
  form.elements.namedItem('save_profile').checked=true;message.textContent='Wczytano dane. Zostaną zapamiętane po zapisaniu zamówienia.';
 }catch{message.textContent='Nieprawidłowy plik danych JSON.';}
 input.value='';
});
form.addEventListener('submit',e=>{
 const yarn=form.elements.namedItem('yarn'),list=document.getElementById('yw-yarns');
 if(![...list.options].some(o=>yarnKey(o.value)===yarnKey(yarn.value))){e.preventDefault();yarn.setCustomValidity('Dodaj tę przędzę do kartoteki przyciskiem „+ Nowa przędza”.');yarn.reportValidity();return;}
 const rows=[...schedule.children].map(r=>Object.fromEntries(['kind','packages','size','kg','eta','info'].map(k=>[k,r.querySelector('[data-'+k+']').value])));
 form.elements.namedItem('schedule').value=JSON.stringify(rows);
});
dialog.querySelector('[data-yw-add-yarn]').addEventListener('click',()=>{
 yarnForm.reset();yarnForm.elements.namedItem('yarn').value=form.elements.namedItem('yarn').value;yarnDialog.querySelector('[data-yw-yarn-message]').textContent='';yarnDialog.showModal();
});
yarnDialog.querySelectorAll('[data-yw-yarn-close]').forEach(b=>b.addEventListener('click',()=>yarnDialog.close()));
yarnForm.addEventListener('submit',async e=>{
 e.preventDefault();const message=yarnDialog.querySelector('[data-yw-yarn-message]');
 try{
  const res=await fetch('/magazyn-przedzy/yarn',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(new FormData(yarnForm))});
  if(!res.ok)throw Error('Nie udało się dodać przędzy.');const item=await res.json();
  const list=document.getElementById('yw-yarns');if(![...list.options].some(o=>norm(o.value)===norm(item.label)))list.add(new Option(item.label,item.label));
  form.elements.namedItem('yarn').value=item.label;form.elements.namedItem('yarn').setCustomValidity('');yarnDialog.close();
 }catch(err){message.textContent=err.message;}
});
document.querySelectorAll('[data-yw-cancel]').forEach(f=>f.addEventListener('submit',e=>{
 if(!window.confirm('Anulować to zamówienie?'))e.preventDefault();
}));
})();
