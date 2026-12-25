'use strict';
(()=>{
 const dialog=document.querySelector('[data-quote-dialog]');if(!dialog)return;
 const form=dialog.querySelector('[data-quote-form]');
 const initial=JSON.parse(document.querySelector('[data-quote-initial]').value);
 const clients=JSON.parse(document.querySelector('[data-quote-clients]').value);
 const defaults=[['Surowiec','Composition'],['Gramatura','gsm'],['Szerokość','Width'],['Kolor','Colour']];
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let params=[],rows=[];
 let dirty=false,submitted=false;
 dialog.addEventListener('input',()=>{dirty=true;});
 window.addEventListener('beforeunload',event=>{if(dirty&&!submitted){event.preventDefault();event.returnValue='';}});
 function mayClose(){return !dirty||window.confirm('Zamknąć formularz bez zapisywania zmian?');}
 dialog.addEventListener('cancel',event=>{if(!mayClose())event.preventDefault();else dirty=false;});
 const blank=()=>({product:'',values:{},price:'',currency:'EUR',unit:'mb'});
 function load(data){
  for(const key of ['language','date','company','contact','address','phone','email','author','authorPhone','authorEmail','notes'])form.elements[key].value=data[key]||'';
  params=data.params?.length?data.params.map((p,i)=>({key:p.key||'p'+i,pl:p.pl||p.label,en:p.en||p.label})):defaults.map(([pl,en],i)=>({key:'p'+i,pl,en}));
  rows=data.rows?.length?data.rows.map(r=>({...r,values:{...r.values}})):[blank()];
  render();
 }
 function render(){
  const paramBox=dialog.querySelector('[data-quote-params]');
  paramBox.innerHTML=params.map((p,i)=>`<div class="quote-param"><input aria-label="Nazwa polska" data-param-pl="${i}" value="${esc(p.pl)}" placeholder="Nazwa PL"><input aria-label="Nazwa angielska" data-param-en="${i}" value="${esc(p.en)}" placeholder="Nazwa EN"><button type="button" data-remove-param="${i}">Usuń</button></div>`).join('');
  dialog.querySelector('[data-add-param]').disabled=params.length>=30;
  dialog.querySelector('[data-add-row]').disabled=rows.length>=100;
  const label=p=>form.elements.language.value==='en'?(p.en||p.pl):p.pl;
  dialog.querySelector('[data-quote-head]').innerHTML='<tr><th>Artykuł</th>'+params.map(p=>'<th>'+esc(label(p))+'</th>').join('')+'<th>Cena netto</th><th>Waluta</th><th>J.m.</th><th></th></tr>';
  const input=(i,key,value)=>`<input data-row="${i}" data-field="${esc(key)}" value="${esc(value)}">`;
  dialog.querySelector('[data-quote-items]').innerHTML=rows.map((r,i)=>`<tr><td>${input(i,'product',r.product)}</td>${params.map(p=>`<td><input data-row="${i}" data-value="${esc(p.key)}" value="${esc(r.values[p.key])}"></td>`).join('')}<td>${input(i,'price',r.price)}</td><td><select data-row="${i}" data-field="currency">${['EUR','PLN','USD','GBP'].map(c=>`<option ${c===r.currency?'selected':''}>${c}</option>`).join('')}</select></td><td><input list="quote-units" data-row="${i}" data-field="unit" value="${esc(r.unit)}"></td><td><button type="button" data-remove-row="${i}">Usuń</button></td></tr>`).join('')+'';
 }
 const units=document.createElement('datalist');units.id='quote-units';units.innerHTML=['mb','m²','kg','szt.','linear meter','m2','pcs'].map(u=>`<option value="${esc(u)}"></option>`).join('');dialog.append(units);
 dialog.addEventListener('input',ev=>{
  const t=ev.target,d=t.dataset;
  if(d.paramPl!==undefined)params[Number(d.paramPl)].pl=t.value;
  if(d.paramEn!==undefined)params[Number(d.paramEn)].en=t.value;
  if(d.row!==undefined){const r=rows[Number(d.row)];if(d.field)r[d.field]=t.value;else if(d.value)r.values[d.value]=t.value;}
 });
 dialog.addEventListener('change',ev=>{
  const t=ev.target;
  if(t.name==='language')render();
  if(t.name==='company'){const c=clients.find(x=>norm(x.company)===norm(t.value));if(c)fillClient(c);}
 });
 const company=form.elements.company,clientList=dialog.querySelector('#quote-client-options');
 let matches=[],active=-1;
 function fillClient(c){
  company.value=c.company;
  for(const k of ['contact','address','phone','email'])form.elements[k].value=c[k]||'';
 }
 function closeClients(){
  clientList.hidden=true;company.setAttribute('aria-expanded','false');
  company.removeAttribute('aria-activedescendant');active=-1;
 }
 function highlight(){
  [...clientList.querySelectorAll('button')].forEach((b,i)=>b.setAttribute('aria-selected',String(i===active)));
  if(active>=0){company.setAttribute('aria-activedescendant','quote-client-'+active);clientList.children[active]?.scrollIntoView({block:'nearest'});}
 }
 function suggestClients(){
  const query=norm(company.value.trim());active=-1;
  matches=query?clients.filter(c=>norm(c.company).includes(query)).slice(0,30):[];
  if(!matches.length){closeClients();return;}
  clientList.innerHTML=matches.map((c,i)=>`<button type="button" role="option" id="quote-client-${i}" data-client-index="${i}" aria-selected="false">${esc(c.company)}<small>${esc(c.address||'')}</small></button>`).join('');
  clientList.hidden=false;company.setAttribute('aria-expanded','true');
 }
 function chooseClient(i){if(!matches[i])return;fillClient(matches[i]);closeClients();company.focus();}
 company.addEventListener('input',suggestClients);
 company.addEventListener('focus',suggestClients);
 company.addEventListener('keydown',ev=>{
  if(clientList.hidden)return;
  if(ev.key==='ArrowDown'||ev.key==='ArrowUp'){
   ev.preventDefault();active=active<0?(ev.key==='ArrowDown'?0:matches.length-1):(active+(ev.key==='ArrowDown'?1:-1)+matches.length)%matches.length;highlight();
  }else if(ev.key==='Enter'&&active>=0){ev.preventDefault();chooseClient(active);}
  else if(ev.key==='Escape'){ev.preventDefault();ev.stopPropagation();closeClients();}
 });
 clientList.addEventListener('mousedown',ev=>ev.preventDefault());
 clientList.addEventListener('click',ev=>{const b=ev.target.closest('[data-client-index]');if(b)chooseClient(Number(b.dataset.clientIndex));});
 company.addEventListener('blur',()=>setTimeout(()=>{if(!clientList.contains(document.activeElement))closeClients();},150));
 dialog.addEventListener('click',ev=>{
  const b=ev.target.closest('button');if(!b)return;
  if(b.hasAttribute('data-quote-close')){if(mayClose()){dirty=false;dialog.close();}return;}
  if(b.hasAttribute('data-add-param')||b.dataset.removeParam!==undefined||b.hasAttribute('data-add-row')||b.dataset.removeRow!==undefined)dirty=true;
  if(b.hasAttribute('data-add-param')){params.push({key:'custom'+Date.now(),pl:'',en:''});render();}
  if(b.dataset.removeParam!==undefined){params.splice(Number(b.dataset.removeParam),1);render();}
  if(b.hasAttribute('data-add-row')){rows.push(blank());render();}
  if(b.dataset.removeRow!==undefined){rows.splice(Number(b.dataset.removeRow),1);if(!rows.length)rows.push(blank());render();}
 });
 form.addEventListener('submit',event=>{
  if(rows.some(r=>!r.product.trim()&&[r.price,...Object.values(r.values)].some(v=>String(v||'').trim()))){
   event.preventDefault();window.alert('Uzupełnij nazwę artykułu w każdej wypełnionej pozycji.');return;
  }
  const en=form.elements.language.value==='en';
  const normalized=params.map((p,i)=>({key:'p'+i,label:en?(p.en||p.pl):p.pl,pl:p.pl,en:p.en}));
  const items=rows.map(r=>({...r,values:Object.fromEntries(params.map((p,i)=>['p'+i,r.values[p.key]||'']))}));
  const data=Object.fromEntries(new FormData(form));data.params=normalized;data.rows=items;
  form.elements.payload.value=JSON.stringify(data);
  submitted=true;
 });
 document.querySelector('[data-quote-new]').addEventListener('click',()=>{form.elements.id.value='';form.elements.version.value='';form.elements.company.readOnly=false;load({...initial,params:[],rows:[]});form.elements.company.value='';for(const k of ['contact','address','phone','email','notes'])form.elements[k].value='';dialog.showModal();});
 const search=document.querySelector('[data-quote-search]');
 const norm=v=>String(v).toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l');
 search.addEventListener('input',()=>document.querySelectorAll('[data-quote-row]').forEach(r=>r.hidden=!norm(r.dataset.search).includes(norm(search.value))));
 if(form.elements.id.value){load(initial);form.elements.company.readOnly=true;dialog.showModal();}else load(initial);
})();
