(()=>{
'use strict';
document.querySelectorAll('[data-yarn-import]').forEach(input=>{
 input.addEventListener('change',async()=>{
  const target=input.form.elements.seed;
  target.value='';
  if(input.files[0]){try{target.value=await input.files[0].text();input.setCustomValidity('');}catch{input.setCustomValidity('Nie moĹĽna odczytaÄ‡ pliku.');}}
 });
});

const filter=document.querySelector('[data-yw-filter]');
if(filter){
 const rows=[...document.querySelectorAll('[data-yw-row]')];
 const totals=document.querySelector('[data-yw-totals]');
 const norm=v=>String(v||'').toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/Ĺ‚/g,'l').trim();
 const fmt=n=>n.toLocaleString('pl-PL',{maximumFractionDigits:3});
 function apply(){
  const {owner,family,yarn,q}=filter.elements;
  let kg=0,kops=0,bream=0;
  for(const row of rows){
   const d=row.dataset;
   const show=(owner.value==='all'||d.owner===owner.value)&&(!family.value||d.family===family.value)&&(!yarn.value||d.yarn===yarn.value)&&(!q.value||norm(d.search).includes(norm(q.value)));
   row.hidden=!show;
   if(show){kg+=Number(d.kg);if(d.kind==='kopsy')kops+=Number(d.qty);if(d.kind==='tarczĂłwki')bream+=Number(d.qty);}
  }
  totals.querySelector('[data-kg]').textContent=fmt(kg)+' kg';
  totals.querySelector('[data-kops]').textContent=fmt(kops)+' kopsĂłw';
  totals.querySelector('[data-bream]').textContent=fmt(bream)+' tarczĂłwek';
 }
 filter.addEventListener('input',apply);
 filter.addEventListener('change',apply);
 filter.addEventListener('submit',e=>{e.preventDefault();apply();});
 apply();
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
