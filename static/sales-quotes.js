'use strict';
(()=>{
 const dialog=document.querySelector('[data-quote-dialog]');if(!dialog)return;
 const form=dialog.querySelector('[data-quote-form]'),clientDialog=document.querySelector('[data-client-dialog]'),clientForm=clientDialog.querySelector('form');
 const initial=JSON.parse(document.querySelector('[data-quote-initial]').value),clients=JSON.parse(document.querySelector('[data-quote-clients]').value);
 const previewAuthor=JSON.parse(document.querySelector('[data-quote-preview-author]').value),previewPaper=dialog.querySelector('[data-quote-preview]');
 const catalog= document.querySelector('[data-catalog-dialog]'),search=catalog.querySelector('[data-quote-client-search]'),results=catalog.querySelector('[data-client-results]'),clientNumber=dialog.querySelector('[data-quote-client-number]');
 const defaults=[['Surowiec','Yarn'],['Gramatura','gsm'],['Szerokość','Width'],['Kolor','Colour']];
 const fields=['company','contact','address','phone','email'];
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const norm=v=>String(v||'').trim().toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l');
 const quoteSearch=document.querySelector('[data-quote-search]'),pageSize=document.querySelector('[data-quote-page-size]');
 const quoteRows=[...document.querySelectorAll('[data-quote-row]')],quoteFilters=[...document.querySelectorAll('[data-quote-filter]')];
 const pager=document.querySelector('[data-quote-pagination]'),pageSelect=pager.querySelector('[data-quote-page]');
 const previous=pager.querySelector('[data-quote-prev]'),next=pager.querySelector('[data-quote-next]'),count=pager.querySelector('[data-quote-count]');
 const empty=document.querySelector('[data-quote-empty]');let quotePage=1;
 function showQuotes(reset=false,scroll=false){
  if(reset)quotePage=1;
  const q=norm(quoteSearch.value),filters=Object.fromEntries(quoteFilters.map(f=>[f.dataset.quoteFilter,f.value]));
  const matches=quoteRows.filter(r=>(q.length<2||norm(r.dataset.search).includes(q))
   &&(!filters.year||r.dataset.year===filters.year)&&(!filters.month||r.dataset.month===filters.month));
  const size=Number(pageSize.value)||50,pages=Math.max(1,Math.ceil(matches.length/size));
  quotePage=Math.min(Math.max(1,quotePage),pages);
  const start=(quotePage-1)*size,visible=new Set(matches.slice(start,start+size));
  quoteRows.forEach(r=>r.hidden=!visible.has(r));empty.hidden=matches.length>0;
  count.textContent=matches.length?`${start+1}–${Math.min(start+size,matches.length)} z ${matches.length} ofert`:'0 ofert';
  pageSelect.innerHTML=Array.from({length:pages},(_,i)=>`<option value="${i+1}">${i+1} / ${pages}</option>`).join('');
  pageSelect.value=String(quotePage);previous.disabled=quotePage===1;next.disabled=quotePage===pages;
  if(scroll)pager.previousElementSibling.scrollIntoView({block:'start'});
 }
 quoteSearch.addEventListener('input',()=>showQuotes(true));quoteSearch.addEventListener('search',()=>showQuotes(true));
 quoteFilters.forEach(f=>f.addEventListener('change',()=>showQuotes(true)));pageSize.addEventListener('change',()=>showQuotes(true));
 previous.addEventListener('click',()=>{quotePage--;showQuotes(false,true);});
 next.addEventListener('click',()=>{quotePage++;showQuotes(false,true);});
 pageSelect.addEventListener('change',()=>{quotePage=Number(pageSelect.value);showQuotes(false,true);});
 showQuotes();
 const paramLabel=(p,l)=>{
  const label=p[l]||'',key=norm(label);
  if(l==='en'&&key==='composition')return 'Yarn';
  if(['gramatura','grammage','gsm'].includes(key))return l==='en'?'gsm':'Gramatura [g/m²]';
  if(['szerokosc','width'].includes(key))return (l==='en'?'Width':'Szerokość')+' [cm]';
  return label;
 };
 const paperLabel=(p,l)=>{
  const key=norm(p[l]||'');
  if(l==='en'&&key==='composition')return 'Yarn';
  if(['gramatura','grammage','gsm'].includes(key))return l==='en'?'gsm':'Gram [g/m²]';
  if(['szerokosc','width'].includes(key))return (l==='en'?'Width':'Szer.')+' [cm]';
  return p[l]||'';
 };
 function fitPaper(paper){
  paper.querySelectorAll('.quote-paper-fit,.quote-field-label').forEach(el=>{
   el.style.fontSize='';
   if(el.clientWidth&&el.scrollWidth>el.clientWidth){
    const size=parseFloat(getComputedStyle(el).fontSize);
    el.style.fontSize=(size*el.clientWidth/el.scrollWidth*.98)+'px';
   }
  });
 }
 const paperObserver=new ResizeObserver(entries=>entries.forEach(e=>fitPaper(e.target===previewPaper?dialog:e.target)));
 paperObserver.observe(previewPaper);
 const trash='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/></svg>';
 let standards=[],custom=[],rows=[],dirty=false,submitted=false,matches=[],active=-1,nextKey=0;
 const blank=()=>({product:'',values:{},price:'',currency:'EUR',unit:'mb'});
 const lang=()=>form.elements.language.value==='en'?'en':'pl';
 const params=()=>[...standards.filter(p=>p.selected),...custom];
 function renderPaper(paper,data){
  const l=data.language==='en'?'en':'pl',en=l==='en',ps=data.params||[],itemsData=data.rows||[],labels=en
   ?{offer:'Offer No.',date:'Date',client:'Client',company:'Company',address:'Address',price:'Net price',currency:'Currency',unit:'Unit',product:'Product',params:'Parameters',notes:'Additional information',prepared:'Prepared by'}
   :{offer:'Oferta nr',date:'Data sporządzenia',client:'Klient',company:'Firma',address:'Adres',price:'Cena netto',currency:'Waluta',unit:'J.m.',product:'Nazwa',params:'Parametry',notes:'Uwagi',prepared:'Przygotował(a)'};
  const date=(data.date||'').split('-').reverse().join('.'),val=k=>data[k]||'';
  const terms=en?'Placing an order for the product constitutes acceptance of the terms of the offer and the Order Terms and Conditions.'
   :'Zamówienie produktu oznacza akceptację warunków oferty oraz Regulaminu zamówień.';
  const head=s=>`<th><span class="quote-paper-fit">${esc(s)}</span></th>`,cell=(s,cls='')=>`<td class="${cls}"><span class="quote-paper-fit">${esc(s??'')}</span></td>`;
  const rowLayout=ps.length>4;
  const headings=[en?'No.':'Lp',labels.product,...(rowLayout?[labels.params]:ps.map(p=>paperLabel(p,l))),labels.price];
  const author={name:data.author,phone:data.authorPhone,email:data.authorEmail,number:data.number};
  const widths=rowLayout?[22,105,258,96]:[22,ps.length?105:363,...ps.map(()=>258/ps.length),96];
  const columns='<colgroup>'+widths.map(w=>`<col style="width:${w/481*100}%">`).join('')+'</colgroup>';
  const items=itemsData.map((r,i)=>{
   let middle='';
   if(rowLayout){
    const pairs=ps.map(p=>`<tr><th><span class="quote-paper-fit">${esc(paperLabel(p,l))}</span></th>${cell(r.values?.[p.key]||'—')}</tr>`).join('');
    middle=`<td class="quote-paper-parameters"><table class="quote-paper-parameter-table"><colgroup><col style="width:38.76%"><col></colgroup><tbody>${pairs}</tbody></table></td>`;
   }else middle=ps.map(p=>cell(r.values?.[p.key])).join('');
   const suffix=[r.currency,r.unit].filter(Boolean).join('/');
   return '<tr>'+cell(i+1)+`<td class="quote-paper-product">${esc(r.product||'—')}</td>`+middle+`<td class="quote-paper-price"><span class="quote-paper-fit"><b>${esc(r.price||'—')}</b> ${esc(suffix)}</span></td>`+'</tr>';
  }).join('');
  const party=(title,lines)=>`<div class="quote-paper-party"><strong>${esc(title)}</strong><div>${lines.filter(Boolean).map(v=>`<div>${esc(v)}</div>`).join('')}</div></div>`;
  const number=author.number||(en?'Assigned on save':'Numer po zapisie');
  paper.innerHTML=`<img class="quote-paper-logo" src="/static/technical-sheet-logo.jpeg" alt="MARAND"><div class="quote-paper-bandhead"><b>${esc(labels.offer)}: ${esc(number)}</b><span>${esc(date)}</span></div>
   <div class="quote-paper-parties">${party('Marand',['MARAND',(en?'Address':'Adres')+': 93-478 Łódź, ul. Burtowa 10','Tel.: +48426800200','E-mail: biuro@marand.pl',(en?'Tax number':'NIP')+': 729-000-65-39'])}
   ${party(labels.client,[val('contact'),labels.company+': '+val('company'),labels.address+': '+val('address'),'Tel.: '+val('phone'),'E-mail: '+val('email')])}</div>
   <table class="quote-paper-table">${columns}<thead><tr>${head(headings[0])}<th class="quote-paper-product"><span class="quote-paper-fit">${esc(headings[1])}</span></th>${headings.slice(2).map(head).join('')}</tr></thead><tbody>${items}</tbody></table>
   ${String(data.notes||'').trim()?`<div class="quote-paper-notes"><b>${esc(labels.notes)}:</b><div>${esc(data.notes)}</div></div>`:''}
   <p class="quote-paper-terms">${esc(terms)}</p>
   <div class="quote-paper-author">${esc(labels.prepared)}:<br><b>${esc(author.name)}</b><br>${esc(author.phone)}<br>${esc(author.email)}</div>`;
  requestAnimationFrame(()=>fitPaper(paper));
 }
 function preview(){
  const author=form.elements.id.value&&previewAuthor.edit?previewAuthor.edit:previewAuthor.current;
  const data=Object.fromEntries(['company','contact','address','phone','email','date','notes'].map(k=>[k,form.elements[k].value||'']));
  renderPaper(previewPaper,{...data,language:lang(),params:params(),rows,author:author.name,authorPhone:author.phone,authorEmail:author.email,number:author.number});
 }
 const savedDialog=document.querySelector('[data-saved-quote-dialog]');
 const savedQuotes=JSON.parse(document.querySelector('[data-saved-quote-previews]').value);
 const savedPaper=savedDialog.querySelector('[data-saved-quote-paper]');
 paperObserver.observe(savedPaper);
 document.querySelectorAll('[data-quote-preview-id]').forEach(b=>b.addEventListener('click',()=>{
  const q=savedQuotes.find(r=>String(r.id)===b.dataset.quotePreviewId);if(!q)return;
  renderPaper(savedPaper,q);
  savedDialog.querySelector('[data-saved-quote-pdf]').href='/sales/quotes/pdf/'+q.id;savedDialog.showModal();
  requestAnimationFrame(()=>fitPaper(savedPaper));
 }));
 savedDialog.querySelectorAll('[data-saved-quote-close]').forEach(b=>b.addEventListener('click',()=>savedDialog.close()));
 function choose(c){
  form.elements.clientId.value=c?.id||'';
  for(const k of fields)form.elements[k].value=c?.[k]||'';
  clientNumber.textContent=c?c.company+' · '+(c.clientNumber||'Klient wpisany ręcznie') : 'Nie wybrano klienta.';
  closeResults();preview();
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
  const field=(label,control)=>`<label><span class="quote-field-label">${esc(label)}</span>${control}</label>`;
  const input=(i,key,v,extra='')=>`<input data-row="${i}" data-field="${key}" value="${esc(v)}" ${extra}>`;
  dialog.querySelector('[data-quote-items]').innerHTML=rows.map((r,i)=>`<section class="quote-item"><div class="quote-item-head"><strong>${l==='en'?'Item':'Pozycja'} ${i+1}</strong><button type="button" class="quote-icon" data-remove-row="${i}" title="Usuń artykuł" aria-label="Usuń artykuł">${trash}</button></div><div class="quote-item-fields">${field(labels[0],input(i,'product',r.product))}${activeParams.map(p=>field(paramLabel(p,l),`<input data-row="${i}" data-value="${esc(p.key)}" value="${esc(r.values[p.key])}">`)).join('')}${field(labels[1],input(i,'price',r.price,'inputmode="decimal"'))}${field(labels[2],`<select data-row="${i}" data-field="currency">${['EUR','PLN','USD','GBP'].map(c=>`<option ${c===r.currency?'selected':''}>${c}</option>`).join('')}</select>`)}${field(labels[3],input(i,'unit',r.unit,'list="quote-units"'))}</div></section>`).join('');
  preview();requestAnimationFrame(()=>fitPaper(dialog));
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
  preview();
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
