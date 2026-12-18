'use strict';
const V = require('../views');
const {initials}=require('./attribution');
function init(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS article_studies (
    id INTEGER PRIMARY KEY, article_id INTEGER NOT NULL REFERENCES articles(id),
    record_id INTEGER NOT NULL REFERENCES records(id), order_number TEXT NOT NULL DEFAULT '',
    study_date TEXT NOT NULL, rows_json TEXT NOT NULL DEFAULT '[]', notes TEXT NOT NULL DEFAULT '',
    created_by INTEGER REFERENCES users(id), updated_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS article_studies_article ON article_studies(article_id,study_date,id);`);
}
function numeric(value) {
  const s=String(value??'').trim();
  if (!s) return null;
  if (!/^[+-]?(?:\d+(?:[,.]\d+)?|[,.]\d+)$/.test(s)) return NaN;
  const n=Number(s.replace(',','.'));
  return Number.isFinite(n)&&Math.abs(n)<=1e12?n:NaN;
}
function average(values) {
  const nums=values.map(numeric).filter(n=>n!==null&&Number.isFinite(n));
  return nums.length?nums.reduce((a,b)=>a+b,0)/nums.length:null;
}
function format(n) { return n===null?'—':n.toLocaleString('pl-PL',{maximumFractionDigits:4}); }
function parseRows(form,fail) {
  const indexes=Object.keys(form).filter(k=>/^parameter_\d+$/.test(k)).map(k=>Number(k.slice(10))).sort((a,b)=>a-b);
  if(indexes.length>100)fail(400,'Maksymalnie 100 parametrów w badaniu.');
  return indexes.map(i=>{
    const name=String(form['parameter_'+i]||'').trim().slice(0,150);
    const unit=String(form['unit_'+i]||'').trim().slice(0,50);
    const values=Array.from({length:5},(_,j)=>String(form['value_'+i+'_'+j]||'').trim().slice(0,40));
    if(values.some(v=>Number.isNaN(numeric(v))))fail(400,'Wyniki muszą być liczbami.');
    if(!name&&(unit||values.some(Boolean)))fail(400,'Podaj nazwę parametru.');
    return {name,unit,values};
  }).filter(r=>r.name);
}
const e=V.esc;
function rowHtml(row,i) {
  return '<tr data-study-row><td><input aria-label="Parametr" name="parameter_'+i+'" value="'+e(row.name||'')+'" placeholder="np. Gramatura"></td>'+
    Array.from({length:5},(_,j)=>'<td><input aria-label="Wynik '+(j+1)+'" inputmode="decimal" name="value_'+i+'_'+j+'" value="'+e(row.values?.[j]||'')+'" data-study-value></td>').join('')+
    '<td><output data-study-average>'+e(format(average(row.values||[])))+'</output></td><td><input aria-label="Jednostka" name="unit_'+i+'" value="'+e(row.unit||'')+'" placeholder="g/m²"></td>'+
    '<td><button type="button" data-study-remove title="Usuń wiersz" aria-label="Usuń wiersz">×</button></td></tr>';
}
function editor(articleId,csrf,study={}) {
  const rows=study.rows?.length?study.rows:[{}];
  return '<form method="post" action="/articles/'+articleId+'/studies" data-study-form>'+
    '<input type="hidden" name="csrf" value="'+e(csrf)+'"><input type="hidden" name="study_id" value="'+(study.id||'')+'">'+
    '<div class="study-meta"><label>Nr zlecenia barwiarskiego<input name="order_number" maxlength="150" value="'+e(study.order_number||'')+'"></label>'+
    '<label>Data badania<input type="date" name="study_date" required value="'+e(study.study_date||new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Warsaw'}))+'"></label></div>'+
    '<div class="study-table-wrap"><table class="listing study-table"><thead><tr><th>Parametr</th>'+[1,2,3,4,5].map(n=>'<th>'+n+'</th>').join('')+'<th>Średnia</th><th>Jednostka</th><th></th></tr></thead><tbody data-study-rows>'+
    rows.map(rowHtml).join('')+'</tbody></table></div><template data-study-template>'+rowHtml({},0)+'</template>'+
    '<button type="button" data-study-add>+ Dodaj parametr</button><label>Uwagi<textarea name="notes" rows="3" maxlength="10000">'+e(study.notes||'')+'</textarea></label>'+
    '<button class="primary">Zapisz badanie</button></form>';
}
function render(db,articleId,csrf,writable) {
  const studies=db.prepare('SELECT s.*,c.name creator,u.name updater FROM article_studies s LEFT JOIN users c ON c.id=s.created_by LEFT JOIN users u ON u.id=s.updated_by WHERE s.article_id=? ORDER BY s.study_date DESC,s.id DESC').all(articleId);
  const items=studies.map(s=>{
    let rows=[];try{rows=JSON.parse(s.rows_json);}catch{}
    const table='<div class="study-table-wrap"><table class="listing study-table"><thead><tr><th>Parametr</th>'+[1,2,3,4,5].map(n=>'<th>'+n+'</th>').join('')+'<th>Średnia</th><th>Jednostka</th></tr></thead><tbody>'+
      rows.map(r=>'<tr><td>'+e(r.name)+'</td>'+Array.from({length:5},(_,i)=>'<td>'+e(r.values[i]||'—')+'</td>').join('')+'<td><strong>'+e(format(average(r.values)))+'</strong></td><td>'+e(r.unit||'—')+'</td></tr>').join('')+'</tbody></table></div>';
    return '<details class="study-entry"><summary>'+e(V.datepl(s.study_date))+' · '+e(s.order_number||'Bez numeru zlecenia')+' · '+e(initials(s.updater||s.creator))+'</summary>'+
      table+(s.notes?'<p class="preline">'+e(s.notes)+'</p>':'')+(writable?'<details><summary>Edytuj badanie</summary>'+editor(articleId,csrf,{...s,rows})+'</details><p><a class="button danger" href="/articles/'+articleId+'/studies/'+s.id+'/delete">Usuń badanie</a></p>':'')+'</details>';
  }).join('');
  return '<details id="article-studies" class="article-current-spec-section"><summary>Badania ('+studies.length+')</summary><div class="article-current-spec-content">'+
    (items||'<p class="muted">Brak zapisanych badań.</p>')+(writable?'<details class="study-entry"><summary>+ Dodaj badanie</summary>'+editor(articleId,csrf)+'</details>':'')+
    '</div></details><script defer src="/static/article-studies.js"></script><link rel="stylesheet" href="/static/article-studies.css">';
}
function handle(ctx) {
  const {p,req,res,db,form,fail,role,transaction,now,audit,redirect,send,getFlashes}=ctx;
  const deletion=p.match(/^\/articles\/(\d+)\/studies\/(\d+)\/delete$/);
  if(deletion&&['GET','POST'].includes(req.method)){
    role(req.user,'admin','approver','technologist');
    const articleId=Number(deletion[1]),studyId=Number(deletion[2]);
    const article=db.prepare('SELECT * FROM articles WHERE id=?').get(articleId);
    if(!article||article.archived_at||article.purged_at)fail(409,'Artykuł jest niedostępny do edycji.');
    const study=db.prepare('SELECT * FROM article_studies WHERE id=? AND article_id=?').get(studyId,articleId);
    if(!study)fail(404,'Nie znaleziono badania.');
    if(req.method==='GET'){
      const body='<h1>Usuń badanie</h1><section class="panel padded"><p>Potwierdź usunięcie badania artykułu <strong>'+e(article.symbol)+'</strong>.</p>'+
        '<p>'+e(V.datepl(study.study_date))+' · '+e(study.order_number||'Bez numeru zlecenia')+'</p>'+
        '<form method="post" class="actions" action="'+e(p)+'"><input type="hidden" name="csrf" value="'+e(req.session.csrf)+'">'+
        '<input type="hidden" name="confirm_delete" value="1"><a class="button" href="/articles/'+articleId+'#article-studies">Anuluj</a>'+
        '<button class="danger">Potwierdź usunięcie badania</button></form></section>';
      send(req,res,200,V.layout({title:'Usuń badanie',user:req.user,csrf:req.session.csrf,flashes:getFlashes(req),body}));
      return true;
    }
    if(form.confirm_delete!=='1')fail(400,'Potwierdź usunięcie badania.');
    transaction(()=>{
      db.prepare('DELETE FROM article_studies WHERE id=? AND article_id=?').run(studyId,articleId);
      audit(req.user,'Usunięto badanie artykułu',null,JSON.stringify(study),articleId);
    });
    redirect(req,res,'/articles/'+articleId+'#article-studies','Badanie zostało usunięte.');
    return true;
  }
  const match=p.match(/^\/articles\/(\d+)\/studies$/);
  if(!match||req.method!=='POST')return false;
  role(req.user,'admin','approver','technologist');
  const articleId=Number(match[1]),article=db.prepare('SELECT * FROM articles WHERE id=?').get(articleId);
  if(!article||article.archived_at||article.purged_at||!article.active_spec)fail(409,'Brak aktywnej specyfikacji artykułu.');
  const date=String(form.study_date||'');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)fail(400,'Podaj prawidłową datę badania.');
  const rows=parseRows(form,fail),notes=String(form.notes||'').slice(0,10000),order=String(form.order_number||'').trim().slice(0,150);
  if(!rows.length&&!notes.trim())fail(400,'Dodaj parametr lub uwagi.');
  const studyId=Number(form.study_id||0),stamp=now();
  transaction(()=>{
    if(studyId){
      if(!db.prepare('SELECT id FROM article_studies WHERE id=? AND article_id=?').get(studyId,articleId))fail(404,'Nie znaleziono badania.');
      db.prepare('UPDATE article_studies SET order_number=?,study_date=?,rows_json=?,notes=?,updated_by=?,updated_at=? WHERE id=?').run(order,date,JSON.stringify(rows),notes,req.user.id,stamp,studyId);
    }else{
      db.prepare('INSERT INTO article_studies(article_id,record_id,order_number,study_date,rows_json,notes,created_by,updated_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
        .run(articleId,article.active_spec,order,date,JSON.stringify(rows),notes,req.user.id,req.user.id,stamp,stamp);
    }
    audit(req.user,'Zapisano badanie artykułu',null,JSON.stringify({article_id:articleId,study_id:studyId||null,date,order}),articleId);
  });
  redirect(req,res,'/articles/'+articleId+'#article-studies','Zapisano badanie.');
  return true;
}
module.exports={init,render,handle,average};
