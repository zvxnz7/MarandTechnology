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
 const norm=v=>String(v||'').toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l').trim();
 const fmt=n=>n.toLocaleString('pl-PL',{maximumFractionDigits:3});
 function apply(){
  const {owner,family,yarn,q}=filter.elements;
  let kg=0,kops=0,bream=0;
  for(const row of rows){
   const d=row.dataset;
   const show=(owner.value==='all'||d.owner===owner.value)&&(!family.value||d.family===family.value)&&(!yarn.value||d.yarn===yarn.value)&&(!q.value||norm(d.search).includes(norm(q.value)));
   row.hidden=!show;
   if(show){kg+=Number(d.kg);if(d.kind==='kopsy')kops+=Number(d.qty);if(d.kind==='tarczówki')bream+=Number(d.qty);}
  }
  totals.querySelector('[data-kg]').textContent=fmt(kg)+' kg';
  totals.querySelector('[data-kops]').textContent=fmt(kops)+' kopsów';
  totals.querySelector('[data-bream]').textContent=fmt(bream)+' tarczówek';
 }
 filter.addEventListener('input',apply);
 filter.addEventListener('change',apply);
 filter.addEventListener('submit',e=>{e.preventDefault();apply();});
 apply();
}

})();
