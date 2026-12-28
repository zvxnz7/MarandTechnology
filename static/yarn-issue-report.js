'use strict';
(()=>{
 const form=document.querySelector('[data-yarn-issue-report]');if(!form)return;
 const year=form.querySelector('[data-report-year]'),month=form.querySelector('[data-report-month]');
 const from=form.elements.from,to=form.elements.to;
 function applyPeriod(){
  if(!year.value||month.value==='custom')return;
  const y=year.value,m=month.value;
  if(m==='all'){from.value=y+'-01-01';to.value=y+'-12-31';return;}
  const last=new Date(Date.UTC(Number(y),Number(m),0)).getUTCDate();
  from.value=y+'-'+m+'-01';to.value=y+'-'+m+'-'+last;
 }
 year.addEventListener('change',()=>{if(year.value&&month.value==='custom')month.value='all';applyPeriod();});
 month.addEventListener('change',()=>{
  if(month.value!=='custom'&&!year.value)year.value=[...year.options].find(o=>o.value)?.value||'';
  applyPeriod();
 });
 for(const field of [from,to])field.addEventListener('input',()=>{month.value='custom';});
})();
