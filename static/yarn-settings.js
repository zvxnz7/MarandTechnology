'use strict';
(()=>{
const dialog=document.getElementById('yw-link-dialog');
if(dialog){
 const form=dialog.querySelector('[data-yarn-link-form]');
 const search=dialog.querySelector('[data-yarn-choice-search]');
 const choices=[...dialog.querySelectorAll('[data-yarn-choice]')];
 const normalize=v=>String(v||'').toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l').trim();
 let target='';
 function refresh(){
  const query=normalize(search.value);
  for(const choice of choices){
   const assigned=choice.dataset.assigned===target;
   choice.hidden=assigned||(query&&!normalize(choice.dataset.label).includes(query));
  }
  form.querySelector('[data-save-yarn-link]').disabled=!choices.some(c=>c.querySelector('input').checked);
 }
 document.querySelectorAll('[data-choose-yarns]').forEach(button=>button.addEventListener('click',()=>{
  target=button.dataset.chooseYarns;
  form.elements.namedItem('yarn_id').value=target;
  form.elements.namedItem('labels').value='';
  dialog.querySelector('[data-standard-label]').textContent=button.dataset.standardName;
  search.value='';
  choices.forEach(c=>{c.querySelector('input').checked=false;});
  refresh();dialog.showModal();search.focus();
 }));
 search.addEventListener('input',refresh);
 choices.forEach(c=>c.querySelector('input').addEventListener('change',refresh));
 dialog.querySelector('[data-close-yarn-link]').addEventListener('click',()=>dialog.close());
 form.addEventListener('submit',event=>{
  const labels=choices.filter(c=>c.querySelector('input').checked).map(c=>c.dataset.label);
  if(!labels.length){event.preventDefault();return;}
  form.elements.namedItem('labels').value=JSON.stringify(labels);
 });
}
})();
