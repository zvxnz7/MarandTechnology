(()=>{
'use strict';
const createDialog=document.querySelector('[data-plan-create-dialog]'),create=document.querySelector('[data-plan-create]');
const stocks=JSON.parse(document.querySelector('[data-plan-stocks]')?.value||'[]');
const number=v=>Number(String(v??'').replace(',','.'));
const normalize=v=>String(v||'').toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l');
const mass=n=>number(n).toLocaleString('pl-PL',{minimumFractionDigits:1,maximumFractionDigits:1});
function field(label,key,list='',type='text'){
 const wrap=document.createElement('label');wrap.append(label+' ');
 const input=document.createElement('input');input.type=type;input.dataset.key=key;
 if(list)input.setAttribute('list',list);
 if(type==='number'){input.min='0.001';input.step='any';}
 wrap.append(input);return wrap;
}
function removeButton(row,afterRemove=()=>{}){
 const button=document.createElement('button');button.type='button';button.textContent='Usuń';
 button.addEventListener('click',()=>{row.remove();afterRemove();});row.append(button);
}
document.querySelectorAll('[data-plan-close]').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));
if(create){
 const host=create.querySelector('[data-plan-lines]');
 const owner=create.querySelector('[data-plan-owner]'),search=create.querySelector('[data-plan-search]'),available=create.querySelector('[data-plan-available]');
 let limits=new Map();
 const owners=[...new Set(stocks.filter(s=>s.qty>0&&s.kg>0).map(s=>s.owner).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pl'));
 owner.append(new Option('Wszyscy','all'),...owners.map(x=>new Option(x,x)));
 function budget(stock){return limits.get(String(stock.id))||stock;}
 function stockForLine(l){return stocks.find(s=>s.id===l.stock_id)||{id:l.stock_id??'legacy-'+l.id,yarn:l.yarn,lot:'',owner:l.source_label||'',qty:0,kg:0};}
 function openPlan(plan=null){
  create.reset();host.replaceChildren();limits=new Map();create.querySelector('[data-plan-error]').hidden=true;
  create.setAttribute('action','/magazyn-przedzy/plans/'+(plan?'edit':'create'));
  create.elements.plan_id.value=plan?.id||'';create.elements.version.value=plan?.version||'';
  createDialog.querySelector('h2').textContent=plan?'Edytuj plan wydania':'Zaplanuj wydanie';
  create.querySelector('button.primary').textContent=plan?'Zapisz zmiany':'Zapisz plan';
  if(plan){
   create.elements.recipient.value=String(plan.recipient);
   for(const l of plan.lines){
    const stock=stockForLine(l);
    const key=String(stock.id),prior=limits.get(key)||{qty:0,kg:0,plannedQty:0,plannedKg:0};
    prior.qty=stock.qty+(prior.issuedQty||0)+l.issued_qty;prior.kg=stock.kg+(prior.issuedKg||0)+l.issued_kg;
    prior.issuedQty=(prior.issuedQty||0)+l.issued_qty;prior.issuedKg=(prior.issuedKg||0)+l.issued_kg;
    prior.plannedQty+=l.qty||0;prior.plannedKg+=l.kg||0;limits.set(key,prior);
   }
   for(const limit of limits.values()){limit.qty=Math.max(limit.qty,limit.plannedQty);limit.kg=Math.max(limit.kg,limit.plannedKg);}
   for(const l of plan.lines)add(stockForLine(l),l);
  }
  parties();createDialog.showModal();
 }
 document.querySelector('[data-plan-open-create]')?.addEventListener('click',()=>openPlan());
 document.querySelectorAll('[data-plan-edit]').forEach(b=>b.addEventListener('click',()=>openPlan(JSON.parse(b.dataset.planEdit))));
 function syncSelected(){
  const counts=new Map();for(const row of host.children)counts.set(row.dataset.stockId,(counts.get(row.dataset.stockId)||0)+1);
  available.querySelectorAll('[data-plan-stock-id]').forEach(button=>{
   const count=counts.get(button.dataset.planStockId)||0;
   button.dataset.selected=String(count>0);
   button.querySelector('.yw-issue-lot-amount').textContent=button.dataset.amount+(count?' · Wybrano ('+count+') · Dodaj kolejne':' · Dodaj');
  });
 }
 function add(stock,values=null){
  const row=document.createElement('div');row.className='yw-plan-entry';
  row.dataset.stockId=stock.id;
  if(values)row.dataset.lineId=values.id;
  const title=document.createElement('strong');title.className='yw-plan-entry-title';
  title.textContent=[stock.yarn,stock.owner,stock.lot?'LOT '+stock.lot:'Bez LOT',stock.size].filter(Boolean).join(' · ');
  const purposeLabel=document.createElement('label');purposeLabel.append('Rodzaj wydania');
  const purpose=document.createElement('select');purpose.dataset.key='purpose';
  purpose.append(new Option('Snucie','Snucie'),new Option('Na maszynę','Osnowy'));purposeLabel.append(purpose);
  const noteLabel=document.createElement('label');noteLabel.className='yw-plan-note';noteLabel.append('Dodatkowe informacje');
  const note=document.createElement('textarea');note.dataset.key='note';note.maxLength=1000;note.rows=2;noteLabel.append(note);
  row.append(title,purposeLabel,field('Maszyna / miejsce','machine'),noteLabel,field('Sztuki (opcjonalnie)','qty','','number'),field('Masa [kg] (opcjonalnie)','kg','','number'));
  const machine=row.querySelector('[data-key="machine"]'),qty=row.querySelector('[data-key="qty"]'),kg=row.querySelector('[data-key="kg"]');
  const previous=host.lastElementChild;
  if(values){machine.value=values.machine;purpose.value=values.purpose;note.value=values.note||'';qty.value=values.qty??'';kg.value=values.kg??'';}
  else if(previous){machine.value=previous.querySelector('[data-key="machine"]').value;purpose.value=previous.querySelector('[data-key="purpose"]').value;}
  const max=budget(stock),unit=stock.qty>0?stock.kg/stock.qty:values?.qty>0?(values.kg||0)/values.qty:0;
  machine.required=true;qty.step='1';qty.min='1';qty.max=String(max.qty);kg.max=String(Math.round((max.kg+Number.EPSILON)*10)/10);
  qty.addEventListener('input',()=>{const n=number(qty.value);kg.value=n>0&&n<=max.qty&&unit>0?(n*unit).toFixed(1):'';});
  kg.addEventListener('change',()=>{if(kg.value)kg.value=number(kg.value).toFixed(1);});
  removeButton(row,syncSelected);host.append(row);syncSelected();
 }
 function parties(){
  available.replaceChildren();
  const words=normalize(search.value).trim().split(/\s+/).filter(Boolean);
  const matches=stocks.filter(s=>s.qty>0&&s.kg>0&&(owner.value==='all'||s.owner===owner.value)&&words.every(w=>normalize([s.yarn,s.supplier,s.owner,s.lot,s.size,s.location].join(' ')).includes(w)));
  for(const s of matches){
   const button=document.createElement('button');button.type='button';button.className='yw-issue-lot';
   const title=document.createElement('strong');title.textContent=s.yarn;
   const detail=document.createElement('span');detail.textContent=[s.owner,s.supplier,s.lot?'LOT '+s.lot:'Bez LOT',s.size,s.location].filter(Boolean).join(' · ');
   button.dataset.planStockId=String(s.id);button.dataset.amount=s.qty+' szt. · '+mass(s.kg)+' kg · '+mass(s.kg/s.qty)+' kg/szt.';
   const amount=document.createElement('span');amount.className='yw-issue-lot-amount';
   button.append(title,detail,amount);button.addEventListener('click',()=>add(s));available.append(button);
  }
  if(!matches.length){const empty=document.createElement('p');empty.textContent='Brak pasujących partii.';available.append(empty);}
  syncSelected();
  create.querySelector('[data-plan-count]').textContent='Znaleziono partii: '+matches.length;
 }
 owner.addEventListener('change',parties);search.addEventListener('input',parties);parties();
 create.addEventListener('submit',event=>{
  if(!host.children.length){event.preventDefault();search.setCustomValidity('Wybierz przynajmniej jedną partię.');search.reportValidity();search.setCustomValidity('');return;}
  const used=new Map(),error=create.querySelector('[data-plan-error]');
  for(const row of host.children){
   const id=row.dataset.stockId,s=limits.get(id)||stocks.find(x=>String(x.id)===id),total=used.get(id)||{qty:0,kg:0};
   total.qty+=number(row.querySelector('[data-key="qty"]').value);total.kg+=number(row.querySelector('[data-key="kg"]').value);used.set(id,total);
   if(total.qty>s.qty||total.kg>Math.round((s.kg+Number.EPSILON)*10)/10+0.001){
    event.preventDefault();error.textContent='Plan przekracza dostępny stan jednej z wybranych partii.';error.hidden=false;return;
   }
  }
  error.hidden=true;
  create.elements.lines.value=JSON.stringify([...host.children].map(row=>({line_id:row.dataset.lineId||null,stock_id:row.dataset.stockId.startsWith('legacy-')?null:row.dataset.stockId,...Object.fromEntries([...row.querySelectorAll('[data-key]')].map(i=>[i.dataset.key,i.value]))})));
  create.querySelector('button.primary').disabled=true;
 });
}
const deleteDialog=document.querySelector('[data-plan-delete-dialog]'),deleteForm=document.querySelector('[data-plan-delete-form]');
document.querySelectorAll('[data-plan-delete]').forEach(b=>b.addEventListener('click',()=>{
 deleteForm.elements.plan_id.value=b.dataset.planDelete;deleteForm.elements.version.value=b.dataset.version;deleteDialog.showModal();
}));
const issueDialog=document.querySelector('[data-plan-issue-dialog]'),issue=document.querySelector('[data-plan-issue]');
if(issue){
 const host=issue.querySelector('[data-lot-lines]');let yarn='';
 function add(preferred='',remaining=''){
  const row=document.createElement('div');row.className='yw-plan-entry';
  const label=document.createElement('label');label.textContent='LOT ';
  const select=document.createElement('select');select.dataset.key='stock_id';select.required=true;
  select.append(new Option('Wybierz LOT',''));
  stocks.filter(s=>s.yarn===yarn&&s.qty>0&&s.kg>0).forEach(s=>select.append(new Option([s.lot,s.owner,s.qty+' szt.',Number(s.kg).toLocaleString('pl-PL',{maximumFractionDigits:1})+' kg'].join(' · '),s.id)));
  label.append(select);row.append(label,field('Sztuki','qty','','number'),field('Rzeczywista masa [kg]','kg','','number'));
  const qty=row.querySelector('[data-key="qty"]'),kg=row.querySelector('[data-key="kg"]');
  qty.step='1';qty.min='1';qty.required=true;kg.required=true;
  function weight(){
   const stock=stocks.find(s=>String(s.id)===select.value),n=Number(qty.value);
   kg.value=stock&&n>0&&n<=stock.qty?(n*stock.kg/stock.qty).toFixed(1):'';
   qty.max=stock?String(stock.qty):'';
  }
  select.addEventListener('change',weight);qty.addEventListener('input',weight);
  kg.addEventListener('change',()=>{if(kg.value)kg.value=Number(kg.value).toFixed(1);});
  if(preferred&&[...select.options].some(o=>o.value===String(preferred))){
   select.value=String(preferred);const stock=stocks.find(s=>String(s.id)===select.value),n=number(remaining);
   if(n>0&&n<=stock.qty)qty.value=String(n);weight();
  }
  removeButton(row);host.append(row);
 }
 document.querySelectorAll('[data-plan-open-issue]').forEach(b=>b.addEventListener('click',()=>{
  issue.reset();host.replaceChildren();yarn=b.dataset.yarn;
  issue.elements.plan_id.value=b.dataset.planId;issue.elements.line_id.value=b.dataset.lineId;
  issue.querySelector('[data-plan-description]').textContent=b.dataset.yarn+' → '+b.dataset.machine;
  add(b.dataset.stockId,b.dataset.remaining);issueDialog.showModal();
 }));
 issue.querySelector('[data-add-lot]').addEventListener('click',()=>add());
 issue.addEventListener('submit',event=>{
  if(!host.children.length){event.preventDefault();return;}
  issue.elements.lots.value=JSON.stringify([...host.children].map(row=>Object.fromEntries([...row.querySelectorAll('[data-key]')].map(i=>[i.dataset.key,i.value]))));
  issue.querySelector('button.primary').disabled=true;
 });
}
})();
