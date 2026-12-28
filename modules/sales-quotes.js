'use strict';
const V=require('../views');
const PDF=require('./sales-quote-pdf');
const Clients=require('./sales-clients');
const Storage=require('./sales-quote-storage');
const Accounts=require('./accounts');
const {initials}=require('./attribution');
const {createHash}=require('node:crypto');
const version=r=>createHash('sha256').update(JSON.stringify([r.number,r.company,r.date,r.data,r.updated_at])).digest('hex');
const invalid=m=>{throw Object.assign(Error(m),{status:400});};
const e=V.esc;
function init(db){
 db.exec(`CREATE TABLE IF NOT EXISTS sales_quotes(
  id INTEGER PRIMARY KEY,year INTEGER NOT NULL,sequence INTEGER NOT NULL,number TEXT NOT NULL UNIQUE,
  company TEXT NOT NULL,date TEXT NOT NULL,data TEXT NOT NULL,created_by INTEGER,updated_at TEXT NOT NULL,
  UNIQUE(year,sequence));
 CREATE TABLE IF NOT EXISTS sales_quote_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);`);
 const columns=db.prepare('PRAGMA table_info(sales_quotes)').all().map(c=>c.name);
 if(!columns.includes('deleted_at'))db.exec('ALTER TABLE sales_quotes ADD COLUMN deleted_at TEXT');
 if(!columns.includes('deleted_by'))db.exec('ALTER TABLE sales_quotes ADD COLUMN deleted_by INTEGER');
 Clients.init(db);
}
const clean=(v,n=250)=>String(v??'').trim().slice(0,n);
function validate(raw){
 let input;try{input=JSON.parse(raw);}catch{throw Object.assign(Error('Nieprawidłowa oferta.'),{status:400});}
 if(!input||typeof input!=='object')invalid('Nieprawidłowa oferta.');
 if((input.params||[]).length>30||(input.rows||[]).length>100)invalid('Oferta może zawierać do 30 parametrów i 100 pozycji.');
 for(const p of input.params||[])if([p.label,p.pl,p.en].some(v=>String(v||'').trim().length>45))invalid('Nazwa parametru może mieć do 45 znaków.');
 for(const r of input.rows||[])if(String(r.product||'').trim().length>300||String(r.price||'').trim().length>40||String(r.unit||'').trim().length>30||Object.values(r.values||{}).some(v=>String(v||'').trim().length>120))invalid('Jedno z pól pozycji przekracza dozwoloną długość.');
 if((input.rows||[]).some(r=>!String(r.product||'').trim()&&[r.price,...Object.values(r.values||{})].some(v=>String(v||'').trim())))
  invalid('Uzupełnij nazwę artykułu w każdej wypełnionej pozycji.');
 if((input.params||[]).some(p=>!String(p.label||'').trim()&&[p.pl,p.en].some(v=>String(v||'').trim())))invalid('Uzupełnij nazwę parametru.');
 for(const [key,value] of Object.entries(input))if(typeof value==='string'&&value.length>(key==='notes'?5000:250))invalid('Pole '+key+' przekracza dozwoloną długość.');
 const q={};for(const k of ['company','contact','address','phone','email','date','author','authorPhone','authorEmail','notes'])q[k]=clean(input[k],k==='notes'?5000:250);
 q.language=input.language==='en'?'en':'pl';
 const lang=q.language;
 q.params=(Array.isArray(input.params)?input.params:[]).slice(0,30).map((p,i)=>({key:'p'+i,label:clean(p[lang]??p.label,45),pl:clean(p.pl??(lang==='pl'?p.label:''),45),en:clean(p.en??(lang==='en'?p.label:''),45)}));
 if(q.params.some(p=>!p.label))invalid('Uzupełnij nazwy parametrów w wybranym języku.');
 const keys=q.params.map(p=>p.key);
 q.rows=(Array.isArray(input.rows)?input.rows:[]).slice(0,100).map(r=>({product:clean(r.product,300),price:clean(r.price,40),currency:['EUR','PLN','USD','GBP'].includes(r.currency)?r.currency:'EUR',unit:clean(r.unit,30),values:Object.fromEntries(keys.map(k=>[k,clean(r.values?.[k],120)]))})).filter(r=>r.product);
 if(!q.company||!/^\d{4}-\d{2}-\d{2}$/.test(q.date)||!Number.isFinite(Date.parse(q.date))||new Date(q.date).toISOString().slice(0,10)!==q.date||!q.rows.length)throw Object.assign(Error('Podaj firmę, datę i przynajmniej jeden artykuł.'),{status:400});
 return q;
}
const icons={pdf:'<path d="M6 3h8l5 5v13H6zM14 3v6h5M9 15h7m-7 3h5"/>',
 delete:'<path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
 edit:'<path d="M4 20l4-1 12-12-3-3L5 16zM14 7l3 3"/>',
 view:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'};
const icon=k=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[k]+'</svg>';
const iconLink=(kind,label,href,extra='')=>`<a class="quote-icon" href="${href}" title="${label}" aria-label="${label}" ${extra}>${icon(kind)}</a>`;
const previewButton=id=>`<button type="button" class="quote-icon" data-quote-preview-id="${id}" title="Podgląd w programie" aria-label="Podgląd w programie">${icon('view')}</button>`;
const months=Array.from({length:12},(_,i)=>[String(i+1).padStart(2,'0'),new Intl.DateTimeFormat('pl-PL',{month:'long',timeZone:'UTC'}).format(new Date(Date.UTC(2026,i,1)))]);
function page(ctx){
 const {db,req,res,send,url}=ctx;
 const hasUsers=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='users'").get();
 const creators=new Map(hasUsers?db.prepare('SELECT id,name FROM users').all().map(u=>[u.id,u.name]):[]);
 const rows=db.prepare('SELECT * FROM sales_quotes WHERE deleted_at IS NULL ORDER BY id DESC').all().map(r=>({...JSON.parse(r.data),id:r.id,clientId:r.client_id,number:r.number,version:version(r),creator:creators.get(r.created_by)||JSON.parse(r.data).author||''}));
 const edit=rows.find(r=>r.id===Number(url.searchParams.get('edit')));
 const clients=db.prepare('SELECT * FROM sales_clients ORDER BY name').all().map(c=>({...c,company:c.name,clientNumber:Clients.number(c.id)}));
 const years=[...new Set(rows.map(r=>r.date?.slice(0,4)).filter(Boolean))].sort().reverse();
 const select=(label,key,options)=>`<label>${label}<select data-quote-filter="${key}"><option value="">Wszystkie</option>${options.map(([v,l])=>`<option value="${e(v)}">${e(l)}</option>`).join('')}</select></label>`;
 const csrf=`<input type="hidden" name="csrf" value="${e(req.session.csrf)}">`;
 const initial=edit||{language:'pl',date:ctx.todayWarsaw(),params:[],rows:[]};
 const hasContacts=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='user_contact_details'").get();
 const contact=hasContacts?Accounts.contact(db,req.user.id):{};
 const previewAuthor={current:{name:req.user.name,phone:contact.phone,email:contact.email},edit:edit?{name:edit.author,phone:edit.authorPhone,email:edit.authorEmail,number:edit.number}:null};
 const body=`<div class="pagehead"><div><span class="eyebrow">SPRZEDAŻ</span><h1>Oferty cenowe</h1></div>
 <button class="primary" type="button" data-quote-new>+ Dodaj ofertę</button></div>
 <section class="panel padded quote-filters"><label>Szukaj oferty<input type="search" data-quote-search autocomplete="off" placeholder="Numer, klient, artykuł (min. 2 znaki)"></label>${select('Rok','year',years.map(y=>[y,y]))}${select('Miesiąc','month',months)}<label>Na stronie<select data-quote-page-size><option selected>50</option><option>100</option><option>200</option><option>500</option></select></label></section>
 <div class="panel scroll"><table class="listing compact"><thead><tr><th>Numer oferty</th><th>Data</th><th>Nr klienta</th><th>Firma</th><th>Język</th><th>Artykuły</th><th>Autor</th><th>Akcje</th></tr></thead><tbody>
 ${rows.map((r,index)=>`<tr data-quote-row${index>=50?' hidden':''} data-year="${e(r.date.slice(0,4))}" data-month="${e(r.date.slice(5,7))}" data-search="${e([r.number,r.company,r.clientId?Clients.number(r.clientId):'',...r.rows.map(x=>x.product)].join(' '))}"><td><strong>${e(r.number)}</strong></td><td>${e(V.datepl(r.date))}</td><td>${r.clientId?Clients.number(r.clientId):'—'}</td><td>${e(r.company)}</td><td>${r.language==='en'?'English':'Polski'}</td><td>${e(r.rows.map(x=>x.product).join(', '))}</td><td>${e(initials(r.creator))}</td><td><div class="quote-actions">${previewButton(r.id)}${iconLink('edit','Edytuj ofertę','/sales/quotes?edit='+r.id)}<button type="button" class="quote-icon" data-delete-quote="${r.id}" data-number="${e(r.number)}" title="Usuń ofertę" aria-label="Usuń ofertę">${icon('delete')}</button></div></td></tr>`).join('')}
 <tr data-quote-empty ${rows.length?'hidden':''}><td colspan="8">Brak ofert dla wybranych filtrów.</td></tr></tbody></table></div>
 <div class="quote-pagination" data-quote-pagination><span data-quote-count aria-live="polite"></span><div><button type="button" class="button" data-quote-prev>← Poprzednia</button><label>Strona <select data-quote-page aria-label="Numer strony"></select></label><button type="button" class="button" data-quote-next>Następna →</button></div></div>
 <textarea hidden data-saved-quote-previews>${e(JSON.stringify(rows.map(r=>({...r,author:r.author||r.creator}))))}</textarea>
 <dialog class="form-dialog quote-read-preview" data-saved-quote-dialog><div class="dialog-head"><strong>Podgląd oferty</strong><button type="button" class="dialog-close" data-saved-quote-close aria-label="Zamknij">×</button></div><div class="quote-read-body"><div class="quote-preview-paper" data-saved-quote-paper></div></div><div class="actions"><a class="button" data-saved-quote-pdf target="_blank" rel="noopener">Otwórz PDF</a><button type="button" data-saved-quote-close>Zamknij</button></div></dialog>
 <dialog class="form-dialog" data-delete-quote-dialog><div class="dialog-head"><strong>Usuń ofertę</strong><button type="button" class="dialog-close" data-delete-close aria-label="Zamknij">×</button></div><div class="dialog-body"><p>Usunąć ofertę <strong data-delete-number></strong>?</p><p>Zapisany PDF zostanie przeniesiony do podfolderu „usunięte”.</p></div><form method="post" action="/sales/quotes/delete" class="actions quote-delete-actions">${csrf}<input type="hidden" name="id"><button type="button" data-delete-close>Anuluj</button><button class="primary">Potwierdź usunięcie</button></form></dialog>
 <dialog class="form-dialog quote-dialog" data-quote-dialog data-draggable-dialog aria-labelledby="quote-dialog-title"><div class="dialog-head" data-dialog-drag-handle><div><strong id="quote-dialog-title">${edit?'Edytuj ofertę':'Nowa oferta cenowa'}</strong><small>Sprzedaż · Oferty cenowe</small></div><button type="button" class="dialog-close" data-quote-close aria-label="Zamknij">×</button></div>
 <form method="post" action="/sales/quotes" data-quote-form>
 <div class="dialog-body quote-body">
 <input type="hidden" name="csrf" value="${e(req.session.csrf)}"><input type="hidden" name="id" value="${edit?.id||''}"><input type="hidden" name="version" value="${edit?.version||''}"><textarea name="payload" hidden></textarea>
 <textarea hidden data-quote-initial>${e(JSON.stringify(initial))}</textarea><textarea hidden data-quote-clients>${e(JSON.stringify(clients))}</textarea>
 <textarea hidden data-quote-preview-author>${e(JSON.stringify(previewAuthor))}</textarea>
 <div class="quote-editor">
 <section class="quote-section"><h3>Dane oferty</h3><div class="quote-basics">
 <label>Język oferty<select name="language"><option value="pl">Polski</option><option value="en">English</option></select></label>
 <label>Data<input name="date" type="date" required></label></div></section>
 <section class="quote-section"><h3>Klient</h3><div class="quote-client-picker"><button type="button" data-catalog-client>Klient z katalogu</button><button type="button" data-manual-client>Klient wpisany ręcznie</button></div>
 <small data-quote-client-number aria-live="polite"></small>
 ${['clientId','company','contact','address','phone','email'].map(k=>`<input type="hidden" name="${k}">`).join('')}</section>
 <section class="quote-section"><h3>Parametry tabeli</h3><p class="muted">Zaznacz kółka przy parametrach, które mają się pojawić w ofercie.</p><div class="quote-standard-params" data-standard-params></div><div data-quote-params></div><button type="button" data-add-param>+ Dodatkowy parametr</button></section>
 <section class="quote-section"><h3>Pozycje oferty</h3><div class="quote-items" data-quote-items></div>
 <button type="button" data-add-row>+ Artykuł</button></section>
 <section class="quote-section"><label>Uwagi<textarea name="notes" rows="3"></textarea></label></section></div>
 <aside class="quote-preview" aria-label="Podgląd oferty"><div class="quote-preview-head"><strong>Podgląd oferty</strong><small>Na żywo</small></div><div class="quote-preview-paper" data-quote-preview></div></aside></div>
 <div class="actions"><button class="primary" type="submit">Zapisz ofertę</button><button type="button" data-quote-close>Anuluj</button></div>
 </form></dialog>
 <dialog class="form-dialog quote-client-dialog" data-client-dialog aria-labelledby="client-dialog-title"><div class="dialog-head"><strong id="client-dialog-title">Klient ręczny</strong><button type="button" class="dialog-close" data-client-close aria-label="Zamknij">×</button></div>
 <form data-client-form><div class="dialog-body quote-fields"><label>Nazwa firmy<input name="company" required maxlength="250"></label><label>Kontakt<input name="contact" maxlength="250"></label><label>Adres<input name="address" maxlength="250"></label><label>Telefon<input name="phone" maxlength="250"></label><label>E-mail<input type="email" name="email" maxlength="250"></label><label class="quote-save-client"><input type="checkbox" name="saveClient"> Dodaj klienta do katalogu</label><p data-client-error role="alert" hidden></p></div><div class="actions"><button type="button" data-client-close>Anuluj</button><button type="submit" class="primary">Użyj klienta</button></div></form></dialog>
 <dialog class="form-dialog quote-catalog-dialog" data-catalog-dialog><div class="dialog-head"><strong>Klient z katalogu</strong><button type="button" class="dialog-close" data-catalog-close aria-label="Zamknij">×</button></div><div class="dialog-body"><label>Wyszukaj klienta<input type="search" data-quote-client-search placeholder="Wpisz co najmniej 2 znaki" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="quote-client-results"></label><div id="quote-client-results" data-client-results role="listbox" hidden></div><p data-catalog-hint class="muted">Wpisz nazwę lub numer klienta.</p></div><div class="actions"><button type="button" data-catalog-close>Anuluj</button><button type="button" data-catalog-add>+ Dodaj klienta</button></div></dialog>
 <style>[data-quote-row][hidden]{display:none!important}.quote-dialog[open]{position:fixed;inset:12px 16px auto;margin:0 auto;display:flex;flex-direction:column;width:min(980px,calc(100vw - 32px));max-width:none;max-height:calc(100dvh - 24px);padding:0;overflow:hidden}.quote-dialog .dialog-head{gap:14px;cursor:move;user-select:none;touch-action:none;flex:none}.quote-dialog .dialog-head>div{display:grid;gap:2px;flex:1}.quote-dialog .dialog-head small{color:var(--muted);font-size:12px;font-weight:400}.quote-dialog form[data-quote-form]{display:flex;flex-direction:column;min-height:0;margin:0;padding:0;border:0;background:#fff;gap:0}.quote-dialog .quote-body{flex:1;min-height:0;max-height:none;overflow:auto;padding:18px 22px}.quote-dialog .actions{flex:none;padding:12px 22px;margin:0;border-top:1px solid var(--line);background:#fafbfc;justify-content:flex-end}.quote-fields,.quote-filters{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;align-items:end}.quote-param,.quote-actions{display:flex;gap:8px;align-items:center}.quote-param{margin-bottom:8px}.quote-param input{flex:1}.quote-actions form{margin:0}.quote-icon{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;padding:5px;border:1px solid #d2dbe3;border-radius:5px;background:#fff;color:#405363;cursor:pointer;flex:none}.quote-icon svg{width:17px;height:17px}.quote-icon:hover,.quote-icon:focus-visible{background:#e8eef3;color:#20394d}.quote-dialog td input,.quote-dialog td select{min-width:85px}.quote-dialog h3{margin:18px 0 10px}.quote-dialog .quote-fields,.quote-dialog .quote-param{min-width:0}.quote-dialog .quote-body>label{margin-top:14px}</style>
 <style>.quote-client-select{display:flex;align-items:end;gap:6px}.quote-client-select label{flex:1;min-width:0}.quote-client-select button{white-space:nowrap}.quote-client-dialog{width:min(580px,calc(100vw - 32px))}.quote-client-dialog .actions{padding:12px 22px;justify-content:flex-end;border-top:1px solid var(--line)}.quote-client-dialog [role=alert]{color:#a12727;grid-column:1/-1;margin:0}</style>
 <link rel="stylesheet" href="/static/sales-quotes.css"><script defer src="/static/sales-quotes.js"></script>`;
 send(req,res,200,V.layout({title:'Oferty cenowe',user:req.user,csrf:req.session.csrf,flashes:ctx.getFlashes(req),body}));
}
function handle(ctx){
 const {p,req,res,db,form,send,redirect,transaction,fail}=ctx;
 if(p==='/sales/quotes/folder'&&req.method==='GET'){
  const csrf=`<input type="hidden" name="csrf" value="${e(req.session.csrf)}">`,folder=Storage.folder(db);
  const body=`<div class="pagehead"><div><span class="eyebrow">SPRZEDAŻ</span><h1>Folder ofert PDF</h1></div></div>
   <section class="panel padded"><h2>Folder do zapisywania ofert</h2><p>Obecny folder na serwerze</p><p><strong>${e(folder)}</strong></p>
   <p>PDF zapisuje się w podfolderach według roku. Konto usługi musi mieć dostęp do zapisu.</p>
   ${req.user.role==='admin'?`<form method="post" action="/sales/quotes/folder">${csrf}<label>Ścieżka folderu na serwerze<input name="folder" required value="${e(folder)}"></label><button class="primary">Sprawdź i zapisz</button></form>`:''}</section>`;
  send(req,res,200,V.layout({title:'Folder ofert PDF',user:req.user,csrf:req.session.csrf,flashes:ctx.getFlashes(req),body}));return true;
 }
 if(p==='/sales/clients'&&req.method==='GET'){clientsPage(ctx);return true;}
 if(p==='/sales/clients'&&req.method==='POST'){
  const data=clientData(form);
  transaction(()=>form.id?Clients.update(db,Number(form.id),data):Clients.register(db,data));
  redirect(req,res,'/sales/clients','Zapisano klienta.');return true;
 }
 if(p==='/sales/quotes'&&req.method==='GET'){page(ctx);return true;}
 if(p==='/sales/quotes/clients'&&req.method==='POST'){
  try{
   const data=clientData(form);
   const client=transaction(()=>Clients.register(db,data));
   send(req,res,200,JSON.stringify({...client,company:client.name,clientNumber:Clients.number(client.id)}),'application/json; charset=utf-8');
  }catch(error){send(req,res,error.status||500,JSON.stringify({error:error.status?error.message:'Nie udało się dodać klienta.'}),'application/json; charset=utf-8');}
  return true;
 }
 if(p==='/sales/quotes/folder'&&req.method==='POST'){
  if(req.user.role!=='admin')fail(403,'Zmiana folderu jest dostępna tylko dla administratora.');
  Storage.configure(db,form.folder);
  redirect(req,res,'/sales/quotes/folder','Zapisano folder ofert PDF.');return true;
 }
 if(p==='/sales/quotes/delete'&&req.method==='POST'){
  const row=db.prepare('SELECT * FROM sales_quotes WHERE id=? AND deleted_at IS NULL').get(Number(form.id));
  if(!row)fail(404,'Nie znaleziono aktywnej oferty.');
  let archived=null;
  try{
   transaction(()=>{
    archived=Storage.archive(row.number,Storage.folder(db));
    db.prepare('UPDATE sales_quotes SET deleted_at=?,deleted_by=? WHERE id=? AND deleted_at IS NULL').run(new Date().toISOString(),req.user.id,row.id);
   });
  }catch(error){
   try{Storage.restoreArchive(archived);}catch{console.error('Nie udało się przywrócić PDF po błędzie usuwania oferty.');}
   redirect(req,res,'/sales/quotes',error.message,'warning');return true;
  }
  redirect(req,res,'/sales/quotes','Usunięto ofertę z listy.');return true;
 }
 if(p==='/sales/quotes'&&req.method==='POST'){
  const q=validate(form.payload);const raw=JSON.parse(form.payload),id=Number(form.id||0),clientId=Number(raw.clientId||0);
  if(clientId){
   const client=db.prepare('SELECT * FROM sales_clients WHERE id=?').get(clientId);
   const old=id?db.prepare('SELECT company,client_id FROM sales_quotes WHERE id=?').get(id):null;
   if(!client||(Clients.key(client.name)!==Clients.key(q.company)&&!(old?.client_id===clientId&&old.company===q.company)))invalid('Wybierz klienta ponownie z listy lub wpisz firmę ręcznie.');
  }
  const saved=transaction(()=>{
   if(id){
    const old=db.prepare('SELECT * FROM sales_quotes WHERE id=? AND deleted_at IS NULL').get(id);if(!old)fail(404,'Nie znaleziono oferty.');
    if(form.version!==version(old))fail(409,'Oferta została zmieniona przez innego użytkownika. Zachowaj swoje zmiany i otwórz aktualną ofertę.');
    if(q.company!==old.company||q.date.slice(0,4)!==String(old.year))fail(400,'Firma i rok są częścią numeru oferty. Dla innej firmy lub roku utwórz nową ofertę.');
    const previous=JSON.parse(old.data);for(const k of ['author','authorPhone','authorEmail'])q[k]=previous[k]||'';
    db.prepare('UPDATE sales_quotes SET company=?,date=?,data=?,updated_at=?,client_id=? WHERE id=?').run(q.company,q.date,JSON.stringify(q),new Date().toISOString(),clientId||null,id);
    return id;
   }
   const year=Number(q.date.slice(0,4)),seq=Number(db.prepare('SELECT coalesce(max(sequence),0)+1 n FROM sales_quotes WHERE year=?').get(year).n);
   const contact=Accounts.contact(db,req.user.id);q.author=req.user.name;q.authorPhone=contact.phone;q.authorEmail=contact.email;
   const number=seq+'/'+q.company.toUpperCase().replace(/\//g,'-')+'/'+year;
   return Number(db.prepare('INSERT INTO sales_quotes(year,sequence,number,company,date,data,created_by,updated_at,client_id) VALUES(?,?,?,?,?,?,?,?,?)').run(year,seq,number,q.company,q.date,JSON.stringify(q),req.user.id,new Date().toISOString(),clientId||null).lastInsertRowid);
  });
  try{writePdf(db,saved,req.user);redirect(req,res,'/sales/quotes','Zapisano ofertę i PDF na serwerze.');}
  catch(error){redirect(req,res,'/sales/quotes','Oferta została zapisana. '+error.message,'warning');}
  return true;
 }
 if(p==='/sales/quotes/save-pdf'&&req.method==='POST'){
  try{writePdf(db,Number(form.id),req.user);redirect(req,res,'/sales/quotes','Zapisano PDF na serwerze.');}
  catch(error){redirect(req,res,'/sales/quotes',error.message,'warning');}
  return true;
 }
 const pdf=p.match(/^\/sales\/quotes\/pdf\/(\d+)$/);
 if(pdf&&req.method==='GET'){
  const row=db.prepare('SELECT * FROM sales_quotes WHERE id=? AND deleted_at IS NULL').get(Number(pdf[1]));if(!row)fail(404,'Nie znaleziono oferty.');
  const bytes=PDF.create({...JSON.parse(row.data),number:row.number,generatedBy:initials(req.user.name),generatedAt:new Date().toISOString()});
  send(req,res,200,bytes,'application/pdf',{'Content-Disposition':'inline; filename="oferta-'+row.id+'.pdf"'});return true;
 }
 return false;
}
function clientData(form){
 const data=Object.fromEntries(['company','contact','address','phone','email'].map(k=>[k,clean(form[k])]));
 if(!data.company)invalid('Podaj nazwę klienta.');
 if(data.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email))invalid('Podaj poprawny adres e-mail.');
 return data;
}
function clientsPage(ctx){
 const {db,req,res,send}=ctx;
 const clients=db.prepare('SELECT c.*,count(q.id) quote_count FROM sales_clients c LEFT JOIN sales_quotes q ON q.client_id=c.id AND q.deleted_at IS NULL GROUP BY c.id ORDER BY c.name').all();
 const csrf=`<input type="hidden" name="csrf" value="${e(req.session.csrf)}">`;
 const body=`<div class="pagehead"><div><span class="eyebrow">SPRZEDAŻ</span><h1>Klienci</h1></div><button class="primary" type="button" data-client-new>+ Dodaj klienta</button></div>
 <section class="panel padded"><label>Szukaj klienta<input type="search" data-client-search placeholder="Numer, nazwa, kontakt (min. 2 znaki)"></label></section>
 <div class="panel scroll"><table class="listing compact"><thead><tr><th>Nr klienta</th><th>Firma</th><th>Kontakt</th><th>Adres</th><th>Telefon</th><th>E-mail</th><th>Oferty</th><th>Akcje</th></tr></thead><tbody>
 ${clients.map(c=>`<tr data-client-row data-search="${e([Clients.number(c.id),c.name,c.contact,c.address,c.phone,c.email].join(' '))}"><td><strong>${Clients.number(c.id)}</strong></td><td>${e(c.name)}</td><td>${e(c.contact)}</td><td>${e(c.address)}</td><td>${e(c.phone)}</td><td>${e(c.email)}</td><td>${c.quote_count}</td><td><button type="button" class="quote-icon" data-client-edit="${e(JSON.stringify(c))}" title="Edytuj klienta" aria-label="Edytuj klienta">${icon('edit')}</button></td></tr>`).join('')||'<tr><td colspan="8">Brak klientów.</td></tr>'}</tbody></table></div>
 <dialog class="form-dialog" data-client-editor><div class="dialog-head"><strong>Dane klienta</strong><button type="button" class="dialog-close" data-close-dialog aria-label="Zamknij">×</button></div><form method="post" action="/sales/clients">${csrf}<input type="hidden" name="id"><div class="dialog-body quote-fields">${[['Nazwa firmy','company'],['Kontakt','contact'],['Adres','address'],['Telefon','phone'],['E-mail','email']].map(([l,k])=>`<label>${l}<input name="${k}" maxlength="250" ${k==='company'?'required':''} ${k==='email'?'type="email"':''}></label>`).join('')}</div><div class="actions"><button type="button" data-close-dialog>Wróć</button><button class="primary">Zapisz klienta</button></div></form></dialog>
 <style>[data-client-row][hidden]{display:none!important}.quote-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px}.quote-icon{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;padding:5px;border:1px solid #d2dbe3;border-radius:5px;background:#fff;color:#405363}.quote-icon svg{width:17px;height:17px}.form-dialog .actions{padding:12px 22px;justify-content:flex-end}</style><script defer src="/static/sales-clients.js"></script>`;
 send(req,res,200,V.layout({title:'Klienci',user:req.user,csrf:req.session.csrf,flashes:ctx.getFlashes(req),body}));
}
function writePdf(db,id,user){
 const row=db.prepare('SELECT * FROM sales_quotes WHERE id=? AND deleted_at IS NULL').get(id);
 if(!row)throw Object.assign(Error('Nie znaleziono oferty.'),{status:404});
 const bytes=PDF.create({...JSON.parse(row.data),number:row.number,generatedBy:initials(user.name),generatedAt:new Date().toISOString()});
 return Storage.save(row.number,bytes,Storage.folder(db));
}
module.exports={init,handle,validate};
