(()=>{
'use strict';
const createDialog=document.querySelector('[data-plan-create-dialog]'),create=document.querySelector('[data-plan-create]');
function field(label,key,list='',type='text'){
 const wrap=document.createElement('label');wrap.append(label+' ');
 const input=document.createElement('input');input.type=type;input.dataset.key=key;
 if(list)input.setAttribute('list',list);
 if(type==='number'){input.min='0.001';input.step='any';}
 wrap.append(input);return wrap;
}
function removeButton(row){
 const button=document.createElement('button');button.type='button';button.textContent='Usuń';
 button.addEventListener('click',()=>row.remove());row.append(button);
}
document.querySelector('[data-plan-open-create]')?.addEventListener('click',()=>createDialog.showModal());
document.querySelectorAll('[data-plan-close]').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));
if(create){
 const host=create.querySelector('[data-plan-lines]');
 function add(){
  const row=document.createElement('div');row.className='yw-plan-entry';
  const purposeLabel=document.createElement('label');purposeLabel.append('Rodzaj wydania');
  const purpose=document.createElement('select');purpose.dataset.key='purpose';
  purpose.append(new Option('Na maszynę','Osnowy'),new Option('Snucie','Snucie'));purposeLabel.append(purpose);
  row.append(field('Przędza','yarn','plan-yarns'),field('Maszyna / miejsce','machine'),purposeLabel,field('Sztuki (opcjonalnie)','qty','','number'),field('kg (opcjonalnie)','kg','','number'));
  row.querySelector('[data-key="yarn"]').required=true;row.querySelector('[data-key="machine"]').required=true;
  row.querySelector('[data-key="qty"]').step='1';row.querySelector('[data-key="qty"]').min='1';
  removeButton(row);host.append(row);
 }
 add();create.querySelector('[data-add-plan-line]').addEventListener('click',add);
 create.addEventListener('submit',event=>{
  if(!host.children.length){event.preventDefault();return;}
  create.elements.lines.value=JSON.stringify([...host.children].map(row=>Object.fromEntries([...row.querySelectorAll('[data-key]')].map(i=>[i.dataset.key,i.value]))));
  create.querySelector('button.primary').disabled=true;
 });
}
const issueDialog=document.querySelector('[data-plan-issue-dialog]'),issue=document.querySelector('[data-plan-issue]');
const stocks=JSON.parse(document.querySelector('[data-plan-stocks]')?.value||'[]');
if(issue){
 const host=issue.querySelector('[data-lot-lines]');let yarn='';
 function add(){
  const row=document.createElement('div');row.className='yw-plan-entry';
  const label=document.createElement('label');label.textContent='LOT ';
  const select=document.createElement('select');select.dataset.key='stock_id';select.required=true;
  select.append(new Option('Wybierz LOT',''));
  stocks.filter(s=>s.yarn===yarn).forEach(s=>select.append(new Option([s.lot,s.owner,s.qty+' szt.',Number(s.kg).toLocaleString('pl-PL',{maximumFractionDigits:1})+' kg'].join(' · '),s.id)));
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
  removeButton(row);host.append(row);
 }
 document.querySelectorAll('[data-plan-open-issue]').forEach(b=>b.addEventListener('click',()=>{
  issue.reset();host.replaceChildren();yarn=b.dataset.yarn;
  issue.elements.plan_id.value=b.dataset.planId;issue.elements.line_id.value=b.dataset.lineId;
  issue.querySelector('[data-plan-description]').textContent=b.dataset.yarn+' → '+b.dataset.machine;
  add();issueDialog.showModal();
 }));
 issue.querySelector('[data-add-lot]').addEventListener('click',add);
 issue.addEventListener('submit',event=>{
  if(!host.children.length){event.preventDefault();return;}
  issue.elements.lots.value=JSON.stringify([...host.children].map(row=>Object.fromEntries([...row.querySelectorAll('[data-key]')].map(i=>[i.dataset.key,i.value]))));
  issue.querySelector('button.primary').disabled=true;
 });
}
})();
