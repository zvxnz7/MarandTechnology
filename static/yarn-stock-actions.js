(()=>{
'use strict';
const dialogs=new Map([...document.querySelectorAll('[data-stock-dialog]')].map(d=>[d.dataset.stockDialog,d]));
const number=v=>Number(String(v??'').replace(',','.'));
function isoDate(v){
 const s=String(v||''),m=s.match(/^(\d{2})[./-](\d{2})[./-](\d{4}|\d{2})$/);
 return m?((m[3].length===2?(Number(m[3])>=70?'19':'20'):'')+m[3])+'-'+m[2]+'-'+m[1]:s.slice(0,10);
}
const editDialog=dialogs.get('edit');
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
 if(action==='send'){
  const qty=el('qty'),kg=el('kg');
  const calculate=()=>{
   const count=number(qty.value),available=number(s.available_qty),weight=number(s.available_kg);
   if(['kopsy','cone','cones'].includes(s.kind)&&count>0&&available>0)
    kg.value=String(Math.round(count*weight/available*1000)/1000);
  };
  qty.oninput=calculate;
 }
 dialog.showModal();
}));
document.querySelectorAll('[data-stock-close]').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));
})();
