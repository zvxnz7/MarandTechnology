(()=>{
'use strict';
const filters=document.querySelector('[data-delivery-filters]');if(!filters)return;
const rows=[...document.querySelectorAll('[data-delivery-row]')];
function apply(){
 const year=filters.querySelector('[data-delivery-filter="year"]').value,month=filters.querySelector('[data-delivery-filter="month"]').value;
 for(const row of rows)row.hidden=Boolean(year&&row.dataset.year!==year||month&&row.dataset.month!==month);
}
filters.addEventListener('change',apply);apply();
})();
