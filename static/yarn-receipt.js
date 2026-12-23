(()=>{
'use strict';
const dialog=document.querySelector('[data-yw-receipt-dialog]');if(!dialog)return;
const form=dialog.querySelector('[data-receipt-form]'),orders=JSON.parse(dialog.querySelector('[data-receipt-orders]').value);
const check=dialog.querySelector('[data-receipt-check]'),result=dialog.querySelector('[data-check-result]');
const confirm=dialog.querySelector('[data-confirm-differences]'),complete=dialog.querySelector('[data-complete-order]');
const save=dialog.querySelector('[data-save-receipt]'),el=name=>form.elements.namedItem(name);
let timer,revision=0,submitting=false;
function token(){
 if(!globalThis.crypto?.getRandomValues)return;
 const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;
 const h=[...b].map(n=>n.toString(16).padStart(2,'0')).join('');el('submission_token').value=[h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');
}
function fillOrder(){
 const o=orders.find(o=>String(o.id)===el('order_id').value);
 for(const name of ['supplier','yarn','price_value'])el(name).value=o?.[name]??'';
 el('currency').value=o?.currency||'EUR';
 const plan=o?.schedule||[],first=plan[0];
 el('kind').value=first?.kind==='tarczówki'?'tarczówki':first?'kopsy':'tarczówki';
 el('size').value=first?.size||'';
 const pieces=plan.length&&plan.every(s=>s.kind===first.kind&&s.kind!=='kontenery');
 el('qty').value=pieces?Math.max(0,plan.reduce((n,s)=>n+Number(s.packages||0),0)-o.receivedQty)||'':'';
 el('kg').value='';el('confirm_differences').checked=false;el('complete').checked=false;
 refresh();
}
async function compare(){
 const response=await fetch('/magazyn-przedzy/receipt-check',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(new FormData(form))});
 const data=await response.json();if(!response.ok)throw Error(data.error||'Nie udało się sprawdzić dostawy.');return data;
}
function show(data){
 result.replaceChildren();
 for(const message of data.notes||[]){const p=document.createElement('p');p.textContent=message;result.append(p);}
 for(const message of data.differences||[]){const p=document.createElement('p');p.className='yw-receipt-warning';p.textContent=message;result.append(p);}
 const different=Boolean(data.differences?.length);confirm.hidden=!different;el('confirm_differences').required=different;
 if(!different)el('confirm_differences').checked=false;
}
function refresh(){
 clearTimeout(timer);const current=++revision,linked=Boolean(el('order_id').value);
 check.hidden=!linked;complete.hidden=!linked;confirm.hidden=true;el('confirm_differences').required=false;el('confirm_differences').checked=false;
 if(!linked)return;
 result.textContent='Sprawdzanie…';
 timer=setTimeout(async()=>{try{const data=await compare();if(current===revision)show(data);}catch(e){if(current===revision)result.textContent=e.message;}},180);
}
function open(id=''){
 form.reset();submitting=false;save.disabled=false;save.textContent='Przyjmij dostawę';token();
 el('owner').value=dialog.dataset.initialOwner==='all'?'Marand':dialog.dataset.initialOwner||'Marand';el('order_id').value=String(id||'');fillOrder();dialog.showModal();
}
document.querySelectorAll('[data-open-receipt]').forEach(b=>b.addEventListener('click',()=>open(b.dataset.orderId||'')));
dialog.querySelectorAll('[data-close-receipt]').forEach(b=>b.addEventListener('click',()=>dialog.close()));
el('order_id').addEventListener('change',fillOrder);
form.addEventListener('input',e=>{if(!['order_id','confirm_differences','complete'].includes(e.target.name))refresh();});
form.addEventListener('change',e=>{if(!['order_id','confirm_differences'].includes(e.target.name))refresh();});
form.addEventListener('submit',async e=>{
 e.preventDefault();if(submitting)return;submitting=true;save.disabled=true;save.textContent='Sprawdzanie…';clearTimeout(timer);++revision;
 try{
  if(el('order_id').value){const data=await compare();show(data);if(data.differences.length&&!el('confirm_differences').checked){el('confirm_differences').reportValidity();return;}}
  save.textContent='Zapisywanie…';form.submit();return;
 }catch(err){result.textContent=err.message;check.hidden=false;}
 finally{if(save.textContent!=='Zapisywanie…'){submitting=false;save.disabled=false;save.textContent='Przyjmij dostawę';}}
});
if(dialog.dataset.autoOpen==='1')open(dialog.dataset.initialOrder);
})();
