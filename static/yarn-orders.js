(()=>{
'use strict';
const filters=[...document.querySelectorAll('[data-yw-order-filter]')];
if(filters.length){
 const rows=[...document.querySelectorAll('[data-yw-order-row]')];
 const empty=document.querySelector('[data-yw-no-results]');
 const search=document.querySelector('[data-yw-order-search]');
 const normalize=v=>String(v||'').toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l').trim();
 function applyFilters(){
  let visible=0;
  const query=normalize(search?.value);
  for(const row of rows){
   const show=filters.every(f=>!f.value||row.dataset[f.dataset.ywOrderFilter]===f.value)
    &&(query.length<2||normalize(row.dataset.search).includes(query));
   row.hidden=!show;if(show)visible++;
  }
  if(empty)empty.hidden=visible>0;
 }
 filters.forEach(f=>f.addEventListener('change',applyFilters));
 search?.addEventListener('input',applyFilters);
 document.querySelector('[data-yw-clear-filters]')?.addEventListener('click',()=>{
  filters.forEach(f=>{f.value='';});if(search)search.value='';applyFilters();
 });
 applyFilters();
}
const dialog=document.querySelector('[data-yw-order-dialog]');if(!dialog)return;
const form=dialog.querySelector('[data-yw-order-form]'),defaults=JSON.parse(dialog.querySelector('[data-yw-defaults]').value),suppliers=JSON.parse(dialog.querySelector('[data-yw-supplier-data]').value);
const yarnDialog=document.querySelector('[data-yw-yarn-dialog]'),yarnForm=yarnDialog.querySelector('form'),schedule=dialog.querySelector('[data-yw-schedule]');
const norm=v=>String(v||'').toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l').replace(/\s+/g,'');
const yarnKey=v=>{const s=String(v||'').trim().replace(/\s+/g,' '),m=s.match(/^(pes|pa)\s*(\d+(?:[.,]\d+)?)\s*f\s*(\d+)\s*(?:dtex)?\s*(.*)$/i);return norm(m?`${m[1]} ${m[2].replace(',','.')}f${m[3]} dtex ${m[4]}`:s);};
const number=v=>Number(String(v||'').replace(',','.'))||0;
const saveButton=form.querySelector('[data-yw-save]'),saveLabel=saveButton.textContent;
let submitting=false;
function resetSubmission(){submitting=false;saveButton.disabled=false;saveButton.textContent=saveLabel;}
function newToken(){
 if(!globalThis.crypto?.getRandomValues)return;
 const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;
 const h=[...b].map(n=>n.toString(16).padStart(2,'0')).join('');
 form.elements.namedItem('submission_token').value=[h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');
}
window.addEventListener('pageshow',resetSubmission);
function total(){
 const rows=[...schedule.children],kg=rows.reduce((n,r)=>n+number(r.querySelector('[data-kg]').value),0);
 const known=rows.every(r=>r.querySelector('[data-kg]').value.trim()!=='');
 dialog.querySelector('[data-yw-total]').textContent=(known?'Łącznie: '+kg.toLocaleString('pl-PL',{maximumFractionDigits:3})+' kg':'Waga do uzupełnienia')+' · Pozycje dostaw: '+rows.length;
}
function row(data={}){
 const el=document.createElement('div');el.className='yw-schedule-row';
 el.innerHTML='<select data-kind aria-label="Rodzaj opakowania"><option value="tarczówki">beam</option><option value="kontenery">container</option><option value="kopsy">cone</option></select><input data-packages type="number" min="1" step="1" required aria-label="Liczba opakowań"><input data-size aria-label="Rozmiar"><input data-kg inputmode="decimal" aria-label="Kilogramy (opcjonalnie)"><input data-eta type="text" maxlength="100" placeholder="np. styczeń" aria-label="ETA"><input data-info aria-label="Informacje"><button type="button" class="yw-icon-button" data-remove aria-label="Usuń termin">×</button>';
 for(const key of ['kind','packages','size','kg','eta','info'])if(data[key]!==undefined)el.querySelector('[data-'+key+']').value=data[key]??'';
 function updateKindLabels(){
  const plural=Number(el.querySelector('[data-packages]').value)>1;
  const names={'tarczówki':['beam','beams'],'kontenery':['container','containers'],'kopsy':['cone','cones']};
  for(const option of el.querySelector('[data-kind]').options)option.textContent=names[option.value][plural?1:0];
 }
 updateKindLabels();
 el.querySelector('[data-packages]').addEventListener('input',updateKindLabels);
 el.querySelector('[data-remove]').addEventListener('click',()=>{if(schedule.children.length>1){el.remove();total();}});
 el.addEventListener('input',total);schedule.append(el);total();
}
function legacyRows(order){
 const quantity=String(order?.quantity||'').trim();
 const matches=[...quantity.matchAll(/(\d+)\s*(tarczów(?:ka|ki|kę|ek)|kops(?:y|ów)?|kontener(?:y|ów)?|beams?|cones?|containers?)(?![\p{L}])/giu)];
 if(!matches.length)return [{kind:'tarczówki',packages:/^\d+$/.test(quantity)?quantity:'',eta:order?.eta||'',info:quantity}];
 return matches.map((m,i)=>{
  const word=m[2].toLocaleLowerCase('pl'),segment=quantity.slice(m.index+m[0].length,matches[i+1]?.index??quantity.length).trim();
  const size=segment.match(/\d+\s*[x×]\s*\d+/i)?.[0]||'';
  const kg=segment.match(/(\d+(?:[.,]\d+)?)\s*kg\b/i)?.[1]||'';
  const info=(size?segment.replace(size,''):segment).replace(/\d+(?:[.,]\d+)?\s*kg\b/i,'').replace(/^[\s·,;/-]+|[\s·,;/-]+$/g,'');
  return {kind:/^(tarcz|beam)/.test(word)?'tarczówki':/^(kontener|container)/.test(word)?'kontenery':'kopsy',packages:m[1],size,kg,eta:i===0?order?.eta||'':'',info};
 });
}
function open(order){
 form.reset();resetSubmission();newToken();schedule.replaceChildren();
 const yarnList=document.getElementById('yw-yarns');
 yarnList.querySelectorAll('[data-legacy-yarn]').forEach(o=>o.remove());
 if(order?.yarn&&![...yarnList.options].some(o=>yarnKey(o.value)===yarnKey(order.yarn))){
  const option=new Option(order.yarn,order.yarn);option.dataset.legacyYarn='1';yarnList.append(option);
 }
 const data={...defaults,...(order||{})};
 for(const [key,value] of Object.entries(data)){
  const input=form.elements.namedItem(key);if(input&&'value' in input&&typeof value!=='object')input.value=value??'';
 }
 form.elements.namedItem('id').value=order?.id||'';
 let price=order?.price_value;if(price===undefined&&order?.price)price=String(order.price).match(/\d+(?:[.,]\d+)?/)?.[0]||'';
 form.elements.namedItem('price_value').value=price??'';
 const cur=order?.currency||(/PLN|zł/i.test(order?.price||'')?'PLN':/USD|\$/i.test(order?.price||'')?'USD':/GBP|£/i.test(order?.price||'')?'GBP':'EUR');
 form.elements.namedItem('currency').value=cur;
 const rows=order?.schedule?.length?order.schedule:order?legacyRows(order):[{kind:'tarczówki'}];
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
form.addEventListener('submit',e=>{
 if(submitting){e.preventDefault();return;}
 const yarn=form.elements.namedItem('yarn'),list=document.getElementById('yw-yarns');
 if(![...list.options].some(o=>yarnKey(o.value)===yarnKey(yarn.value))){e.preventDefault();yarn.setCustomValidity('Dodaj tę przędzę do kartoteki przyciskiem „+ Nowa przędza”.');yarn.reportValidity();return;}
 const rows=[...schedule.children].map(r=>Object.fromEntries(['kind','packages','size','kg','eta','info'].map(k=>[k,r.querySelector('[data-'+k+']').value])));
 form.elements.namedItem('schedule').value=JSON.stringify(rows);
 submitting=true;saveButton.disabled=true;saveButton.textContent='Zapisywanie…';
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
  const list=document.getElementById('yw-yarns');if(![...list.options].some(o=>norm(o.value)===norm(item.label)))list.append(new Option(item.label,item.label));
  form.elements.namedItem('yarn').value=item.label;form.elements.namedItem('yarn').setCustomValidity('');yarnDialog.close();
 }catch(err){message.textContent=err.message;}
});
document.querySelectorAll('[data-yw-cancel]').forEach(f=>f.addEventListener('submit',e=>{
 if(!window.confirm('Anulować to zamówienie?'))e.preventDefault();
}));
})();
