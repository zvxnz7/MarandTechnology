'use strict';
(()=>{
 const dialog=document.querySelector('[data-quote-dialog]');if(!dialog)return;
 const form=dialog.querySelector('[data-quote-form]'),clientDialog=document.querySelector('[data-client-dialog]'),clientForm=clientDialog.querySelector('form');
 const initial=JSON.parse(document.querySelector('[data-quote-initial]').value),clients=JSON.parse(document.querySelector('[data-quote-clients]').value);
 const catalog= document.querySelector('[data-catalog-dialog]'),search=catalog.querySelector('[data-quote-client-search]'),results=catalog.querySelector('[data-client-results]'),clientNumber=dialog.querySelector('[data-quote-client-number]');
 const defaults=[['Surowiec','Composition'],['Gramatura','gsm'],['Szerokość','Width'],['Kolor','Colour']];
 const fields=['company','contact','address','phone','email'];
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const norm=v=>String(v||'').trim().toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l');
 const paramLabel=(p,l)=>{
  const label=p[l]||'',key=norm(label);
  if(['gramatura','grammage','gsm'].includes(key))return (l==='en'?'Grammage':'Gramatura')+' [g/m²]';
  if(['szerokosc','width'].includes(key))return (l==='en'?'Width':'Szerokość')+' [cm]';
  return label;
 };
 const trash='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/></svg>';
 let standards=[],custom=[],rows=[],dirty=false,submitted=false,matches=[],active=-1,nextKey=0;
 const blank=()=>({product:'',values:{},price:'',currency:'EUR',unit:'mb'});
 const lang=()=>form.elements.language.value==='en'?'en':'pl';
 const params=()=>[...standards.filter(p=>p.selected),...custom];
 function choose(c){
  form.elements.clientId.value=c?.id||'';
  for(const k of fields)form.elements[k].value=c?.[k]||'';
  clientNumber.textContent=c?c.company+' · '+(c.clientNumber||'Klient wpisany ręcznie') : 'Nie wybrano klienta.';
  closeResults();
 }
 function closeResults(){results.hidden=true;search.setAttribute('aria-expanded','false');search.removeAttribute('aria-activedescendant');active=-1;}
 function highlight(){
  [...results.children].forEach((el,i)=>el.setAttribute('aria-selected',String(i===active)));
  if(active>=0){search.setAttribute('aria-activedescendant','quote-match-'+active);results.children[active]?.scrollIntoView({block:'nearest'});}
 }
 function suggest(){
  const q=norm(search.value);active=-1;
  matches=q.length>=2?clients.filter(c=>norm(c.company+' '+c.clientNumber).includes(q)).slice(0,30):[];
  if(!matches.length){closeResults();return;}
  results.innerHTML=matches.map((c,i)=>`<button type="button" role="option" id="quote-match-${i}" data-match="${i}" aria-selected="false"><strong>${esc(c.company)}</strong><small>${esc(c.clientNumber)}</small></button>`).join('');
  results.hidden=false;search.setAttribute('aria-expanded','true');
 }
 function selectClient(c){
  if(!c)return;
  if(form.elements.id.value&&norm(c.company)!==norm(initial.company)){
   closeResults();window.alert('W edycji istniejącej oferty nie można zmienić firmy.');return;
  }
  choose(c);dirty=true;catalog.close();
 }
 function load(data){
  form.elements.language.value=data.language||'pl';form.elements.date.value=data.date||'';form.elements.notes.value=data.notes||'';
  choose(data.company?{...data,id:data.clientId,clientNumber:clients.find(c=>String(c.id)===String(data.clientId))?.clientNumber}:null);
  standards=defaults.map(([pl,en],i)=>({key:'std'+i,pl,en,selected:false}));custom=[];
  const existing=data.params||[];
  for(const p of existing){
   const std=standards.find(s=>!s.selected&&(norm(p.pl||p.label)===norm(s.pl)||norm(p.en||p.label)===norm(s.en)));
   const entry={key:p.key,pl:p.pl??p.label??'',en:p.en??p.label??''};
   if(std)Object.assign(std,entry,{selected:true});else custom.push(entry);
  }
  if(!existing.length&&!form.elements.id.value)standards.forEach(p=>p.selected=true);
  rows=data.rows?.length?data.rows.map(r=>({...r,values:{...r.values}})):[blank()];render();
 }
 function render(){
  const l=lang(),activeParams=params();
  dialog.querySelector('[data-standard-params]').innerHTML=standards.map((p,i)=>`<label class="quote-param-choice"><input type="checkbox" data-standard="${i}" ${p.selected?'checked':''} ${!p.selected&&activeParams.length>=30?'disabled':''}><span>${esc(paramLabel(p,l))}</span></label>`).join('');
  dialog.querySelector('[data-quote-params]').innerHTML=custom.map((p,i)=>`<div class="quote-param"><input aria-label="Nazwa dodatkowego parametru" data-param-index="${i}" value="${esc(p[l])}" placeholder="Nazwa dodatkowego parametru"><button type="button" class="quote-icon" data-remove-param="${i}" title="Usuń parametr" aria-label="Usuń parametr">${trash}</button></div>`).join('');
  dialog.querySelector('[data-add-param]').disabled=activeParams.length>=30;dialog.querySelector('[data-add-row]').disabled=rows.length>=100;
  const labels=l==='en'?['Product','Net price','Currency','Unit']:['Artykuł','Cena netto','Waluta','J.m.'];
  const field=(label,control)=>`<label>${esc(label)}${control}</label>`;
  const input=(i,key,v,extra='')=>`<input data-row="${i}" data-field="${key}" value="${esc(v)}" ${extra}>`;
  dialog.querySelector('[data-quote-items]').innerHTML=rows.map((r,i)=>`<section class="quote-item"><div class="quote-item-head"><strong>${l==='en'?'Item':'Pozycja'} ${i+1}</strong><button type="button" class="quote-icon" data-remove-row="${i}" title="Usuń artykuł" aria-label="Usuń artykuł">${trash}</button></div><div class="quote-item-fields">${field(labels[0],input(i,'product',r.product))}${activeParams.map(p=>field(paramLabel(p,l),`<input data-row="${i}" data-value="${esc(p.key)}" value="${esc(r.values[p.key])}">`)).join('')}${field(labels[1],input(i,'price',r.price,'inputmode="decimal"'))}${field(labels[2],`<select data-row="${i}" data-field="currency">${['EUR','PLN','USD','GBP'].map(c=>`<option ${c===r.currency?'selected':''}>${c}</option>`).join('')}</select>`)}${field(labels[3],input(i,'unit',r.unit,'list="quote-units"'))}</div></section>`).join('');
 }
 const units=document.createElement('datalist');units.id='quote-units';units.innerHTML=['mb','m²','kg','szt.','linear meter','m2','pcs'].map(u=>`<option value="${esc(u)}"></option>`).join('');dialog.append(units);
 search.addEventListener('input',suggest);
 search.addEventListener('focus',suggest);
 search.addEventListener('keydown',ev=>{
  if(results.hidden)return;
  if(ev.key==='ArrowDown'||ev.key==='ArrowUp'){ev.preventDefault();active=active<0?(ev.key==='ArrowDown'?0:matches.length-1):(active+(ev.key==='ArrowDown'?1:-1)+matches.length)%matches.length;highlight();}
  else if(ev.key==='Enter'&&active>=0){ev.preventDefault();selectClient(matches[active]);}
  else if(ev.key==='Escape'){ev.preventDefault();ev.stopPropagation();closeResults();}
 });
 results.addEventListener('mousedown',ev=>ev.preventDefault());
 results.addEventListener('click',ev=>{const b=ev.target.closest('[data-match]');if(b)selectClient(matches[Number(b.dataset.match)]);});
 catalog.querySelectorAll('[data-catalog-close]').forEach(b=>b.addEventListener('click',()=>catalog.close()));
 catalog.querySelector('[data-catalog-add]').addEventListener('click',()=>{
  catalog.close();openManual(true,search.value.trim());
 });
 function openManual(save=false,query=''){
  clientForm.reset();for(const k of fields)clientForm.elements[k].value=save?'':form.elements[k].value||'';
  if(!clientForm.elements.company.value)clientForm.elements.company.value=query;
  clientForm.elements.saveClient.checked=save;
  clientDialog.querySelector('[data-client-error]').hidden=true;clientDialog.showModal();
 }
 dialog.addEventListener('input',ev=>{
  dirty=true;const t=ev.target,d=t.dataset;
  if(d.paramIndex!==undefined)custom[Number(d.paramIndex)][lang()]=t.value;
  if(d.row!==undefined){const r=rows[Number(d.row)];if(d.field)r[d.field]=t.value;else if(d.value)r.values[d.value]=t.value;}
 });
 dialog.addEventListener('change',ev=>{
  const t=ev.target;
  if(t.dataset.standard!==undefined){standards[Number(t.dataset.standard)].selected=t.checked;dirty=true;render();dialog.querySelector(`[data-standard="${t.dataset.standard}"]`)?.focus();}
  else if(t.name==='language'){dirty=true;render();}
 });
 dialog.addEventListener('click',ev=>{
  const b=ev.target.closest('button');if(!b)return;
  if(b.hasAttribute('data-quote-close')){if(!dirty||window.confirm('Zamknąć formularz bez zapisywania zmian?')){dirty=false;dialog.close();}return;}
  if(b.hasAttribute('data-manual-client')){
   openManual();return;
  }
  if(b.hasAttribute('data-catalog-client')){search.value='';closeResults();catalog.showModal();search.focus();return;}
  if(b.hasAttribute('data-add-param')){custom.push({key:'custom'+(++nextKey),pl:'',en:''});dirty=true;render();dialog.querySelector('[data-quote-params] .quote-param:last-child input')?.focus();}
  if(b.dataset.removeParam!==undefined){custom.splice(Number(b.dataset.removeParam),1);dirty=true;render();}
  if(b.hasAttribute('data-add-row')){rows.push(blank());dirty=true;render();}
  if(b.dataset.removeRow!==undefined){rows.splice(Number(b.dataset.removeRow),1);if(!rows.length)rows.push(blank());dirty=true;render();}
 });
 dialog.addEventListener('cancel',ev=>{if(dirty&&!window.confirm('Zamknąć formularz bez zapisywania zmian?'))ev.preventDefault();else dirty=false;});
 clientDialog.querySelectorAll('[data-client-close]').forEach(b=>b.addEventListener('click',()=>clientDialog.close()));
 clientForm.addEventListener('submit',async ev=>{
  ev.preventDefault();const error=clientDialog.querySelector('[data-client-error]'),button=clientForm.querySelector('[type=submit]');error.hidden=true;
  let c=Object.fromEntries(fields.map(k=>[k,clientForm.elements[k].value.trim()]));
  if(form.elements.id.value&&norm(c.company)!==norm(initial.company)){error.textContent='W edycji istniejącej oferty nie można zmienić firmy.';error.hidden=false;return;}
  if(clientForm.elements.saveClient.checked){
   button.disabled=true;
   try{
    const body=new URLSearchParams(c);body.set('csrf',form.elements.csrf.value);
    const response=await fetch('/sales/quotes/clients',{method:'POST',body});const result=await response.json();
    if(!response.ok)throw Error(result.error||'Nie udało się dodać klienta.');
    c=result;clients.push(c);
   }catch(e){error.textContent=e.message||'Nie udało się dodać klienta.';error.hidden=false;return;}finally{button.disabled=false;}
  }else if(form.elements.clientId.value&&norm(c.company)===norm(form.elements.company.value)){
   c.id=form.elements.clientId.value;c.clientNumber=clients.find(x=>String(x.id)===String(c.id))?.clientNumber;
  }
  choose(c);dirty=true;clientDialog.close();
 });
 form.addEventListener('submit',ev=>{
  if(!form.elements.company.value){ev.preventDefault();window.alert('Wybierz klienta z wyników lub użyj opcji „Klient ręczny”.');return;}
  const ps=params(),l=lang();
  if(ps.some(p=>!p[l].trim())){ev.preventDefault();window.alert('Uzupełnij nazwy parametrów w wybranym języku lub usuń puste parametry.');return;}
  if(rows.some(r=>!r.product.trim()&&[r.price,...Object.values(r.values)].some(v=>String(v||'').trim()))){ev.preventDefault();window.alert('Uzupełnij nazwę artykułu w każdej wypełnionej pozycji.');return;}
  const normalized=ps.map((p,i)=>({key:'p'+i,label:p[l],pl:p.pl,en:p.en}));
  const items=rows.map(r=>({...r,values:Object.fromEntries(ps.map((p,i)=>['p'+i,r.values[p.key]||'']))}));
  const data=Object.fromEntries(new FormData(form));data.params=normalized;data.rows=items;form.elements.payload.value=JSON.stringify(data);submitted=true;
 });
 window.addEventListener('beforeunload',ev=>{if(dirty&&!submitted){ev.preventDefault();ev.returnValue='';}});
 const deleteDialog=document.querySelector('[data-delete-quote-dialog]');
 document.querySelectorAll('[data-delete-quote]').forEach(b=>b.addEventListener('click',()=>{
  deleteDialog.querySelector('[name=id]').value=b.dataset.deleteQuote;deleteDialog.querySelector('[data-delete-number]').textContent=b.dataset.number;deleteDialog.showModal();
 }));
 deleteDialog.querySelectorAll('[data-delete-close]').forEach(b=>b.addEventListener('click',()=>deleteDialog.close()));
 deleteDialog.querySelector('form').addEventListener('submit',ev=>{ev.currentTarget.querySelector('[type=submit],.primary').disabled=true;});
 document.querySelector('[data-quote-new]').addEventListener('click',()=>{
  form.elements.id.value='';form.elements.version.value='';dialog.querySelector('#quote-dialog-title').textContent='Nowa oferta cenowa';
  load({...initial,clientId:'',company:'',contact:'',address:'',phone:'',email:'',notes:'',params:[],rows:[]});dirty=false;submitted=false;dialog.showModal();
 });
 load(initial);if(form.elements.id.value)dialog.showModal();
})();
