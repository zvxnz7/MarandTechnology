(()=>{
'use strict';
document.querySelectorAll('[data-yarn-import]').forEach(input=>{
 input.addEventListener('change',async()=>{
  const target=input.form.elements.seed;
  target.value='';
  if(input.files[0]){try{target.value=await input.files[0].text();input.setCustomValidity('');}catch{input.setCustomValidity('Nie można odczytać pliku.');}}
 });
});

const filter=document.querySelector('[data-yw-filter]');
if(filter){
 const rows=[...document.querySelectorAll('[data-yw-row]')];
 const totals=document.querySelector('[data-yw-totals]');
 const indicator=document.querySelector('[data-yw-group-indicator]');
 const group=filter.elements.group;
 const norm=v=>String(v||'').toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l').trim();
 const fmt=n=>n.toLocaleString('pl-PL',{maximumFractionDigits:3});
 function refreshYarns(){
  const {owner,family,yarn}=filter.elements;
  const names=[...new Set(rows.filter(r=>(owner.value==='all'||r.dataset.owner===owner.value)&&(!family.value||r.dataset.family===family.value)).map(r=>r.dataset.yarn))].sort((a,b)=>a.localeCompare(b,'pl'));
  const selected=yarn.value;
  yarn.replaceChildren(new Option('Wszystkie artykuły',''),...names.map(name=>new Option(name,name)));
  yarn.value=names.includes(selected)?selected:'';
 }
 function apply(){
  const {owner,family,yarn,q}=filter.elements;
  let kg=0,kops=0,bream=0;
  for(const row of rows){
   const d=row.dataset;
   const show=(owner.value==='all'||d.owner===owner.value)&&(!family.value||d.family===family.value)&&(!yarn.value||d.yarn===yarn.value)&&(!group.value||d.group===group.value)&&(!q.value||norm(d.search).includes(norm(q.value)));
   row.hidden=!show;
   if(show){kg+=Number(d.kg);if(d.kind==='kopsy')kops+=Number(d.qty);if(d.kind==='tarczówki')bream+=Number(d.qty);}
  }
  totals.querySelector('[data-kg]').textContent=fmt(kg)+' kg';
  totals.querySelector('[data-kops]').textContent=fmt(kops)+' kopsów';
  totals.querySelector('[data-bream]').textContent=fmt(bream)+' tarczówek';
  if(indicator){indicator.hidden=!group.value;indicator.querySelector('[data-yw-group-label]').textContent=group.value.replace(/^name:/,'');}
 }
 const update=()=>{refreshYarns();apply();};
 document.addEventListener('click',e=>{
  const link=e.target.closest('[data-yw-group-link]');
  if(link&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey&&e.button===0){
   e.preventDefault();group.value=link.dataset.ywGroupLink;filter.elements.yarn.value='';filter.elements.q.value='';update();
  }
  if(e.target.closest('[data-yw-clear-group]')){group.value='';update();}
 });
 filter.addEventListener('change',e=>{if(['owner','family','yarn'].includes(e.target.name))group.value='';});
 filter.addEventListener('input',update);
 filter.addEventListener('change',update);
 filter.addEventListener('submit',e=>{e.preventDefault();apply();});
 update();
}


document.querySelectorAll('[data-yw-parties]').forEach(parties=>{
 const owner=parties.form.elements.owner_filter;
 function refresh(){
  for(const option of parties.options){
   const visible=option.dataset.owner===owner.value;
   option.hidden=!visible;option.disabled=!visible;
  }
  const first=[...parties.options].find(option=>!option.disabled);
  parties.value=first?first.value:'';
 }
 const form=parties.form,qty=form.elements.qty,kg=form.elements.kg;
 function calculateWeight(){
  const option=parties.selectedOptions[0];
  if(!option||option.dataset.kind!=='kopsy'){kg.value='';return;}
  const count=Number(qty.value),available=Number(option.dataset.qty),weight=Number(option.dataset.kg);
  kg.value=count>0&&available>0?String(Math.round(count*weight/available*1000)/1000):'';
 }
 owner.addEventListener('change',()=>{refresh();calculateWeight();});
 parties.addEventListener('change',calculateWeight);
 qty.addEventListener('input',calculateWeight);
 refresh();
});
})();
