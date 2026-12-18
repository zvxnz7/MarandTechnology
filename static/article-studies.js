'use strict';
document.querySelectorAll('[data-study-form]').forEach(form=>{
  const body=form.querySelector('[data-study-rows]');
  function average(row){
    const values=[...row.querySelectorAll('[data-study-value]')].map(i=>i.value.trim()).filter(Boolean)
      .map(s=>/^[+-]?(?:\d+(?:[,.]\d+)?|[,.]\d+)$/.test(s)?Number(s.replace(',','.')):NaN)
      .filter(n=>Number.isFinite(n)&&Math.abs(n)<=1e12);
    row.querySelector('[data-study-average]').textContent=values.length
      ?(values.reduce((a,b)=>a+b,0)/values.length).toLocaleString('pl-PL',{maximumFractionDigits:4}):'—';
  }
  form.addEventListener('input',event=>{
    if(event.target.matches('[data-study-value]'))average(event.target.closest('[data-study-row]'));
  });
  form.querySelector('[data-study-add]').addEventListener('click',()=>{
    const indexes=[...body.querySelectorAll('[name^="parameter_"]')].map(i=>Number(i.name.split('_')[1]));
    if(indexes.length>=100)return;
    const index=Math.max(-1,...indexes)+1;
    const row=form.querySelector('[data-study-template]').content.firstElementChild.cloneNode(true);
    row.querySelectorAll('[name]').forEach(input=>{input.name=input.name.replace(/_0(?=_|$)/,'_'+index);});
    body.append(row);
    row.querySelector('input').focus();
  });
  body.addEventListener('click',event=>{
    const button=event.target.closest('[data-study-remove]');
    if(button)button.closest('[data-study-row]').remove();
  });
});
