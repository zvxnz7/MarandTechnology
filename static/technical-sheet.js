'use strict';
(()=>{
 const sheet=document.querySelector('.sheet'),showEmpty=document.querySelector('[data-sheet-show-empty]');
 const custom=document.querySelector('[data-sheet-custom]'),rows=custom?.querySelector('[data-sheet-custom-rows]');
 const en=document.documentElement.lang==='en';
 document.querySelector('[data-sheet-add]')?.addEventListener('click',()=>{
  if(!rows)return;
  custom.hidden=false;
  const entry=document.createElement('div');entry.className='sheet-custom-entry';
  const row=document.createElement('div');row.className='sheet-metric';
  const labels=en?['Parameter','Value','Tolerance']:['Parametr','Wartość','Tolerancja'];
  for(const label of labels){
   const cell=document.createElement('div');cell.contentEditable='true';cell.setAttribute('role','textbox');
   cell.setAttribute('aria-label',label);cell.dataset.placeholder=label;row.append(cell);
  }
  const remove=document.createElement('button');remove.type='button';remove.className='sheet-custom-remove';remove.textContent='×';remove.title=en?'Remove parameter':'Usuń parametr';
  remove.addEventListener('click',()=>{entry.remove();if(!rows.children.length)custom.hidden=true;});
  entry.append(row,remove);rows.append(entry);row.firstElementChild.focus();
 });
 const filled=el=>Boolean(el?.textContent.trim().replace(/^[—–-]+$/,''));
 const prepare=()=>{
  sheet.querySelectorAll('[data-print-empty]').forEach(el=>el.removeAttribute('data-print-empty'));
  sheet.classList.toggle('sheet-omit-empty',!showEmpty?.checked);
  sheet.querySelectorAll('.sheet-row,.sheet-metric:not(.sheet-metric-head),.sheet-blank,.sheet-extra').forEach(el=>{
   const empty=el.matches('.sheet-row')?!filled(el.querySelector('[contenteditable]')):
    el.matches('.sheet-metric')?![...el.querySelectorAll('[contenteditable]')].some(filled):!filled(el);
   if(empty)el.dataset.printEmpty='true';
  });
  sheet.querySelectorAll('.sheet-custom-entry').forEach(el=>{if(![...el.querySelectorAll('[contenteditable]')].some(filled))el.dataset.printEmpty='true';});
  sheet.querySelectorAll('section').forEach(el=>{
   const fields=[...el.querySelectorAll('[contenteditable]')];
   if(fields.length&&!fields.some(filled))el.dataset.printEmpty='true';
  });
 };
 window.addEventListener('beforeprint',prepare);
 window.addEventListener('afterprint',()=>{
  sheet.classList.remove('sheet-omit-empty');sheet.querySelectorAll('[data-print-empty]').forEach(el=>el.removeAttribute('data-print-empty'));
 });
 document.querySelector('[data-sheet-print]')?.addEventListener('click',()=>window.print());
})();