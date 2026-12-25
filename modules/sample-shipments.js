'use strict';
const V=require('../views');
function init(db){
  db.exec(`CREATE TABLE IF NOT EXISTS sample_shipments (
    id INTEGER PRIMARY KEY, shipment_date TEXT NOT NULL, client TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1,
    created_by INTEGER REFERENCES users(id), updated_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  ); CREATE INDEX IF NOT EXISTS sample_shipments_date ON sample_shipments(shipment_date DESC,id DESC);`);
  const columns=db.prepare('PRAGMA table_info(sample_shipments)').all().map(c=>c.name);
  for(const [name,definition] of [['order_date',"TEXT NOT NULL DEFAULT ''"],['requester',"TEXT NOT NULL DEFAULT ''"],['status',"TEXT NOT NULL DEFAULT 'pending'"],['import_key','TEXT']]){
    if(!columns.includes(name))db.exec('ALTER TABLE sample_shipments ADD COLUMN '+name+' '+definition);
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS sample_shipments_import_key ON sample_shipments(import_key) WHERE import_key IS NOT NULL');
}
function validDate(s){
  return /^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
}
function page(ctx){
  const {db,req,res,send,getFlashes}=ctx,e=V.esc,selected=Number(ctx.url.searchParams.get('open')||0);
  const rows=db.prepare('SELECT s.*,u.name author_name FROM sample_shipments s LEFT JOIN users u ON u.id=s.created_by ORDER BY coalesce(nullif(s.shipment_date,\'\'),s.order_date) DESC,s.id DESC').all();
  const csrf=e(req.session.csrf);
  const items=rows.map(r=>`<details class="panel padded sample-entry" data-sample-entry data-search="${e((r.client+' '+r.content).toLocaleLowerCase('pl-PL'))}" ${r.id===selected?'open':''}>
    <summary><strong data-sample-date-label>${e(V.datepl(r.shipment_date||r.order_date)||'Brak daty')}</strong> · <span data-sample-client-label>${e(r.client||'Nowy klient')}</span> <span class="badge ${r.status==='sent'?'approved':'submitted'}" data-sample-status-label>${r.status==='sent'?'Wysłano':'Do wysłania'}</span> <small class="muted"> · Autor: ${e(r.author_name||'—')}</small></summary>
    <form action="/sample-shipments/${r.id}" method="post" data-sample-form>
      <input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="version" value="${r.version}">
      <div class="sample-meta"><label>Data zlecenia<input name="order_date" type="date" value="${e(r.order_date)}"></label>
      <label>Data wysyłki<input name="shipment_date" type="date" value="${e(r.shipment_date)}"></label>
      <label>Klient<input name="client" maxlength="250" value="${e(r.client)}" placeholder="Nazwa klienta"></label>
      <label>Status<select name="status"><option value="pending" ${r.status==='pending'?'selected':''}>Do wysłania</option><option value="sent" ${r.status==='sent'?'selected':''}>Wysłano</option></select></label></div>
      <label>Co wysłaliśmy / symbole próbek<textarea name="content" rows="4" maxlength="20000" placeholder="Wpisz symbole próbek i uwagi">${e(r.content)}</textarea></label>
      <span class="muted" data-sample-status role="status">Zapisano</span><button type="button" data-sample-retry hidden>Ponów zapis</button>
    </form>
    <details class="sample-delete"><summary>Usuń wpis</summary>
      <form action="/sample-shipments/${r.id}/delete" method="post">
        <input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="confirm_delete" value="1"><input type="hidden" name="version" value="${r.version}">
        <span>Potwierdź usunięcie wpisu.</span> <a class="button" href="/sample-shipments?open=${r.id}">Anuluj</a> <button class="danger">Potwierdź usunięcie</button>
      </form>
    </details></details>`).join('');
  const body=`<div class="pagehead"><div><span class="eyebrow">NOTATNIK</span><h1>Wysyłki próbek</h1></div></div>
    <section class="panel padded sample-search"><label>Szukaj klienta lub symbolu<input type="search" data-sample-search placeholder="Wpisz co najmniej 2 znaki" autocomplete="off"></label></section>
    <form method="post" action="/sample-shipments" class="sample-add"><input type="hidden" name="csrf" value="${csrf}"><button class="primary" aria-label="Nowa wysyłka" title="Nowa wysyłka">+</button></form>
    <style>.sample-entry{margin-top:12px}.sample-entry summary{cursor:pointer}
    .sample-add{margin:10px 0 0}.sample-add button{min-width:36px;height:36px;font-size:20px;padding:0}
    .sample-entry[hidden],[data-sample-empty][hidden]{display:none!important}
    .sample-meta{display:grid;grid-template-columns:repeat(2,minmax(145px,1fr)) minmax(180px,2fr) minmax(140px,1fr);align-items:end;gap:14px;margin:12px 0 16px}
    .sample-meta label{display:grid;gap:6px;min-width:0;margin:0}.sample-meta input,.sample-meta select{width:100%;height:42px;min-width:0;margin:0;padding:8px 10px}
    .sample-entry textarea{width:100%}.sample-delete{margin-top:8px;text-align:right}.sample-delete>summary{display:inline-block;color:#a82025;font-size:13px;font-weight:600}
    .sample-delete>form{display:flex;justify-content:flex-end;align-items:center;gap:10px;flex-wrap:wrap;margin-top:8px}.sample-entry .save-error{color:#b42318}
    @media(max-width:1050px){.sample-meta{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:550px){.sample-meta{grid-template-columns:1fr}}</style>
    <div data-sample-list>${items||'<p class="muted">Brak wysyłek. Dodaj pierwszy wpis.</p>'}</div><p data-sample-empty hidden>Brak wyników.</p>
    ${req.user.role==='admin'?'<details class="panel padded"><summary>Import wpisów</summary><form method="post" enctype="multipart/form-data" action="/sample-shipments/import"><input type="hidden" name="csrf" value="'+csrf+'"><label>Plik JSON<input type="file" name="records_file" accept=".json,application/json"></label><label>Dane JSON<textarea name="records" rows="5"></textarea></label><button>Importuj wpisy</button></form></details>':''}
    `;
  send(req,res,200,V.layout({title:'Wysyłki próbek · Marand',user:req.user,csrf:req.session.csrf,flashes:getFlashes(req),body}));
}
function handle(ctx){
  const {p,req,res,db,form,fail,redirect,transaction,now,todayWarsaw,audit,send}=ctx;
  if(p==='/sample-shipments'&&req.method==='GET'){page(ctx);return true;}
  if(p==='/sample-shipments/import'&&req.method==='POST'){
    if(req.user.role!=='admin')fail(403,'Import jest dostępny dla administratora.');
    let rows;try{rows=JSON.parse(form.records||'');}catch{fail(400,'Nieprawidłowy JSON.');}
    if(!Array.isArray(rows)||rows.length>500)fail(400,'Oczekiwano listy maksymalnie 500 wpisów.');
    for(const r of rows)if(!r||!r.import_key||!r.client||![r.order_date||'',r.shipment_date||''].every(d=>!d||validDate(d))||!['pending','sent'].includes(r.status)||String(r.content||'').length>20000||String(r.client).length>250||String(r.requester||'').length>100)fail(400,'Nieprawidłowy wpis importu.');
    let count=0;transaction(()=>{
      const insert=db.prepare('INSERT OR IGNORE INTO sample_shipments(shipment_date,order_date,client,content,requester,status,import_key,created_by,updated_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)');
      const stamp=now();for(const r of rows)count+=Number(insert.run(r.shipment_date||'',r.order_date||'',r.client,r.content||'',r.requester||'',r.status,String(r.import_key).slice(0,200),req.user.id,req.user.id,stamp,stamp).changes);
    });
    redirect(req,res,'/sample-shipments','Zaimportowano wpisów: '+count+'.');return true;
  }
  if(p==='/sample-shipments'&&req.method==='POST'){
    const stamp=now(),date=todayWarsaw();
    const id=Number(db.prepare('INSERT INTO sample_shipments(shipment_date,order_date,created_by,updated_by,created_at,updated_at) VALUES(?,?,?,?,?,?)').run('',date,req.user.id,req.user.id,stamp,stamp).lastInsertRowid);
    redirect(req,res,'/sample-shipments?open='+id,'Dodano wpis.');return true;
  }
  const match=p.match(/^\/sample-shipments\/(\d+)(\/delete)?$/);
  if(!match||req.method!=='POST')return false;
  const id=Number(match[1]),row=db.prepare('SELECT * FROM sample_shipments WHERE id=?').get(id);
  if(!row)fail(404,'Nie znaleziono wysyłki.');
  if(match[2]){
    if(form.confirm_delete!=='1'){
      const body=`<h1>Usuń wpis</h1><section class="panel padded"><p>Usunąć wpis wysyłki ${V.esc(row.client||V.datepl(row.shipment_date))}?</p>
      <form method="post" action="${V.esc(p)}"><input type="hidden" name="csrf" value="${V.esc(req.session.csrf)}"><input type="hidden" name="confirm_delete" value="1"><input type="hidden" name="version" value="${row.version}">
      <a class="button" href="/sample-shipments?open=${id}">Wróć</a> <button class="danger">Potwierdź usunięcie</button></form></section>`;
      send(req,res,200,V.layout({title:'Usuń wpis',user:req.user,csrf:req.session.csrf,body}));return true;
    }
    if(!db.prepare('DELETE FROM sample_shipments WHERE id=? AND version=?').run(id,Number(form.version)).changes)
      fail(409,'Wpis zmienił inny użytkownik. Odśwież stronę przed usunięciem.');
    redirect(req,res,'/sample-shipments','Usunięto wpis.');return true;
  }
  const date=String(form.shipment_date||''),client=String(form.client||'').trim(),content=String(form.content||'');
  const orderDate=String(form.order_date||''),requester=row.requester,status=String(form.status||'pending');
  if((date&&!validDate(date))||(orderDate&&!validDate(orderDate))||client.length>250||requester.length>100||content.length>20000||!['pending','sent'].includes(status))fail(400,'Sprawdź daty i długość wpisu.');
  const result=db.prepare('UPDATE sample_shipments SET shipment_date=?,order_date=?,client=?,content=?,requester=?,status=?,version=version+1,updated_by=?,updated_at=? WHERE id=? AND version=?')
    .run(date,orderDate,client,content,requester,status,req.user.id,now(),id,Number(form.version));
  if(!result.changes)fail(409,'Wpis zmienił inny użytkownik. Skopiuj swoje zmiany i odśwież stronę.');
  send(req,res,200,JSON.stringify({ok:true,version:row.version+1,client,requester,status,dateLabel:V.datepl(date||orderDate)||'Brak daty'}),'application/json; charset=utf-8');return true;
}
module.exports={init,handle,validDate};
