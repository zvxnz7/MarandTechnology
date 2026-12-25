(()=>{
'use strict';
document.querySelectorAll('[data-move-action]').forEach(button=>button.addEventListener('click',()=>{
 const move=JSON.parse(button.dataset.move),dialog=document.querySelector('[data-move-dialog="'+button.dataset.moveAction+'"]');
 if(!dialog)return;
 const form=dialog.querySelector('form');form.reset();
 const ownerRow=dialog.querySelector('[data-move-owner]');
 if(ownerRow){
  ownerRow.hidden=Boolean(move.stock_id);const owner=form.elements.namedItem('owner');owner.disabled=Boolean(move.stock_id);
  if(move.owner&&![...owner.options].some(o=>o.value===move.owner))owner.add(new Option(move.owner,move.owner));
 }
 for(const name of ['id','version','qty','kg','date','owner','purpose','destination','note']){
  const field=form.elements.namedItem(name);if(field)field.value=move[name]??'';
 }
 dialog.querySelector('[data-move-description]').textContent=[move.yarn,move.owner,move.lot].filter(Boolean).join(' · ');
 dialog.showModal();
}));
document.querySelectorAll('[data-move-close]').forEach(button=>button.addEventListener('click',()=>button.closest('dialog').close()));
})();
