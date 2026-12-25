(()=>{
'use strict';
const create=document.querySelector('[data-plan-create]');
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
if(create){
 const host=create.querySelector('[data-plan-lines]');
 function add(){
  const row=document.createElement('div');row.className='yw-form';
  row.append(field('Przędza','yarn','plan-yarns'),field('Maszyna','machine'),field('Sztuki (opcjonalnie)','qty','','number'),field('kg (opcjonalnie)','kg','','number'));
  row.querySelector('[data-key="yarn"]').required=true;row.querySelector('[data-key="machine"]').required=true;
  removeButton(row);host.append(row);
 }
 add();create.querySelector('[data-add-plan-line]').addEventListener('click',add);
 create.addEventListener('submit',event=>{
  if(!host.children.length){event.preventDefault();return;}
  create.elements.lines.value=JSON.stringify([...host.children].map(row=>Object.fromEntries([...row.querySelectorAll('input')].map(i=>[i.dataset.key,i.value]))));
 });
}
const stocks=JSON.parse(document.querySelector('[data-plan-stocks]')?.value||'[]');
document.querySelectorAll('[data-plan-issue]').forEach(form=>{
 const host=form.querySelector('[data-lot-lines]'),yarn=form.dataset.yarn;
 function add(){
  const row=document.createElement('div');row.className='yw-form';
  const label=document.createElement('label');label.textContent='LOT ';
  const select=document.createElement('select');select.dataset.key='stock_id';select.required=true;
  select.append(new Option('Wybierz LOT',''));
  stocks.filter(s=>s.yarn===yarn).forEach(s=>select.append(new Option([s.lot,s.owner,s.qty+' szt.',s.kg+' kg'].join(' · '),s.id)));
  label.append(select);row.append(label,field('Sztuki','qty','','number'),field('Rzeczywista masa kg','kg','','number'));
  row.querySelector('[data-key="qty"]').step='1';row.querySelector('[data-key="qty"]').min='1';
  row.querySelectorAll('input').forEach(i=>i.required=true);
  removeButton(row);host.append(row);
 }
 add();form.querySelector('[data-add-lot]').addEventListener('click',add);
 form.addEventListener('submit',event=>{
  if(!host.children.length){event.preventDefault();return;}
  form.elements.lots.value=JSON.stringify([...host.children].map(row=>Object.fromEntries([...row.querySelectorAll('[data-key]')].map(i=>[i.dataset.key,i.value]))));
  form.querySelector('button.primary').disabled=true;
 });
});
})();
