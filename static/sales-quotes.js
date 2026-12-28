'use strict';
(()=>{
 const dialog=document.querySelector('[data-quote-dialog]');if(!dialog)return;
 const form=dialog.querySelector('[data-quote-form]'),clientDialog=document.querySelector('[data-client-dialog]'),clientForm=clientDialog.querySelector('[data-client-form]');
 const initial=JSON.parse(document.querySelector('[data-quote-initial]').value);
 const clients=JSON.parse(document.querySelector('[data-quote-clients]').value);
 const select=form.querySelector('[data-quote-client-select]'),number=form.querySelector('[data-quote-client-number]');
 const defaults=[['Surowiec','Composition'],['Gramatura','gsm'],['Szerokość','Width'],['Kolor','Colour']];
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const norm=v=>String(v).toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l');
 const trash='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/></svg>';
 const remove=(attr,i,label)=>`<button type="button" class="quote-icon" ${attr}="${i}" title="${label}" aria-label="${label}">${trash}</button>`;
 let params=[],rows=[],dirty=false,submitted=false;
 const blank=()=>({product:'',values:{},price:'',currency:'EUR',unit:'mb'});
 const fields=['contact','address','phone','email'];
 function renderClients(){
  select.innerHTML='<option value="">Wpisz ręcznie</option>'+clients.map(c=>`<option value="${c.id}">${esc(c.clientNumber)} · ${esc(c.company)}</option>`).join('');
  select.value=form.elements.clientId.value||'';
 }
 function choose(c){
  form.elements.clientId.value=c?.id||'';select.value=c?.id||'';
  number.textContent=c?c.clientNumber:'Klient wpisany ręcznie';
  if(c){form.elements.company.value=c.company;for(const k of fields)form.elements[k].value=c[k]||'';}
 }
 function load(data){
  for(const k of ['language','date','company',...fields,'author','authorPhone','authorEmail','notes'])form.elements[k].value=data[k]||'';
  form.elements.clientId.value=data.clientId||'';renderClients();
  number.textContent=clients.find(c=>String(c.id)===String(data.clientId))?.clientNumber||'Klient wpisany ręcznie';
  params=data.params?.length?data.params.map((p,i)=>({key:p.key||'p'+i,pl:p.pl??p.label??'',en:p.en??p.label??''})):defaults.map(([pl,en],i)=>({key:'p'+i,pl,en}));
  rows=data.rows?.length?data.rows.map(r=>({...r,values:{...r.values}})):[blank()];render();
 }
 function render(){
  const lang=form.elements.language.value==='en'?'en':'pl';
  dialog.querySelector('[data-quote-params]').innerHTML=params.map((p,i)=>`<div class="quote-param"><input aria-label="Nazwa parametru" data-param-index="${i}" value="${esc(p[lang])}" placeholder="${lang==='en'?'Nazwa EN':'Nazwa PL'}">${remove('data-remove-param',i,'Usuń parametr')}</div>`).join('');
  dialog.querySelector('[data-add-param]').disabled=params.length>=30;
  dialog.querySelector('[data-add-row]').disabled=rows.length>=100;
  const labels=lang==='en'?['Product','Net price','Currency','Unit']:['Artykuł','Cena netto','Waluta','J.m.'];
  dialog.querySelector('[data-quote-head]').innerHTML='<tr><th>'+labels[0]+'</th>'+params.map(p=>'<th>'+esc(p[lang])+'</th>').join('')+labels.slice(1).map(l=>'<th>'+l+'</th>').join('')+'<th></th></tr>';
  const input=(i,key,v)=>`<input data-row="${i}" data-field="${key}" value="${esc(v)}">`;
  dialog.querySelector('[data-quote-items]').innerHTML=rows.map((r,i)=>`<tr><td>${input(i,'product',r.product)}</td>${params.map(p=>`<td><input data-row="${i}" data-value="${esc(p.key)}" value="${esc(r.values[p.key])}"></td>`).join('')}<td>${input(i,'price',r.price)}</td><td><select data-row="${i}" data-field="currency">${['EUR','PLN','USD','GBP'].map(c=>`<option ${c===r.currency?'selected':''}>${c}</option>`).join('')}</select></td><td><input list="quote-units" data-row="${i}" data-field="unit" value="${esc(r.unit)}"></td><td>${remove('data-remove-row',i,'Usuń artykuł')}</td></tr>`).join('');
 }
 const units=document.createElement('datalist');units.id='quote-units';units.innerHTML=['mb','m²','kg','szt.','linear meter','m2','pcs'].map(u=>`<option value="${esc(u)}"></option>`).join('');dialog.append(units);
 dialog.addEventListener('input',ev=>{
  dirty=true;const t=ev.target,d=t.dataset,lang=form.elements.language.value==='en'?'en':'pl';
  if(d.paramIndex!==undefined)params[Number(d.paramIndex)][lang]=t.value;
  if(d.row!==undefined){const r=rows[Number(d.row)];if(d.field)r[d.field]=t.value;else if(d.value)r.values[d.value]=t.value;}
  if(t===form.elements.company&&form.elements.clientId.value){choose(null);}
 });
 dialog.addEventListener('change',ev=>{
  const t=ev.target;if(t.name==='language')render();
  if(t===select){
   const c=clients.find(x=>String(x.id)===select.value);
   if(c&&form.elements.id.value&&norm(c.company)!==norm(form.elements.company.value)){select.value=form.elements.clientId.value;window.alert('W edycji istniejącej oferty nie można zmienić firmy.');return;}
   choose(c||null);dirty=true;
  }
 });
 dialog.addEventListener('click',ev=>{
  const b=ev.target.closest('button');if(!b)return;
  if(b.hasAttribute('data-quote-close')){if(!dirty||window.confirm('Zamknąć formularz bez zapisywania zmian?')){dirty=false;dialog.close();}return;}
  if(b.hasAttribute('data-add-client')){
   clientForm.reset();for(const k of ['company',...fields])clientForm.elements[k].value=form.elements[k].value||'';
   clientDialog.querySelector('[data-client-error]').hidden=true;clientDialog.showModal();return;
  }
  if(b.hasAttribute('data-add-param')){params.push({key:'custom'+Date.now(),pl:'',en:''});dirty=true;render();}
  if(b.dataset.removeParam!==undefined){params.splice(Number(b.dataset.removeParam),1);dirty=true;render();}
  if(b.hasAttribute('data-add-row')){rows.push(blank());dirty=true;render();}
  if(b.dataset.removeRow!==undefined){rows.splice(Number(b.dataset.removeRow),1);if(!rows.length)rows.push(blank());dirty=true;render();}
 });
 dialog.addEventListener('cancel',ev=>{if(dirty&&!window.confirm('Zamknąć formularz bez zapisywania zmian?'))ev.preventDefault();else dirty=false;});
 clientDialog.querySelectorAll('[data-client-close]').forEach(b=>b.addEventListener('click',()=>clientDialog.close()));
 clientForm.addEventListener('submit',async ev=>{
  ev.preventDefault();const error=clientDialog.querySelector('[data-client-error]'),button=clientForm.querySelector('[type=submit]');button.disabled=true;error.hidden=true;
  try{
   const body=new URLSearchParams(new FormData(clientForm));body.set('csrf',form.elements.csrf.value);
   const response=await fetch('/sales/quotes/clients',{method:'POST',body});
   const result=await response.json();if(!response.ok)throw Error(result.error||'Nie udało się dodać klienta.');
   clients.push(result);clients.sort((a,b)=>a.company.localeCompare(b.company,'pl'));renderClients();choose(result);dirty=true;clientDialog.close();
  }catch(e){error.textContent=e.message||'Nie udało się dodać klienta.';error.hidden=false;}finally{button.disabled=false;}
 });
 form.addEventListener('submit',ev=>{
  if(rows.some(r=>!r.product.trim()&&[r.price,...Object.values(r.values)].some(v=>String(v||'').trim()))){ev.preventDefault();window.alert('Uzupełnij nazwę artykułu w każdej wypełnionej pozycji.');return;}
  const lang=form.elements.language.value==='en'?'en':'pl';
  if(params.some(p=>!p[lang].trim())){ev.preventDefault();window.alert('Uzupełnij nazwy parametrów w wybranym języku lub usuń puste parametry.');return;}
  const normalized=params.map((p,i)=>({key:'p'+i,label:p[lang],pl:p.pl,en:p.en}));
  const items=rows.map(r=>({...r,values:Object.fromEntries(params.map((p,i)=>['p'+i,r.values[p.key]||'']))}));
  const data=Object.fromEntries(new FormData(form));data.params=normalized;data.rows=items;
  form.elements.payload.value=JSON.stringify(data);submitted=true;
 });
 window.addEventListener('beforeunload',ev=>{if(dirty&&!submitted){ev.preventDefault();ev.returnValue='';}});
 document.querySelector('[data-quote-new]').addEventListener('click',()=>{
  form.elements.id.value='';form.elements.version.value='';form.elements.company.readOnly=false;
  dialog.querySelector('#quote-dialog-title').textContent='Nowa oferta cenowa';
  load({...initial,clientId:'',company:'',contact:'',address:'',phone:'',email:'',notes:'',params:[],rows:[]});dirty=false;submitted=false;dialog.showModal();
 });
 const search=document.querySelector('[data-quote-search]'),filters=[...document.querySelectorAll('[data-quote-filter]')];
 function filter(){
  const q=norm(search.value.trim()),values=Object.fromEntries(filters.map(f=>[f.dataset.quoteFilter,f.value]));
  document.querySelectorAll('[data-quote-row]').forEach(r=>r.hidden=Boolean(q.length>=2&&!norm(r.dataset.search).includes(q)||values.year&&r.dataset.year!==values.year||values.month&&r.dataset.month!==values.month));
 }
 search.addEventListener('input',filter);filters.forEach(f=>f.addEventListener('change',filter));filter();
 load(initial);if(form.elements.id.value){form.elements.company.readOnly=true;dialog.showModal();}
})();
