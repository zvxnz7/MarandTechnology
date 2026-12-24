(()=>{
'use strict';
document.querySelectorAll('[data-move-action]').forEach(button=>button.addEventListener('click',()=>{
 const move=JSON.parse(button.dataset.move),dialog=document.querySelector('[data-move-dialog="'+button.dataset.moveAction+'"]');
 if(!dialog)return;
 const form=dialog.querySelector('form');form.reset();
 for(const name of ['id','qty','kg','date','purpose','destination','note']){
  const field=form.elements.namedItem(name);if(field)field.value=move[name]??'';
 }
 dialog.querySelector('[data-move-description]').textContent=[move.yarn,move.owner,move.lot].filter(Boolean).join(' · ');
 dialog.showModal();
}));
document.querySelectorAll('[data-move-close]').forEach(button=>button.addEventListener('click',()=>button.closest('dialog').close()));
})();
