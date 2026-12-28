(()=>{
'use strict';
const dialog=document.querySelector('[data-yw-receipt-dialog]');if(!dialog)return;
const form=dialog.querySelector('[data-receipt-form]'),orders=JSON.parse(dialog.querySelector('[data-receipt-orders]').value);
const el=name=>form.elements.namedItem(name),save=dialog.querySelector('[data-save-receipt]'),hint=dialog.querySelector('[data-check-result]');
const nokBox=dialog.querySelector('[data-nok-box]'),nokButton=dialog.querySelector('[data-toggle-nok]');
const yarnDialog=document.querySelector('[data-receipt-yarn-dialog]'),yarnForm=yarnDialog.querySelector('form');
let timer,revision=0,submitting=false,autoNok=false;
const number=v=>String(v??'').trim()===''?null:Number(String(v).replace(',','.'));
const fmt=v=>Number.isFinite(v)?v.toLocaleString('pl-PL',{maximumFractionDigits:4}):'—';
const unitFmt=v=>v.toLocaleString('pl-PL',{minimumFractionDigits:1,maximumFractionDigits:1,useGrouping:false});
const order=()=>orders.find(o=>String(o.id)===el('order_id').value);
const packageKind=v=>['kontenery','container','containers'].includes(v)?'container':['kopsy','cone','cones'].includes(v)?'cone':['tarczówki','beam','beams'].includes(v)?'beam':'';
function token(){
 if(!globalThis.crypto?.getRandomValues)return;
 const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;
 const h=[...b].map(n=>n.toString(16).padStart(2,'0')).join('');el('submission_token').value=[h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');
}
function setNok(open){
 el('report_nok').value=open?'1':'0';nokBox.hidden=!open;nokButton.setAttribute('aria-expanded',String(open));
}
function cell(name,value){dialog.querySelector('[data-ordered="'+name+'"]').textContent=value??'—';}
function setOwner(value){
 const owner=el('owner');value=String(value||'Marand').trim();
 let option=[...owner.options].find(x=>x.value.toLocaleLowerCase('pl')===value.toLocaleLowerCase('pl'));
 if(!option){option=new Option(value,value);owner.add(option,owner.querySelector('[value="__new__"]'));}
 owner.value=option.value;updateOwner();
}
function updateOwner(){
 const isNew=el('owner').value==='__new__';
 dialog.querySelector('[data-new-owner]').hidden=!isNew;
 el('owner_new').required=isNew;
}
function fillOrder(){
 const o=order(),s=o?.schedule?.[0],kind=packageKind(s?.kind)||'beam';
 setOwner(o?.owner||((dialog.dataset.initialOwner!=='all'&&dialog.dataset.initialOwner)||'Marand'));
 for(const name of ['supplier','yarn','price_value'])el(name).value=o?.[name]??'';
 const currency=el('currency');currency.querySelectorAll('[data-legacy-currency]').forEach(x=>x.remove());
 if(o?.currency==='GBP'){const option=new Option('GBP','GBP');option.dataset.legacyCurrency='1';currency.append(option);}
 currency.value=o?.currency||'EUR';el('kind').value=kind;
 const size=el('size');size.querySelectorAll('[data-legacy-size]').forEach(x=>x.remove());
 const sizeValue=s?.size||'';
 if(sizeValue&&![...size.options].some(x=>x.value===sizeValue)){const option=new Option(sizeValue,sizeValue);option.dataset.legacySize='1';size.append(option);}
 size.value=sizeValue;el('threads').value=s?.threads||'';el('meters').value=s?.meters||'';
 const total=(o?.schedule||[]).reduce((n,x)=>n+(Number(x.packages)||0),0);
 const pieces=o?.schedule?.length&&o.schedule.every(x=>packageKind(x.kind)===kind&&Number(x.packages)>0)&&kind!=='container';
 el('qty').value=pieces?Math.max(0,total-(o.receivedQty||0))||'':'';
 el('container_qty').value=kind==='container'&&s?String(s.packages||''):'';
 el('kg').value='';el('complete').checked=false;setNok(false);el('nok_comment').value='';
 dialog.querySelector('[data-receipt-subtitle]').textContent=o?'Zamówienie '+o.number+' · '+o.supplier:'Przyjęcie bez zamówienia';
 refresh();
}
function update(){
 const o=order(),kind=el('kind').value,s=o?.schedule?.[0],schedule=o?.schedule||[];
 const total=schedule.reduce((n,x)=>n+(Number(x.packages)||0),0);
 const same=schedule.length&&schedule.every(x=>packageKind(x.kind)===packageKind(s?.kind)&&Number(x.packages)>0);
 const orderedKind=packageKind(s?.kind);
 const orderedQty=same&&orderedKind!=='container'?Math.max(0,total-(o?.receivedQty||0)):null;
 const orderedKg=Number(o?.orderedKg)>0?Number(o.orderedKg):null;
 cell('supplier',o?.supplier);cell('yarn',o?.yarn);cell('kind',orderedKind?{beam:'beams',cone:'cones',container:'containers'}[orderedKind]:null);
 cell('qty',orderedQty===null?null:fmt(orderedQty));cell('containers',orderedKind==='container'&&same?fmt(total):null);
 cell('size',orderedKind==='beam'?s?.size:null);
 cell('threads_meters',[s?.threads,s?.meters].filter(Boolean).join(' / ')||null);
 cell('kg',orderedKg===null?'Nie podano':fmt(orderedKg));
 cell('price',o?.price_value?fmt(number(o.price_value))+' '+o.currency:'Nie podano');
 cell('unit',orderedKg&&orderedQty?unitFmt(orderedKg/total)+' kg':'—');
 const qty=number(el('qty').value),kg=number(el('kg').value);
 dialog.querySelector('[data-unit-weight]').textContent=qty>0&&kg>0?unitFmt(kg/qty)+' kg':'—';
 dialog.querySelectorAll('[data-beam-row]').forEach(x=>x.hidden=kind!=='beam');
 el('threads').disabled=kind!=='beam';
 dialog.querySelector('[data-container-row]').hidden=kind!=='container';
 dialog.querySelector('[data-qty-label]').textContent=kind==='beam'?'Liczba beams':'Liczba conesów';
 el('container_qty').required=kind==='container';
 const complete=dialog.querySelector('[data-complete-order]');
 complete.hidden=!(o&&orderedQty===null&&!orderedKg);
 if(complete.hidden)el('complete').checked=false;
 save.textContent=o&&((orderedQty!==null&&qty!==null&&qty<orderedQty)||(kind==='container'&&!el('complete').checked&&(!orderedKg||kg<orderedKg-(o.receivedKg||0))))?'Przyjmij częściowo':'Przyjmij dostawę';
}
async function compare(){
 const response=await fetch('/magazyn-przedzy/receipt-check',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(new FormData(form))});
 const data=await response.json();if(!response.ok)throw Error(data.error||'Nie udało się sprawdzić dostawy.');return data;
}
function show(data){
 hint.replaceChildren();
 form.querySelectorAll('.yw-field-difference').forEach(x=>x.classList.remove('yw-field-difference'));
 for(const name of data.fields||[]){const input=el(name);if(input)input.classList.add('yw-field-difference');}
 const differences=data.differences||[];autoNok=Boolean(differences.length);
 hint.classList.toggle('has-differences',autoNok);
 for(const message of differences){const p=document.createElement('p');p.textContent=message;hint.append(p);}
 if(autoNok){const p=document.createElement('strong');p.textContent='NOK zostanie zgłoszone automatycznie po przyjęciu.';hint.append(p);}
 else for(const message of data.notes||[]){const p=document.createElement('p');p.textContent=message;hint.append(p);}
}
function refresh(){
 clearTimeout(timer);const current=++revision;update();autoNok=false;hint.replaceChildren();hint.classList.remove('has-differences');
 form.querySelectorAll('.yw-field-difference').forEach(x=>x.classList.remove('yw-field-difference'));
 if(!order())return;
 timer=setTimeout(async()=>{try{const data=await compare();if(current===revision)show(data);}catch(e){if(current===revision)hint.textContent=e.message;}},150);
}
function open(id=''){
 form.reset();submitting=false;save.disabled=false;token();
 const standalone=!id;
 dialog.classList.toggle('is-standalone',standalone);
 el('order_id').closest('label').hidden=standalone;
 dialog.querySelector('[data-price-row]').hidden=standalone;
 nokButton.hidden=standalone;
 el('price_value').disabled=standalone;el('currency').disabled=standalone;
 el('owner').value=dialog.dataset.initialOwner==='all'?'Marand':dialog.dataset.initialOwner||'Marand';
 el('order_id').value=String(id||'');fillOrder();dialog.showModal();
}
document.querySelectorAll('[data-open-receipt]').forEach(b=>b.addEventListener('click',()=>open(b.dataset.orderId||'')));
dialog.querySelectorAll('[data-close-receipt]').forEach(b=>b.addEventListener('click',()=>dialog.close()));
el('order_id').addEventListener('change',fillOrder);
el('owner').addEventListener('change',updateOwner);
dialog.querySelector('[data-receipt-add-yarn]').addEventListener('click',()=>{
 yarnForm.reset();yarnDialog.querySelector('[data-receipt-yarn-message]').textContent='';yarnDialog.showModal();
});
yarnDialog.querySelectorAll('[data-receipt-yarn-close]').forEach(b=>b.addEventListener('click',()=>yarnDialog.close()));
yarnForm.addEventListener('submit',async e=>{
 e.preventDefault();const button=yarnForm.querySelector('button.primary'),message=yarnDialog.querySelector('[data-receipt-yarn-message]');
 if(button.disabled)return;button.disabled=true;
 try{
  const response=await fetch('/magazyn-przedzy/yarn',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(new FormData(yarnForm))});
  if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))throw Error('Nie udało się dodać wzorca. Sprawdź nazwę i sesję.');
  const item=await response.json(),select=el('yarn');
  if(![...select.options].some(o=>o.value===item.label))select.add(new Option(item.label,item.label));
  select.value=item.label;select.dispatchEvent(new Event('change',{bubbles:true}));yarnDialog.close();
 }catch(error){message.textContent=error.message;}finally{button.disabled=false;}
});
nokButton.addEventListener('click',()=>setNok(nokBox.hidden));
form.addEventListener('input',e=>{if(!['order_id','nok_comment','report_nok'].includes(e.target.name))refresh();});
form.addEventListener('change',e=>{if(!['order_id','nok_comment','report_nok'].includes(e.target.name))refresh();});
form.addEventListener('submit',async e=>{
 e.preventDefault();if(submitting)return;submitting=true;save.disabled=true;save.textContent='Sprawdzanie…';clearTimeout(timer);++revision;
 try{
  if(order())show(await compare());
  save.textContent='Zapisywanie…';form.submit();
 }catch(err){hint.textContent=err.message;submitting=false;save.disabled=false;update();}
});
if(dialog.dataset.autoOpen==='1')open(dialog.dataset.initialOrder);
})();
