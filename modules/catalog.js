'use strict';
const V = require('../views');
const Changes = require('./card-changes');
const ArchiveCleanup = require('./archive-cleanup');
const SourceImport = require('./source-import');
const Warehouse = require('./warehouse');
const ArticleStudies = require('./article-studies');
const Attribution = require('./attribution');
const Owners = require('./yarn-owners');
const { esc: e, datepl: date } = V;
const writable = u => ['admin','approver','technologist'].includes(u.role);
const input = (name, label, required = false) => `<label>${label}<input name="${name}" ${required ? 'required' : ''} maxlength="150"></label>`;
function projectArticleInput(db, { optional = true } = {}) {
  const articles = db.prepare('SELECT id,symbol FROM articles WHERE archived_at IS NULL AND purged_at IS NULL ORDER BY symbol_key,id').all();
  const options = articles.map(a => `<option value="${a.id}">${e(a.symbol)} · #${a.id}</option>`).join('');
  const modes = [
    ...(optional ? [['none', 'Dodaj później']] : []),
    ...(articles.length ? [['existing', 'Dodaj istniejący artykuł']] : []),
    ['new', 'Utwórz nowy artykuł'],
  ];
  const initialMode = optional ? 'none' : (articles.length ? 'existing' : 'new');
  return `<label>Artykuł do etapu<select name="article_mode" data-project-article-mode>${modes.map(([value,label])=>`<option value="${value}" ${value===initialMode?'selected':''}>${label}</option>`).join('')}</select></label>${articles.length?`<div data-project-article-panel="existing" hidden><label>Wybierz artykuł z kartoteki<select name="article_id"><option value="">Wybierz artykuł</option>${options}</select></label></div>`:''}<div data-project-article-panel="new" hidden>${input('symbol','Symbol nowego artykułu')}</div>`;
}
function getArticle(db, id, fail) { const a = db.prepare('SELECT * FROM articles WHERE id=?').get(id); if (!a) fail(404, 'Nie znaleziono artykułu.'); return a; }
const initials=Attribution.initials;
function safeReturnTo(url,id) {
  const requested=String(url.searchParams.get('return_to')||'');
  return /^\/projects\/\d+$/.test(requested)||requested===`/articles/${id}`?requested:`/articles/${id}`;
}
function associate(ctx, pid, form) {
  const { db, fail, makeArticle } = ctx;
  if (form.article_mode === 'new') {
    const symbol = String(form.symbol || '').trim();
    if (!symbol || symbol.length > 150) fail(400, 'Podaj symbol nowego artykułu (do 150 znaków).');
    if (db.prepare('SELECT id FROM articles WHERE symbol_key=?').get(symbol.toUpperCase().replace(/\s/g,''))) fail(409, 'Artykuł już istnieje. Wybierz powiązanie z istniejącym.');
    return makeArticle(pid, symbol, ctx.req.user?.id).id;
  }
  if (form.article_mode === 'existing') {
    let id = Number(form.article_id);
    if ((!Number.isSafeInteger(id) || id < 1) && form.existing_symbol) {
      const matches = db.prepare('SELECT id FROM articles WHERE symbol_key=?').all(String(form.existing_symbol).toUpperCase().replace(/\s/g,''));
      if (matches.length !== 1) fail(400, 'Wybierz jednoznaczny artykuł z kartoteki.');
      id = matches[0].id;
    }
    const article=db.prepare('SELECT id,archived_at,purged_at FROM articles WHERE id=?').get(id);
    if (!Number.isSafeInteger(id) || id < 1 || !article || article.archived_at || article.purged_at) fail(400, 'Wybierz aktywny artykuł z kartoteki.');
    if (!pid) fail(400, 'Artykuły można przypisać do projektu z poziomu projektu.');
    db.prepare('INSERT OR IGNORE INTO project_articles VALUES(?,?)').run(pid,id); return id;
  }
  if (form.article_mode && form.article_mode !== 'none') fail(400,'Nieprawidłowy sposób powiązania.');
  return null;
}
async function handle(ctx) {
  const { db,req,res,p,url,form,send,redirect,fail,transaction,audit,now,blank } = ctx;
  const csrf = `<input type="hidden" name="csrf" value="${e(req.session.csrf)}">`;
  const page = body => {
    const flashes=ctx.getFlashes(req);
    if(req.sourceImportNotice)flashes.push({category:'warning',message:req.sourceImportNotice});
    return send(req,res,200,V.layout({user:req.user,csrf:req.session.csrf,flashes,body}));
  };
  const edit = () => ctx.role(req.user,'admin','approver','technologist');
  if (p === '/articles' && req.method === 'GET') {
    const params = [], where = ['a.archived_at IS NULL','a.purged_at IS NULL'];
    const q = (url.searchParams.get('q') || '').trim();
    const normalizedQuery=ctx.normalize(q);
    if(normalizedQuery) { where.push("search_text(a.symbol || ' ' || a.description || ' ' || coalesce((SELECT group_concat(old.symbol,' ') FROM article_merges m JOIN articles old ON old.id=m.source_id WHERE m.target_id=a.id),'')) LIKE ?"); params.push(`%${normalizedQuery.replace(/[\\%_]/g,'\\$&')}%`); }
    const sort = url.searchParams.get('sort') || 'recent';
    const order = {recent:'recent.opened_at DESC,a.created_at DESC,a.id DESC',newest:'a.created_at DESC,a.id DESC',oldest:'a.created_at,a.id',updated:'updated DESC,a.id DESC',symbol:'a.symbol_key,a.id'}[sort] || 'recent.opened_at DESC,a.created_at DESC,a.id DESC';
    const recent = db.prepare('SELECT a.id,a.symbol FROM article_recent_open r JOIN articles a ON a.id=r.article_id WHERE a.archived_at IS NULL AND a.purged_at IS NULL ORDER BY r.opened_at DESC,a.id DESC LIMIT 8').all();
    const suggestions = recent.length ? '<div class="article-recent-suggestions" data-article-recent hidden><strong>Ostatnio otwierane</strong>'+recent.map(a=>'<a href="/articles/'+a.id+'">'+e(a.symbol)+'</a>').join('')+'</div>' : '';
    const clause = where.length ? `WHERE ${where.map(w=>w.includes('LIKE') ? w+" ESCAPE '\\'" : w).join(' AND ')}` : '';
    const total = db.prepare(`SELECT count(*) n FROM articles a ${clause}`).get(...params).n;
    const n = Math.max(1,Math.min(Math.ceil(total/50)||1,parseInt(url.searchParams.get('page'))||1));
    const rows = db.prepare(`SELECT a.*,
      max(a.updated_at,coalesce((SELECT max(updated_at) FROM records WHERE article_id=a.id),a.updated_at)) updated,
      (SELECT count(*) FROM project_articles pa WHERE pa.article_id=a.id) project_count
      FROM articles a LEFT JOIN article_recent_open recent ON recent.article_id=a.id ${clause} ORDER BY ${order} LIMIT 50 OFFSET ?`).all(...params,(n-1)*50);
    const pageUrl = n => { const sp = new URLSearchParams(url.searchParams); sp.set('page',n); return '/articles?'+sp; };
    const create = writable(req.user) ? `<button type="button" class="primary" data-open-dialog="new-article">+ Dodaj artykuł</button><dialog class="form-dialog" id="new-article"><form method="dialog" class="dialog-head"><strong>Dodaj artykuł</strong><button type="submit" aria-label="Zamknij">×</button></form><form method="post" action="/articles" class="dialog-body">${csrf}<p class="muted small">Indeks wewnętrzny artykułu zostanie nadany automatycznie.</p>${input('symbol','Symbol artykułu',true)}<label>Opis dzianiny<input name="description" maxlength="6000"></label><div class="actions"><button type="button" data-close-dialog>Anuluj</button><button class="primary">Utwórz artykuł</button></div></form></dialog>` : '';
    let backup = '';
    if(req.user.role === 'admin') { const s=ctx.readBackup(); const ok=s?.ok && s.last_success && Date.now()-Date.parse(s.last_success)<36*3600000; backup=`<div class="notice ${ok?'success':'warning'}">Kopie zapasowe: ${s?.last_success ? date(s.last_success) : 'brak potwierdzonej kopii'}${ok?'':' — sprawdź harmonogram z administratorem.'}</div>`; }
    page(`<div class="pagehead"><div><span class="eyebrow">GŁÓWNA KARTOTEKA</span><h1>Artykuły</h1><p class="muted"><span data-live-count>${total}</span> artykułów · wspólna kartoteka wszystkich produktów.</p></div>${create}</div>${backup}<form class="searchbar" data-live-search><input name="q" value="${e(q)}" placeholder="Szukaj symbolu lub opisu" aria-label="Szukaj"><select name="sort" aria-label="Sortowanie">${Object.entries({recent:'Ostatnio otwierane',newest:'Najnowsze',oldest:'Najstarsze',updated:'Ostatnio aktualizowane',symbol:'Symbol A–Z'}).map(([k,v])=>`<option value="${k}" ${sort===k?'selected':''}>${v}</option>`).join('')}</select></form>${suggestions}<div data-live-results aria-live="polite"><div class="panel scroll"><table class="listing"><thead><tr><th>Artykuł</th><th>Utworzono</th><th>Aktualizacja</th><th>Projekty / próby</th><th>Technologia</th><th></th></tr></thead><tbody>${rows.map(a=>`<tr><td><a class="item-title${Owners.articleOwner(db,a.id,a.symbol)?' yw-owner-text':''}" style="--owner-hue:${Owners.color(Owners.articleOwner(db,a.id,a.symbol))}" href="/articles/${a.id}">${e(a.symbol)}</a></td><td>${date(a.created_at)}</td><td>${date(a.updated)}</td><td>${a.project_count}</td><td>${a.active_spec?'Zatwierdzona':'Do opracowania'}</td><td class="row-actions">${writable(req.user)?`<a class="delete-x" href="/articles/${a.id}/delete" aria-label="Archiwizuj artykuł ${e(a.symbol)}" title="Archiwizuj">×</a>`:''}</td></tr>`).join('')||'<tr><td colspan="6">Brak artykułów.</td></tr>'}</tbody></table></div><div class="pagination">${n>1?`<a href="${e(pageUrl(n-1))}">← Poprzednia</a>`:''}Strona ${n}${n*50<total?`<a href="${e(pageUrl(n+1))}">Następna →</a>`:''}</div></div>`);return true;
  }
  if(p === '/articles' && req.method === 'POST') {
    edit(); const id=transaction(()=> {
      const aid=associate(ctx,null,{...form,article_mode:'new'});
      db.prepare('UPDATE articles SET description=?,updated_by=? WHERE id=?').run(String(form.description||'').slice(0,6000),req.user.id,aid);
      audit(req.user,'Utworzono artykuł',null,`Artykuł ${aid}`,aid); return aid;
    });redirect(req,res,`/articles/${id}`);return true;
  }
  const sheet=p.match(/^\/articles\/(\d+)\/technical-sheet$/);
  if(sheet&&req.method==='GET'){
    const id=Number(sheet[1]),article=getArticle(db,id,fail);
    if(article.archived_at||article.purged_at)fail(409,'Artykuł jest zarchiwizowany.');
    const approved=article.active_spec?db.prepare("SELECT * FROM records WHERE id=? AND article_id=? AND state='approved' AND kind='spec'").get(article.active_spec,id):null;
    const spec=approved||db.prepare("SELECT * FROM records WHERE article_id=? AND kind='spec' AND archived_at IS NULL ORDER BY updated_at DESC,id DESC LIMIT 1").get(id);
    let payload={};if(spec){try{payload=JSON.parse(spec.payload||'{}');}catch{fail(409,'Nie można odczytać specyfikacji artykułu.');}}
    const photo=db.prepare('SELECT id FROM photos WHERE article_id=? ORDER BY id DESC LIMIT 1').get(id);
    send(req,res,200,require('./technical-sheet').render(article,payload,url.searchParams.get('lang')==='en'?'en':'pl',Boolean(approved),photo?.id,{author:initials(req.user.name),at:ctx.now()}));
    return true;
  }
  const articleComment=p.match(/^\/articles\/(\d+)\/comments$/);
  if(articleComment&&req.method==='POST'){
    edit();const id=Number(articleComment[1]),article=getArticle(db,id,fail),content=String(form.content||'').slice(0,3000),commentId=Number(form.comment_id||0);
    if(article.archived_at||article.purged_at)fail(409,'Nie można dodawać komentarzy do zarchiwizowanego artykułu.');
    let saved;
    transaction(()=>{
      const current=getArticle(db,id,fail);if(current.archived_at||current.purged_at)fail(409,'Nie można dodawać komentarzy do zarchiwizowanego artykułu.');
      if(commentId){
        const existing=db.prepare('SELECT * FROM article_comments WHERE id=? AND article_id=?').get(commentId,id);
        if(!existing||existing.author_user_id!==req.user.id)fail(409,'Nie można edytować tego komentarza. Odśwież stronę i spróbuj ponownie.');
        if(!content.trim()){saved=existing;return;}
        if(existing.content!==content)db.prepare('UPDATE article_comments SET content=? WHERE id=?').run(content,commentId);
        saved=db.prepare('SELECT * FROM article_comments WHERE id=?').get(commentId);
      }else{
        if(!content.trim()){saved=null;return;}
        const stamp=now(),result=db.prepare('INSERT INTO article_comments(article_id,author_user_id,author_name,content,created_at) VALUES(?,?,?,?,?)').run(id,req.user.id,req.user.name,content,stamp);
        saved=db.prepare('SELECT * FROM article_comments WHERE id=?').get(Number(result.lastInsertRowid));
      }
      audit(req.user,'Zapisano komentarz artykułu',null,JSON.stringify({article_id:id,comment_id:saved.id,author:req.user.name,content:saved.content,at:saved.created_at}),id);
    });
    return send(req,res,200,JSON.stringify({ok:true,comment:saved?{id:saved.id,author_name:saved.author_name,author_initials:initials(saved.author_name),content:saved.content,created_at:saved.created_at}:null}),'application/json; charset=utf-8');
  }
  const articleCommentDelete=p.match(/^\/articles\/(\d+)\/comments\/(\d+)\/delete$/);
  if(articleCommentDelete){
    const id=Number(articleCommentDelete[1]),commentId=Number(articleCommentDelete[2]);
    if(req.method==='GET'){
      edit();const article=getArticle(db,id,fail),comment=db.prepare('SELECT * FROM article_comments WHERE id=? AND article_id=?').get(commentId,id);
      if(article.archived_at||article.purged_at)fail(409,'Nie można usuwać komentarzy z zarchiwizowanego artykułu.');if(!comment)fail(404,'Nie znaleziono komentarza.');
      const body=`<a class="breadcrumb" href="/articles/${id}">← ${e(article.symbol)}</a><div class="pagehead"><div><span class="eyebrow">KARTOTEKA ARTYKUŁU</span><h1>Potwierdź usunięcie komentarza</h1></div></div><section class="panel padded"><p><strong>${e(comment.author_name)} · ${date(comment.created_at)}</strong></p><blockquote class="delete-comment-quote">${e(comment.content)}</blockquote><form method="post" action="/articles/${id}/comments/${commentId}/delete" class="actions">${csrf}<a class="button" href="/articles/${id}">Wróć do artykułu</a><button class="danger">Potwierdź usunięcie komentarza</button></form></section>`;
      page(body);return true;
    }
    if(req.method==='POST'){
      edit();const article=getArticle(db,id,fail);if(article.archived_at||article.purged_at)fail(409,'Nie można usuwać komentarzy z zarchiwizowanego artykułu.');
      transaction(()=>{const comment=db.prepare('SELECT * FROM article_comments WHERE id=? AND article_id=?').get(commentId,id);if(!comment)fail(404,'Nie znaleziono komentarza.');db.prepare('DELETE FROM article_comments WHERE id=? AND article_id=?').run(commentId,id);audit(req.user,'Usunięto komentarz artykułu',null,JSON.stringify({article_id:id,comment_id:commentId,author:comment.author_name,content:comment.content,at:comment.created_at}),id);});
      redirect(req,res,`/articles/${id}`,'Komentarz został usunięty.');return true;
    }
  }
  const match=p.match(/^\/articles\/(\d+)(?:\/(metadata|symbol|new|copy|delete|restore|purge|production-note|minimum-stock))?$/);
  if(!match) return false;
  const resolved=require('./article-merge').resolve(db,Number(match[1]));
  if(resolved!==Number(match[1])){
    if(req.method!=='GET'||match[2])fail(409,'Artykuł został scalony. Otwórz artykuł docelowy.');
    redirect(req,res,'/articles/'+resolved,'Ten artykuł został scalony.');return true;
  }
  const id=Number(match[1]), a=getArticle(db,id,fail), action=match[2];
  req.sourceImportNotice=SourceImport.noticeForArticle(db,id);
  if(action==='copy'&&req.method==='GET') {
    edit();if(a.archived_at||a.purged_at)fail(409,'Zarchiwizowanego artykułu nie można kopiować. Najpierw przywróć go z archiwum.');
    const source=a.active_spec?db.prepare("SELECT * FROM records WHERE id=? AND kind='spec' AND archived_at IS NULL").get(a.active_spec):db.prepare("SELECT * FROM records WHERE article_id=? AND kind='spec' AND archived_at IS NULL ORDER BY id DESC LIMIT 1").get(id);
    const suggestedSymbol=`${a.symbol} XYZ`;
    page(`<a class="breadcrumb" href="/articles/${id}">← ${e(a.symbol)}</a><div class="pagehead"><div><span class="eyebrow">NOWY WARIANT</span><h1>Kopiuj artykuł</h1><p class="muted">Utworzymy osobny artykuł z niezależną specyfikacją, którą będzie można zmieniać bez wpływu na źródło.</p></div></div><section class="panel padded"><h2>Indeks wariantu</h2><p>Proponowany symbol: <strong>${e(suggestedSymbol)}</strong>. Indeks wewnętrzny zostanie nadany automatycznie.</p><form method="post" action="/articles/${id}/copy" class="copy-article-form">${csrf}<label>Nowy symbol artykułu<input name="symbol" maxlength="150" placeholder="${e(suggestedSymbol)}" required></label><label>Opis artykułu<input name="description" maxlength="6000" value="${e(a.description)}"></label>${source?`<p class="muted copy-article-source">Specyfikacja do skopiowania: ${e(a.symbol)} · wpis #${source.id}${source.state==='approved'?' · obowiązująca':''}</p>`:'<p class="muted copy-article-source">Artykuł nie ma jeszcze specyfikacji. Powstanie nowy pusty szkic.</p>'}<div class="actions copy-article-actions"><a class="button" href="/articles/${id}">Anuluj</a><button class="primary">Utwórz wariant i edytuj</button></div></form></section>`);return true;
  }
  if(action==='copy'&&req.method==='POST') {
    edit();if(a.archived_at||a.purged_at)fail(409,'Zarchiwizowanego artykułu nie można kopiować. Najpierw przywróć go z archiwum.');
    const symbol=String(form.symbol||'').trim();if(!symbol||symbol.length>150)fail(400,'Podaj symbol wariantu (do 150 znaków).');
    const symbolKey=symbol.toUpperCase().replace(/\s/g,'');
    const rid=transaction(()=>{
      if(db.prepare('SELECT id FROM articles WHERE symbol_key=? LIMIT 1').get(symbolKey))fail(409,'Artykuł o takim symbolu już istnieje.');
      const source=a.active_spec?db.prepare("SELECT * FROM records WHERE id=? AND kind='spec' AND archived_at IS NULL").get(a.active_spec):db.prepare("SELECT * FROM records WHERE article_id=? AND kind='spec' AND archived_at IS NULL ORDER BY id DESC LIMIT 1").get(id);
      const target=ctx.makeArticle(null,symbol,req.user.id);
      db.prepare('UPDATE articles SET description=?,category_id=?,updated_by=? WHERE id=?').run(String(form.description||'').slice(0,6000),a.category_id,req.user.id,target.id);
      db.prepare('INSERT OR IGNORE INTO project_articles(project_id,article_id) SELECT project_id,? FROM project_articles WHERE article_id=?').run(target.id,id);
      const v=source?JSON.parse(source.payload):blank();v.symbol=symbol;
      const stamp=now();
      const result=db.prepare("INSERT INTO records(project_id,article_id,kind,symbol,number,base_id,expected_active,payload,created_at,updated_at) VALUES(?,?, 'spec',?,?,?,?,?,?,?)").run(source?.project_id||a.project_id||null,target.id,symbol,source?.number||'',source?.id||null,null,JSON.stringify(v),stamp,stamp);
      const newId=Number(result.lastInsertRowid);audit(req.user,'Utworzono wariant artykułu',newId,`Na podstawie artykułu #${id} (${a.symbol})`,target.id);return newId;
    });
    redirect(req,res,`/records/${rid}/edit?new_article=1`,'Utworzono niezależny wariant. Zmiany w szkicu nie zmienią artykułu źródłowego.');return true;
  }
  if(req.method==='POST'&&action==='production-note') {
    edit();if(a.archived_at||a.purged_at)fail(409,'Zarchiwizowanego artykułu nie można edytować.');
    const note=String(form.production_notes||'').trim().slice(0,6000);
    transaction(()=>{
      const current=getArticle(db,id,fail);if(current.archived_at||current.purged_at)fail(409,'Zarchiwizowanego artykułu nie można edytować.');
      if(current.pending_production_notes===note)return;
      db.prepare('UPDATE articles SET pending_production_notes=?,updated_at=?,updated_by=? WHERE id=?').run(note,now(),req.user.id,id);
      audit(req.user,'Zapisano jednorazowe informacje do produkcji',null,JSON.stringify({article:current.symbol,note}),id);
    });
    redirect(req,res,`/articles/${id}`,note?'Informacje zostaną dołączone do następnej wydanej karty.':'Usunięto oczekujące informacje do produkcji.');return true;
  }
  if(req.method==='POST'&&action==='minimum-stock') {
    edit();if(a.archived_at||a.purged_at)fail(409,'Zarchiwizowanego artykułu nie można edytować.');
    const raw=String(form.min_stock_kg??'').trim().replace(',','.');
    const minimum=raw===''?null:Number(raw);
    if(minimum!==null&&(!Number.isFinite(minimum)||minimum<0||minimum>100000000))fail(400,'Podaj prawidłowy stan minimalny w kg (wartość nieujemna).');
    const standardProduct=String(form.standard_product||'')==='1'?1:0;
    transaction(()=>{
      const current=getArticle(db,id,fail);if(String(form.updated_at)!==current.updated_at)fail(409,'Artykuł został zmieniony. Odśwież dane przed zapisem.');
      const before=current.min_stock_kg==null?null:Number(current.min_stock_kg);
      const beforeStandard=Number(current.standard_product||0);
      if(before===minimum&&beforeStandard===standardProduct)return;
      db.prepare('UPDATE articles SET min_stock_kg=?,standard_product=?,updated_at=?,updated_by=? WHERE id=?').run(minimum,standardProduct,now(),req.user.id,id);
      audit(req.user,'Zmieniono ustawienia stanu artykułu',null,JSON.stringify({article:current.symbol,before_min_stock_kg:before,after_min_stock_kg:minimum,before_standard_product:beforeStandard,after_standard_product:standardProduct}),id);
    });
    if(req.headers['x-requested-with']==='fetch') {
      const current=getArticle(db,id,fail);
      return send(req,res,200,JSON.stringify({ok:true,updated_at:current.updated_at,min_stock_kg:current.min_stock_kg,standard_product:Number(current.standard_product||0)}),'application/json; charset=utf-8');
    }
    redirect(req,res,`/articles/${id}`,minimum===null?'Usunięto ustalony stan minimalny.':`Zapisano stan minimalny: ${minimum.toLocaleString('pl-PL')} kg.`);return true;
  }
  if(req.method==='POST'&&action==='purge') {
    edit();if(!a.archived_at||a.purged_at)fail(409,'Artykuł nie jest dostępny do usunięcia z archiwum.');
    ArchiveCleanup.purgeArticle(db,id,ctx.photos.directory);
    audit(req.user,'Usunięto artykuł z archiwum',null,`Artykuł #${id}: ${a.symbol}`);
    redirect(req,res,'/archive','Artykuł usunięto z widocznego archiwum. Historyczne specyfikacje, próby i karty pozostają dostępne.');return true;
  }
  if(req.method==='POST') {
    edit();
    if(action!=='restore'&&(a.archived_at||a.purged_at))fail(409,'Zarchiwizowanego artykułu nie można edytować. Najpierw przywróć go z archiwum.');
    let firstArticleSpec=false;
    const result=transaction(()=>{
      if(action==='delete') {
        const current=getArticle(db,id,fail);if(current.archived_at||current.purged_at)fail(409,'Ten artykuł jest już w archiwum.');
        db.prepare('UPDATE articles SET archived_at=? WHERE id=?').run(now(),id);audit(req.user,'Przeniesiono artykuł do archiwum',null,`Artykuł #${id}: ${a.symbol}`);
      } else if(action==='restore') {
        const current=getArticle(db,id,fail);if(!current.archived_at||current.purged_at)fail(409,'Tego artykułu nie można przywrócić.');
        if(Date.now()-Date.parse(current.archived_at)>30*86400000)fail(409,'Minęło 30 dni. Artykuł pozostaje zachowany w historii, ale nie można go już przywrócić.');
        db.prepare('UPDATE articles SET archived_at=NULL WHERE id=?').run(id);audit(req.user,'Przywrócono artykuł z archiwum',null,`Artykuł #${id}: ${a.symbol}`);
      } else if(action==='metadata') {
        if(String(form.updated_at)!==getArticle(db,id,fail).updated_at) fail(409,'Artykuł został zmieniony. Odśwież dane przed zapisem.');
        const stamp=new Date().toISOString();
        db.prepare('UPDATE articles SET description=?,updated_at=?,updated_by=? WHERE id=?').run(String(form.description||'').slice(0,6000),stamp,req.user.id,id);
        audit(req.user,'Zmieniono opis artykułu',null,`Artykuł ${id}`);
      } else if(action==='symbol') {
        const current=getArticle(db,id,fail);
        if(String(form.updated_at)!==current.updated_at) fail(409,'Artykuł został zmieniony. Odśwież dane przed zapisem.');
        const symbol=String(form.symbol||'').trim();
        if(!symbol||symbol.length>150) fail(400,'Podaj symbol artykułu (do 150 znaków).');
        const stamp=now();
        require('./article-merge').renameWithAlias(db,current,symbol,stamp,req.user.id,fail);
        const linkedRecords=db.prepare('SELECT id,payload FROM records WHERE article_id=?').all(id);
        const updateRecord=db.prepare('UPDATE records SET symbol=?,payload=? WHERE id=?');
        for(const record of linkedRecords) {
          let payload={};try{payload=JSON.parse(record.payload||'{}')}catch{}
          payload.symbol=symbol;
          updateRecord.run(symbol,JSON.stringify(payload),record.id);
        }
        audit(req.user,'Zmieniono symbol artykułu',null,JSON.stringify({before:current.symbol,after:symbol}),id);
      } else if(action==='new') {
        firstArticleSpec=!db.prepare('SELECT 1 FROM records WHERE article_id=? AND archived_at IS NULL LIMIT 1').get(id);
        const source=db.prepare("SELECT * FROM records WHERE article_id=? AND kind='spec' AND archived_at IS NULL ORDER BY id DESC LIMIT 1").get(id);
        const v=source?JSON.parse(source.payload):blank();v.symbol=a.symbol;if(!source)v.date=ctx.todayWarsaw();
        const rid=db.prepare("INSERT INTO records(article_id,kind,symbol,base_id,payload,created_at,updated_at,expected_active) VALUES(?,'spec',?,?,?,?,?,?)").run(id,a.symbol,source?.id||null,JSON.stringify(v),now(),now(),a.active_spec).lastInsertRowid;
        audit(req.user,'Utworzono specyfikację artykułu',rid,source?`Na podstawie wpisu ${source.id}`:'');return Number(rid);
      } else fail(404,'Nie znaleziono operacji.');
    });
    if(action==='metadata'&&req.headers['x-requested-with']==='fetch') {
      const current=getArticle(db,id,fail);
      return send(req,res,200,JSON.stringify({ok:true,updated_at:current.updated_at,description:current.description}),'application/json; charset=utf-8');
    }
    redirect(req,res,result?`/records/${result}/edit${firstArticleSpec?'?new_article=1':''}`:action==='delete'?safeReturnTo(url,id):`/articles/${id}`);return true;
  }
    if(req.method==='GET'&&action==='delete') {
      edit();if(a.archived_at||a.purged_at)fail(409,'Ten artykuł jest już w archiwum.');
      page(V.confirmArchiveArticlePage({user:req.user,csrf:req.session.csrf,flashes:ctx.getFlashes(req),a,returnTo:safeReturnTo(url,id)}));return true;
    }
    if(req.method==='GET'&&action==='purge') {
      edit();if(!a.archived_at||a.purged_at)fail(409,'Ten artykuł nie jest w archiwum.');
      page(V.confirmPurgeArticlePage({user:req.user,csrf:req.session.csrf,flashes:ctx.getFlashes(req),a}));return true;
    }
    if(req.method!=='GET'||action) return false;
  if(!a.archived_at&&!a.purged_at) {
    db.prepare('INSERT INTO article_recent_open(article_id,opened_at) VALUES(?,?) ON CONFLICT(article_id) DO UPDATE SET opened_at=excluded.opened_at').run(id,Date.now());
  }
    const isWritable=writable(req.user)&&!a.archived_at&&!a.purged_at;
  const articleUpdated=db.prepare('SELECT max(a.updated_at,coalesce((SELECT max(updated_at) FROM records WHERE article_id=a.id),a.updated_at)) updated FROM articles a WHERE a.id=?').get(id).updated;
  const creator=db.prepare(`SELECT coalesce(creator.name,(SELECT u.name FROM audit x JOIN users u ON u.id=x.user_id WHERE EXISTS(SELECT 1 FROM audit_articles aa WHERE aa.audit_id=x.id AND aa.article_id=a.id) OR EXISTS(SELECT 1 FROM records r WHERE r.id=x.record_id AND r.article_id=a.id) ORDER BY x.at ASC,x.id ASC LIMIT 1)) name FROM articles a LEFT JOIN users creator ON creator.id=a.created_by WHERE a.id=?`).get(id)?.name;
  const updater=db.prepare(`SELECT coalesce(updater.name,(SELECT u.name FROM audit x JOIN users u ON u.id=x.user_id WHERE EXISTS(SELECT 1 FROM audit_articles aa WHERE aa.audit_id=x.id AND aa.article_id=a.id) OR EXISTS(SELECT 1 FROM records r WHERE r.id=x.record_id AND r.article_id=a.id) ORDER BY x.at DESC,x.id DESC LIMIT 1)) name FROM articles a LEFT JOIN users updater ON updater.id=a.updated_by WHERE a.id=?`).get(id)?.name;
  const projects=db.prepare('SELECT p.* FROM projects p JOIN project_articles pa ON pa.project_id=p.id WHERE pa.article_id=? ORDER BY p.created_at DESC,p.id DESC').all(id);
  const historyPage=Math.max(1,parseInt(url.searchParams.get('history_page'))||1);
  const recordCount=db.prepare('SELECT count(*) n FROM records WHERE article_id=? AND archived_at IS NULL').get(id).n;
  const currentStock=db.prepare(`SELECT count(b.local_id) pieces,round(coalesce(sum(b.weight_kg),0),2) weight_kg
    FROM production_bales b LEFT JOIN warehouse_bale_flags f ON f.bale_local_id=b.local_id
    WHERE b.article_id=? AND ${Warehouse.activeStockSql()}`).get(id);
  const currentStockLots=db.prepare(`SELECT trim(coalesce(b.lot,'')) lot,count(*) pieces,round(coalesce(sum(b.weight_kg),0),2) weight_kg
    FROM production_bales b LEFT JOIN warehouse_bale_flags f ON f.bale_local_id=b.local_id
    WHERE b.article_id=? AND ${Warehouse.activeStockSql()} GROUP BY trim(coalesce(b.lot,'')) ORDER BY lot COLLATE NOCASE`).all(id);
  const lotColorClass=lot=>{const value=String(lot||'').trim();if(!value||/\s/.test(value)||!/\d/.test(value)||!/^[\p{L}\d#./_-]+$/u.test(value))return 'lot-descriptive';let hash=0;for(const char of value.toLocaleUpperCase('pl-PL'))hash=((hash*31)+char.codePointAt(0))>>>0;return `lot-color-${hash%8}`;};
  const stockLotsView=currentStockLots.length?`<div class="article-current-stock-lots">${currentStockLots.map(row=>`<span class="article-current-stock-lot ${lotColorClass(row.lot)}"><strong>${row.lot?`LOT ${e(row.lot)}`:'Bez LOT-u'}</strong><span>${row.pieces} szt.</span><span>${Number(row.weight_kg||0).toLocaleString('pl-PL',{minimumFractionDigits:2,maximumFractionDigits:2})} kg</span></span>`).join('')}</div>`:'';
  const currentStockView=`<div class="article-stock-summary"><div class="article-current-stock"><span>Stan bieżący</span><strong>${currentStock?.pieces??0} <small>szt</small></strong><strong>${Number(currentStock?.weight_kg??0).toLocaleString('pl-PL',{minimumFractionDigits:2,maximumFractionDigits:2})} <small>kg</small></strong></div>${stockLotsView}</div>`;
  const currentRecord=db.prepare('SELECT r.*,1 is_current FROM records r WHERE r.id=? AND r.archived_at IS NULL').get(a.active_spec);
  const articleComments=db.prepare('SELECT id,author_name,author_user_id,content,created_at FROM article_comments WHERE article_id=? ORDER BY id').all(id);
  const finishingRecipes=db.prepare("SELECT r.id,r.name,r.target_color,r.raw_symbol,r.target_grammage,r.target_width_cm,r.recipe_details,p.name finishing_plant_name FROM finishing_recipes r LEFT JOIN finishing_plants p ON p.id=r.finishing_plant_id WHERE r.active=1 AND upper(replace(replace(replace(replace(r.raw_symbol,' ',''),'/', ''),'(',''),')',''))=upper(replace(replace(replace(replace(?,' ',''),'/', ''),'(',''),')','')) ORDER BY coalesce(r.target_grammage,999999),coalesce(r.target_width_cm,999999),r.name COLLATE NOCASE,r.id").all(a.symbol);
  const recentFinishes=db.prepare("SELECT r.id,r.received_at,r.finished_pieces,r.finished_meters,r.finished_weight_kg,r.actual_grammage,r.actual_width_cm,r.actual_color,b.finishing_lot,o.trade_symbol,o.target_color,o.raw_symbol,fp.name finishing_plant_name,ur.name receiver,uo.name order_author,us.name settler FROM finishing_receipts r JOIN finishing_batches b ON b.id=r.batch_id JOIN finishing_orders o ON o.id=b.order_id LEFT JOIN finishing_plants fp ON fp.id=o.finishing_plant_id LEFT JOIN users ur ON ur.id=r.created_by LEFT JOIN users uo ON uo.id=o.created_by LEFT JOIN finishing_settlements fs ON fs.batch_id=b.id LEFT JOIN users us ON us.id=fs.approved_by WHERE upper(replace(replace(replace(replace(o.raw_symbol,' ',''),'/', ''),'(',''),')',''))=upper(replace(replace(replace(replace(?,' ',''),'/', ''),'(',''),')','')) AND o.order_type<>'raw_sale' AND o.status<>'cancelled' AND b.cancelled_at IS NULL ORDER BY r.received_at DESC,r.id DESC LIMIT 10").all(a.symbol);
  const historyCount=recordCount-(currentRecord?1:0);
  const historyRecords=db.prepare("SELECT r.id,r.kind,r.symbol,r.state,r.version,r.updated_at,0 is_current FROM records r WHERE r.article_id=? AND r.archived_at IS NULL AND r.id<>coalesce(?,0) ORDER BY CASE WHEN r.kind='spec' AND r.state!='approved' THEN 0 WHEN r.kind='spec' THEN 1 ELSE 2 END,r.id DESC LIMIT 50 OFFSET ?").all(id,currentRecord?.id||0,(historyPage-1)*50);
  const records=[...(currentRecord?[currentRecord]:[]),...historyRecords];
  const cards=db.prepare('SELECT c.id,c.machine,c.created_at,u.name author FROM cards c LEFT JOIN users u ON u.id=c.created_by JOIN records r ON r.id=c.record_id WHERE r.article_id=? ORDER BY c.id DESC LIMIT 10').all(id);
  const changeRows=db.prepare(`SELECT a.*,u.name author FROM audit a JOIN records r ON r.id=a.record_id LEFT JOIN users u ON u.id=a.user_id WHERE r.article_id=? AND r.kind='spec' AND r.state='approved' AND a.action='Zatwierdzono zmianę karty' ORDER BY a.id DESC LIMIT 100`).all(id);
  const changesHistory=changeRows.map(row=>{
    let detail={};try{detail=JSON.parse(row.detail||'{}')}catch{}
    const changes=detail.before&&detail.after?Changes.changes(detail.before,detail.after):[];
    const editor=detail.author_id?db.prepare('SELECT name FROM users WHERE id=?').get(detail.author_id):null;
    return {at:detail.edited_at||row.at,author:editor?.name||row.author||'Nieznany',action:row.action,comment:detail.comment||'',changes,version:detail.version};
  }).filter(row=>row.changes.length||row.comment);
  const changesView=`<details class="article-history-details"><summary><strong>Historia zmian (${changesHistory.length})</strong></summary><section class="panel padded">${changesHistory.length?changesHistory.map(change=>`<article class="history"><strong>${date(change.at)} · ${e(initials(change.author))}${change.version?` · zatwierdzona wersja v${e(change.version)}`:''}</strong><div>${change.changes.map(item=>`<p><b>${e(item.label)}:</b> <del>${e(item.before)}</del> → <strong>${e(item.after)}</strong></p>`).join('')}${change.comment?`<p class="preline"><b>Komentarz:</b> ${e(change.comment)}</p>`:''}</div></article>`).join(''):'<p class="muted">Historia zmian pojawi się po zatwierdzeniu pierwszej zmiany karty.</p>'}</section></details>`;
  const descriptionEditor=isWritable?`<form class="article-description-editor" method="post" action="/articles/${id}/metadata" data-article-description-form hidden>${csrf}<input type="hidden" name="updated_at" value="${e(a.updated_at)}"><textarea name="description" maxlength="6000" aria-label="Opis artykułu" data-article-description-input>${e(a.description)}</textarea><span class="autosave-status" data-article-description-status aria-live="polite"></span></form>`:'';
  const symbolEditor=isWritable?`<details class="description-edit symbol-edit"><summary class="button">Edytuj symbol artykułu</summary><form method="post" action="/articles/${id}/symbol">${csrf}<input type="hidden" name="updated_at" value="${e(a.updated_at)}"><label>Symbol artykułu<input name="symbol" maxlength="150" value="${e(a.symbol)}" required></label><p class="muted small">Numer wewnętrzny artykułu (#${id}) pozostanie bez zmian. Zmiana symbolu uaktualni powiązane specyfikacje.</p><button>Zapisz symbol</button></form></details>`:'';
  const issueShortcut=a.active_spec&&['technologist','approver','admin'].includes(req.user.role)?`<a class="button article-issue-shortcut" href="/records/${a.active_spec}/issue">Wydaj kartę na maszynę</a>`:'';
  const productionNoteButton=isWritable?`<button type="button" class="button special-production-button" data-open-dialog="production-note-${id}">POLECENIA SPECJALNE – najbliższa produkcja</button>`:'';
  const productionNoteDialog=isWritable?`<dialog class="form-dialog" id="production-note-${id}"><form method="dialog" class="dialog-head"><strong>Polecenia specjalne — najbliższa produkcja</strong><button type="submit" aria-label="Zamknij">×</button></form><form method="post" action="/articles/${id}/production-note" class="dialog-body">${csrf}<p class="muted">Pojawią się jako ostrzeżenie na ekranie wydawania karty oraz w osobnym wierszu na dole następnej wydanej karty. Po wydaniu zostaną wyczyszczone z artykułu.</p><label>Polecenia specjalne<textarea name="production_notes" maxlength="6000" placeholder="Np. sposób pakowania, paletowanie, średnica tulei…">${e(a.pending_production_notes||'')}</textarea></label><div class="actions"><button type="button" data-close-dialog>Anuluj</button><button class="primary">Zapisz polecenia</button></div></form></dialog>`:'';
  const newSpecButton=isWritable?`<form method="post" action="/articles/${id}/new" class="article-new-spec">${csrf}<button class="primary">Dodaj/popraw specyfikację</button></form>`:'';
  const copyArticleButton=isWritable?`<a class="button" href="/articles/${id}/copy">Kopiuj jako nowy artykuł</a>`:'';
  const specs=records.filter(r=>r.kind==='spec'),trials=records.filter(r=>r.kind==='trial'),current=specs.find(r=>r.is_current),drafts=specs.filter(r=>r.state!=='approved'),history=specs.filter(r=>r.state==='approved'&&!r.is_current);
  const tile=r=>`<a class="record-tile" href="/records/${r.id}"><span class="badge ${e(r.state)}">${e(V.STATE[r.state])}${r.version?` · v${r.version}`:''}</span><h3>${e(r.symbol)}</h3><p>${r.is_current?'Obowiązująca technologia':r.state==='approved'?'Archiwalna wersja':'Robocza — nie wpływa na produkcję do czasu zatwierdzenia'}</p><small>${date(r.updated_at)} · wpis ${r.id}</small></a>`;
  let currentPayload={};try{currentPayload=current?.payload?JSON.parse(current.payload):{}}catch{}
  const articleCommentRows=articleComments.map(comment=>`<article class="project-comment" data-comment-entry="${comment.id}"><div class="project-comment-meta"><strong data-comment-author>${e(initials(comment.author_name))}</strong><time data-comment-time>${date(comment.created_at)}</time>${isWritable?`<a class="delete-x project-comment-delete" href="/articles/${id}/comments/${comment.id}/delete" aria-label="Usuń komentarz: ${e(comment.content.slice(0,80))}" title="Usuń komentarz">×</a>`:''}</div><p class="preline" data-comment-content>${e(comment.content)}</p></article>`).join('');
  const articleCommentForm=isWritable?`<form class="comment-composer" action="/articles/${id}/comments" data-comment-composer data-comment-delete-base="/articles/${id}/comments/">${csrf}<label>Dodaj komentarz<textarea name="content" maxlength="3000" data-comment-input placeholder="Dopisz komentarz do artykułu…"></textarea></label><span class="autosave-status muted small" data-comment-status aria-live="polite">Komentarz zapisze się automatycznie.</span></form>`:'';
  const articleCommentSection=`<details class="article-comment-details" data-comment-journal><summary><strong>Komentarze (${articleComments.length})</strong><span class="muted small">zapis automatyczny</span></summary><section class="panel padded comment-journal"><div class="project-comment-list" data-comment-list>${articleCommentRows||'<p class="muted" data-comment-empty>Nie dodano jeszcze komentarzy.</p>'}</div>${articleCommentForm}</section></details>`;
  const draftsView=drafts.length?`<section class="draft-specs"><h2>Robocze zmiany</h2><p class="muted small">Wymagają zatwierdzenia i nie zastępują aktualnej specyfikacji.</p><div class="grid">${drafts.map(r=>`<div class="draft-spec-entry">${tile(r)}${isWritable&&r.state==='draft'?`<a class="delete-x" href="/records/${r.id}/delete" aria-label="Archiwizuj roboczą specyfikację ${e(r.symbol)}" title="Archiwizuj roboczą specyfikację">×</a>`:''}</div>`).join('')}</div></section>`:'';
  const historyView=history.length?`<details class="spec-history"><summary>Archiwalne wersje (${history.length})</summary><div class="grid">${history.map(tile).join('')}</div></details>`:'';
  const historyPagination=historyPage>1||historyPage*50<historyCount?`<div class="pagination">${historyPage>1?`<a href="?history_page=${historyPage-1}">← Poprzednie wpisy</a>`:''}${historyPage*50<historyCount?`<a href="?history_page=${historyPage+1}">Kolejne wpisy →</a>`:''}</div>`:'';
  const trialsView=trials.length?`<h2>Próby i warianty</h2><div class="grid">${trials.map(r=>`<div class="draft-spec-entry">${tile(r)}${isWritable&&r.state==='draft'?`<a class="delete-x" href="/records/${r.id}/delete" aria-label="Archiwizuj roboczy wariant ${e(r.symbol)}" title="Archiwizuj roboczy wariant">×</a>`:''}</div>`).join('')}</div>`:'';
  const finishingVariants=new Map();
  for(const recipe of finishingRecipes){
    if(recipe.target_grammage==null||recipe.target_width_cm==null)continue;
    const grammage=Number(recipe.target_grammage),width=Number(recipe.target_width_cm);
    if(!Number.isFinite(grammage)||!Number.isFinite(width))continue;
    const key=`${grammage.toFixed(2)}|${width.toFixed(2)}`;
    if(!finishingVariants.has(key))finishingVariants.set(key,{grammage,width});
  }
  const exampleFinishingOrder=db.prepare(`SELECT o.id,b.finishing_lot,b.sent_at,max(r.received_at) received_at FROM finishing_orders o
    JOIN finishing_batches b ON b.order_id=o.id JOIN finishing_receipts r ON r.batch_id=b.id
    WHERE upper(replace(replace(replace(replace(o.raw_symbol,' ',''),'/', ''),'(',''),')',''))=upper(replace(replace(replace(replace(?,' ',''),'/', ''),'(',''),')',''))
      AND round(o.target_grammage,2)=? AND round(o.target_width_cm,2)=?
      AND o.order_type<>'raw_sale' AND o.status<>'cancelled' AND b.cancelled_at IS NULL
    GROUP BY o.id,b.id ORDER BY max(r.received_at) DESC,o.id DESC LIMIT 1`);
  const finishingVariantRows=[...finishingVariants.values()].map((variant,index)=>{
    const example=exampleFinishingOrder.get(a.symbol,variant.grammage,variant.width);
    let exampleOrderNo=String(example?.finishing_lot||'').trim();
    const exampleYear=String(example?.sent_at||example?.received_at||'').slice(0,4);
    if(exampleOrderNo&&/^\d{4}$/.test(exampleYear)){
      const qualified=exampleOrderNo.match(/^(.*)\/(\d{4})$/);
      exampleOrderNo=qualified?`${qualified[1]}/${qualified[2].slice(-2)}`:`${exampleOrderNo}/${exampleYear.slice(-2)}`;
    }
    return `<div class="stage-parameter-group"><strong>Wariant ${index+1}</strong><div><span>Gramatura: ${e(variant.grammage.toLocaleString('pl-PL',{maximumFractionDigits:2}))} g/m²</span><span>Szerokość: ${e(variant.width.toLocaleString('pl-PL',{maximumFractionDigits:2}))} cm</span>${example&&exampleOrderNo?`<span>Przykładowe zlecenie: <a href="/finishing/orders/${example.id}">${e(exampleOrderNo)}</a></span>`:''}</div></div>`;
  }).join('');
  const finishingVariantsTitle=`Możliwe warianty wykończenia (${finishingVariants.size})`;
  const finishingVariantsContent=`${finishingVariantRows||'<p class="muted">Brak aktywnych receptur z podaną gramaturą i szerokością.</p>'}${isWritable?`<p><a class="button" href="/finishing/recipes/new?raw_symbol=${encodeURIComponent(a.symbol)}">+ Dodaj recepturę wykończenia</a></p>`:''}`;
  const finishingRecipesView=current?'':`<section class="article-finishing-recipes"><details class="article-history-details"><summary><strong>${finishingVariantsTitle}</strong></summary><section class="panel padded">${finishingVariantsContent}</section></details></section>`;
  const currentView=current?V.articleCurrentSpecView({r:current,v:currentPayload,commentAuthor:Attribution.recordCommentAuthor(db,current,currentPayload.comments),actionButton:newSpecButton,finishingVariantsTitle,finishingVariantsContent,studiesContent:ArticleStudies.render(db,id,req.session.csrf,isWritable)}):'<section class="panel padded"><h2>Aktualna specyfikacja</h2><p class="muted">Brak zatwierdzonej technologii dla tego artykułu.</p></section>';
  const articleSpecActions=!current&&newSpecButton?`<div class="article-technology-actions">${newSpecButton}</div>`:'';
  const recentFinishingRows=recentFinishes.map(item=>{
    const qty=value=>Number(value||0).toLocaleString('pl-PL',{maximumFractionDigits:2});
    const finishedValues=[item.trade_symbol||'',item.actual_grammage==null?'':`Gramatura: ${qty(item.actual_grammage)} g/m²`,item.actual_width_cm==null?'':`Szerokość: ${qty(item.actual_width_cm)} cm`,item.actual_color||item.target_color?`Kolor: ${item.actual_color||item.target_color}`:''].filter(Boolean);
    const receivedValues=[Number(item.finished_pieces)>0?`${qty(item.finished_pieces)} szt.`:'',Number(item.finished_meters)>0?`${qty(item.finished_meters)} m`:'',Number(item.finished_weight_kg)>0?`${qty(item.finished_weight_kg)} kg`:''].filter(Boolean);
    const header=[item.finishing_lot?`Zlec. barw. ${item.finishing_lot}`:'Zlecenie bez numeru',item.finishing_plant_name||''].filter(Boolean).join(' · ');
    return `<article class="article-recent-finishing"><strong>${date(item.received_at)} · ${e(header)}</strong><small class="muted"> · Zlecenie ${e(initials(item.order_author))} · Przyjęcie ${e(initials(item.receiver))}${item.settler?` · Rozliczenie ${e(initials(item.settler))}`:''}</small><div class="stage-parameter-group"><strong>Wykończona</strong><div>${finishedValues.map(value=>`<span>${e(value)}</span>`).join('')||'<span>Brak zapisanych parametrów.</span>'}</div></div><div class="stage-parameter-group"><strong>Odebrano</strong><div>${receivedValues.map(value=>`<span>${e(value)}</span>`).join('')||'<span>Brak zapisanej ilości.</span>'}</div></div></article>`;
  }).join('');
  const recentFinishesView=`<details class="article-history-details"><summary><strong>Ostatnie wykończenia (${recentFinishes.length})</strong></summary><section class="panel padded article-recent-finishing-list">${recentFinishes.length?recentFinishingRows:'<p class="muted">Brak zarejestrowanych przyjęć z wykańczalni dla tego symbolu surowego.</p>'}</section></details>`;
  const articleArchiveNotice=a.purged_at?'<div class="notice warning"><strong>Artykuł usunięto z widocznej kartoteki.</strong> Historyczne specyfikacje, projekty i karty nadal są dostępne.</div>':a.archived_at?'<div class="notice warning"><strong>Artykuł jest w archiwum.</strong> Można go przywrócić przez 30 dni w zakładce Archiwum.</div>':'';
  const sheetLinks=a.archived_at||a.purged_at?'':`<a class="button" href="/articles/${id}/technical-sheet?lang=pl" target="_blank" rel="noopener">Karta techniczna PL ↗</a><a class="button" href="/articles/${id}/technical-sheet?lang=en" target="_blank" rel="noopener">Technical data sheet EN ↗</a>`;
  const activeActions=`${issueShortcut||productionNoteButton||copyArticleButton?`<div class="article-technology-actions">${issueShortcut}${productionNoteButton}${copyArticleButton}</div>`:''}${a.pending_production_notes?`<div class="notice production-note-saved"><strong>Polecenia specjalne do najbliższej produkcji:</strong><div class="preline">${e(a.pending_production_notes)}</div></div>`:''}${productionNoteDialog}`;
  const descriptionMarkup=isWritable?`<p class="preline article-description-value" data-article-description-view role="button" tabindex="0" aria-label="Edytuj opis artykułu" title="Kliknij, aby edytować opis">${e(a.description)||'<span class="muted">Kliknij, aby dodać opis artykułu</span>'}</p>${descriptionEditor}`:`<p class="preline">${e(a.description)}</p>`;
  const minStockForm=isWritable?`<form method="post" action="/articles/${id}/minimum-stock" class="article-min-stock-form" data-article-min-stock-form>${csrf}<input type="hidden" name="updated_at" value="${e(a.updated_at)}"><label for="article-min-stock">Stan minimalny:</label><div><input id="article-min-stock" name="min_stock_kg" type="number" min="0" max="100000000" step="0.01" value="${a.min_stock_kg==null?'':e(a.min_stock_kg)}" placeholder="np. 500" aria-label="Ustalony stan minimalny w kilogramach"><span>kg</span></div><label class="article-standard-product"><input type="checkbox" name="standard_product" value="1"${Number(a.standard_product||0)?' checked':''}> Produkt standardowy</label><span class="autosave-status muted small" data-article-min-stock-status aria-live="polite"></span></form>`:'';
  const cardsView=`<details class="article-history-details"><summary><strong>Ostatnie wydane karty (${cards.length})</strong></summary><section class="panel padded">${cards.map(c=>`<p><a href="/cards/${c.id}" target="_blank" rel="noopener">Karta #${c.id} · ${e(c.machine)} · ${date(c.created_at)} · ${e(initials(c.author))} ↗</a></p>`).join('')||'<p class="muted">Brak wydanych kart.</p>'}</section></details>`;
  page(`<a href="/articles">← Artykuły</a>${articleArchiveNotice}<div class="pagehead"><div><div class="article-symbol-line"><h1>${e(a.symbol)}</h1>${currentStockView}</div><div class="article-edit-row">${symbolEditor}${minStockForm}</div><div class="article-description" data-article-description>${descriptionMarkup}</div><p>Utworzono: ${date(a.created_at)} · <span title="Autor: ${e(creator||'Nieznany')}">${e(initials(creator))}</span> · Aktualizacja: ${date(articleUpdated)} · <span title="Ostatnio aktualizował: ${e(updater||'Nieznany')}">${e(initials(updater))}</span></p></div><div class="page-actions article-sheet-actions">${sheetLinks}</div></div>${activeActions}${articleSpecActions}<h2>TECHNOLOGIA ARTYKUŁU</h2>${currentView}${articleCommentSection}${draftsView}${historyView}<h2>Próby i warianty artykułu</h2>${trialsView||'<p class="muted">Brak prób.</p>'}${finishingRecipesView}${changesView}${historyPagination}${cardsView}${recentFinishesView}<h2>Projekty / próby</h2>${projects.map(pr=>`<p><a href="/projects/${pr.id}">${e(pr.trial_number||`#${pr.id}`)} · ${e(pr.short_description||pr.name)}</a>${pr.archived_at?' <span class="badge archived">Archiwalny</span>':''}</p>`).join('')||'<p>Artykuł nie jest jeszcze przypisany do projektu / próby.</p>'}${ctx.photos.panel('article',id,{...req,readOnly:!isWritable})}`);return true;
}
module.exports={handle,projectArticleInput,associate};
