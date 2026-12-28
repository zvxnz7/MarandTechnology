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
 const lots=issueDialog.querySelector('[data-issue-lots]');
 const normalize=v=>String(v||'').toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l');
 const selected=()=>stock.find(s=>String(s.id)===party.value);
 function showAvailable(){
  const s=selected();
  const unit=s&&number(s.available_qty)>0?(number(s.available_kg)/number(s.available_qty)).toLocaleString('pl-PL',{minimumFractionDigits:1,maximumFractionDigits:3})+' kg/szt.':'';
  available.textContent=s?[s.available_qty+' szt.',number(s.available_kg).toLocaleString('pl-PL',{maximumFractionDigits:3})+' kg',unit,s.location].filter(Boolean).join(' · '):'—';
  qty.max=s?String(s.available_qty):'';kg.max=s?String(Math.max(number(s.available_kg),roundMass(number(s.available_kg)))):'';
 }
 function selectParty(id){
  if(party.value!==String(id)){party.value=String(id);qty.value='';kg.value='';}
  search.setCustomValidity('');
  lots.querySelectorAll('[data-lot-id]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.lotId===party.value)));
  showAvailable();
 }
 function parties(id=''){
  lots.replaceChildren();
  const words=normalize(search.value).trim().split(/\s+/).filter(Boolean);
  const matches=stock.filter(s=>(owner.value==='all'||s.owner===owner.value)&&
   words.every(w=>normalize([s.yarn,s.supplier,s.owner,s.lot,s.size,s.location].join(' ')).includes(w)));
  for(const s of matches){
   const button=document.createElement('button');button.type='button';button.className='yw-issue-lot';
   button.dataset.lotId=String(s.id);button.setAttribute('aria-pressed','false');
   const title=document.createElement('strong');title.textContent=s.yarn;
   const detail=document.createElement('span');detail.textContent=[s.owner,s.supplier,s.lot?'LOT '+s.lot:'Bez LOT',s.size,s.location].filter(Boolean).join(' · ');
   const amount=document.createElement('span');amount.className='yw-issue-lot-amount';
   const unit=number(s.available_kg)/number(s.available_qty);
   amount.textContent=s.available_qty+' szt. · '+number(s.available_kg).toLocaleString('pl-PL',{maximumFractionDigits:3})+' kg · '+unit.toLocaleString('pl-PL',{minimumFractionDigits:1,maximumFractionDigits:1})+' kg/szt.';
   button.append(title,detail,amount);button.addEventListener('click',()=>selectParty(s.id));lots.append(button);
  }
  if(!matches.length){const empty=document.createElement('p');empty.textContent='Brak partii pasujących do wyszukiwania.';lots.append(empty);}
  selectParty(matches.some(s=>String(s.id)===String(id))?String(id):'');
  count.textContent='Znaleziono partii: '+matches.length;lots.scrollTop=0;
 }
 function weight(){
  const s=selected(),count=number(qty.value),total=number(s?.available_kg),pieces=number(s?.available_qty);
  kg.value=s&&count>0&&count<=pieces&&pieces>0?roundMass(count===pieces?total:count*total/pieces):'';
 }
 function roundMass(value){return (Math.round((value+Number.EPSILON)*10)/10).toFixed(1);}
 function formatMass(){if(kg.value!==''&&Number.isFinite(number(kg.value)))kg.value=roundMass(number(kg.value));}
 function open(id=''){
  form.reset();
  const owners=[...new Set(stock.map(s=>s.owner).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pl'));
  owner.replaceChildren(new Option('Wszyscy','all'),...owners.map(x=>new Option(x,x)));
  const chosen=stock.find(s=>String(s.id)===String(id));
  owner.value=chosen?.owner||'all';search.value='';
  parties(chosen?.id);issueDialog.showModal();
  const active=lots.querySelector('[aria-pressed="true"]');
  if(active)lots.scrollTop+=active.getBoundingClientRect().top-lots.getBoundingClientRect().top;
 }
 owner.addEventListener('change',()=>{parties();qty.value='';kg.value='';});
 search.addEventListener('input',()=>{search.setCustomValidity('');parties(party.value);});
 form.addEventListener('submit',e=>{
  formatMass();
  if(!party.value){e.preventDefault();search.setCustomValidity('Wybierz partię z listy.');search.reportValidity();}
  else {const button=form.querySelector('button[type="submit"],button.primary');if(button)button.disabled=true;}
 });
 globalThis.addEventListener?.('pageshow',()=>{const button=form.querySelector('button[type="submit"],button.primary');if(button)button.disabled=false;});
 qty.addEventListener('input',weight);
 qty.addEventListener('change',weight);
 kg.addEventListener('change',formatMass);
 el('purpose').addEventListener('change',weight);
 document.querySelectorAll('[data-yw-open-issue]').forEach(b=>b.addEventListener('click',()=>open()));
 issueDialog.openIssue=open;
}
function updateEdit(){
 if(!editDialog)return;
 const form=editDialog.querySelector('form'),el=n=>form.elements.namedItem(n);
 const beam=el('kind').value==='tarczówki';
 editDialog.querySelectorAll('[data-edit-beam]').forEach(row=>{row.hidden=!beam;row.querySelectorAll('input,select').forEach(input=>input.disabled=!beam);});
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
 el('version').value=s.version||'';el('delivery_version').value=s.delivery_version||'';
 const description=dialog.querySelector('[data-stock-description]');
 if(description)description.textContent=[s.yarn,s.supplier,s.owner,s.lot,s.size].filter(Boolean).join(' · ');
 if(action==='edit'){
  const stockEdit=s.edit_scope==='stock';
  el('edit_scope').value=stockEdit?'stock':'';
  dialog.querySelector('h2').textContent=stockEdit?'Edytuj stan':'Korekta dostawy';
  const extra=dialog.querySelector('[data-delivery-only]');extra.hidden=!s.delivery_id;
  extra.querySelectorAll('input,select').forEach(x=>x.disabled=!s.delivery_id);
  for(const name of ['yarn','supplier','owner','lot','kind','qty','kg','date','location','threads','size','meters','note','wz','price_value','currency']){
   if(el(name))el(name).value=name==='date'?isoDate(s[name]):name==='kind'?(s.package_kind==='container'||['container','kontenery'].includes(s[name])?'container':['beam','beams','tarczówki'].includes(s[name])?'tarczówki':'kopsy'):s[name]??'';
  }
  if(stockEdit){el('qty').value=s.available_qty;el('kg').value=s.available_kg;}
  el('qty').closest('tr').querySelector('th').textContent=stockEdit?'Dostępna ilość':'Ilość';
  el('kg').closest('tr').querySelector('th').textContent=stockEdit?'Dostępna masa [kg]':'Masa łączna [kg]';
  updateEdit();
 }
 dialog.showModal();
}));
document.querySelectorAll('[data-stock-close]').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));
})();
