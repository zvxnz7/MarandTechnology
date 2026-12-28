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
const saveError=form.querySelector('[data-yw-save-error]');
let submitting=false,appliedSupplier='';
function resetSubmission(){submitting=false;saveButton.disabled=false;saveButton.textContent=saveLabel;saveError.hidden=true;saveError.textContent='';}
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
 dialog.querySelector('[data-yw-total]').textContent=(known?'Łącznie: '+kg.toLocaleString('pl-PL',{maximumFractionDigits:3})+' kg':'Waga do uzupełnienia')+' · Pozycje: '+rows.length;
}
function row(data={}){
 const el=document.createElement('div');el.className='yw-schedule-entry';
 const input=(key,label,attrs='')=>'<label>'+label+'<input data-'+key+' '+attrs+'></label>';
 el.innerHTML='<div class="yw-schedule-entry-head"><label>Rodzaj<select data-kind><option value="tarczówki">beam</option><option value="kopsy">cone</option></select></label><button type="button" class="yw-icon-button" data-remove aria-label="Usuń pozycję">×</button></div>'+
  '<div class="yw-schedule-fields">'+input('packages','Ilość','type="text" min="1" step="1"')+
  '<label data-beam-field>Rozmiar<select data-size><option value="">Wybierz</option><option>21x21</option><option>30x21</option><option>21x42</option><option>30x42</option></select></label>'+
  '<span data-beam-field>'+input('threads','Ends','inputmode="numeric" pattern="[0-9]+([.,]0+)?" title="Ends musi być liczbą całkowitą"')+'</span>'+
  '<span data-beam-field>'+input('meters','Liczba metrów','inputmode="numeric"')+'</span>'+
  '<span data-cone-field>'+input('unitKg','Waga cone [kg]','inputmode="decimal"')+'</span>'+
  '<input type="hidden" data-container data-cone-field>'+
  input('kg','Waga łączna [kg]','inputmode="decimal"')+
  input('eta','ETA','maxlength="100" placeholder="np. styczeń"')+input('info','Info','maxlength="400"')+'</div>';
 const get=k=>el.querySelector('[data-'+k+']');
 const legacyContainer=data.kind==='kontenery';
 for(const key of ['kind','packages','size','threads','meters','unitKg','container','kg','eta','info'])if(data[key]!==undefined&&data[key]!==null&&!legacyContainer) {
  if(key==='size'&&data[key]&&![...get('size').options].some(o=>o.value===data[key]))get('size').append(new Option(data[key],data[key]));
  get(key).value=['threads','meters'].includes(key)?String(data[key]).replace(/^(\d+)[.,]0+$/,'$1'):data[key];
 }
 if(data.kind==='kopsy'&&data.containerQty)get('packages').value=data.containerLabel||data.containerQty+(Number(data.containerQty)===1?' container':' containers');
 if(legacyContainer){get('kind').value='kopsy';get('kg').value=data.kg??'';get('eta').value=data.eta||'';get('info').value=[data.info,'kontener'+(data.packages?' · '+data.packages+' szt.':'')].filter(Boolean).join(' · ');}
 let edited=['packages','unitKg','kg'].filter(k=>get(k).value!=='').slice(0,2);
 function updateKind(){
  const cone=get('kind').value==='kopsy';
  el.classList.toggle('is-beam',!cone);
  get('packages').type=cone?'text':'number';
  get('packages').placeholder=cone?'np. 100 lub 1 container':'';
  el.querySelectorAll('[data-beam-field]').forEach(x=>{x.hidden=cone;x.querySelectorAll('input,select').forEach(i=>i.disabled=cone);});
  el.querySelectorAll('[data-cone-field]').forEach(x=>{x.hidden=!cone;x.querySelectorAll('input,select').forEach(i=>i.disabled=!cone);});
  get('packages').required=!cone;
  for(const opt of get('kind').options)opt.textContent=opt.value==='kopsy'?(number(get('packages').value)>1?'cones':'cone'):(number(get('packages').value)>1?'beams':'beam');
 }
 function calculate(changed){
  if(get('kind').value!=='kopsy')return;
  if(changed&&!['packages','unitKg','kg'].includes(changed))return;
  if(get('packages').value.trim()&&!/^\d+$/.test(get('packages').value.trim())){
   edited=edited.filter(k=>k!=='packages');
   return;
  }
  if(changed){edited=edited.filter(k=>k!==changed);if(get(changed).value.trim()!=='')edited.push(changed);else{
   const derived=['packages','unitKg','kg'].find(k=>!edited.includes(k)&&k!==changed);if(derived)get(derived).value='';return;
  }}
  if(edited.length>2)edited=edited.slice(-2);
  if(edited.length!==2)return;
  const missing=['packages','unitKg','kg'].find(k=>!edited.includes(k));
  const qty=number(get('packages').value),unit=number(get('unitKg').value),kg=number(get('kg').value);
  const value=missing==='packages'?kg/unit:missing==='unitKg'?kg/qty:qty*unit;
  get(missing).value=Number.isFinite(value)&&value>0&&(missing!=='packages'||Math.abs(value-Math.round(value))<0.000001)?String(Number(value.toFixed(6))):'';
 }
 get('kind').addEventListener('change',()=>{updateKind();if(get('kind').value==='kopsy'){edited=['packages','unitKg','kg'].filter(k=>get(k).value!=='').slice(0,2);calculate();}total();});
 el.addEventListener('input',e=>{const key=['packages','unitKg','kg'].find(k=>get(k)===e.target);if(key)calculate(key);updateKind();});
 updateKind();calculate();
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
 const currency=form.elements.namedItem('currency');
 currency.querySelectorAll('[data-legacy-currency]').forEach(o=>o.remove());
 if(order?.currency==='GBP'){const option=new Option('GBP','GBP');option.dataset.legacyCurrency='1';currency.append(option);}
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
 form.elements.namedItem('version').value=order?.version||'';
 let price=order?.price_value;if(price===undefined&&order?.price)price=String(order.price).match(/\d+(?:[.,]\d+)?/)?.[0]||'';
 form.elements.namedItem('price_value').value=price??'';
 const cur=order?.currency||(/PLN|zł/i.test(order?.price||'')?'PLN':/USD|\$/i.test(order?.price||'')?'USD':/GBP|£/i.test(order?.price||'')?'GBP':'EUR');
 form.elements.namedItem('currency').value=cur;
 appliedSupplier=norm(form.elements.namedItem('supplier').value);
 fillSupplier(false);
 const rows=order?.schedule?.length?order.schedule:order?legacyRows(order):[{kind:'tarczówki'}];
 rows.forEach(row);dialog.querySelector('[data-yw-dialog-title]').textContent=order?'Popraw zamówienie '+order.number:'Nowe zamówienie';
 dialog.showModal();form.elements.namedItem('supplier').focus();
}
document.querySelector('[data-yw-new]').addEventListener('click',()=>open());
document.querySelectorAll('[data-yw-edit]').forEach(b=>b.addEventListener('click',()=>open(JSON.parse(b.dataset.ywEdit))));
dialog.querySelectorAll('[data-yw-close]').forEach(b=>b.addEventListener('click',()=>dialog.close()));
dialog.querySelector('[data-yw-add-delivery]').addEventListener('click',()=>row());
function fillSupplier(overwrite=true){
 const key=norm(form.elements.namedItem('supplier').value);
 const supplier=suppliers.find(s=>norm(s.name)===key);
 if(supplier){
  for(const k of ['contact','address','phone','email']){
   const field=form.elements.namedItem(k);if(overwrite||!field.value)field.value=supplier[k]||'';
  }
  appliedSupplier=key;
 }else if(appliedSupplier&&key!==appliedSupplier&&overwrite){
  for(const k of ['contact','address','phone','email'])form.elements.namedItem(k).value='';
  appliedSupplier='';
 }
}
form.elements.namedItem('supplier').addEventListener('input',()=>fillSupplier());
form.elements.namedItem('supplier').addEventListener('change',()=>fillSupplier());
form.elements.namedItem('yarn').addEventListener('input',e=>e.target.setCustomValidity(''));
form.addEventListener('submit',async e=>{
 e.preventDefault();if(submitting)return;
 const yarn=form.elements.namedItem('yarn'),list=document.getElementById('yw-yarns');
 if(![...list.options].some(o=>yarnKey(o.value)===yarnKey(yarn.value))){e.preventDefault();yarn.setCustomValidity('Dodaj tę przędzę do kartoteki przyciskiem „+ Nowa przędza”.');yarn.reportValidity();return;}
 const rows=[...schedule.children].map(r=>Object.fromEntries(['kind','packages','size','threads','meters','unitKg','container','kg','eta','info'].map(k=>{
  const field=r.querySelector('[data-'+k+']');return [k,field.disabled?'':field.value];
 })));
 form.elements.namedItem('schedule').value=JSON.stringify(rows);
 submitting=true;saveButton.disabled=true;saveButton.textContent='Zapisywanie…';saveError.hidden=true;
 try{
  const response=await fetch(form.action,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(new FormData(form))});
  const target=new URL(response.url,location.href);
  if(target.pathname==='/login')throw Error('Sesja wygasła. Zaloguj się ponownie w osobnej karcie. Dane zamówienia pozostają w oknie.');
  if(!response.ok){
   const page=new DOMParser().parseFromString(await response.text(),'text/html');
   throw Error(page.querySelector('main .notice')?.textContent?.trim()||'Nie udało się zapisać zamówienia. Spróbuj ponownie.');
  }
  if(!response.redirected)throw Error('Serwer nie potwierdził zapisu. Sprawdź listę zamówień przed ponowną próbą.');
  location.assign(target.href);
 }catch(error){
  resetSubmission();saveError.textContent=error.message==='Failed to fetch'?'Brak połączenia z serwerem. Dane pozostały w oknie. Sprawdź listę przed ponowną próbą.':error.message;
  saveError.hidden=false;
 }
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
