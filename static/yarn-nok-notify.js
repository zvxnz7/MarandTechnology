(()=>{
'use strict';
const badge=document.querySelector('[data-yarn-nok-count]');if(!badge)return;
async function refresh(){
 if(document.hidden)return;
 try{
  const response=await fetch('/magazyn-przedzy/nok-count',{cache:'no-store'});
  if(!response.ok)return;
  const {count}=await response.json();
  if(!Number.isInteger(count)||count<0)return;
  badge.textContent='NOK przędzy · '+count;badge.hidden=count===0;
 }catch{}
}
setInterval(refresh,30000);
document.addEventListener('visibilitychange',refresh);
})();
