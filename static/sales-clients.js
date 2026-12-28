'use strict';
(()=>{
 const dialog=document.querySelector('[data-client-editor]');if(!dialog)return;
 const form=dialog.querySelector('form');
 document.querySelector('[data-client-new]').addEventListener('click',()=>{form.reset();form.elements.id.value='';dialog.showModal();});
 document.querySelectorAll('[data-client-edit]').forEach(button=>button.addEventListener('click',()=>{
  const c=JSON.parse(button.dataset.clientEdit);form.elements.id.value=c.id;
  for(const key of ['company','contact','address','phone','email'])form.elements[key].value=(key==='company'?c.name:c[key])||'';
  dialog.showModal();
 }));
 const norm=v=>String(v).toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l');
 document.querySelector('[data-client-search]').addEventListener('input',event=>{
  const q=norm(event.target.value.trim());
  document.querySelectorAll('[data-client-row]').forEach(row=>row.hidden=q.length>=2&&!norm(row.dataset.search).includes(q));
 });
})();
