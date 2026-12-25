'use strict';
const V=require('../views');
const PDF=require('./sales-quote-pdf');
const {initials}=require('./attribution');
const {createHash}=require('node:crypto');
const version=r=>createHash('sha256').update(JSON.stringify([r.number,r.company,r.date,r.data,r.updated_at])).digest('hex');
const invalid=m=>{throw Object.assign(Error(m),{status:400});};
const e=V.esc;
function init(db){
 db.exec(`CREATE TABLE IF NOT EXISTS sales_quotes(
  id INTEGER PRIMARY KEY,year INTEGER NOT NULL,sequence INTEGER NOT NULL,number TEXT NOT NULL UNIQUE,
  company TEXT NOT NULL,date TEXT NOT NULL,data TEXT NOT NULL,created_by INTEGER,updated_at TEXT NOT NULL,
  UNIQUE(year,sequence));`);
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
 q.company=q.company.replace(/\//g,'-');
 q.params=(Array.isArray(input.params)?input.params:[]).slice(0,30).map((p,i)=>({key:'p'+i,label:clean(p.label,45),pl:clean(p.pl||p.label,45),en:clean(p.en||p.label,45)})).filter(p=>p.label);
 const keys=q.params.map(p=>p.key);
 q.rows=(Array.isArray(input.rows)?input.rows:[]).slice(0,100).map(r=>({product:clean(r.product,300),price:clean(r.price,40),currency:['EUR','PLN','USD','GBP'].includes(r.currency)?r.currency:'EUR',unit:clean(r.unit,30),values:Object.fromEntries(keys.map(k=>[k,clean(r.values?.[k],120)]))})).filter(r=>r.product);
 if(!q.company||!/^\d{4}-\d{2}-\d{2}$/.test(q.date)||!Number.isFinite(Date.parse(q.date))||new Date(q.date).toISOString().slice(0,10)!==q.date||!q.rows.length)throw Object.assign(Error('Podaj firmę, datę i przynajmniej jeden artykuł.'),{status:400});
 return q;
}
function page(ctx){
 const {db,req,res,send,url}=ctx;
 const rows=db.prepare('SELECT * FROM sales_quotes ORDER BY date DESC,id DESC').all().map(r=>({...JSON.parse(r.data),id:r.id,number:r.number,version:version(r)}));
 const edit=rows.find(r=>r.id===Number(url.searchParams.get('edit')));
 const clientMap=new Map();
 for(const r of rows){
  const key=r.company.toLocaleLowerCase('pl').trim();
  if(!clientMap.has(key))clientMap.set(key,{company:r.company});
  const client=clientMap.get(key);
  for(const field of ['contact','address','phone','email'])if(!client[field]&&r[field])client[field]=r[field];
 }
 const clients=[...clientMap.values()];
 const initial=edit||{language:'pl',date:ctx.todayWarsaw(),author:req.user.name,params:[],rows:[]};
 const body=`<div class="pagehead"><div><span class="eyebrow">SPRZEDAŻ</span><h1>Oferty cenowe</h1></div>
 <button class="primary" type="button" data-quote-new>+ Dodaj ofertę</button></div>
 <section class="panel padded"><label>Szukaj oferty<input type="search" data-quote-search autocomplete="off" placeholder="Numer, firma, artykuł"></label></section>
 <div class="panel scroll"><table class="listing compact"><thead><tr><th>Numer</th><th>Data</th><th>Firma</th><th>Język</th><th>Artykuły</th><th>Akcje</th></tr></thead><tbody>
 ${rows.map(r=>`<tr data-quote-row data-search="${e([r.number,r.company,...r.rows.map(x=>x.product)].join(' '))}"><td><strong>${e(r.number)}</strong></td><td>${e(V.datepl(r.date))}</td><td>${e(r.company)}</td><td>${r.language==='en'?'English':'Polski'}</td><td>${e(r.rows.map(x=>x.product).join(', '))}</td><td><a class="button" href="/sales/quotes/pdf/${r.id}" target="_blank" rel="noopener">PDF</a> <a class="button" href="/sales/quotes?edit=${r.id}">Edytuj</a></td></tr>`).join('')||'<tr><td colspan="6">Brak ofert cenowych.</td></tr>'}
 </tbody></table></div>
 <dialog class="form-dialog quote-dialog" data-quote-dialog><div class="dialog-head"><h2>${edit?'Edytuj ofertę':'Nowa oferta cenowa'}</h2><button type="button" data-quote-close aria-label="Zamknij">×</button></div>
 <form method="post" action="/sales/quotes" data-quote-form>
 <input type="hidden" name="csrf" value="${e(req.session.csrf)}"><input type="hidden" name="id" value="${edit?.id||''}"><input type="hidden" name="version" value="${edit?.version||''}"><textarea name="payload" hidden></textarea>
 <textarea hidden data-quote-initial>${e(JSON.stringify(initial))}</textarea><textarea hidden data-quote-clients>${e(JSON.stringify(clients))}</textarea>
 <div class="quote-fields">
 <label>Język<select name="language"><option value="pl">Polski</option><option value="en">English</option></select></label>
 <label>Data<input name="date" type="date" required></label>
 <label class="quote-client-field">Firma klienta<input name="company" required autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="quote-client-options"><span id="quote-client-options" class="quote-client-options" role="listbox" hidden></span></label>
 <label>Kontakt<input name="contact"></label><label>Adres<input name="address"></label><label>Telefon<input name="phone"></label><label>E-mail<input name="email"></label>
 <label>Przygotował(a)<input name="author"></label><label>Telefon autora<input name="authorPhone"></label><label>E-mail autora<input name="authorEmail"></label>
 </div>
 <h3>Parametry tabeli</h3><div data-quote-params></div><button type="button" data-add-param>+ Parametr</button>
 <h3>Pozycje oferty</h3><div class="scroll"><table class="listing compact"><thead data-quote-head></thead><tbody data-quote-items></tbody></table></div>
 <button type="button" data-add-row>+ Artykuł</button>
 <label>Uwagi<textarea name="notes" rows="3"></textarea></label>
 <div class="actions"><button class="primary" type="submit">Zapisz ofertę</button><button type="button" data-quote-close>Anuluj</button></div>
 </form></dialog>
 <style>[data-quote-row][hidden]{display:none!important}.quote-dialog{width:min(1100px,96vw);max-width:96vw;max-height:92vh;overflow:auto;padding:22px;border:1px solid var(--line);border-radius:10px}.quote-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px}.quote-param{display:flex;gap:8px;align-items:center;margin-bottom:8px}.quote-dialog td input,.quote-dialog td select{min-width:85px}.quote-dialog .dialog-head{display:flex;justify-content:space-between;align-items:center}.quote-dialog h3{margin-top:22px}</style>
 <style>.quote-client-field{position:relative}.quote-client-options:not([hidden]){display:block;position:absolute;top:100%;left:0;right:0;z-index:5;max-height:230px;overflow:auto;background:white;border:1px solid var(--line);border-radius:6px;box-shadow:0 6px 16px #0002}.quote-client-options button{display:block;width:100%;text-align:left;border:0;border-radius:0;font-size:13px;font-weight:500}.quote-client-options button[aria-selected="true"]{background:#e8eff5}.quote-client-options small{display:block;color:var(--muted)}</style>
 <script defer src="/static/sales-quotes.js"></script>`;
 send(req,res,200,V.layout({title:'Oferty cenowe',user:req.user,csrf:req.session.csrf,flashes:ctx.getFlashes(req),body}));
}
function handle(ctx){
 const {p,req,res,db,form,send,redirect,transaction,fail}=ctx;
 if(p==='/sales/quotes'&&req.method==='GET'){page(ctx);return true;}
 if(p==='/sales/quotes'&&req.method==='POST'){
  const q=validate(form.payload);const id=Number(form.id||0);
  const saved=transaction(()=>{
   if(id){
    const old=db.prepare('SELECT * FROM sales_quotes WHERE id=?').get(id);if(!old)fail(404,'Nie znaleziono oferty.');
    if(form.version!==version(old))fail(409,'Oferta została zmieniona przez innego użytkownika. Zachowaj swoje zmiany i otwórz aktualną ofertę.');
    if(q.company!==old.company||q.date.slice(0,4)!==String(old.year))fail(400,'Firma i rok są częścią numeru oferty. Dla innej firmy lub roku utwórz nową ofertę.');
    db.prepare('UPDATE sales_quotes SET company=?,date=?,data=?,updated_at=? WHERE id=?').run(q.company,q.date,JSON.stringify(q),new Date().toISOString(),id);
    return id;
   }
   const year=Number(q.date.slice(0,4)),seq=Number(db.prepare('SELECT coalesce(max(sequence),0)+1 n FROM sales_quotes WHERE year=?').get(year).n);
   const number=seq+'/'+q.company.toUpperCase()+'/'+year;
   return Number(db.prepare('INSERT INTO sales_quotes(year,sequence,number,company,date,data,created_by,updated_at) VALUES(?,?,?,?,?,?,?,?)').run(year,seq,number,q.company,q.date,JSON.stringify(q),req.user.id,new Date().toISOString()).lastInsertRowid);
  });
  return redirect(req,res,'/sales/quotes','Zapisano ofertę.'),true;
 }
 const pdf=p.match(/^\/sales\/quotes\/pdf\/(\d+)$/);
 if(pdf&&req.method==='GET'){
  const row=db.prepare('SELECT * FROM sales_quotes WHERE id=?').get(Number(pdf[1]));if(!row)fail(404,'Nie znaleziono oferty.');
  const bytes=PDF.create({...JSON.parse(row.data),number:row.number,generatedBy:initials(req.user.name),generatedAt:new Date().toISOString()});
  send(req,res,200,bytes,'application/pdf',{'Content-Disposition':'inline; filename="oferta-'+row.id+'.pdf"'});return true;
 }
 return false;
}
module.exports={init,handle,validate};
