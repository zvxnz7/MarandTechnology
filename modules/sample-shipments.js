'use strict';
const V=require('../views');
function init(db){
  db.exec(`CREATE TABLE IF NOT EXISTS sample_shipments (
    id INTEGER PRIMARY KEY, shipment_date TEXT NOT NULL, client TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1,
    created_by INTEGER REFERENCES users(id), updated_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  ); CREATE INDEX IF NOT EXISTS sample_shipments_date ON sample_shipments(shipment_date DESC,id DESC);`);
}
function validDate(s){
  return /^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
}
function page(ctx){
  const {db,req,res,send,getFlashes}=ctx,e=V.esc,selected=Number(ctx.url.searchParams.get('open')||0);
  const rows=db.prepare('SELECT * FROM sample_shipments ORDER BY shipment_date DESC,id DESC').all();
  const csrf=e(req.session.csrf);
  const items=rows.map(r=>`<details class="panel padded sample-entry" data-sample-entry data-search="${e((r.client+' '+r.content).toLocaleLowerCase('pl-PL'))}" ${r.id===selected?'open':''}>
    <summary><strong data-sample-date-label>${e(V.datepl(r.shipment_date))}</strong> · <span data-sample-client-label>${e(r.client||'Nowy klient')}</span></summary>
    <form action="/sample-shipments/${r.id}" method="post" data-sample-form>
      <input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="version" value="${r.version}">
      <div class="sample-meta"><label>Data<input name="shipment_date" type="date" required value="${e(r.shipment_date)}"></label>
      <label>Klient<input name="client" maxlength="250" value="${e(r.client)}" placeholder="Nazwa klienta"></label></div>
      <label>Co wysłaliśmy / symbole próbek<textarea name="content" rows="4" maxlength="20000" placeholder="Wpisz symbole próbek i uwagi">${e(r.content)}</textarea></label>
      <span class="muted" data-sample-status role="status">Zapisano</span>
    </form>
    <form action="/sample-shipments/${r.id}/delete" method="post" data-sample-delete>
      <input type="hidden" name="csrf" value="${csrf}"><button type="submit" class="link">Usuń wpis</button>
    </form></details>`).join('');
  const body=`<div class="pagehead"><div><span class="eyebrow">NOTATNIK</span><h1>Wysyłki próbek</h1></div>
    <form method="post" action="/sample-shipments"><input type="hidden" name="csrf" value="${csrf}"><button class="primary">+ Nowa wysyłka</button></form></div>
    <section class="panel padded"><label>Szukaj klienta lub symbolu<input type="search" data-sample-search placeholder="Wpisz co najmniej 2 znaki" autocomplete="off"></label></section>
    <style>.sample-entry{margin-top:12px}.sample-entry summary{cursor:pointer}.sample-meta{display:flex;gap:14px;flex-wrap:wrap;margin-top:12px}.sample-meta label:last-child{flex:1;min-width:180px}.sample-entry textarea{width:100%}.sample-entry [data-sample-delete]{margin-top:8px}.sample-entry .save-error{color:#b42318}</style>
    <div data-sample-list>${items||'<p class="muted">Brak wysyłek. Dodaj pierwszy wpis.</p>'}</div><p data-sample-empty hidden>Brak wyników.</p>
    <script defer src="/static/sample-shipments.js"></script>`;
  send(req,res,200,V.layout({title:'Wysyłki próbek · Marand',user:req.user,csrf:req.session.csrf,flashes:getFlashes(req),body}));
}
function handle(ctx){
  const {p,req,res,db,form,fail,redirect,transaction,now,todayWarsaw,audit,send}=ctx;
  if(p==='/sample-shipments'&&req.method==='GET'){page(ctx);return true;}
  if(p==='/sample-shipments'&&req.method==='POST'){
    const stamp=now(),date=todayWarsaw();
    const id=Number(db.prepare('INSERT INTO sample_shipments(shipment_date,created_by,updated_by,created_at,updated_at) VALUES(?,?,?,?,?)').run(date,req.user.id,req.user.id,stamp,stamp).lastInsertRowid);
    redirect(req,res,'/sample-shipments?open='+id,'Dodano wpis.');return true;
  }
  const match=p.match(/^\/sample-shipments\/(\d+)(\/delete)?$/);
  if(!match||req.method!=='POST')return false;
  const id=Number(match[1]),row=db.prepare('SELECT * FROM sample_shipments WHERE id=?').get(id);
  if(!row)fail(404,'Nie znaleziono wysyłki.');
  if(match[2]){
    if(form.confirm_delete!=='1'){
      const body=`<h1>Usuń wpis</h1><section class="panel padded"><p>Usunąć wpis wysyłki ${V.esc(row.client||V.datepl(row.shipment_date))}?</p>
      <form method="post" action="${V.esc(p)}"><input type="hidden" name="csrf" value="${V.esc(req.session.csrf)}"><input type="hidden" name="confirm_delete" value="1">
      <a class="button" href="/sample-shipments?open=${id}">Wróć</a> <button class="danger">Potwierdź usunięcie</button></form></section>`;
      send(req,res,200,V.layout({title:'Usuń wpis',user:req.user,csrf:req.session.csrf,body}));return true;
    }
    db.prepare('DELETE FROM sample_shipments WHERE id=?').run(id);
    redirect(req,res,'/sample-shipments','Usunięto wpis.');return true;
  }
  const date=String(form.shipment_date||''),client=String(form.client||'').trim(),content=String(form.content||'');
  if(!validDate(date)||client.length>250||content.length>20000)fail(400,'Sprawdź datę i długość wpisu.');
  const result=db.prepare('UPDATE sample_shipments SET shipment_date=?,client=?,content=?,version=version+1,updated_by=?,updated_at=? WHERE id=? AND version=?')
    .run(date,client,content,req.user.id,now(),id,Number(form.version));
  if(!result.changes)fail(409,'Wpis zmienił inny użytkownik. Skopiuj swoje zmiany i odśwież stronę.');
  send(req,res,200,JSON.stringify({ok:true,version:row.version+1,client,dateLabel:V.datepl(date)}),'application/json; charset=utf-8');return true;
}
module.exports={init,handle,validDate};
