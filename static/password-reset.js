(()=>{
'use strict';
const token=location.hash.slice(1),section=document.querySelector('[data-reset-confirm]');
if(!section||!/^[A-Za-z0-9_-]{43}$/.test(token))return;
section.querySelector('[name="token"]').value=token;
document.querySelector('.login > form')?.setAttribute('hidden','');
section.hidden=false;
history.replaceState(null,'',location.pathname);
})();
