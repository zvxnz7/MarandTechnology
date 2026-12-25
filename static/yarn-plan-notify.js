(()=>{
'use strict';
const notice=document.querySelector('[data-yarn-plan-count]');
if(!notice)return;
async function refresh(){
 try{
  const response=await fetch('/magazyn-przedzy/plans/count',{cache:'no-store'});
  if(!response.ok)return;
  const {count}=await response.json();
  notice.hidden=!count;notice.textContent='Zaplanowano wydanie przędzy · '+count;
 }catch{}
}
setInterval(refresh,30000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
})();
