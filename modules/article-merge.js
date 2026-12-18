'use strict';
const V=require('../views');
const pairs=require('./article-merge-pairs.json');
const key=s=>String(s||'').toLocaleUpperCase('pl-PL').replace(/\s/g,'');
function resolve(db,id){
  return db.prepare('SELECT target_id FROM article_merges WHERE source_id=?').get(id)?.target_id||id;
}
// Called inside the article edit transaction. Keep the former name as an alias.
function renameWithAlias(db,current,symbol,stamp,userId,fail){
  const symbolKey=key(symbol);
  const matches=db.prepare('SELECT id FROM articles WHERE symbol_key=? AND id<>?').all(symbolKey,current.id);
  if(matches.some(row=>resolve(db,row.id)!==current.id)||matches.length>1)
    fail(409,'Artykuł o takim symbolu już istnieje.');
  const alias=matches[0];
  if(alias){
    const oldKey=key(current.symbol);
    if(db.prepare('SELECT 1 FROM articles WHERE symbol_key=? AND id NOT IN (?,?)').get(oldKey,current.id,alias.id))
      fail(409,'Poprzedni symbol ma inne powiązania. Zmiana wymaga sprawdzenia kartoteki.');
    db.prepare('UPDATE articles SET symbol_key=? WHERE id=?').run('__merge_alias_'+alias.id+'_'+stamp,alias.id);
  }
  db.prepare('UPDATE articles SET symbol=?,symbol_key=?,updated_at=?,updated_by=? WHERE id=?').run(symbol,symbolKey,stamp,userId,current.id);
  if(alias)db.prepare('UPDATE articles SET symbol=?,symbol_key=? WHERE id=?').run(current.symbol,key(current.symbol),alias.id);
}
function bySymbol(db,symbol){
  const rows=db.prepare('SELECT * FROM articles WHERE symbol_key=? AND purged_at IS NULL').all(key(symbol));
  if(rows.length!==1)return null;
  return db.prepare('SELECT * FROM articles WHERE id=?').get(resolve(db,rows[0].id));
}
function inspect(db,source,target){
  source=Number(source);target=Number(target);
  if(!Number.isSafeInteger(source)||!Number.isSafeInteger(target)||source<=0||target<=0||source===target)throw Error('Wybierz dwa różne artykuły.');
  const a=db.prepare('SELECT * FROM articles WHERE id=?').get(source),b=db.prepare('SELECT * FROM articles WHERE id=?').get(target);
  if(!a||!b||a.archived_at||b.archived_at||a.purged_at||b.purged_at||resolve(db,source)!==source||resolve(db,target)!==target)throw Error('Artykuł jest niedostępny lub już scalony.');
  const count=(table,col='article_id')=>Number(db.prepare('SELECT count(*) n FROM "'+table+'" WHERE "'+col+'"=?').get(source).n);
  // Approved specifications and issued cards are immutable. Never rewrite their history.
  if(a.active_spec||count('records')||count('article_studies'))throw Error('Źródło ma specyfikacje lub badania. Zachowano je bez zmian; wybierz artykuł bez własnej technologii jako źródło.');
  const handled=new Set(['article_merges','article_comments','audit_articles','photos','project_articles','project_stages','project_stage_articles','production_bales','production_stock_snapshots','production_article_status','shipment_articles']);
  for(const t of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all()){
    const name=t.name.replace(/"/g,'""');
    for(const fk of db.prepare('PRAGMA foreign_key_list("'+name+'")').all()){
      if(fk.table!=='articles'||handled.has(t.name)||t.name==='records'||t.name==='article_studies')continue;
      if(count(t.name,fk.from))throw Error('Nieobsługiwane powiązanie: '+t.name+'.');
    }
  }
  if(db.prepare('SELECT 1 FROM project_stage_articles s JOIN project_stage_articles t ON t.stage_id=s.stage_id WHERE s.article_id=? AND t.article_id=?').get(source,target))throw Error('Oba artykuły występują w tym samym etapie próby.');
  const stock=db.prepare('SELECT count(*) pieces,round(coalesce(sum(weight_kg),0),2) kg FROM production_bales WHERE article_id=?').get(source);
  return {source,target,from:a.symbol,to:b.symbol,pieces:stock.pieces,kg:stock.kg,shipments:count('shipment_articles')};
}
function merge(db,source,target,userId,stamp){
  const plan=inspect(db,source,target);
  const s=plan.source,t=plan.target;
  for(const table of ['production_bales','shipment_articles','article_comments','photos','project_stages','project_stage_articles']){
    db.prepare('UPDATE "'+table+'" SET article_id=? WHERE article_id=?').run(t,s);
  }
  for(const table of ['project_articles','audit_articles']){
    const other=table==='project_articles'?'project_id':'audit_id';
    db.prepare('INSERT OR IGNORE INTO '+table+'('+other+',article_id) SELECT '+other+',? FROM '+table+' WHERE article_id=?').run(t,s);
    if(table==='project_articles')db.prepare('DELETE FROM '+table+' WHERE article_id=?').run(s);
  }
  db.prepare('INSERT OR IGNORE INTO production_article_status(article_id,status,updated_at) SELECT ?,status,updated_at FROM production_article_status WHERE article_id=?').run(t,s);
  db.prepare('DELETE FROM production_article_status WHERE article_id=?').run(s);
  db.prepare('DELETE FROM production_stock_snapshots WHERE article_id IN (?,?)').run(s,t);
  db.prepare(`INSERT INTO production_stock_snapshots(snapshot_date,article_id,pieces,weight_kg,uploaded_at)
    SELECT production_date,?,count(*),round(coalesce(sum(weight_kg),0),2),max(uploaded_at)
    FROM production_bales WHERE article_id=? GROUP BY production_date`).run(t,t);
  db.prepare('UPDATE article_merges SET target_id=? WHERE target_id=?').run(t,s);
  db.prepare('INSERT INTO article_merges(source_id,target_id,merged_at,merged_by) VALUES(?,?,?,?)').run(s,t,stamp,userId);
  db.prepare('UPDATE articles SET archived_at=?,updated_at=?,updated_by=? WHERE id=?').run(stamp,stamp,userId,s);
  db.prepare('UPDATE articles SET updated_at=?,updated_by=? WHERE id=?').run(stamp,userId,t);
  return plan;
}
function approved(db){
  return pairs.map(([from,to])=>{
    const a=bySymbol(db,from),b=bySymbol(db,to);
    if(!a||!b||a.id===b.id)return {from,to,skip:'Brak pary lub już scalono'};
    try{return inspect(db,a.id,b.id);}catch(error){return {from,to,skip:error.message};}
  });
}
async function handle(ctx){
  const {p,req,res,db,form,role,send,redirect,fail,now,audit,transaction,getFlashes}=ctx;
  if(!['/admin/article-merge','/admin/article-merge/preview','/admin/article-merge/apply'].includes(p))return false;
  role(req.user,'admin');
  const e=V.esc,csrf='<input type="hidden" name="csrf" value="'+e(req.session.csrf)+'">';
  const page=body=>send(req,res,200,V.layout({title:'Scalanie artykułów',user:req.user,csrf:req.session.csrf,flashes:getFlashes(req),body}));
  const rows=plans=>'<table class="listing"><thead><tr><th>Źródło</th><th>Docelowy</th><th>Sztuki / kg</th></tr></thead><tbody>'+plans.map(x=>'<tr><td>'+e(x.from)+'</td><td>'+e(x.to)+'</td><td>'+(x.skip?e(x.skip):x.pieces+' szt. · '+x.kg+' kg')+'</td></tr>').join('')+'</tbody></table>';
  const manualForm=(source='',target='',error='')=>{
    const articles=db.prepare('SELECT id,symbol FROM articles WHERE archived_at IS NULL AND purged_at IS NULL ORDER BY symbol_key,id').all();
    const options=selected=>'<option value="">Wybierz artykuł</option>'+articles.map(a=>'<option value="'+a.id+'"'+(String(a.id)===String(selected)?' selected':'')+'>'+e(a.symbol)+' · #'+a.id+'</option>').join('');
    return '<section class="panel padded"><h2>Scal ręcznie</h2>'+(error?'<p role="alert" class="alert">'+e(error)+'</p>':'')+'<form method="post" action="/admin/article-merge/preview">'+csrf+
      '<label>Artykuł źródłowy<select name="source_id" required>'+options(source)+'</select></label><label>Artykuł docelowy<select name="target_id" required>'+options(target)+'</select></label><button class="primary">Pokaż podgląd</button></form></section>';
  };
  if(p==='/admin/article-merge'&&req.method==='GET'){
    page('<h1>Scalanie artykułów</h1><section class="panel padded"><h2>Zatwierdzone pary</h2>'+rows(approved(db))+
      '<form method="post" action="/admin/article-merge/preview">'+csrf+'<input type="hidden" name="mode" value="approved"><button class="primary">Podgląd scalenia zatwierdzonych par</button></form></section>'+
      manualForm());
    return true;
  }
  if(!['/admin/article-merge/preview','/admin/article-merge/apply'].includes(p)||req.method!=='POST')return false;
  const mode=form.mode==='approved'?'approved':'manual';
  const source=form.source_id??form.source,target=form.target_id??form.target;
  let plans;
  try{plans=mode==='approved'?approved(db):[inspect(db,source,target)];}
  catch(error){
    if(mode==='manual'&&p.endsWith('/preview')){page('<h1>Scalanie artykułów</h1>'+manualForm(source,target,error.message));return true;}
    fail(409,error.message);
  }
  const ready=plans.filter(x=>!x.skip);
  if(p.endsWith('/preview')){
    page('<h1>Podgląd scalenia</h1><section class="panel padded">'+rows(plans)+'<p>Źródło zostanie ukryte. Sztuki i powiązania przejdą do artykułu docelowego. Przed scaleniem powstanie kopia bazy.</p>'+
      '<form method="post" action="/admin/article-merge/apply">'+csrf+'<input type="hidden" name="mode" value="'+mode+'">'+
      (mode==='manual'?'<input type="hidden" name="source_id" value="'+Number(source)+'"><input type="hidden" name="target_id" value="'+Number(target)+'">':'')+
      '<div class="actions"><a class="button" href="/admin/article-merge">Wróć</a><button class="primary"'+(ready.length?'':' disabled')+'>Scal '+ready.length+' artykułów</button></div></form></section>');
    return true;
  }
  if(!ready.length)fail(409,'Brak artykułów do scalenia.');
  const backup=await ctx.mergeBackup();
  try{
    transaction(()=>{
      for(const plan of ready){
        const result=merge(db,plan.source,plan.target,req.user.id,now());
        audit(req.user,'Scalono artykuły',null,JSON.stringify({...result,backup}),result.target);
      }
    });
  }catch(error){fail(409,'Scalanie przerwane, zmiany wycofano. '+error.message);}
  redirect(req,res,'/admin/article-merge','Scalono '+ready.length+' artykułów. Kopia: '+backup);
  return true;
}
module.exports={resolve,renameWithAlias,bySymbol,inspect,merge,approved,handle};
