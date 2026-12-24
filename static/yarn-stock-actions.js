(()=>{
'use strict';
const dialogs=new Map([...document.querySelectorAll('[data-stock-dialog]')].map(d=>[d.dataset.stockDialog,d]));
const number=v=>Number(String(v??'').replace(',','.'));
function isoDate(v){
 const s=String(v||''),m=s.match(/^(\d{2})[./-](\d{2})[./-](\d{4}|\d{2})$/);
 return m?((m[3].length===2?(Number(m[3])>=70?'19':'20'):'')+m[3])+'-'+m[2]+'-'+m[1]:s.slice(0,10);
}
const editDialog=dialogs.get('edit');
const issueDialog=dialogs.get('send');
if(issueDialog){
 const form=issueDialog.querySelector('form'),el=n=>form.elements.namedItem(n);
 const stock=JSON.parse(issueDialog.querySelector('[data-issue-stock-data]').value);
 const owner=el('owner_filter'),party=el('stock_id'),qty=el('qty'),kg=el('kg');
 const available=issueDialog.querySelector('[data-issue-available]');
 const search=issueDialog.querySelector('[data-issue-search]'),count=issueDialog.querySelector('[data-issue-count]');
 const normalize=v=>String(v||'').toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l');
 const selected=()=>stock.find(s=>String(s.id)===party.value);
 function showAvailable(){
  const s=selected();
  available.textContent=s?[s.available_qty+' szt.',number(s.available_kg).toLocaleString('pl-PL',{maximumFractionDigits:3})+' kg',s.location].filter(Boolean).join(' · '):'—';
  qty.max=s?String(s.available_qty):'';kg.max=s?String(s.available_kg):'';
 }
 function parties(id=''){
  party.replaceChildren(new Option('Wybierz partię',''));
  const words=normalize(search.value).trim().split(/\s+/).filter(w=>w.length>=2);
  const matches=stock.filter(s=>(owner.value==='all'||s.owner===owner.value)&&
   words.every(w=>normalize([s.yarn,s.supplier,s.owner,s.lot,s.size,s.location].join(' ')).includes(w)));
  for(const s of matches){
   const label=[s.supplier,s.yarn,s.lot,s.size,s.meters?s.meters+' m':'',s.available_qty+' szt.',s.location].filter(Boolean).join(' · ');
   party.add(new Option(label,String(s.id)));
  }
  party.value=matches.some(s=>String(s.id)===String(id))?String(id):'';
  count.textContent='Znaleziono partii: '+matches.length;showAvailable();
 }
 function weight(){
  const s=selected(),count=number(qty.value),total=number(s?.available_kg),pieces=number(s?.available_qty);
  kg.value=s&&count>0&&count<=pieces&&(s.kind==='kopsy'||count===pieces)?String(count===pieces?total:Math.round(count*total/pieces*1000)/1000):'';
 }
 function open(id=''){
  form.reset();
  const owners=[...new Set(stock.map(s=>s.owner).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pl'));
  owner.replaceChildren(new Option('Wszyscy','all'),...owners.map(x=>new Option(x,x)));
  const chosen=stock.find(s=>String(s.id)===String(id));
  owner.value=chosen?.owner||'all';search.value='';
  parties(chosen?.id);issueDialog.showModal();
 }
 owner.addEventListener('change',()=>{parties();qty.value='';kg.value='';});
 search.addEventListener('input',()=>{const id=party.value;parties(id);if(!party.value){qty.value='';kg.value='';}});
 party.addEventListener('change',()=>{qty.value='';kg.value='';showAvailable();});
 qty.addEventListener('input',weight);
 document.querySelectorAll('[data-yw-open-issue]').forEach(b=>b.addEventListener('click',()=>open()));
 issueDialog.openIssue=open;
}
function updateEdit(){
 if(!editDialog)return;
 const form=editDialog.querySelector('form'),el=n=>form.elements.namedItem(n);
 const beam=el('kind').value==='tarczówki';
 editDialog.querySelectorAll('[data-edit-beam]').forEach(row=>row.hidden=!beam);
 const qty=number(el('qty').value),kg=number(el('kg').value);
 editDialog.querySelector('[data-edit-unit]').textContent=qty>0&&kg>0?(kg/qty).toLocaleString('pl-PL',{minimumFractionDigits:1,maximumFractionDigits:1,useGrouping:false})+' kg':'—';
}
if(editDialog){
 editDialog.addEventListener('input',updateEdit);
 editDialog.addEventListener('change',updateEdit);
}
document.querySelectorAll('[data-yw-stock-action]').forEach(button=>button.addEventListener('click',()=>{
 const action=button.dataset.ywStockAction,dialog=dialogs.get(action),s=JSON.parse(button.dataset.ywStock);
 if(!dialog)return;
 if(action==='send'){dialog.openIssue(s.id);return;}
 const form=dialog.querySelector('form');form.reset();
 const el=n=>form.elements.namedItem(n);
 el('id').value=s.id;el('stock_id').value=s.id;el('delivery_id').value=s.delivery_id||'';
 const description=dialog.querySelector('[data-stock-description]');
 if(description)description.textContent=[s.yarn,s.supplier,s.owner,s.lot,s.size].filter(Boolean).join(' · ');
 if(action==='edit'){
  const extra=dialog.querySelector('[data-delivery-only]');extra.hidden=!s.delivery_id;
  extra.querySelectorAll('input,select').forEach(x=>x.disabled=!s.delivery_id);
  for(const name of ['yarn','supplier','owner','lot','kind','qty','kg','date','location','threads','size','meters','note','wz','price_value','currency']){
   if(el(name))el(name).value=name==='date'?isoDate(s[name]):name==='kind'?(s.package_kind==='container'||['container','kontenery'].includes(s[name])?'container':['beam','beams','tarczówki'].includes(s[name])?'tarczówki':'kopsy'):s[name]??'';
  }
  updateEdit();
 }
 dialog.showModal();
}));
document.querySelectorAll('[data-stock-close]').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));
})();
