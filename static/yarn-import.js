(()=>{
'use strict';
// Restore the current warehouse view after a form redirects back to its tab.
if(typeof location!=='undefined'&&typeof document.addEventListener==='function'){
const filterSelector='[data-yw-filter] input,[data-yw-filter] select,[data-yw-order-filter],[data-yw-order-search],[data-delivery-filter],[data-move-filter]';
const viewKey='marand-yarn-return:'+location.pathname+':'+(new URLSearchParams(location.search).get('tab')||'stock');
document.addEventListener('submit',event=>{
 const form=event.target;
 if(!form.action||!form.action.includes('/magazyn-przedzy/'))return;
 try{
  sessionStorage.setItem(viewKey,JSON.stringify({at:Date.now(),scroll:window.scrollY,values:[...document.querySelectorAll(filterSelector)].map(el=>el.value)}));
 }catch{}
},true);
document.addEventListener('DOMContentLoaded',()=>{
 try{
  const saved=JSON.parse(sessionStorage.getItem(viewKey)||'null');
  if(!saved)return;
  sessionStorage.removeItem(viewKey);
  if(Date.now()-saved.at>120000)return;
  [...document.querySelectorAll(filterSelector)].forEach((el,i)=>{
   if(saved.values[i]===undefined)return;
   el.value=saved.values[i];el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
  });
  requestAnimationFrame(()=>window.scrollTo(0,saved.scroll));
 }catch{}
});
}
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
 const sortButtons=[...document.querySelectorAll('[data-yw-sort]')];
 const collator=new Intl.Collator('pl',{numeric:true,sensitivity:'base'});
 function dateKey(value){
  const s=String(value||'').trim(),iso=s.match(/^(\d{4})-(\d{2})-(\d{2})/),local=s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})$/);
  if(!iso&&!local)return null;
  const year=iso?Number(iso[1]):Number(local[3])+(local[3].length===2?(Number(local[3])>=70?1900:2000):0);
  const month=Number(iso?iso[2]:local[2]),day=Number(iso?iso[3]:local[1]);
  const date=new Date(Date.UTC(year,month-1,day));
  return date.getUTCFullYear()===year&&date.getUTCMonth()===month-1&&date.getUTCDate()===day?date.getTime():null;
 }
 if(rows.length){
  const body=rows[0].parentElement;
  sortButtons.forEach(button=>button.addEventListener('click',()=>{
   const heading=button.closest('th'),key=button.dataset.ywSort;
   const ascending=heading.getAttribute('aria-sort')!=='ascending';
   for(const other of sortButtons){
    other.closest('th').setAttribute('aria-sort',other===button?(ascending?'ascending':'descending'):'none');
    other.querySelector('span').textContent=other===button?(ascending?'↑':'↓'):'↕';
   }
   rows.slice().sort((a,b)=>{
    const av=key==='date'?dateKey(a.dataset.date):String(a.dataset[key]||'').trim()||null;
    const bv=key==='date'?dateKey(b.dataset.date):String(b.dataset[key]||'').trim()||null;
    if(av===null||bv===null)return av===bv?0:av===null?1:-1;
    return (ascending?1:-1)*(key==='date'?av-bv:collator.compare(av,bv));
   }).forEach(row=>body.appendChild(row));
  }));
 }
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
   const show=(owner.value==='all'||d.owner===owner.value)&&(!family.value||d.family===family.value)&&(!yarn.value||d.yarn===yarn.value)&&(!q.value||norm(d.search).includes(norm(q.value)));
   row.hidden=!show;
   if(show){kg+=Number(d.kg);if(d.kind==='kopsy')kops+=Number(d.qty);if(d.kind==='tarczówki')bream+=Number(d.qty);}
  }
  totals.querySelector('[data-kg]').textContent=fmt(kg)+' kg';
  totals.querySelector('[data-kops]').textContent=fmt(kops)+' kopsów';
  totals.querySelector('[data-bream]').textContent=fmt(bream)+' tarczówek';
 }
 const update=()=>{refreshYarns();apply();};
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
const moveTable=document.querySelector('[data-yw-move-table]'),moveFilters=document.querySelector('[data-move-filters]');
if(moveTable&&moveFilters){
 const body=moveTable.tBodies[0],rows=[...body.querySelectorAll('[data-yw-move-row]')];
 const values=new Map(rows.map(row=>[row,JSON.parse(row.dataset.moveValues)]));
 const fields=Object.fromEntries([...moveFilters.querySelectorAll('[data-move-filter]')].map(e=>[e.dataset.moveFilter,e]));
 const buttons=[...moveTable.querySelectorAll('[data-yw-move-sort]')];
 const empty=document.querySelector('[data-move-filter-empty]'),count=moveFilters.querySelector('[data-move-filter-count]');
 const norm=v=>String(v||'').toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l').trim();
 const collator=new Intl.Collator('pl',{numeric:true,sensitivity:'base'});
 function applyMoves(){
  const q=norm(fields.q.value),words=q.length>=2?q.split(/\s+/).filter(Boolean):[];
  let visible=0;
  for(const row of rows){
   const v=values.get(row),date=v.date||'',purpose=row.dataset.movePurpose;
   const show=words.every(w=>norm(v.yarn).includes(w))&&(!fields.purpose.value||purpose===fields.purpose.value)&&
    (!fields.year.value||date.slice(0,4)===fields.year.value)&&(!fields.month.value||date.slice(5,7)===fields.month.value)&&
    (!fields.from.value||date&&date>=fields.from.value)&&(!fields.to.value||date&&date<=fields.to.value);
   row.hidden=!show;if(show)visible++;
  }
  count.textContent='Wydania: '+visible+' / '+rows.length;empty.hidden=visible!==0||rows.length===0;
 }
 for(const button of buttons)button.addEventListener('click',()=>{
  const key=button.dataset.ywMoveSort,heading=button.closest('th'),ascending=heading.getAttribute('aria-sort')!=='ascending';
  for(const other of buttons){
   other.closest('th').setAttribute('aria-sort',other===button?(ascending?'ascending':'descending'):'none');
   other.querySelector('span').textContent=other===button?(ascending?'↑':'↓'):'↕';
  }
  rows.slice().sort((a,b)=>{
   const av=values.get(a)[key]||'',bv=values.get(b)[key]||'';
   if(!av||!bv)return av===bv?0:av?-1:1;
   return (ascending?1:-1)*collator.compare(av,bv);
  }).forEach(row=>body.appendChild(row));
 });
 moveFilters.addEventListener('input',applyMoves);moveFilters.addEventListener('change',applyMoves);
 moveFilters.querySelector('[data-move-filter-clear]').addEventListener('click',()=>{
  Object.values(fields).forEach(field=>field.value='');applyMoves();
 });
 applyMoves();
}
})();
