(()=>{
'use strict';
const norm=v=>String(v||'').toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l');
const filters=document.querySelector('[data-wj-filters]'),rows=[...document.querySelectorAll('[data-wj-row]')];
if(filters){
 const search=filters.querySelector('[data-wj-search]'),family=filters.querySelector('[data-wj-family]'),yarn=filters.querySelector('[data-wj-yarn]');
 const original=[...yarn.options].map(o=>[o.value,o.textContent]);
 const apply=()=>{
  const words=norm(search.value).trim().split(/\s+/).filter(Boolean);let count=0;
  for(const row of rows){
   row.hidden=!( (!family.value||row.dataset.family===family.value)&&(!yarn.value||row.dataset.yarn===yarn.value)&&words.every(w=>norm(row.dataset.search).includes(w)) );
   if(!row.hidden)count++;
  }
  filters.querySelector('[data-wj-count]').textContent='Pozycje: '+count;
  const totals=document.querySelector('[data-wj-totals]');
  if(totals){
   const visible=rows.filter(r=>!r.hidden),qty=visible.reduce((n,r)=>n+Number(r.dataset.qty),0);
   const kg=visible.reduce((n,r)=>n+Number(r.dataset.kg||0),0),unknown=visible.filter(r=>r.dataset.kg==='').length;
   const strong=document.createElement('strong');strong.textContent=kg.toLocaleString('pl-PL',{maximumFractionDigits:3})+' kg';
   totals.replaceChildren(strong,document.createTextNode(' · '+qty.toLocaleString('pl-PL')+' szpul'+(unknown?' · bez podanej masy: '+unknown:'')));
  }
  const empty=document.querySelector('[data-wj-empty]');if(empty)empty.hidden=!!count;
 };
 const changeFamily=()=>{
  const previous=yarn.value;
  const allowed=new Set(rows.filter(r=>!family.value||r.dataset.family===family.value).map(r=>r.dataset.yarn));
  yarn.replaceChildren(...original.filter(([v])=>!v||allowed.has(v)).map(([v,t])=>new Option(t,v)));
  yarn.value=allowed.has(previous)?previous:'';apply();
 };
 search.addEventListener('input',apply);family.addEventListener('change',changeFamily);yarn.addEventListener('change',apply);
 filters.querySelector('[data-wj-clear]').addEventListener('click',()=>{search.value='';family.value='';yarn.value='';changeFamily();});
 let column=0,direction=-1;
 document.querySelectorAll('[data-wj-sort]').forEach(button=>button.addEventListener('click',()=>{
  const next=Number(button.dataset.wjSort);direction=next===column?-direction:1;column=next;
  const body=document.querySelector('.wj-table tbody');
  rows.sort((a,b)=>{
   const av=JSON.parse(a.dataset.sort)[column]??'',bv=JSON.parse(b.dataset.sort)[column]??'';
   return direction*(typeof av==='number'&&typeof bv==='number'?av-bv:String(av).localeCompare(String(bv),'pl',{numeric:true}));
  });
  body.append(...rows);
  document.querySelectorAll('[data-wj-sort]').forEach(b=>{
   const active=Number(b.dataset.wjSort)===column;
   b.closest('th').setAttribute('aria-sort',active?(direction===1?'ascending':'descending'):'none');
   b.querySelector('span').textContent=active?(direction===1?'↑':'↓'):'↕';
  });
 }));
 apply();
}
const save=document.querySelector('[data-wj-dialog="save"]'),issue=document.querySelector('[data-wj-dialog="issue"]'),archive=document.querySelector('[data-wj-dialog="archive"]');
if(save&&issue){
 const sf=save.querySelector('form'),f=issue.querySelector('form'),el=(form,n)=>form.elements.namedItem(n);
 const stock=JSON.parse(issue.querySelector('[data-wj-stock]').value);
 const search=issue.querySelector('[data-wj-issue-search]'),lots=issue.querySelector('[data-wj-issue-lots]'),description=issue.querySelector('[data-wj-description]');
 const selected=()=>stock.find(s=>String(s.id)===el(f,'id').value);
 const mass=()=>{
  const s=selected(),qty=Number(el(f,'qty').value);
  el(f,'kg').value=s&&s.kg!=null&&qty>0&&qty<=s.qty?String(qty===s.qty?s.kg:Math.round(s.kg*qty/s.qty*1000)/1000):'';
 };
 const show=id=>{
  const s=stock.find(s=>String(s.id)===String(id));el(f,'id').value=s?.id||'';el(f,'version').value=s?.version||'';
  el(f,'qty').value='';el(f,'qty').max=s?.qty||'';el(f,'kg').required=s?.kg!=null;
  description.textContent=s?[s.yarn,s.lot?'LOT '+s.lot:'Bez LOT',s.qty+' szpul',s.kg==null?'Masa nieznana':s.kg+' kg',s.circumference?'Obwód '+s.circumference+' cm':'',s.location].filter(Boolean).join(' · '):'Brak wybranej partii.';
  lots.querySelectorAll('[data-wj-lot-id]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.wjLotId===String(s?.id))));
  mass();
 };
 const options=id=>{
  const words=norm(search.value).trim().split(/\s+/).filter(Boolean);
  const matches=stock.filter(s=>words.every(w=>norm([s.yarn,s.lot,s.location,s.size,s.circumference].join(' ')).includes(w)));
  lots.replaceChildren();
  for(const s of matches){
   const b=document.createElement('button');b.type='button';b.className='yw-issue-lot';b.dataset.wjLotId=String(s.id);
   const title=document.createElement('strong');title.textContent=s.yarn;
   const detail=document.createElement('span');detail.textContent=[s.lot?'LOT '+s.lot:'Bez LOT',s.size,s.circumference?'Obwód '+s.circumference+' cm':'',s.location].filter(Boolean).join(' · ');
   const amount=document.createElement('span');amount.className='yw-issue-lot-amount';amount.textContent=s.qty+' szpul · '+(s.kg==null?'masa nieznana':Number(s.kg).toLocaleString('pl-PL')+' kg');
   b.append(title,detail,amount);b.addEventListener('click',()=>show(s.id));lots.append(b);
  }
  if(!matches.length){const p=document.createElement('p');p.textContent='Brak pasujących wyklejek.';lots.append(p);}
  show(matches.some(s=>String(s.id)===String(id))?id:'');lots.scrollTop=0;
 };
 const openIssue=id=>{f.reset();search.value='';options(id);issue.showModal();};
 search.addEventListener('input',()=>options(el(f,'id').value));
 el(f,'qty').addEventListener('input',mass);
 document.querySelectorAll('[data-wj-action]').forEach(b=>b.addEventListener('click',()=>{
  const action=b.dataset.wjAction,s=b.dataset.wjRecord?JSON.parse(b.dataset.wjRecord):null;
  if(action==='issue'){openIssue(s?.id);return;}
  if(action==='delete'||action==='restore'){
   const af=archive.querySelector('form'),restoring=action==='restore';
   af.action='/magazyn-przedzy/wyklejki/'+(restoring?'restore':'delete');
   el(af,'id').value=s.id;el(af,'version').value=s.version;
   archive.querySelector('h2').textContent=restoring?'Przywróć wyklejkę':'Usuń wyklejkę';
   archive.querySelector('[data-wj-archive-description]').textContent=[s.yarn,s.lot?'LOT '+s.lot:'Bez LOT',s.qty+' szpul',s.location].filter(Boolean).join(' · ')+(restoring?' — wpis wróci do stanów.':' — wpis trafi do Usuniętych. Historia wydań pozostanie.');
   af.querySelector('button.primary').textContent=restoring?'Potwierdź przywrócenie':'Potwierdź usunięcie';
   archive.showModal();return;
  }
  if(action==='undo'){
   if(!confirm('Cofnąć wydanie '+s.yarn+' ('+s.qty+' szpul)?'))return;
   const form=document.createElement('form');form.method='post';form.action='/magazyn-przedzy/wyklejki/undo';
   for(const [name,value] of Object.entries({csrf:el(sf,'csrf').value,id:s.id})){
    const input=document.createElement('input');input.type='hidden';input.name=name;input.value=value;form.append(input);
   }
   document.body.append(form);form.submit();return;
  }
  sf.reset();
  for(const name of ['id','version','yarn','lot','qty','size','ends','kg','circumference','date','location','note']){
   if(s)el(sf,name).value=s[name]??'';
  }
  if(!s)el(sf,'qty').value='1';
  save.querySelector('h2').textContent=s?'Edytuj wyklejkę':'Nowa wyklejka';save.showModal();
 }));
 document.querySelectorAll('[data-wj-close]').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));
 const forms=[sf,f,archive.querySelector('form')];
 f.addEventListener('submit',e=>{if(!el(f,'id').value){e.preventDefault();search.focus();description.textContent='Wybierz partię wyklejki.';}});
 for(const form of forms)form.addEventListener('submit',e=>{if(e.defaultPrevented)return;const b=form.querySelector('button.primary');if(b)b.disabled=true;});
 addEventListener('pageshow',()=>{for(const form of forms)form.querySelector('button.primary').disabled=false;});
}
const panel=document.querySelector('[data-wj-import]');
if(panel){
 const file=panel.querySelector('[data-wj-files]'),preview=panel.querySelector('[data-wj-preview]'),apply=panel.querySelector('[data-wj-apply]'),result=panel.querySelector('[data-wj-result]');
 let verified=false,busy=false;
 const encode=f=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve({name:f.name,file_base64:String(reader.result).split(',')[1]});reader.onerror=reject;reader.readAsDataURL(f);});
 async function run(commit){
  if(busy||commit&&!verified)return;
  if(!file.files.length){result.textContent='Wybierz najpierw pliki ODS.';return;}
  const selected=[...file.files];
  if(selected.length>30||selected.some(f=>f.size>6*1024*1024)||selected.reduce((a,f)=>a+f.size,0)>17*1024*1024){result.textContent='Za dużo plików lub przekroczony limit rozmiaru.';return;}
  busy=true;file.disabled=preview.disabled=apply.disabled=true;result.textContent='Sprawdzanie…';
  try{
   const files=await Promise.all(selected.map(encode));
   const response=await fetch('/magazyn-przedzy/wyklejki/import',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({csrf:panel.querySelector('[data-wj-csrf]').value,files,apply:commit?'1':''})});
   const data=await response.json().catch(()=>{throw Error('Serwer nie zwrócił odpowiedzi importu. Odśwież stronę i sprawdź sesję.');});if(!response.ok||!data.ok)throw Error(data.error||'Błąd importu.');
   result.textContent=(commit?'Dodano: ':'Do dodania: ')+data.added+' · Istniejące: '+data.existing+' · Pominięte: '+data.skipped;
   verified=!commit;apply.hidden=commit||!data.added;
   if(commit){const link=document.createElement('a');link.href='/magazyn-przedzy/wyklejki';link.textContent=' Odśwież stan wyklejek';result.append(link);}
  }catch(e){result.textContent=e.message||'Błąd odczytu pliku.';verified=false;apply.hidden=true;}
  finally{busy=false;file.disabled=preview.disabled=apply.disabled=false;}
 }
 file.addEventListener('change',()=>{verified=false;apply.hidden=true;result.textContent=file.files.length?'Wybrano plików: '+file.files.length:'';});
 preview.addEventListener('click',()=>run(false));apply.addEventListener('click',()=>run(true));
}
})();
