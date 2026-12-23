'use strict';
const Owners=require('./yarn-owners');

const crypto = require('node:crypto');
const V = require('../views');
const Xlsx = require('./xlsx');

const editableRoles = ['admin', 'approver', 'technologist'];
const managerRoles = ['admin', 'approver'];
const hidden = (name, value) => `<input type="hidden" name="${V.esc(name)}" value="${V.esc(value)}">`;
const normalizeSearch = value => String(value || '').toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '');
const lotColorClass = lot => {
  const value=String(lot||'').trim();
  if(!value||/\s/.test(value)||!/\d/.test(value)||!/^[\p{L}\d#./_-]+$/u.test(value))return 'lot-descriptive';
  let hash=0;for(const char of value.toLocaleUpperCase('pl-PL'))hash=((hash*31)+char.codePointAt(0))>>>0;
  return `lot-color-${hash%8}`;
};
const printerSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 8V3h10v5M7 17H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M7 14h10v7H7z"/><path d="M18 11h.01"/></svg>';
const excelSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M7 12l4 6m0-6-4 6m7-5h2m-2 4h2"/></svg>';
const shipmentPrintIcon = (id, label) => `<a class="shipment-print-icon" href="/shipments/${id}/report" target="_blank" rel="noopener" aria-label="Drukuj raport wysyłki ${V.esc(label)}" title="Drukuj raport wysyłki">${printerSvg}</a>`;

function initialize(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS warehouse_bale_flags (
      bale_local_id TEXT PRIMARY KEY REFERENCES production_bales(local_id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK(status IN ('lost','shipped_out')),
      reason TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL,
      updated_by INTEGER REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS shipments (
      id INTEGER PRIMARY KEY, shipment_year INTEGER NOT NULL, sequence INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','closed','cancelled')),
      shipment_date TEXT NOT NULL, created_at TEXT NOT NULL, created_by INTEGER REFERENCES users(id),
      closed_at TEXT, closed_by INTEGER REFERENCES users(id), cancelled_at TEXT,
      UNIQUE(shipment_year,sequence)
    );
    CREATE TABLE IF NOT EXISTS shipment_sequence_counters (
      shipment_year INTEGER PRIMARY KEY, last_value INTEGER NOT NULL CHECK(last_value >= 0)
    );
    CREATE TABLE IF NOT EXISTS finishing_plants (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE,
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), created_at TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS warehouse_seed_state (name TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS knitting_workers (
      employee_uid TEXT PRIMARY KEY, code TEXT NOT NULL DEFAULT '', name TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), created_at TEXT NOT NULL,
      name_key TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL, updated_by INTEGER REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS finishing_types (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE,
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL, updated_by INTEGER REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS shipment_articles (
      id INTEGER PRIMARY KEY, shipment_id INTEGER NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
      article_id INTEGER NOT NULL REFERENCES articles(id), sequence INTEGER NOT NULL,
      finishing_plant_id INTEGER REFERENCES finishing_plants(id),
      closed_snapshot TEXT NOT NULL DEFAULT '',
      UNIQUE(shipment_id,sequence)
    );
    CREATE TABLE IF NOT EXISTS shipment_bales (
      id INTEGER PRIMARY KEY, shipment_article_id INTEGER NOT NULL REFERENCES shipment_articles(id),
      bale_local_id TEXT NOT NULL REFERENCES production_bales(local_id), added_at TEXT NOT NULL,
      removed_at TEXT, removed_by INTEGER REFERENCES users(id), removal_reason TEXT NOT NULL DEFAULT ''
    );
    CREATE UNIQUE INDEX IF NOT EXISTS shipment_bales_active_unique
      ON shipment_bales(bale_local_id) WHERE removed_at IS NULL;
    CREATE INDEX IF NOT EXISTS shipment_bales_by_item ON shipment_bales(shipment_article_id,removed_at,id);
    CREATE TABLE IF NOT EXISTS shipment_corrections (
      id INTEGER PRIMARY KEY, shipment_id INTEGER NOT NULL REFERENCES shipments(id),
      removed_bale_local_id TEXT NOT NULL REFERENCES production_bales(local_id),
      replacement_bale_local_id TEXT REFERENCES production_bales(local_id),
      disposition TEXT NOT NULL CHECK(disposition IN ('returned','lost','shipped_out')),
      reason TEXT NOT NULL, created_at TEXT NOT NULL, created_by INTEGER REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS shipment_correction_batches (
      id INTEGER PRIMARY KEY, shipment_id INTEGER NOT NULL REFERENCES shipments(id),
      shipment_article_id INTEGER NOT NULL REFERENCES shipment_articles(id), reason TEXT NOT NULL,
      created_at TEXT NOT NULL, created_by INTEGER REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS shipment_correction_items (
      id INTEGER PRIMARY KEY, correction_batch_id INTEGER NOT NULL REFERENCES shipment_correction_batches(id) ON DELETE CASCADE,
      bale_local_id TEXT NOT NULL REFERENCES production_bales(local_id),
      action TEXT NOT NULL CHECK(action IN ('removed','added')),
      disposition TEXT CHECK(disposition IS NULL OR disposition IN ('returned','lost','shipped_out','mistaken')),
      UNIQUE(correction_batch_id,bale_local_id,action)
    );
  `);
  const correctionItemSchema=db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='shipment_correction_items'").get()?.sql||'';
  if(!correctionItemSchema.includes("'mistaken'")){
    db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE shipment_correction_items_updated (
        id INTEGER PRIMARY KEY, correction_batch_id INTEGER NOT NULL REFERENCES shipment_correction_batches(id) ON DELETE CASCADE,
        bale_local_id TEXT NOT NULL REFERENCES production_bales(local_id),
        action TEXT NOT NULL CHECK(action IN ('removed','added')),
        disposition TEXT CHECK(disposition IS NULL OR disposition IN ('returned','lost','shipped_out','mistaken')),
        UNIQUE(correction_batch_id,bale_local_id,action)
      );
      INSERT INTO shipment_correction_items_updated SELECT * FROM shipment_correction_items;
      DROP TABLE shipment_correction_items;
      ALTER TABLE shipment_correction_items_updated RENAME TO shipment_correction_items;
      COMMIT;`);
  }
  db.prepare(`INSERT INTO shipment_sequence_counters(shipment_year,last_value)
    SELECT shipment_year,max(sequence) FROM shipments WHERE 1 GROUP BY shipment_year
    ON CONFLICT(shipment_year) DO UPDATE SET last_value=max(last_value,excluded.last_value)`).run();
  const columns=db.prepare("PRAGMA table_info('shipment_articles')").all();
  const hasPlantColumn=columns.some(column=>column.name==='finishing_plant_id');
  const uniqueIndexes=db.prepare("PRAGMA index_list('shipment_articles')").all().filter(index=>index.unique);
  const uniqueArticleIndex=uniqueIndexes.some(index=>{
    const escaped=String(index.name).replace(/"/g,'""');
    const names=db.prepare(`PRAGMA index_info("${escaped}")`).all().map(column=>column.name);
    return names.length===2&&names.includes('shipment_id')&&names.includes('article_id');
  });
  if(!hasPlantColumn||uniqueArticleIndex){
    db.exec('PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE;');
    try{
      const plantSelect=hasPlantColumn?'finishing_plant_id':'NULL';
      db.exec(`CREATE TABLE shipment_articles_next (
        id INTEGER PRIMARY KEY, shipment_id INTEGER NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
        article_id INTEGER NOT NULL REFERENCES articles(id), sequence INTEGER NOT NULL,
        finishing_plant_id INTEGER REFERENCES finishing_plants(id), closed_snapshot TEXT NOT NULL DEFAULT '',
        UNIQUE(shipment_id,sequence)
      );
      INSERT INTO shipment_articles_next(id,shipment_id,article_id,sequence,finishing_plant_id,closed_snapshot)
        SELECT id,shipment_id,article_id,sequence,${plantSelect},closed_snapshot FROM shipment_articles;
      DROP TABLE shipment_articles;
      ALTER TABLE shipment_articles_next RENAME TO shipment_articles;
      COMMIT;`);
    }catch(error){try{db.exec('ROLLBACK;')}catch{}throw error;}
    finally{db.exec('PRAGMA foreign_keys=ON;');}
  }
  db.exec(`CREATE TABLE IF NOT EXISTS warehouse_bale_tags (
    bale_local_id TEXT NOT NULL REFERENCES production_bales(local_id) ON DELETE CASCADE,
    tag TEXT NOT NULL CHECK(tag IN ('second_grade','stripe_risk')),
    created_at TEXT NOT NULL, created_by INTEGER REFERENCES users(id),
    PRIMARY KEY(bale_local_id,tag)
  );`);
  db.exec(`CREATE TABLE IF NOT EXISTS warehouse_bale_custom_statuses (
    bale_local_id TEXT PRIMARY KEY REFERENCES production_bales(local_id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK(length(trim(status)) BETWEEN 1 AND 120),
    created_at TEXT NOT NULL, created_by INTEGER REFERENCES users(id),
    updated_at TEXT NOT NULL, updated_by INTEGER REFERENCES users(id)
  );`);
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS knitting_workers_identity ON knitting_workers(lower(trim(name)),lower(trim(code)));');
  const workerColumns=db.prepare("PRAGMA table_info('knitting_workers')").all().map(column=>column.name);
  if(!workerColumns.includes('name_key')) db.exec("ALTER TABLE knitting_workers ADD COLUMN name_key TEXT NOT NULL DEFAULT '';");
  const workers=db.prepare('SELECT employee_uid,name,active,created_at FROM knitting_workers ORDER BY active DESC,created_at,employee_uid').all();
  const workersByName=new Map();
  for(const worker of workers){
    const key=normalizeSearch(worker.name);
    if(!key){db.prepare('UPDATE knitting_workers SET active=0,name_key=? WHERE employee_uid=?').run(`archived:${worker.employee_uid}`,worker.employee_uid);continue;}
    const group=workersByName.get(key)||[];group.push(worker);workersByName.set(key,group);
  }
  for(const [key,group] of workersByName){
    const canonical=group[0];
    db.prepare('UPDATE knitting_workers SET name_key=?,active=? WHERE employee_uid=?').run(key,group.some(worker=>worker.active)?1:0,canonical.employee_uid);
    for(const duplicate of group.slice(1)) db.prepare('UPDATE knitting_workers SET active=0,name_key=? WHERE employee_uid=?').run(`archived:${duplicate.employee_uid}`,duplicate.employee_uid);
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS knitting_workers_name_key ON knitting_workers(name_key);');
  const correctionColumns=db.prepare("PRAGMA table_info('shipment_corrections')").all().map(column=>column.name);
  if(!correctionColumns.includes('shipment_article_id')) db.exec('ALTER TABLE shipment_corrections ADD COLUMN shipment_article_id INTEGER REFERENCES shipment_articles(id);');
  db.exec(`UPDATE shipment_corrections SET shipment_article_id=(SELECT sb.shipment_article_id FROM shipment_bales sb WHERE sb.bale_local_id=shipment_corrections.removed_bale_local_id ORDER BY sb.id LIMIT 1) WHERE shipment_article_id IS NULL;`);
  // Do not rename legacy plant rows automatically: historical rows can coexist
  // with their canonical labels, and changing name_key would violate the UNIQUE
  // constraint while the old row is still referenced by production history.
  if(!db.prepare("SELECT 1 FROM warehouse_seed_state WHERE name='finishing-plants'").get()){
    const insertPlant=db.prepare('INSERT OR IGNORE INTO finishing_plants(name,name_key,created_at) VALUES(?,?,?)');
    for(const name of ['Anfarb','MarkoColor','Femina','Sagan']) insertPlant.run(name,normalizeSearch(name),new Date().toISOString());
    db.prepare("INSERT INTO warehouse_seed_state(name) VALUES('finishing-plants')").run();
  }
}

const money = value => Number(value || 0).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const date = value => String(value || '').split('-').reverse().join('.');
const shipmentNo = row => `${String(row.sequence).padStart(2, '0')}/${row.shipment_year}`;
// PM sequences restart every shipment year, so the year is part of the displayed identifier.
const articleNo = (shipment, item) => `PM ${String(shipment.sequence).padStart(2, '0')}-${String(item.sequence).padStart(2, '0')}/${String(shipment.shipment_year).slice(-2)}`;
const plantColors=['plant-color-orange','plant-color-blue','plant-color-green','plant-color-purple','plant-color-teal','plant-color-red'];
const plantColor = id => plantColors[(Math.max(1,Number(id)||1)-1)%plantColors.length];

function activeStockSql() {
  return `coalesce(f.status,'available')='available'
    AND NOT EXISTS (
      SELECT 1 FROM shipment_bales sb
      JOIN shipment_articles sa ON sa.id=sb.shipment_article_id
      JOIN shipments sh ON sh.id=sa.shipment_id
      WHERE sb.bale_local_id=b.local_id AND sb.removed_at IS NULL AND sh.status='closed'
    )`;
}

function articleBalances(db, q = '', options = {}) {
  const clauses = ["a.archived_at IS NULL", "a.purged_at IS NULL",
    `NOT EXISTS (SELECT 1 FROM shipment_bales sb JOIN shipment_articles sa ON sa.id=sb.shipment_article_id JOIN shipments sh ON sh.id=sa.shipment_id WHERE sb.bale_local_id=b.local_id AND sb.removed_at IS NULL AND sh.status='closed')`,
    "coalesce(f.status,'available')!='shipped_out'"];
  if (!options.includeTrials) clauses.push("trim(coalesce(b.trial_symbol,''))=''");
  const params = [];
  const query=normalizeSearch(q);
  if (query) {
    clauses.push("search_text(a.symbol || ' ' || coalesce(a.description,'')) LIKE ? ESCAPE '\\'");
    params.push(`%${query.replace(/[\\%_]/g, '\\$&')}%`);
  }
  return db.prepare(`SELECT a.id,a.symbol,count(*) visible_pieces,
      sum(CASE WHEN coalesce(f.status,'available')='available' THEN 1 ELSE 0 END) stock_pieces,
      round(sum(CASE WHEN coalesce(f.status,'available')='available' THEN b.weight_kg ELSE 0 END),2) stock_weight,
      sum(CASE WHEN f.status='lost' THEN 1 ELSE 0 END) lost_pieces
    FROM articles a JOIN production_bales b ON b.article_id=a.id
    LEFT JOIN warehouse_bale_flags f ON f.bale_local_id=b.local_id
    WHERE ${clauses.join(' AND ')} GROUP BY a.id HAVING visible_pieces>0
    ORDER BY a.symbol_key,a.id`).all(...params);
}

function registeredBales(db, articleId) {
  return db.prepare(`SELECT b.*,CASE WHEN trim(b.trial_symbol)<>'' THEN b.trial_symbol ELSE a.symbol END symbol,coalesce(f.status,'available') inventory_status,
      coalesce((SELECT group_concat(tag,',') FROM warehouse_bale_tags bt WHERE bt.bale_local_id=b.local_id),'') quality_tags,
      (SELECT status FROM warehouse_bale_custom_statuses cs WHERE cs.bale_local_id=b.local_id) custom_status,
      (SELECT sh.status FROM shipment_bales sb JOIN shipment_articles sa ON sa.id=sb.shipment_article_id
        JOIN shipments sh ON sh.id=sa.shipment_id WHERE sb.bale_local_id=b.local_id AND sb.removed_at IS NULL LIMIT 1) reserved_status,
      (SELECT sh.id FROM shipment_bales sb JOIN shipment_articles sa ON sa.id=sb.shipment_article_id
        JOIN shipments sh ON sh.id=sa.shipment_id WHERE sb.bale_local_id=b.local_id AND sb.removed_at IS NULL AND sh.status='closed' LIMIT 1) closed_shipment
    FROM production_bales b JOIN articles a ON a.id=b.article_id
    LEFT JOIN warehouse_bale_flags f ON f.bale_local_id=b.local_id
    WHERE b.article_id=? AND trim(coalesce(b.trial_symbol,''))='' AND coalesce(f.status,'available')!='shipped_out' AND NOT EXISTS (
      SELECT 1 FROM shipment_bales sb JOIN shipment_articles sa ON sa.id=sb.shipment_article_id
      JOIN shipments sh ON sh.id=sa.shipment_id WHERE sb.bale_local_id=b.local_id AND sb.removed_at IS NULL AND sh.status='closed'
    ) ORDER BY b.production_date,b.local_created_at,b.uploaded_at,b.bale_number COLLATE NOCASE`).all(articleId);
}

function registeredTrialBales(db, sort = 'date_asc') {
  const rows=db.prepare(`SELECT b.*,CASE WHEN trim(b.trial_symbol)<>'' THEN b.trial_symbol ELSE a.symbol END symbol,coalesce(f.status,'available') inventory_status,
      coalesce((SELECT group_concat(tag,',') FROM warehouse_bale_tags bt WHERE bt.bale_local_id=b.local_id),'') quality_tags,
      (SELECT status FROM warehouse_bale_custom_statuses cs WHERE cs.bale_local_id=b.local_id) custom_status,
      (SELECT sh.status FROM shipment_bales sb JOIN shipment_articles sa ON sa.id=sb.shipment_article_id
        JOIN shipments sh ON sh.id=sa.shipment_id WHERE sb.bale_local_id=b.local_id AND sb.removed_at IS NULL LIMIT 1) reserved_status,
      (SELECT sh.id FROM shipment_bales sb JOIN shipment_articles sa ON sa.id=sb.shipment_article_id
        JOIN shipments sh ON sh.id=sa.shipment_id WHERE sb.bale_local_id=b.local_id AND sb.removed_at IS NULL AND sh.status='closed' LIMIT 1) closed_shipment
    FROM production_bales b JOIN articles a ON a.id=b.article_id
    LEFT JOIN warehouse_bale_flags f ON f.bale_local_id=b.local_id
    WHERE trim(coalesce(b.trial_symbol,''))<>'' AND coalesce(f.status,'available')!='shipped_out' AND NOT EXISTS (
      SELECT 1 FROM shipment_bales sb JOIN shipment_articles sa ON sa.id=sb.shipment_article_id
      JOIN shipments sh ON sh.id=sa.shipment_id WHERE sb.bale_local_id=b.local_id AND sb.removed_at IS NULL AND sh.status='closed'
    ) ORDER BY b.production_date,b.local_created_at,b.uploaded_at,b.bale_number COLLATE NOCASE`).all();
  if(sort==='symbol_asc') rows.sort((a,b)=>a.symbol.localeCompare(b.symbol,'pl-PL',{sensitivity:'base',numeric:true})||a.production_date.localeCompare(b.production_date)||a.bale_number.localeCompare(b.bale_number,'pl-PL',{numeric:true}));
  else if(sort==='date_desc') rows.sort((a,b)=>b.production_date.localeCompare(a.production_date)||String(b.local_created_at).localeCompare(String(a.local_created_at))||a.bale_number.localeCompare(b.bale_number,'pl-PL',{numeric:true}));
  return rows;
}

function trialBalance(db) {
  return db.prepare(`SELECT count(*) visible_pieces,
      sum(CASE WHEN coalesce(f.status,'available')='available' THEN 1 ELSE 0 END) stock_pieces,
      round(sum(CASE WHEN coalesce(f.status,'available')='available' THEN b.weight_kg ELSE 0 END),2) stock_weight,
      sum(CASE WHEN f.status='lost' THEN 1 ELSE 0 END) lost_pieces
    FROM production_bales b LEFT JOIN warehouse_bale_flags f ON f.bale_local_id=b.local_id
    WHERE trim(coalesce(b.trial_symbol,''))<>'' AND coalesce(f.status,'available')!='shipped_out'
      AND NOT EXISTS (SELECT 1 FROM shipment_bales sb JOIN shipment_articles sa ON sa.id=sb.shipment_article_id
        JOIN shipments sh ON sh.id=sa.shipment_id WHERE sb.bale_local_id=b.local_id AND sb.removed_at IS NULL AND sh.status='closed')`).get();
}

function baleAvailableForNewShipment(db, localId) {
  return db.prepare(`SELECT b.local_id,b.article_id FROM production_bales b
    LEFT JOIN warehouse_bale_flags f ON f.bale_local_id=b.local_id
    WHERE b.local_id=? AND coalesce(f.status,'available')='available'
    AND NOT EXISTS (SELECT 1 FROM shipment_bales sb WHERE sb.bale_local_id=b.local_id AND sb.removed_at IS NULL)`).get(localId);
}

function baleRows(rows, options = {}) {
  const ownerCache=new Map();
  const ownerFor=row=>{
    if(!ownerCache.has(row.article_id))ownerCache.set(row.article_id,Owners.articleOwner(options.db,row.article_id,row.symbol));
    return ownerCache.get(row.article_id);
  };
  const statusText = row => {
    const tags=String(row.quality_tags||'').split(',').filter(Boolean);
    const badges=[];
    if(row.inventory_status==='lost')badges.push('<span class="badge warehouse-lost">Zagubiona</span>');
    if(tags.includes('second_grade'))badges.push('<span class="badge warehouse-second-grade">II gatunek</span>');
    if(tags.includes('stripe_risk'))badges.push('<span class="badge warehouse-stripe-risk">Ryzyko pasiastości</span>');
    if(row.custom_status)badges.push(`<span class="badge warehouse-custom-status">${V.esc(row.custom_status)}</span>`);
    if(!badges.length)badges.push(row.reserved_status==='draft'?'<span class="badge submitted">W przygotowaniu</span>':'<span class="badge approved">Dostępna</span>');
    return badges.join('');
  };
  return rows.map((row, index) => {
    const noteForm = options.editNotes ? `<form method="post" action="/warehouse/bales/${encodeURIComponent(row.local_id)}/notes" class="warehouse-note-form" data-warehouse-note-form>${hidden('csrf', options.csrf)}<input name="notes" value="${V.esc(row.notes)}" aria-label="Uwagi do belki ${V.esc(row.bale_number)}" data-warehouse-note><span class="print-only">${V.esc(row.notes || '—')}</span><span class="warehouse-note-status no-print" aria-live="polite"></span></form>` : V.esc(row.notes || '—');
    const statusAction = options.manageStatuses && row.inventory_status !== 'lost' && row.reserved_status !== 'draft'
      ? `<label class="warehouse-pick"><input type="checkbox" value="${V.esc(row.local_id)}" data-warehouse-check aria-label="Zaznacz belkę ${V.esc(row.bale_number)}"></label>`
      : options.manageStatuses && row.inventory_status === 'lost'
        ? `<label class="warehouse-pick"><input type="checkbox" value="${V.esc(row.local_id)}" data-warehouse-check aria-label="Zaznacz zagubioną belkę ${V.esc(row.bale_number)}"></label>`
        : '';
    const lot = String(row.lot || '').trim();
     const displayWeight=row.weight_kg==null?'—':money(row.weight_kg),displayMeters=row.meters==null?'—':Number(row.meters).toLocaleString('pl-PL',{minimumFractionDigits:2,maximumFractionDigits:2});
     return `<tr class="${row.inventory_status === 'lost' ? 'warehouse-row-lost' : ''}"><td>${index + 1}</td>${options.manageStatuses ? `<td class="no-print">${statusAction}</td>` : ''}<td><a class="warehouse-article-symbol-link${ownerFor(row)?' yw-owner-text':''}" style="--owner-hue:${Owners.color(ownerFor(row))}" href="/articles/${row.article_id}">${V.esc(row.symbol)}</a>${row.trial_symbol?'<small class="badge submitted">Próba</small>':''}</td><td class="warehouse-bale-number"><a href="/warehouse/bales/${encodeURIComponent(row.local_id)}">${V.esc(row.bale_number)}</a>${options.edit?`<span class="warehouse-bale-row-actions no-print"><a class="warehouse-bale-edit-link" href="/warehouse/bales/${encodeURIComponent(row.local_id)}/edit" title="Edytuj wszystkie dane sztuki" aria-label="Edytuj sztukę ${V.esc(row.bale_number)}">✎</a><a class="warehouse-bale-edit-link warehouse-bale-delete-link" href="/warehouse/bales/${encodeURIComponent(row.local_id)}/delete" title="Usuń sztukę" aria-label="Usuń sztukę ${V.esc(row.bale_number)}">×</a></span>`:''}${statusText(row)}</td><td>${displayWeight}</td><td>${displayMeters}</td><td>${row.errors}</td><td>${row.stops}</td><td><span class="lot-chip ${lotColorClass(lot)}">${V.esc(lot || '—')}</span></td><td>${noteForm}</td><td>${date(row.production_date)}</td></tr>`;
  }).join('');
}

function baleWorkerLines(value){
  let workers=[];try{workers=JSON.parse(value||'[]')}catch{}
  return workers.map(worker=>`${String(worker.name||'').trim()} | ${Number(worker.meters||0)} m`).join('\n');
}

function manualBaleDialog(ctx,article){
  const canEdit=editableRoles.includes(ctx.req.user.role);if(!canEdit)return '';
  const dialogId='warehouse-manual-bale-dialog',trialGroup=Boolean(article.isTrialGroup),articleId=trialGroup?0:article.id;
  return `<button type="button" class="button primary warehouse-manual-bale-trigger" data-open-dialog="${dialogId}">+ ${trialGroup?'Dodaj próbę':'Dodaj sztukę ręcznie'}</button><dialog id="${dialogId}" class="form-dialog warehouse-manual-bale-dialog"><div class="dialog-head"><strong>Ręcznie dodaj sztukę · ${V.esc(trialGroup?'próba':article.symbol)}</strong><button type="button" class="dialog-close" data-close-dialog aria-label="Zamknij">×</button></div><div class="dialog-body">${baleFormMarkup(ctx,{articleId,action:'/warehouse/bales/create',submitLabel:trialGroup?'Dodaj próbę':'Dodaj sztukę ręcznie',newBale:true,canChangeArticle:trialGroup,trialGroup})}</div></dialog>`;
}

function baleFormMarkup(ctx,{bale={},articleId=0,action,submitLabel='Zapisz dane sztuki',newBale=false,canChangeArticle=true,trialGroup=false}){
  const db=ctx.db,selectedArticleId=Number(bale.article_id||articleId||0),articles=db.prepare("SELECT id,symbol FROM articles WHERE archived_at IS NULL AND purged_at IS NULL ORDER BY symbol_key,id").all();
  if(selectedArticleId&&!articles.some(article=>Number(article.id)===selectedArticleId)){const current=db.prepare('SELECT id,symbol FROM articles WHERE id=?').get(selectedArticleId);if(current)articles.push(current);}
  const currentArticle=articles.find(article=>Number(article.id)===selectedArticleId);
  const articleInput=canChangeArticle?`<label>Symbol artykułu<select name="article_id" required>${articles.map(article=>`<option value="${article.id}"${Number(article.id)===selectedArticleId?' selected':''}>${V.esc(article.symbol)}</option>`).join('')}</select></label>`:`${hidden('article_id',selectedArticleId)}<div class="muted">Artykuł: <strong>${V.esc(currentArticle?.symbol||'—')}</strong>${newBale?'':' · zmiana artykułu jest zablokowana przez powiązany dokument'}</div>`;
  const flags=bale.local_id?db.prepare('SELECT status,reason FROM warehouse_bale_flags WHERE bale_local_id=?').get(bale.local_id)||{}:{};
  const tags=new Set(bale.local_id?db.prepare('SELECT tag FROM warehouse_bale_tags WHERE bale_local_id=?').all(bale.local_id).map(row=>row.tag):[]);
  const customStatus=bale.local_id?db.prepare('SELECT status FROM warehouse_bale_custom_statuses WHERE bale_local_id=?').get(bale.local_id)?.status||'':'';
  const workers=ctx.db.prepare('SELECT employee_uid,name FROM knitting_workers ORDER BY active DESC,name COLLATE NOCASE').all();
  const status=flags.status||'available';
  const workerField=`<label class="warehouse-bale-workers">Dziewiarze · jeden wiersz: imię i nazwisko | metry<textarea name="workers_lines" rows="3" placeholder="Jan Kowalski | 120 m">${V.esc(baleWorkerLines(bale.workers_json))}</textarea><small class="muted">Zachowaj format: osoba | liczba metrów. Lista: ${V.esc(workers.map(worker=>worker.name).join(', ')||'brak osób w bibliotece')}.</small></label>`;
  const backUrl=bale.local_id?`/warehouse/bales/${encodeURIComponent(bale.local_id)}`:trialGroup?'/warehouse?trials=1':`/warehouse?article_id=${selectedArticleId}`;
  return `<form method="post" action="${action}" class="panel padded warehouse-bale-edit-form">${hidden('csrf',ctx.req.session.csrf)}${newBale?hidden('trial_group',trialGroup?'1':'0'):''}${articleInput}<div class="form-grid"><label>Numer sztuki<input name="bale_number" value="${V.esc(bale.bale_number||'')}" maxlength="80" required></label><label>Maszyna<input name="machine" value="${V.esc(bale.machine||'')}" maxlength="40" required></label><label>Data produkcji<input name="production_date" type="date" value="${V.esc(bale.production_date||ctx.todayWarsaw())}" max="${V.esc(ctx.todayWarsaw())}" required></label><label>Masa kg<input name="weight_kg" type="number" min="0.01" max="1000" step="0.01" value="${V.esc(bale.weight_kg??'')}" required></label><label>Metry<input name="meters" type="number" min="0.01" max="100000" step="0.01" value="${V.esc(bale.meters??'')}" required></label><label>Błędy<input name="errors" type="number" min="0" step="1" value="${V.esc(bale.errors??0)}" required></label><label>Stopy<input name="stops" type="number" min="0" step="1" value="${V.esc(bale.stops??0)}" required></label><label>LOT<input name="lot" value="${V.esc(bale.lot||'')}" maxlength="120"></label>${bale.trial_symbol!==undefined||newBale?`<label>Symbol próby${trialGroup?' (wymagany)':' (opcjonalnie)'}<input name="trial_symbol" value="${V.esc(bale.trial_symbol||'')}" maxlength="150"${trialGroup?' required':''}></label>`:''}<label>Status magazynowy<select name="inventory_status"><option value="available"${status==='available'?' selected':''}>Dostępna</option><option value="lost"${status==='lost'?' selected':''}>Zagubiona</option><option value="shipped_out"${status==='shipped_out'?' selected':''}>Wysłana poza stan</option></select></label><label>Powód statusu<input name="status_reason" value="${V.esc(flags.reason||'')}" maxlength="500"></label><label>Własny status<input name="custom_status" value="${V.esc(customStatus)}" maxlength="120"></label></div><fieldset class="warehouse-bale-tags"><legend>Oznaczenia jakości</legend><label><input type="checkbox" name="second_grade" value="1"${tags.has('second_grade')?' checked':''}> II gatunek</label><label><input type="checkbox" name="stripe_risk" value="1"${tags.has('stripe_risk')?' checked':''}> Ryzyko pasiastości</label></fieldset><label class="check"><input type="checkbox" name="needs_check" value="1"${bale.needs_check?' checked':''}> Wymaga sprawdzenia</label>${workerField}<label>Uwagi<textarea name="notes" rows="3" maxlength="1000">${V.esc(bale.notes||'')}</textarea></label><div class="actions"><a class="button" href="${backUrl}">Wróć</a><button class="primary">${submitLabel}</button></div></form>`;
}

function baleHasReferences(db,localId){
  return Boolean(db.prepare(`SELECT 1 WHERE
    EXISTS(SELECT 1 FROM shipment_bales WHERE bale_local_id=?) OR
    EXISTS(SELECT 1 FROM shipment_corrections WHERE removed_bale_local_id=? OR replacement_bale_local_id=?) OR
    EXISTS(SELECT 1 FROM shipment_correction_items WHERE bale_local_id=?) OR
    EXISTS(SELECT 1 FROM finishing_order_bales WHERE bale_local_id=?)`).get(localId,localId,localId,localId,localId));
}

function baleEditableRecord(db,localId){
  return db.prepare(`SELECT b.*,a.symbol FROM production_bales b JOIN articles a ON a.id=b.article_id WHERE b.local_id=?`).get(localId);
}

function parseBaleForm(ctx,{existing=null,forceArticleId=null}={}){
  const form=ctx.form,db=ctx.db,articleId=Number(forceArticleId||form.article_id),article=db.prepare("SELECT id,symbol FROM articles WHERE id=? AND archived_at IS NULL AND purged_at IS NULL").get(articleId)||(existing&&Number(existing.article_id)===articleId?db.prepare('SELECT id,symbol FROM articles WHERE id=?').get(articleId):null);
  if(!article)throw Object.assign(new Error('Wybierz aktywny symbol artykułu.'),{status:400});
  const machine=String(form.machine||'').trim().replace(/\s+/g,' ').slice(0,40),baleNumber=String(form.bale_number||'').trim().replace(/\s+/g,' ').slice(0,80),productionDate=String(form.production_date||''),today=ctx.todayWarsaw();
  const numeric=name=>{const raw=String(form[name]??'').trim().replace(',','.');if(!raw)return null;const value=Number(raw);return Number.isFinite(value)?value:null;};
  const weight=numeric('weight_kg'),meters=numeric('meters'),errors=numeric('errors'),stops=numeric('stops');
  const dateValid=/^\d{4}-\d{2}-\d{2}$/.test(productionDate)&&!Number.isNaN(Date.parse(`${productionDate}T12:00:00Z`))&&new Date(`${productionDate}T12:00:00Z`).toISOString().slice(0,10)===productionDate&&productionDate<=today;
  if(!machine||!baleNumber||!dateValid)throw Object.assign(new Error('Wpisz maszynę, numer sztuki i prawidłową datę produkcji.'),{status:400});
  if(weight===null||weight<=0||weight>1000||meters===null||meters<=0||meters>100000)throw Object.assign(new Error('Masa musi być większa od 0 kg, a metry od 0; sprawdź też maksymalne wartości.'),{status:400});
  if(!Number.isSafeInteger(errors)||errors<0||!Number.isSafeInteger(stops)||stops<0)throw Object.assign(new Error('Błędy i stopy muszą być nieujemnymi liczbami całkowitymi.'),{status:400});
  const rawWorkers=String(form.workers_lines||'').split(/\r?\n/).map(line=>line.trim()).filter(Boolean),workers=[];
  for(const [index,line] of rawWorkers.entries()){
    const match=line.match(/^(.+?)\s*\|\s*(\d+(?:[.,]\d+)?)\s*(?:m|mb)?$/i);
    if(!match)throw Object.assign(new Error(`Wiersz dziewiarza ${index+1}: użyj formatu „Imię i nazwisko | metry”.`),{status:400});
    const name=match[1].trim().slice(0,100),workerMeters=Number(match[2].replace(',','.'));
    if(!name||!Number.isFinite(workerMeters)||workerMeters<0)throw Object.assign(new Error(`Wiersz dziewiarza ${index+1} zawiera nieprawidłowe dane.`),{status:400});
    const known=db.prepare('SELECT employee_uid,name FROM knitting_workers WHERE lower(trim(name))=lower(trim(?)) ORDER BY active DESC,created_at LIMIT 1').get(name);
    workers.push({employeeUid:known?.employee_uid||'',name:known?.name||name,meters:Math.round(workerMeters*100)/100});
  }
  if(workers.length>25)throw Object.assign(new Error('Można wpisać maksymalnie 25 dziewiarzy.'),{status:400});
  const inventoryStatus=String(form.inventory_status||'available');
  if(!['available','lost','shipped_out'].includes(inventoryStatus))throw Object.assign(new Error('Nieprawidłowy status magazynowy.'),{status:400});
  const customStatus=String(form.custom_status||'').trim().replace(/\s+/g,' ').slice(0,120);
  const trialSymbol=String(form.trial_symbol||'').trim().slice(0,150);
  if(form.trial_group==='1'&&!trialSymbol)throw Object.assign(new Error('Wpisz symbol próby.'),{status:400});
  return {articleId,articleSymbol:article.symbol,machine,baleNumber,productionDate,weightKg:Math.round(weight*100)/100,meters:Math.round(meters*100)/100,errors,stops,lot:String(form.lot||'').trim().slice(0,120),notes:String(form.notes||'').trim().slice(0,1000),trialSymbol,workersJson:JSON.stringify(workers),needsCheck:form.needs_check==='1'?1:0,inventoryStatus,statusReason:String(form.status_reason||'').trim().slice(0,500),customStatus,secondGrade:form.second_grade==='1',stripeRisk:form.stripe_risk==='1'};
}

function applyBaleStatus(ctx,localId,data){
  const {db}=ctx,now=ctx.now(),userId=ctx.req.user.id;
  if(data.inventoryStatus==='lost'||data.inventoryStatus==='shipped_out')db.prepare(`INSERT INTO warehouse_bale_flags(bale_local_id,status,reason,updated_at,updated_by) VALUES(?,?,?,?,?) ON CONFLICT(bale_local_id) DO UPDATE SET status=excluded.status,reason=excluded.reason,updated_at=excluded.updated_at,updated_by=excluded.updated_by`).run(localId,data.inventoryStatus,data.statusReason,now,userId);
  else db.prepare('DELETE FROM warehouse_bale_flags WHERE bale_local_id=?').run(localId);
  db.prepare('DELETE FROM warehouse_bale_tags WHERE bale_local_id=?').run(localId);
  if(data.secondGrade)db.prepare('INSERT INTO warehouse_bale_tags(bale_local_id,tag,created_at,created_by) VALUES(?,?,?,?)').run(localId,'second_grade',now,userId);
  if(data.stripeRisk)db.prepare('INSERT INTO warehouse_bale_tags(bale_local_id,tag,created_at,created_by) VALUES(?,?,?,?)').run(localId,'stripe_risk',now,userId);
  if(data.customStatus)db.prepare(`INSERT INTO warehouse_bale_custom_statuses(bale_local_id,status,created_at,created_by,updated_at,updated_by) VALUES(?,?,?,?,?,?) ON CONFLICT(bale_local_id) DO UPDATE SET status=excluded.status,updated_at=excluded.updated_at,updated_by=excluded.updated_by`).run(localId,data.customStatus,now,userId,now,userId);
  else db.prepare('DELETE FROM warehouse_bale_custom_statuses WHERE bale_local_id=?').run(localId);
}

function refreshBaleSnapshots(db,articleIds,uploadedAt){
  for(const articleId of new Set(articleIds.filter(Number))){
    db.prepare('DELETE FROM production_stock_snapshots WHERE article_id=?').run(articleId);
    const rows=db.prepare(`SELECT production_date,count(*) pieces,round(coalesce(sum(weight_kg),0),2) weight_kg FROM production_bales WHERE article_id=? GROUP BY production_date`).all(articleId);
    const insert=db.prepare('INSERT INTO production_stock_snapshots(snapshot_date,article_id,pieces,weight_kg,uploaded_at) VALUES(?,?,?,?,?)');
    for(const row of rows)insert.run(row.production_date,articleId,row.pieces,row.weight_kg,uploadedAt);
  }
}

function warehouseExcelStatus(row) {
  const statuses=[];
  if(row.inventory_status==='lost') statuses.push('Zagubiona');
  const tags=String(row.quality_tags||'').split(',');
  if(tags.includes('second_grade')) statuses.push('II gatunek');
  if(tags.includes('stripe_risk')) statuses.push('Ryzyko pasiastości');
  if(row.custom_status) statuses.push(row.custom_status);
  if(!statuses.length) statuses.push(row.reserved_status==='draft'?'W przygotowaniu':'Dostępna');
  return statuses.join('; ');
}

function warehouseExcel(ctx, article, trialSort = 'date_asc') {
  const articleId=article.id;
  if(!article) throw Object.assign(new Error('Nie znaleziono artykułu w wykazie sztuk.'),{status:404});
  const rows=(article.isTrialGroup?registeredTrialBales(ctx.db,trialSort):registeredBales(ctx.db,articleId)).map((row,index)=>[
    index+1,row.symbol,row.bale_number,row.weight_kg==null?'':Number(row.weight_kg),row.meters==null?'':Number(row.meters),Number(row.errors),Number(row.stops),row.lot||'',row.notes||'',date(row.production_date),warehouseExcelStatus(row),
  ]);
  return Xlsx.workbook(['LP','Symbol','Nr szt.','Masa kg','Metry','Błędy','Stopy','LOT','Uwagi','Data produkcji','Status'],rows,article.symbol);
}

function articleSearchResults(ctx, q) {
  const recent=new Map(ctx.db.prepare('SELECT article_id,opened_at FROM article_recent_open ORDER BY opened_at DESC').all().map(r=>[r.article_id,r.opened_at]));
  const matches = articleBalances(ctx.db, q, {includeTrials:false}).filter(article => article.stock_pieces > 0&&(!q?recent.has(article.id):true));
  matches.sort((a,b)=>(recent.get(b.id)||0)-(recent.get(a.id)||0)||a.symbol.localeCompare(b.symbol,'pl'));
  if(!q)matches.splice(8);
  const trialQuery=normalizeSearch(q);
  const trials=trialBalance(ctx.db);
  const trialMatches=Boolean(q)&&trials.stock_pieces>0&&(
    'proby'.startsWith(trialQuery)||trialQuery.includes('proby')||
    Boolean(ctx.db.prepare(`SELECT 1 FROM production_bales b JOIN articles a ON a.id=b.article_id
      WHERE trim(coalesce(b.trial_symbol,''))<>'' AND search_text(coalesce(b.trial_symbol,'')||' '||a.symbol||' '||coalesce(a.description,'')) LIKE ? LIMIT 1`).get(`%${trialQuery}%`))
  );
  if(trialMatches) matches.unshift({id:'trials',symbol:'Próby',stock_pieces:trials.stock_pieces,stock_weight:trials.stock_weight||0,isTrialGroup:true});
  if (!matches.length) return q?'<p class="warehouse-search-empty">Brak artykułów z dostępnymi belkami.</p>':'';
  return `<div class="warehouse-search-results" role="listbox" aria-label="Pasujące artykuły">${matches.map(article => `<a id="warehouse-article-option-${article.id}" role="option" aria-selected="false" href="/warehouse?${article.isTrialGroup?'trials=1':`article_id=${article.id}`}" class="warehouse-article-option"><strong>${V.esc(article.symbol)}</strong><span>${article.stock_pieces} szt · ${money(article.stock_weight)} kg</span></a>`).join('')}</div>`;
}

function articleFilenamePart(article) {
  return article.symbol.replace(/ł/gi,'l').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,'-').replace(/[^a-zA-Z0-9._()-]+/g,'-').replace(/-+/g,'-').replace(/^[.-]+|[.-]+$/g,'')||`artykul-${article.id}`;
}

function catalogPage(ctx) {
  const q = String(ctx.url.searchParams.get('q') || '').trim();
  const rawArticleId = Number(ctx.url.searchParams.get('article_id') || 0);
  if (ctx.url.searchParams.get('partial') === 'search') return articleSearchResults(ctx, q);
  const trialGroupSelected=ctx.url.searchParams.get('trials')==='1';
  const requestedTrialSort=String(ctx.url.searchParams.get('trial_sort')||'date_asc');
  const trialSort=['date_asc','date_desc','symbol_asc'].includes(requestedTrialSort)?requestedTrialSort:'date_asc';
  const trialGroupBalance=trialGroupSelected?trialBalance(ctx.db):null;
  const current = trialGroupSelected
    ? (trialGroupBalance.visible_pieces>0?{id:'trials',symbol:'Próby',...trialGroupBalance,isTrialGroup:true}:null)
    : Number.isSafeInteger(rawArticleId) && rawArticleId > 0 ? articleBalances(ctx.db,'',{includeTrials:false}).find(a => a.id === rawArticleId) : null;
  if(current&&!current.isTrialGroup){
    ctx.db.prepare('INSERT INTO article_recent_open(article_id,opened_at) VALUES(?,?) ON CONFLICT(article_id) DO UPDATE SET opened_at=excluded.opened_at').run(current.id,Date.now());
  }
  const search = `<form method="get" action="/warehouse" class="warehouse-search" data-warehouse-live-search><label>Szukaj artykułu<input name="q" value="${V.esc(q)}" placeholder="Symbol lub opis artykułu" aria-label="Szukaj artykułu" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="${q?'true':'false'}" aria-controls="warehouse-search-results"></label><p class="muted small">Wpisz co najmniej 1 znak. Szukamy w symbolu i opisie; wielkość liter, spacje i polskie znaki nie mają znaczenia.</p><div class="warehouse-search-results-wrap" id="warehouse-search-results" data-warehouse-search-results>${articleSearchResults(ctx, q)}</div></form>`;
  let selectedView = '';
  if (current) {
    const bales = current.isTrialGroup ? registeredTrialBales(ctx.db,trialSort) : registeredBales(ctx.db, current.id);
    const availableCount = bales.filter(b => b.inventory_status === 'available').length;
    const currentWeight = bales.filter(b => b.inventory_status === 'available').reduce((sum, b) => sum + b.weight_kg, 0);
    const lostCount = bales.filter(b => b.inventory_status === 'lost').length;
    const availableByLot=new Map();
    for(const bale of bales.filter(item=>item.inventory_status==='available')){
      const lot=String(bale.lot||'').trim(),balance=availableByLot.get(lot)||{pieces:0,weightKg:0};
      balance.pieces++;balance.weightKg+=Number(bale.weight_kg||0);availableByLot.set(lot,balance);
    }
    const lotBalances=[...availableByLot.entries()].sort(([a],[b])=>a.localeCompare(b,'pl-PL',{sensitivity:'base',numeric:true}));
    const currentStockByLot=lotBalances.map(([lot,balance])=>`<span class="warehouse-stock-lot ${lotColorClass(lot)}"><strong>${lot?`LOT ${V.esc(lot)}`:'Bez LOT-u'}</strong><span>${balance.pieces} szt. · ${money(balance.weightKg)} kg</span></span>`).join('');
    const canManageStatuses = managerRoles.includes(ctx.req.user.role);
    const lostForm = canManageStatuses ? `<form method="post" action="/warehouse/bales/status" id="warehouse-bulk-status" class="warehouse-bulk-status">${hidden('csrf',ctx.req.session.csrf)}<input type="hidden" name="article_id" value="${current.id}"><input type="hidden" name="bale_ids" value="" data-warehouse-selected><input name="reason" placeholder="Powód zagubienia (opcjonalnie)" maxlength="500"><button name="status" value="lost" class="button danger">Oznacz jako zagubione</button><button name="status" value="second_grade" class="button warehouse-action-second-grade">Oznacz jako drugi gatunek</button><button name="status" value="stripe_risk" class="button warehouse-action-stripe-risk">Oznacz jako ryzyko pasiastości</button><input name="custom_status" maxlength="120" placeholder="Własny status"><button name="status" value="custom" class="button warehouse-action-custom-status">Dodaj status</button>${lostCount||bales.some(b=>b.quality_tags||b.custom_status) ? '<button name="status" value="available" class="button">Usuń oznaczenia / przywróć dostępność</button>' : ''}</form>` : '';
    const cols = canManageStatuses ? 11 : 10;
    const editBales=editableRoles.includes(ctx.req.user.role),exportIcons=`<span class="warehouse-export-icons no-print"><button type="button" class="warehouse-icon-button" data-print-page title="Drukuj wykaz" aria-label="Drukuj wykaz sztuk ${V.esc(current.symbol)}">${printerSvg}</button><a class="warehouse-icon-button" href="/warehouse/export.xlsx?${current.isTrialGroup?`trials=1&trial_sort=${trialSort}`:`article_id=${current.id}`}" title="Eksportuj do Excela" aria-label="Eksportuj wykaz sztuk ${V.esc(current.symbol)} do Excela">${excelSvg}</a></span>`;
    const addBaleButton=manualBaleDialog(ctx,current);
    const baleTableRows=baleRows(bales,{editNotes:editBales,edit:editBales,manageStatuses:canManageStatuses,csrf:ctx.req.session.csrf,db:ctx.db})||`<tr><td colspan="${cols}">Brak belek w bieżącej kartotece.</td></tr>`;
    const listedWeight=bales.reduce((sum,b)=>sum+Number(b.weight_kg||0),0);
    const trialSortControl=current.isTrialGroup?`<form method="get" action="/warehouse" class="warehouse-trial-sort no-print"><input type="hidden" name="trials" value="1"><label>Sortuj belki<select name="trial_sort" data-auto-submit><option value="date_asc"${trialSort==='date_asc'?' selected':''}>Data produkcji · od najstarszej</option><option value="date_desc"${trialSort==='date_desc'?' selected':''}>Data produkcji · od najnowszej</option><option value="symbol_asc"${trialSort==='symbol_asc'?' selected':''}>Symbol próby · A–Z</option></select></label></form>`:'';
    selectedView = `<section class="warehouse-selected"><div class="pagehead warehouse-selected-head"><div><div class="warehouse-symbol-row"><h2>${current.isTrialGroup?V.esc(current.symbol):`<a class="warehouse-article-symbol-heading" href="/articles/${current.id}">${V.esc(current.symbol)}</a>`}</h2>${exportIcons}${addBaleButton}</div><p class="warehouse-stock-summary"><strong>Stan bieżący: ${availableCount} szt · ${money(currentWeight)} kg</strong><span class="warehouse-stock-by-lot">${currentStockByLot}</span>${lostCount ? `<span class="warehouse-lost-count">Zagubione: ${lostCount} szt</span>` : ''}</p>${trialSortControl}</div><time class="print-only warehouse-print-timestamp" data-print-timestamp></time></div>${lostForm}<div class="panel scroll"><table class="listing warehouse-bales-table"><thead><tr>${canManageStatuses ? '<th>LP</th><th class="no-print">✓</th>' : '<th>LP</th>'}<th>Symbol</th><th>Nr szt.</th><th>Masa kg</th><th>Metry</th><th>Błędy</th><th>Stopy</th><th>LOT</th><th>Uwagi</th><th>Data produkcji</th></tr></thead><tbody>${baleTableRows}<tr class="warehouse-print-total"><th colspan="3">Razem · ${bales.length} szt.</th><th>${money(listedWeight)}</th><th colspan="6"></th></tr></tbody></table></div></section>`;
  }
  if (!current) {
    const canManageStatuses=managerRoles.includes(ctx.req.user.role),cols=canManageStatuses?11:10;
    selectedView=`<section class="warehouse-selected"><div class="panel scroll"><table class="listing warehouse-bales-table"><thead><tr>${canManageStatuses?'<th>LP</th><th>✓</th>':'<th>LP</th>'}<th>Symbol</th><th>Nr szt.</th><th>Masa kg</th><th>Metry</th><th>Błędy</th><th>Stopy</th><th>LOT</th><th>Uwagi</th><th>Data produkcji</th></tr></thead><tbody><tr><td colspan="${cols}">Wybierz artykuł, aby wyświetlić jego belki.</td></tr></tbody></table></div></section>`;
  }
    const body = `<div class="pagehead warehouse-pagehead"><div><span class="eyebrow">MAGAZYN</span><h1>Wykaz sztuk</h1><p class="muted">Wyszukaj artykuł, aby zobaczyć jego belki i bieżący stan.</p></div></div>${search}${selectedView}`;
  const pageTitle=current?`wykaz-${articleFilenamePart(current)}-${ctx.todayWarsaw()}`:'Wykaz sztuk · Marand';
  return V.layout({user:ctx.req.user,csrf:ctx.req.session.csrf,flashes:ctx.getFlashes(ctx.req),title:pageTitle,body});
}

function baleDetailPage(ctx, localId) {
  const bale = ctx.db.prepare(`SELECT b.*,a.id article_id,a.symbol,coalesce(f.status,'available') inventory_status,f.reason status_reason,
      coalesce((SELECT group_concat(tag,',') FROM warehouse_bale_tags bt WHERE bt.bale_local_id=b.local_id),'') quality_tags,
      (SELECT status FROM warehouse_bale_custom_statuses cs WHERE cs.bale_local_id=b.local_id) custom_status,
      sh.id shipment_id,sh.shipment_year,sh.sequence shipment_sequence,sh.status shipment_status,
      sa.id shipment_article_id,sa.sequence article_sequence,sb.removed_at shipment_removed_at,
      sb.removal_reason shipment_removal_reason,coalesce(sc.disposition,(SELECT ci.disposition FROM shipment_correction_items ci JOIN shipment_correction_batches cb ON cb.id=ci.correction_batch_id WHERE ci.bale_local_id=b.local_id AND ci.action='removed' AND cb.shipment_article_id=sa.id ORDER BY ci.id DESC LIMIT 1)) correction_disposition,
      coalesce(sc.reason,(SELECT cb.reason FROM shipment_correction_items ci JOIN shipment_correction_batches cb ON cb.id=ci.correction_batch_id WHERE ci.bale_local_id=b.local_id AND ci.action='removed' AND cb.shipment_article_id=sa.id ORDER BY ci.id DESC LIMIT 1)) correction_reason
    FROM production_bales b JOIN articles a ON a.id=b.article_id
    LEFT JOIN warehouse_bale_flags f ON f.bale_local_id=b.local_id
    LEFT JOIN shipment_bales sb ON sb.id=(SELECT sb2.id FROM shipment_bales sb2 WHERE sb2.bale_local_id=b.local_id ORDER BY sb2.id DESC LIMIT 1)
    LEFT JOIN shipment_articles sa ON sa.id=sb.shipment_article_id
    LEFT JOIN shipments sh ON sh.id=sa.shipment_id
    LEFT JOIN shipment_corrections sc ON sc.shipment_article_id=sa.id AND sc.removed_bale_local_id=b.local_id
    WHERE b.local_id=?`).get(localId);
  if (!bale) throw Object.assign(new Error('Nie znaleziono belki.'),{status:404});
  let workers=[];try{workers=JSON.parse(bale.workers_json||'[]')}catch{}
  const workerList=workers.length?`<ul>${workers.map(worker=>`<li>${V.esc(worker.name)} · ${Number(worker.meters||0).toLocaleString('pl-PL')} m</li>`).join('')}</ul>`:'—';
  const quality=[];
  if(bale.inventory_status==='lost')quality.push('Zagubiona');
  if(String(bale.quality_tags).split(',').includes('second_grade'))quality.push('Drugi gatunek');
  if(String(bale.quality_tags).split(',').includes('stripe_risk'))quality.push('Ryzyko pasiastości');
  if(bale.custom_status)quality.push(bale.custom_status);
  const status=quality.join(' · ')||(bale.inventory_status==='shipped_out'?'Wysłana poza stan':'Dostępna');
  const shipmentStatus=bale.shipment_removed_at?(bale.correction_disposition?`Usunięta korektą (${bale.correction_disposition})`:'Usunięta z roboczej wysyłki'):(bale.shipment_status==='closed'?'Zamknięta':'W przygotowaniu');
  const shipment=bale.shipment_id?`<a href="/shipments/${bale.shipment_id}#specification-${bale.shipment_article_id}">${shipmentNo({sequence:bale.shipment_sequence,shipment_year:bale.shipment_year})} · ${shipmentStatus}</a>${bale.correction_reason||bale.shipment_removal_reason?`<div class="muted small">${V.esc(bale.correction_reason||bale.shipment_removal_reason)}</div>`:''}`:'—';
  const canEdit=editableRoles.includes(ctx.req.user.role),canDelete=canEdit&&!baleHasReferences(ctx.db,bale.local_id);
  const entries=[['Symbol artykułu',`<a href="${bale.trial_symbol?'/warehouse?trials=1':`/warehouse?article_id=${bale.article_id}`}">${V.esc(bale.symbol)}</a>`],['Numer belki',V.esc(bale.bale_number)],['Status',V.esc(status)],['Maszyna',V.esc(bale.machine||'—')],['Data produkcji',date(bale.production_date)],['Masa',bale.weight_kg==null?'—':`${money(bale.weight_kg)} kg`],['Długość',bale.meters==null?'—':`${Number(bale.meters).toLocaleString('pl-PL',{minimumFractionDigits:2,maximumFractionDigits:2})} m`],['Błędy',String(bale.errors)],['Stopy',String(bale.stops)],['Dziewiarze',workerList],['LOT',V.esc(bale.lot||'—')],['Uwagi',V.esc(bale.notes||'—')],['Kontrola',bale.needs_check?'Wymaga sprawdzenia':'—'],['Wysyłka',shipment],['Zarejestrowano lokalnie',V.datepl(bale.local_created_at)],['Wysłano na serwer',V.datepl(bale.uploaded_at)]];
  if(bale.trial_symbol)entries.splice(1,0,['Symbol próby',V.esc(bale.trial_symbol)]);
  const actions=canEdit?`<div class="actions no-print"><a class="button primary" href="/warehouse/bales/${encodeURIComponent(bale.local_id)}/edit">Edytuj wszystkie dane</a>${canDelete?`<a class="button danger" href="/warehouse/bales/${encodeURIComponent(bale.local_id)}/delete">Usuń sztukę</a>`:`<button class="button danger" disabled title="Sztuka jest powiązana z wysyłką lub zleceniem i nie może być usunięta.">Usuń sztukę</button>`}</div>`:'';
  const body=`<a class="breadcrumb" href="${bale.trial_symbol?'/warehouse?trials=1':`/warehouse?article_id=${bale.article_id}`}">← Wykaz sztuk · ${V.esc(bale.trial_symbol?'Próby':bale.symbol)}</a><div class="pagehead"><div><span class="eyebrow">SZCZEGÓŁY SZTUKI</span><h1>${V.esc(bale.bale_number)}</h1></div>${actions}</div><section class="panel padded warehouse-bale-detail"><dl>${entries.map(([label,value])=>`<dt>${label}</dt><dd>${value}</dd>`).join('')}</dl></section>`;
  return V.layout({user:ctx.req.user,csrf:ctx.req.session.csrf,flashes:ctx.getFlashes(ctx.req),title:`Belka ${bale.bale_number} · Wykaz sztuk · Marand`,body});
}

function baleEditPage(ctx,localId){
  const bale=baleEditableRecord(ctx.db,localId);if(!bale)throw Object.assign(new Error('Nie znaleziono sztuki.'),{status:404});
  const canChangeArticle=!baleHasReferences(ctx.db,localId),canDelete=canChangeArticle;
  const body=`<a class="breadcrumb" href="/warehouse/bales/${encodeURIComponent(localId)}">← Szczegóły sztuki ${V.esc(bale.bale_number)}</a><div class="pagehead"><div><span class="eyebrow">MAGAZYN · WYKAZ SZTUK</span><h1>Edytuj wszystkie dane sztuki</h1><p class="muted">Zmiana masy i metrów odświeży bieżące zestawienia magazynu.</p></div>${canDelete?`<a class="button danger" href="/warehouse/bales/${encodeURIComponent(localId)}/delete">Usuń sztukę</a>`:''}</div>${baleFormMarkup(ctx,{bale,action:`/warehouse/bales/${encodeURIComponent(localId)}/edit`,canChangeArticle})}`;
  return V.layout({user:ctx.req.user,csrf:ctx.req.session.csrf,flashes:ctx.getFlashes(ctx.req),title:`Edytuj sztukę ${bale.bale_number}`,body});
}

function baleDeletePage(ctx,localId){
  const bale=baleEditableRecord(ctx.db,localId);if(!bale)throw Object.assign(new Error('Nie znaleziono sztuki.'),{status:404});
  const back=`/warehouse/bales/${encodeURIComponent(localId)}`;
  const linked=baleHasReferences(ctx.db,localId);
  const body=`<a class="breadcrumb" href="${back}">← Wróć do sztuki</a><dialog class="form-dialog delete-confirm-dialog" data-show-modal data-cancel-url="${back}"><div class="dialog-head"><strong>Usunąć sztukę z wykazu?</strong><a class="dialog-close" href="${back}" aria-label="Anuluj">×</a></div><div class="dialog-body"><h2 class="delete-confirm-object">${V.esc(bale.symbol)} · ${V.esc(bale.bale_number)}</h2>${linked?'<p class="alert error">Nie można usunąć sztuki, bo jest powiązana z wysyłką, korektą lub zleceniem wykończenia. Najpierw usuń to powiązanie.</p>':'<p>Usunięcie sztuki zmieni bieżący stan magazynu. Tego działania nie można cofnąć.</p>'}<form method="post" action="/warehouse/bales/${encodeURIComponent(localId)}/delete" class="actions">${hidden('csrf',ctx.req.session.csrf)}<a class="button" href="${back}">Wróć</a>${linked?'<button class="danger" disabled>Nie można usunąć</button>':'<button class="danger">Potwierdź usunięcie sztuki</button>'}</form></div></dialog>`;
  return V.layout({user:ctx.req.user,csrf:ctx.req.session.csrf,flashes:ctx.getFlashes(ctx.req),title:`Usuń sztukę ${bale.bale_number}`,body});
}

function shipmentRecord(db, id) {
  return db.prepare('SELECT * FROM shipments WHERE id=?').get(id);
}

function shipmentConfirmPage(ctx, shipment, kind) {
  const cancelUrl=`/shipments/${shipment.id}`;
  const isCancel=kind==='cancel';
  const action=`/shipments/${shipment.id}/${kind}`;
  const title=isCancel?'Anuluj wysyłkę':'Usuń wysyłkę';
  const text=isCancel?'Anulowanie całkowicie usunie roboczą wysyłkę.':'Usunięcie całkowicie usunie roboczą wysyłkę.';
  const details=`<p>${text}</p><div class="shipment-cancel-details"><div class="shipment-cancel-detail-row"><strong>Belki</strong><span>Wrócą do bieżącego stanu.</span></div><div class="shipment-cancel-detail-row"><strong>Numer wysyłki</strong><span>Zostanie zwolniony i będzie mógł zostać użyty ponownie.</span></div></div>`;
  const body=`<a class="breadcrumb" href="${cancelUrl}">← Wróć do wysyłki</a><dialog class="form-dialog delete-confirm-dialog" data-show-modal data-cancel-url="${cancelUrl}"><div class="dialog-head"><strong>${title} ${shipmentNo(shipment)}?</strong><a class="dialog-close" href="${cancelUrl}" aria-label="Anuluj">×</a></div><div class="dialog-body"><h2 class="delete-confirm-object">Wysyłka ${shipmentNo(shipment)}</h2>${details}<form method="post" action="${action}" class="actions">${hidden('csrf',ctx.req.session.csrf)}${hidden(isCancel?'confirm_cancel':'confirm_delete','1')}<a class="button" href="${cancelUrl}">Wróć</a><button class="danger">${isCancel?'Potwierdź anulowanie':'Potwierdź całkowite usunięcie'}</button></form></div></dialog>`;
  return V.layout({user:ctx.req.user,csrf:ctx.req.session.csrf,flashes:ctx.getFlashes(ctx.req),title:`Potwierdź ${title.toLocaleLowerCase('pl-PL')} · Marand`,body});
}

function shipmentArticleDeleteConfirmPage(ctx, shipment, item) {
  const cancelUrl=`/shipments/${shipment.id}`;
  const action=`/shipments/${shipment.id}/specifications/${item.id}/delete`;
  const bales=shipmentBales(ctx.db,item.id);
  const details=`<div class="shipment-cancel-details"><div class="shipment-cancel-detail-row"><strong>Belki</strong><span>${bales.length} ${bales.length===1?'belka wróci':'belek wróci'} do bieżącego stanu.</span></div><div class="shipment-cancel-detail-row"><strong>Numer specyfikacji</strong><span>Zostanie zwolniony i będzie mógł zostać użyty ponownie.</span></div></div>`;
  const body=`<a class="breadcrumb" href="${cancelUrl}">← Wróć do wysyłki</a><dialog class="form-dialog delete-confirm-dialog" data-show-modal data-cancel-url="${cancelUrl}"><div class="dialog-head"><strong>Usuń specyfikację ${articleNo(shipment,item)}?</strong><a class="dialog-close" href="${cancelUrl}" aria-label="Anuluj">×</a></div><div class="dialog-body"><h2 class="delete-confirm-object">${articleNo(shipment,item)} · ${V.esc(item.symbol)}</h2>${details}<form method="post" action="${action}" class="actions">${hidden('csrf',ctx.req.session.csrf)}${hidden('confirm_delete_specification','1')}<a class="button" href="${cancelUrl}">Wróć</a><button class="danger">Potwierdź usunięcie specyfikacji</button></form></div></dialog>`;
  return V.layout({user:ctx.req.user,csrf:ctx.req.session.csrf,flashes:ctx.getFlashes(ctx.req),title:`Usuń specyfikację ${articleNo(shipment,item)} · Marand`,body});
}

function eraseDraftShipment(db,id) {
  // Audit records are immutable. Keep their history when a draft shipment is
  // removed; the shipment data can be deleted independently.
  db.prepare('DELETE FROM shipment_bales WHERE shipment_article_id IN(SELECT id FROM shipment_articles WHERE shipment_id=?)').run(id);
  db.prepare('DELETE FROM shipment_articles WHERE shipment_id=?').run(id);
  db.prepare('DELETE FROM shipments WHERE id=?').run(id);
}

function shipmentArticles(db, shipmentId) {
  return db.prepare(`SELECT sa.id,sa.sequence,sa.closed_snapshot,sa.finishing_plant_id,fp.name finishing_plant_name,a.id article_id,a.symbol,
      count(sb.id) bale_count,round(coalesce(sum(b.weight_kg),0),2) weight_kg
    FROM shipment_articles sa JOIN articles a ON a.id=sa.article_id
    LEFT JOIN finishing_plants fp ON fp.id=sa.finishing_plant_id
    LEFT JOIN shipment_bales sb ON sb.shipment_article_id=sa.id AND sb.removed_at IS NULL
    LEFT JOIN production_bales b ON b.local_id=sb.bale_local_id
    WHERE sa.shipment_id=? GROUP BY sa.id ORDER BY sa.id DESC`).all(shipmentId);
}

function nextShipmentSequence(db, year) {
  const used = new Set(db.prepare('SELECT sequence FROM shipments WHERE shipment_year=?').all(year).map(row=>Number(row.sequence)));
  let sequence = 1;
  while (used.has(sequence)) sequence++;
  return sequence;
}

function nextShipmentArticleSequence(db, shipmentId) {
  const used=new Set(db.prepare('SELECT sequence FROM shipment_articles WHERE shipment_id=?').all(shipmentId).map(row=>Number(row.sequence)));
  let sequence=1;
  while(used.has(sequence)) sequence++;
  return sequence;
}

function shipmentBales(db, itemId) {
  return db.prepare(`SELECT b.*,a.symbol FROM shipment_bales sb
    JOIN production_bales b ON b.local_id=sb.bale_local_id
    JOIN articles a ON a.id=b.article_id
    WHERE sb.shipment_article_id=? AND sb.removed_at IS NULL
    ORDER BY b.production_date,b.local_created_at,b.uploaded_at,b.bale_number COLLATE NOCASE`).all(itemId);
}

function shipmentBaleHistory(db, itemId) {
  return db.prepare(`SELECT b.*,a.symbol,sb.added_at,sb.removed_at,sb.removal_reason,
      sc.disposition correction_disposition,sc.reason correction_reason,sc.created_at corrected_at,
      (SELECT ci.action FROM shipment_correction_items ci JOIN shipment_correction_batches cb ON cb.id=ci.correction_batch_id
        WHERE ci.bale_local_id=b.local_id AND cb.shipment_article_id=sb.shipment_article_id ORDER BY ci.id DESC LIMIT 1) correction_action,
      (SELECT ci.disposition FROM shipment_correction_items ci JOIN shipment_correction_batches cb ON cb.id=ci.correction_batch_id
        WHERE ci.bale_local_id=b.local_id AND ci.action='removed' AND cb.shipment_article_id=sb.shipment_article_id ORDER BY ci.id DESC LIMIT 1) batch_disposition,
      (SELECT cb.reason FROM shipment_correction_items ci JOIN shipment_correction_batches cb ON cb.id=ci.correction_batch_id
        WHERE ci.bale_local_id=b.local_id AND cb.shipment_article_id=sb.shipment_article_id ORDER BY ci.id DESC LIMIT 1) batch_reason
    FROM shipment_bales sb
    JOIN production_bales b ON b.local_id=sb.bale_local_id
    JOIN articles a ON a.id=b.article_id
    LEFT JOIN shipment_corrections sc ON sc.shipment_article_id=sb.shipment_article_id AND sc.removed_bale_local_id=sb.bale_local_id
    WHERE sb.shipment_article_id=?
    ORDER BY sb.id`).all(itemId);
}

function shipmentCorrectionDocumentLinks(ctx, shipment) {
  const batches=ctx.db.prepare(`SELECT c.id,c.created_at,sa.sequence,a.symbol FROM shipment_correction_batches c
    JOIN shipment_articles sa ON sa.id=c.shipment_article_id JOIN articles a ON a.id=sa.article_id
    WHERE c.shipment_id=? ORDER BY c.id DESC`).all(shipment.id);
  const legacy=ctx.db.prepare(`SELECT c.id,c.created_at,sa.sequence,a.symbol FROM shipment_corrections c
    JOIN shipment_articles sa ON sa.id=c.shipment_article_id JOIN articles a ON a.id=sa.article_id
    WHERE c.shipment_id=? ORDER BY c.id DESC`).all(shipment.id);
  return [...batches.map(c=>`<li><a href="/shipments/${shipment.id}/correction/${c.id}?batch=1" target="_blank" rel="noopener">Korekta ${shipmentNo(shipment)} · ${articleNo(shipment,c)} ${V.esc(c.symbol)} · ${V.datepl(c.created_at)}</a></li>`),...legacy.map(c=>`<li><a href="/shipments/${shipment.id}/correction/${c.id}" target="_blank" rel="noopener">Korekta ${shipmentNo(shipment)} · ${articleNo(shipment,c)} ${V.esc(c.symbol)} · ${V.datepl(c.created_at)}</a></li>`)];
}

function shipmentCorrectionSearchResults(db, shipments, q) {
  const query=normalizeSearch(q);
  const matches=shipments.map(shipment=>{
    const items=shipmentArticles(db,shipment.id);
    const fields=[shipmentNo(shipment),shipment.shipment_date,date(shipment.shipment_date),String(shipment.shipment_year),...items.flatMap(item=>[articleNo(shipment,item),item.symbol,item.finishing_plant_name||''])].map(normalizeSearch);
    return {shipment,items,match:!query||fields.join(' ').includes(query)};
  }).filter(result=>result.match);
  return `<div class="warehouse-search-results" role="listbox" aria-label="Pasujące wysyłki">${matches.map(({shipment,items})=>`<a id="shipment-correction-option-${shipment.id}" role="option" aria-selected="false" href="/shipments/correct?shipment_id=${shipment.id}" class="warehouse-article-option"><strong>Wysyłka ${shipmentNo(shipment)} · ${date(shipment.shipment_date)}</strong><span>${items.map(item=>`${V.esc(articleNo(shipment,item))} ${V.esc(item.symbol)}`).join(' · ')||'Bez specyfikacji'}</span></a>`).join('')||'<p class="muted small">Brak pasujących zamkniętych wysyłek.</p>'}</div>`;
}

function shipmentsPage(ctx) {
  const q = String(ctx.url.searchParams.get('q') || '').trim();
  const dateFrom = String(ctx.url.searchParams.get('date_from') || '').trim();
  const dateTo = String(ctx.url.searchParams.get('date_to') || '').trim();
  const requestedYear = String(ctx.url.searchParams.get('year') || '').trim();
  const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0,10) === value;
  const from = validDate(dateFrom) ? dateFrom : '';
  const to = validDate(dateTo) ? dateTo : '';
  const shipments = ctx.db.prepare(`SELECT s.*,
      count(DISTINCT sa.id) article_count,count(sb.id) bale_count,
      round(coalesce(sum(b.weight_kg),0),2) weight_kg
    FROM shipments s LEFT JOIN shipment_articles sa ON sa.shipment_id=s.id
    LEFT JOIN shipment_bales sb ON sb.shipment_article_id=sa.id AND sb.removed_at IS NULL
    LEFT JOIN production_bales b ON b.local_id=sb.bale_local_id
    WHERE s.status!='cancelled' GROUP BY s.id ORDER BY s.shipment_year DESC,s.sequence DESC`).all();
  const years = [...new Set(shipments.map(shipment => String(shipment.shipment_year)))].sort((a,b) => Number(b)-Number(a));
  const year = years.includes(requestedYear) ? requestedYear : '';
  const canPrepare = editableRoles.includes(ctx.req.user.role);
  const create = canPrepare ? `<form method="post" action="/shipments/create">${hidden('csrf',ctx.req.session.csrf)}<button class="primary">+ Przygotuj wysyłkę</button></form>` : '';
  const correct = managerRoles.includes(ctx.req.user.role) ? `<a class="button shipment-correction-launch" href="/shipments/correct">Koryguj wysyłkę</a>` : '';
  const searchQuery = normalizeSearch(q);
  const rows = shipments.filter(s => {
    const items = shipmentArticles(ctx.db,s.id);
    if (year && String(s.shipment_year) !== year) return false;
    if (from && s.shipment_date < from || to && s.shipment_date > to) return false;
    const statusText = s.status==='closed' ? 'Zamknięta' : s.status==='draft' ? 'W przygotowaniu' : 'Anulowana';
    const searchFields = [shipmentNo(s), s.shipment_date, date(s.shipment_date), String(s.shipment_year), statusText, ...items.flatMap(item => [articleNo(s,item), item.symbol, item.finishing_plant_name || ''])].map(normalizeSearch);
    return !searchQuery || searchFields.join(' ').includes(searchQuery);
  }).map(s => {
    const items = shipmentArticles(ctx.db,s.id);
    const itemRows = s.status==='cancelled'?'':[...items.map(item => `<li><a class="shipment-doc-item-link" href="/shipments/${s.id}/wz/${item.id}" target="_blank" rel="noopener">${articleNo(s,item)} ${V.esc(item.symbol)} · ${item.bale_count} szt · ${money(item.weight_kg)} kg${item.finishing_plant_name?` · <span class="plant-chip ${plantColor(item.finishing_plant_id)}">${V.esc(item.finishing_plant_name)}</span>`:''}</a></li>`),...(s.status==='closed'?shipmentCorrectionDocumentLinks(ctx,s):[])].join('');
    const print=s.status==='closed'?shipmentPrintIcon(s.id,shipmentNo(s)):'';
    const remove=managerRoles.includes(ctx.req.user.role)&&s.status!=='closed'?`<a class="shipment-delete-button shipment-delete-link" href="/shipments/${s.id}/delete" title="Usuń wysyłkę" aria-label="Usuń wysyłkę ${shipmentNo(s)}">×</a>`:'';
    return `<tr data-live-result-row><td><a class="item-title" href="/shipments/${s.id}">${shipmentNo(s)}</a></td><td>${date(s.shipment_date)}</td><td><span class="badge ${s.status==='closed'?'approved':s.status==='draft'?'submitted':'archived'}">${s.status==='closed'?`Zamknięta · ${V.datepl(s.closed_at)}`:s.status==='draft'?'W przygotowaniu':'Anulowana'}</span></td><td>${s.article_count}</td><td>${s.bale_count}</td><td>${money(s.weight_kg)} kg</td><td class="shipment-documents-cell"><button type="button" class="button shipment-documents-button" data-open-dialog="shipment-documents-${s.id}" aria-haspopup="dialog">Dokumenty</button><dialog class="form-dialog shipment-documents-dialog" id="shipment-documents-${s.id}"><div class="dialog-head"><strong>Dokumenty · wysyłka ${shipmentNo(s)}</strong><button type="button" class="dialog-close" data-close-dialog aria-label="Zamknij">×</button></div><div class="dialog-body"><ul class="shipment-doc-list">${itemRows||'<li>Brak dokumentów.</li>'}</ul></div></dialog></td><td class="shipment-delete-cell"><div class="shipment-row-actions">${print}${remove}</div></td></tr>`;
  }).join('');
  const filters = `<form method="get" action="/shipments" class="shipment-list-filters" data-live-search><label class="shipment-list-search">Szukaj<input type="search" name="q" value="${V.esc(q)}" placeholder="Nr wysyłki, artykuł lub wykończalnia" autocomplete="off" aria-label="Szukaj wysyłek"></label><label>Rok<select name="year"><option value="">Wszystkie lata</option>${years.map(value => `<option value="${V.esc(value)}"${year===value?' selected':''}>${V.esc(value)}</option>`).join('')}</select></label><label>Data od<input type="date" name="date_from" value="${V.esc(from)}"></label><label>Data do<input type="date" name="date_to" value="${V.esc(to)}"></label><a class="button" href="/shipments">Wyczyść</a><p class="muted small shipment-list-filter-hint">Szukamy po numerze wysyłki, statusie, symbolu artykułu i wykończalni. Wielkość liter, spacje i polskie znaki nie mają znaczenia.</p></form>`;
  const body = `<div class="pagehead"><div><span class="eyebrow">MAGAZYN</span><h1>Wysyłki</h1><p class="muted">Przygotuj transport, przypisz belki i zamknij wysyłkę po sprawdzeniu.</p></div><div class="shipment-list-actions">${create}${correct}</div></div>${filters}<div class="panel scroll shipment-list-panel" data-live-results><table class="listing compact shipment-history-table"><colgroup><col style="width:14%"><col style="width:12%"><col style="width:18%"><col style="width:8%"><col style="width:8%"><col style="width:12%"><col style="width:24%"><col style="width:4%"></colgroup><thead><tr><th>Nr wysyłki</th><th>Data</th><th>Status</th><th>Artykuły</th><th>Belki</th><th>Masa</th><th>Specyfikacje</th><th></th></tr></thead><tbody>${rows||`<tr><td colspan="8">${shipments.length?'Brak wysyłek dla wybranych filtrów.':'Nie ma jeszcze wysyłek.'}</td></tr>`}</tbody></table></div>`;
  return V.layout({user:ctx.req.user,csrf:ctx.req.session.csrf,flashes:ctx.getFlashes(ctx.req),title:'Wysyłka · Marand',body});
}

function shipmentPage(ctx, shipment) {
  const items = shipmentArticles(ctx.db,shipment.id);
  const openSpecificationId=Number(ctx.url.searchParams.get('open_specification')||0);
  const canEdit = editableRoles.includes(ctx.req.user.role) && shipment.status==='draft';
  const canClose = managerRoles.includes(ctx.req.user.role) && shipment.status==='draft';
  const itemViews = items.map(item => {
    const bales = shipmentBaleHistory(ctx.db,item.id);
    const baleRowsHtml = bales.map((b,index) => {
      const removed=Boolean(b.removed_at);
      const reason=b.correction_reason||b.batch_reason||b.removal_reason;
      const disposition=b.correction_disposition||b.batch_disposition;
      const dispositionLabels={mistaken:'Pomylona sztuka · wróciła do bieżącego stanu',shipped_out:'bez zmian'};
      const assignmentStatus=removed?(disposition?`Usunięta korektą · ${dispositionLabels[disposition]||disposition}`:'Usunięta z wysyłki'):b.correction_action==='added'?'Dodana korektą':'W specyfikacji';
      const rowClass=removed?'shipment-bale-removed':b.correction_action==='added'?'shipment-bale-added':'';
      return `<tr class="${rowClass}"><td>${index+1}</td><td>${V.esc(b.symbol)}</td><td><a href="/warehouse/bales/${encodeURIComponent(b.local_id)}">${V.esc(b.bale_number)}</a></td><td>${money(b.weight_kg)}</td><td>${Number(b.meters).toLocaleString('pl-PL',{minimumFractionDigits:2,maximumFractionDigits:2})}</td><td>${V.esc(b.lot||'—')}</td><td>${date(b.production_date)}</td><td>${V.esc(assignmentStatus)}${reason?`<div class="muted small">${V.esc(reason)}</div>`:''}</td></tr>`;
    }).join('');
    const deleteSpecification=canClose?`<a class="shipment-article-delete" href="/shipments/${shipment.id}/specifications/${item.id}/delete">Usuń specyfikację</a>`:'';
    const editSpecification=canEdit?`<a href="/shipments/${shipment.id}/select?article_id=${item.article_id}&specification_id=${item.id}">Edytuj specyfikację</a>`:'';
    const plant=item.finishing_plant_name?`<span class="plant-chip ${plantColor(item.finishing_plant_id)}">${V.esc(item.finishing_plant_name)}</span>`:'';
    return `<details class="shipment-article" id="specification-${item.id}"${openSpecificationId===item.id?' open':''}><summary><span class="shipment-article-title">${articleNo(shipment,item)} · ${V.esc(item.symbol)}</span><span class="shipment-article-actions"><a target="_blank" rel="noopener" href="/shipments/${shipment.id}/wz/${item.id}">Podgląd WZ</a>${editSpecification}${deleteSpecification}</span><span class="shipment-article-meta"><span>${item.bale_count} szt w wysyłce · ${money(item.weight_kg)} kg</span>${plant}</span></summary><div class="panel scroll"><table class="listing compact"><thead><tr><th>LP</th><th>Symbol</th><th>Nr szt.</th><th>Masa kg</th><th>Metry</th><th>LOT</th><th>Data produkcji</th><th>Historia przypisania</th></tr></thead><tbody>${baleRowsHtml||'<tr><td colspan="8">Brak belek.</td></tr>'}</tbody></table></div></details>`;
  }).join('');
  const status = shipment.status==='closed'?`<span class="badge approved">Zamknięta · ${V.datepl(shipment.closed_at)}</span>`:shipment.status==='cancelled'?'<span class="badge archived">Anulowana</span>':'<span class="badge submitted">W przygotowaniu</span>';
  const numberDialog = canEdit ? `<button type="button" class="button shipment-number-edit" data-open-dialog="shipment-number-dialog-${shipment.id}">Zmień nr wysyłki</button><dialog class="form-dialog shipment-number-dialog" id="shipment-number-dialog-${shipment.id}"><div class="dialog-head"><strong>Zmień nr wysyłki</strong><button type="button" class="dialog-close" data-close-dialog aria-label="Zamknij">×</button></div><form method="post" action="/shipments/${shipment.id}/number" class="dialog-body">${hidden('csrf',ctx.req.session.csrf)}<label>Numer wysyłki<input name="shipment_number" value="${V.esc(shipmentNo(shipment))}" maxlength="11" pattern="[0-9]{1,6}/([0-9]{2}|[0-9]{4})" title="Wpisz numer w formacie 12/2026" required autofocus></label><p class="muted small">Wpisz numer w formacie np. 12/2026. Numer musi być unikalny w danym roku. Kolejna wysyłka otrzyma automatycznie pierwszy wolny numer.</p><div class="actions"><button type="button" data-close-dialog>Anuluj</button><button class="primary">Zapisz numer</button></div></form></dialog>` : '';
  const details = canEdit ? `<form method="post" action="/shipments/${shipment.id}/date" class="shipment-date-form" data-autosave>${hidden('csrf',ctx.req.session.csrf)}<label>Data wysyłki<input type="date" name="shipment_date" value="${V.esc(shipment.shipment_date)}" data-autosave-value required></label><span data-autosave-status class="autosave-status" aria-live="polite"></span></form>` : `<p>Data wysyłki: <strong>${date(shipment.shipment_date)}</strong></p>`;
  const actions = canEdit ? `<div class="actions"><a class="button primary" href="/shipments/${shipment.id}/select">+ Dodaj specyfikację do wysyłki</a></div>` : '';
  const close = canClose && items.some(item=>item.bale_count>0) ? `<form method="post" action="/shipments/${shipment.id}/close" class="shipment-close-form">${hidden('csrf',ctx.req.session.csrf)}<label class="check"><input type="checkbox" name="confirm_close" value="1" required> Potwierdzam zamknięcie wysyłki. Belki znikną z bieżącego rejestru.</label><button class="primary">Zamknij wysyłkę</button></form>` : '';
  const cancel = canClose ? `<a class="button danger" href="/shipments/${shipment.id}/cancel">Anuluj wysyłkę i zwolnij belki</a>` : '';
  const reportIcon = shipment.status==='closed' ? shipmentPrintIcon(shipment.id,shipmentNo(shipment)) : '';
  const body = `<a class="breadcrumb" href="/shipments">← Wysyłki</a><div class="pagehead"><div><span class="eyebrow">${status}</span><div class="shipment-heading-row"><h1>Wysyłka ${shipmentNo(shipment)}</h1>${numberDialog}</div>${details}</div><div class="shipment-totals"><strong>${items.reduce((s,x)=>s+x.bale_count,0)} szt</strong><strong>${money(items.reduce((s,x)=>s+x.weight_kg,0))} kg</strong>${reportIcon}</div></div><div class="shipment-final-actions">${close}</div>${actions}${itemViews||'<p class="muted">Dodaj specyfikację i wybierz belki do wysyłki.</p>'}<div class="shipment-final-actions">${cancel}</div>`;
  return V.layout({user:ctx.req.user,csrf:ctx.req.session.csrf,flashes:ctx.getFlashes(ctx.req),title:`Wysyłka ${shipmentNo(shipment)} · Marand`,body});
}

function shipmentReportPage(ctx, shipment) {
  const rows = ctx.db.prepare(`SELECT a.symbol,count(sb.id) bale_count,round(coalesce(sum(b.weight_kg),0),2) weight_kg
    FROM shipment_bales sb JOIN shipment_articles sa ON sa.id=sb.shipment_article_id
    JOIN articles a ON a.id=sa.article_id JOIN production_bales b ON b.local_id=sb.bale_local_id
    WHERE sa.shipment_id=? AND sb.removed_at IS NULL GROUP BY a.id,a.symbol ORDER BY a.symbol COLLATE NOCASE`).all(shipment.id);
  const totalBales = rows.reduce((sum,row)=>sum+Number(row.bale_count),0);
  const totalWeight = rows.reduce((sum,row)=>sum+Number(row.weight_kg),0);
  const tableRows = rows.map(row=>`<tr><td>${V.esc(row.symbol)}</td><td>${row.bale_count}</td><td>${money(row.weight_kg)} kg</td></tr>`).join('');
  const body = `<article class="shipment-print-report"><div class="shipment-print-heading"><div><span class="eyebrow">MARAND · WYSYŁKA</span><h1>Raport wysyłki ${shipmentNo(shipment)}</h1><p>Data wysyłki: <strong>${date(shipment.shipment_date)}</strong></p><p>Zamknięto: <strong>${V.datepl(shipment.closed_at)}</strong></p></div><button class="no-print" type="button" data-print-page>Drukuj raport</button></div><table class="listing compact"><thead><tr><th>Artykuł</th><th>Liczba sztuk</th><th>Masa</th></tr></thead><tbody>${tableRows||'<tr><td colspan="3">Brak sztuk w wysyłce.</td></tr>'}<tr class="shipment-print-total"><th>Razem</th><th>${totalBales}</th><th>${money(totalWeight)} kg</th></tr></tbody></table></article>`;
  return V.layout({user:ctx.req.user,csrf:ctx.req.session.csrf,flashes:ctx.getFlashes(ctx.req),title:`Raport wysyłki ${shipmentNo(shipment)} · Marand`,body});
}

function finishingPlantInUse(db,id) {
  return Boolean(db.prepare(`SELECT 1 WHERE EXISTS(SELECT 1 FROM shipment_articles WHERE finishing_plant_id=?) OR EXISTS(SELECT 1 FROM finishing_orders WHERE finishing_plant_id=?) OR EXISTS(SELECT 1 FROM finishing_recipes WHERE finishing_plant_id=?)`).get(id,id,id));
}

function finishingPlantDeletePage(ctx,plant) {
  const body=`<a class="breadcrumb" href="/settings/libraries">← Biblioteki</a><div class="pagehead"><div><span class="eyebrow">USTAWIENIA</span><h1>Usuń wykończalnię</h1></div></div><section class="panel padded"><h2>${V.esc(plant.name)}</h2><p>Ta wykończalnia zostanie trwale usunięta z biblioteki. Usuwanie jest dostępne tylko wtedy, gdy nie jest powiązana ze specyfikacjami, recepturami ani zleceniami.</p><form method="post" action="/settings/finishing-plants/${plant.id}/delete" class="actions">${hidden('csrf',ctx.req.session.csrf)}${hidden('confirm_delete','1')}<a class="button" href="/settings/libraries">Anuluj</a><button class="danger">Potwierdź usunięcie</button></form></section>`;
  return V.layout({user:ctx.req.user,csrf:ctx.req.session.csrf,flashes:ctx.getFlashes(ctx.req),title:'Usuń wykończalnię · Marand',body});
}

function knittingWorkerDeletePage(ctx,worker) {
  const cancelUrl='/settings/libraries';
  const body=`<a class="breadcrumb" href="${cancelUrl}">← Biblioteki</a><dialog class="form-dialog delete-confirm-dialog" data-show-modal data-cancel-url="${cancelUrl}"><div class="dialog-head"><strong>Usuń dziewiarza?</strong><a class="dialog-close" href="${cancelUrl}" aria-label="Anuluj">×</a></div><div class="dialog-body"><h2 class="delete-confirm-object">${V.esc(worker.name)}</h2><div class="shipment-cancel-details"><div class="shipment-cancel-detail-row"><strong>Biblioteka</strong><span>Dziewiarz zostanie usunięty z listy programu głównego.</span></div><div class="shipment-cancel-detail-row"><strong>Historia belek</strong><span>Zapisane dane i nazwisko przy belkach pozostaną bez zmian.</span></div></div><form method="post" action="/settings/libraries/workers/${encodeURIComponent(worker.employee_uid)}/delete" class="actions">${hidden('csrf',ctx.req.session.csrf)}${hidden('confirm_delete_worker','1')}<a class="button" href="${cancelUrl}">Wróć</a><button class="danger">Potwierdź usunięcie</button></form></div></dialog>`;
  return V.layout({user:ctx.req.user,csrf:ctx.req.session.csrf,flashes:ctx.getFlashes(ctx.req),title:`Usuń dziewiarza · Marand`,body});
}

function finishingPlantsPage(ctx) {
  if(!managerRoles.includes(ctx.req.user.role)) throw Object.assign(new Error('Brak uprawnień do bibliotek.'),{status:403});
  const plants=ctx.db.prepare('SELECT id,name,active FROM finishing_plants ORDER BY active DESC,name COLLATE NOCASE').all().map(plant=>({...plant,inUse:finishingPlantInUse(ctx.db,plant.id)}));
  const rows=plants.map(plant=>{
    const plantActions=`<form method="post" action="/settings/finishing-plants/${plant.id}/toggle">${hidden('csrf',ctx.req.session.csrf)}<button>${plant.active?'Dezaktywuj':'Aktywuj'}</button></form>${plant.inUse?'<span class="muted small">Powiązana z historią</span>':`<a class="button danger" href="/settings/finishing-plants/${plant.id}/delete">Usuń</a>`}`;
    return `<tr><td><form method="post" action="/settings/finishing-plants/${plant.id}/edit" class="library-edit" data-autosave>${hidden('csrf',ctx.req.session.csrf)}<input name="name" data-autosave-value value="${V.esc(plant.name)}" maxlength="100" required aria-label="Nazwa wykończalni"><span data-autosave-status class="autosave-status" aria-live="polite"></span></form></td><td><span class="badge ${plant.active?'approved':'archived'}">${plant.active?'Aktywna':'Nieaktywna'}</span></td><td class="actions">${plantActions}</td></tr>`;
  }).join('');
  const workers=ctx.db.prepare("SELECT employee_uid,name,active FROM knitting_workers WHERE name_key NOT LIKE 'archived:%' ORDER BY active DESC,name COLLATE NOCASE").all();
  const workerRows=workers.map(worker=>`<tr><td><form method="post" action="/settings/libraries/workers/${encodeURIComponent(worker.employee_uid)}/edit" class="library-edit" data-autosave>${hidden('csrf',ctx.req.session.csrf)}<input name="name" data-autosave-value value="${V.esc(worker.name)}" maxlength="100" required aria-label="Imię i nazwisko"><span data-autosave-status class="autosave-status" aria-live="polite"></span></form></td><td><span class="badge ${worker.active?'approved':'archived'}">${worker.active?'Aktywny':'Nieaktywny'}</span></td><td class="actions"><form method="post" action="/settings/libraries/workers/${encodeURIComponent(worker.employee_uid)}/toggle">${hidden('csrf',ctx.req.session.csrf)}<button>${worker.active?'Dezaktywuj':'Aktywuj'}</button></form><a class="button danger" href="/settings/libraries/workers/${encodeURIComponent(worker.employee_uid)}/delete">Usuń</a></td></tr>`).join('');
  const body=`<div class="pagehead"><div><span class="eyebrow">USTAWIENIA</span><h1>Biblioteki</h1><p class="muted">Centralne słowniki używane w programie głównym i lokalnym panelu dziewiarni.</p></div></div><section class="panel padded"><h2>Artykuły</h2><p class="muted">Program główny jest źródłem kartotek artykułów. Lokalny panel pobiera połączenia z aktywną, zatwierdzoną technologią.</p><a class="button" href="/articles">Otwórz bibliotekę artykułów</a></section><section class="panel padded"><h2>Wykończalnie</h2><p class="muted">Aktywne pozycje można przypisywać niezależnie do każdej specyfikacji WZ.</p><form method="post" action="/settings/finishing-plants" class="finishing-plant-add">${hidden('csrf',ctx.req.session.csrf)}<label>Nowa wykończalnia<input name="name" maxlength="100" required placeholder="Nazwa wykończalni"></label><button class="primary">Dodaj wykończalnię</button></form><div class="scroll"><table class="listing compact"><thead><tr><th>Nazwa</th><th>Status</th><th></th></tr></thead><tbody>${rows||'<tr><td colspan="3">Brak wykończalni.</td></tr>'}</tbody></table></div></section><section class="panel padded"><h2>Dziewiarze</h2><p class="muted">Każda osoba ma trwały identyfikator systemowy; nazwisko służy do dopasowania z listą w programie lokalnym.</p><form method="post" action="/settings/libraries/workers" class="library-add">${hidden('csrf',ctx.req.session.csrf)}<label>Imię i nazwisko<input name="name" maxlength="100" required></label><button class="primary">Dodaj dziewiarza</button></form><div class="scroll"><table class="listing compact"><thead><tr><th>Osoba</th><th>Status</th><th></th></tr></thead><tbody>${workerRows||'<tr><td colspan="3">Brak dziewiarzy w bibliotece.</td></tr>'}</tbody></table></div></section>`;
  return V.layout({user:ctx.req.user,csrf:ctx.req.session.csrf,flashes:ctx.getFlashes(ctx.req),title:'Biblioteki · Marand',body});
}

function shipmentCorrectionPage(ctx) {
  const shipments=ctx.db.prepare("SELECT * FROM shipments WHERE status='closed' ORDER BY shipment_year DESC,sequence DESC").all();
  const searchQuery=String(ctx.url.searchParams.get('q')||'').trim();
  if(ctx.url.searchParams.get('partial')==='search'){
    return shipmentCorrectionSearchResults(ctx.db,shipments,searchQuery);
  }
  const shipmentId=Number(ctx.url.searchParams.get('shipment_id')||0);
  const shipment=shipments.find(row=>row.id===shipmentId);
  const specifications=shipment?shipmentArticles(ctx.db,shipment.id):[];
  const specificationId=Number(ctx.url.searchParams.get('specification_id')||0);
  const item=specifications.find(row=>row.id===specificationId);
  const shipmentSearchValue=shipment?`Wysyłka ${shipmentNo(shipment)} · ${date(shipment.shipment_date)}`:'';
  const shipmentPicker=`<section class="panel padded shipment-correction-step"><h2>1. Wybierz wysyłkę do korekty</h2><form method="get" action="/shipments/correct" class="shipment-correction-picker shipment-correction-search" data-shipment-live-search><label>Wysyłka<input type="search" name="q" value="${V.esc(shipmentSearchValue)}" placeholder="Wpisz numer wysyłki, symbol artykułu…" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="shipment-correction-search-results"></label><div id="shipment-correction-search-results" class="warehouse-search-results-wrap" data-shipment-search-results></div></form>${shipments.length?'':'<p class="muted">Nie ma zamkniętych wysyłek do skorygowania.</p>'}</section>`;
  const specificationPicker=shipment?`<section class="panel padded shipment-correction-step"><h2>2. Wybierz specyfikację do korekty</h2><p class="muted">Wysyłka ${shipmentNo(shipment)} · ${date(shipment.shipment_date)}</p><form method="get" action="/shipments/correct" class="shipment-correction-picker">${hidden('shipment_id',shipment.id)}<label>Specyfikacja<select name="specification_id" data-auto-submit required><option value="">Wybierz specyfikację</option>${specifications.map(row=>`<option value="${row.id}"${row.id===specificationId?' selected':''}>${articleNo(shipment,row)} · ${V.esc(row.symbol)} · ${row.bale_count} szt · ${money(row.weight_kg)} kg</option>`).join('')}</select></label></form>${specifications.length?'':'<p class="muted">Ta wysyłka nie ma specyfikacji.</p>'}</section>`:'';
  let editSection='';
  if(item){
    const currentBales=shipmentBales(ctx.db,item.id);
    const stockBales=ctx.db.prepare(`SELECT b.* FROM production_bales b LEFT JOIN warehouse_bale_flags f ON f.bale_local_id=b.local_id
      WHERE b.article_id=? AND coalesce(f.status,'available')='available'
      AND NOT EXISTS (SELECT 1 FROM shipment_bales sb WHERE sb.bale_local_id=b.local_id AND sb.removed_at IS NULL)
      ORDER BY b.production_date,b.local_created_at,b.uploaded_at,b.bale_number COLLATE NOCASE`).all(item.article_id);
    const removedRows=currentBales.map((b,index)=>`<tr data-correction-current-row><td><input type="checkbox" value="${V.esc(b.local_id)}" data-correction-remove data-production-date="${date(b.production_date)}" aria-label="Usuń belkę ${V.esc(b.bale_number)}"></td><td>${index+1}</td><td>${V.esc(b.bale_number)}</td><td>${money(b.weight_kg)}</td><td>${Number(b.meters).toLocaleString('pl-PL',{minimumFractionDigits:2,maximumFractionDigits:2})}</td><td>${V.esc(b.lot||'—')}</td><td><select data-correction-disposition aria-label="Status belki ${V.esc(b.bale_number)}" hidden disabled><option value="returned" selected>Wraca na stan</option><option value="lost">Utracona / zagubiona</option></select></td></tr>`).join('');
    const addedRows=stockBales.map((b,index)=>`<tr><td><input type="checkbox" value="${V.esc(b.local_id)}" data-correction-add data-bale-number="${V.esc(b.bale_number)}" data-weight="${money(b.weight_kg)}" data-meters="${Number(b.meters).toLocaleString('pl-PL',{minimumFractionDigits:2,maximumFractionDigits:2})}" data-lot="${V.esc(b.lot||'—')}" aria-label="Dodaj belkę ${V.esc(b.bale_number)}"></td><td>${index+1}</td><td>${V.esc(b.bale_number)}</td><td>${money(b.weight_kg)}</td><td>${Number(b.meters).toLocaleString('pl-PL',{minimumFractionDigits:2,maximumFractionDigits:2})}</td><td>${V.esc(b.lot||'—')}</td><td>${date(b.production_date)}</td></tr>`).join('');
    const history=shipmentCorrectionDocumentLinks(ctx,shipment);
    editSection=`<form class="shipment-correction-editor" method="post" action="/shipments/correct" target="shipment-correction-${shipment.id}-${item.id}" data-shipment-correction-form>${hidden('csrf',ctx.req.session.csrf)}${hidden('shipment_id',shipment.id)}${hidden('specification_id',item.id)}${hidden('return_to_shipment','1')}${hidden('removed_items','')}<input type="hidden" name="added_bale_ids" value="" data-correction-added-values><section class="panel padded shipment-correction-step"><h2>3. Wybierz belki do korekty</h2><p class="muted">Specyfikacja ${articleNo(shipment,item)} · ${V.esc(item.symbol)}. Zaznacz dowolną liczbę belek do usunięcia i niezależnie wybierz belki do dodania.</p><h3>Belki w specyfikacji po korekcie · <span data-correction-spec-count>${currentBales.length}</span></h3><p class="muted small">Belki usuwane będą przekreślone, dodawane pojawią się tu na zielono, a wracające do stanu — na zielono w tabeli poniżej.</p><div class="panel scroll"><table class="listing compact"><thead><tr><th>Akcja</th><th>LP</th><th>Nr szt.</th><th>Masa kg</th><th>Metry</th><th>LOT</th><th>Status po usunięciu</th></tr></thead><tbody data-correction-specification-preview>${removedRows||'<tr><td colspan="7">Brak aktywnych belek w specyfikacji.</td></tr>'}</tbody></table></div><div class="shipment-correction-save-between"><label>Powód korekty<input name="reason" maxlength="500" required></label><button class="primary" type="submit">Zapisz korektę</button></div><h3>Dodaj belkę z dostępnego stanu · ${V.esc(item.symbol)} · ${stockBales.length}</h3><p class="muted small">Lista pokazuje wyłącznie dostępne belki tego artykułu, które nie są już przypisane do wysyłki.</p><div class="panel scroll"><table class="listing compact"><thead><tr><th>Dodaj</th><th>LP</th><th>Nr szt.</th><th>Masa kg</th><th>Metry</th><th>LOT</th><th>Status / data produkcji</th></tr></thead><tbody data-correction-stock-preview>${addedRows||'<tr data-correction-stock-empty><td colspan="7">Brak dostępnych belek tego artykułu.</td></tr>'}</tbody></table></div></section></form>${history.length?`<section class="panel padded shipment-correction-step"><h2>Historia korekt wysyłki ${shipmentNo(shipment)}</h2><ul>${history.join('')}</ul></section>`:''}`;
  }
  const body=`<a class="breadcrumb" href="/shipments">← Wysyłki</a><div class="pagehead"><div><span class="eyebrow">MAGAZYN</span><h1>Koryguj wysyłkę</h1><p class="muted">Wybierz zamkniętą wysyłkę, jej specyfikację i belki do usunięcia lub dodania.</p></div></div>${shipmentPicker}${specificationPicker}${editSection}`;
  return V.layout({user:ctx.req.user,csrf:ctx.req.session.csrf,flashes:ctx.getFlashes(ctx.req),title:'Koryguj wysyłkę · Marand',body});
}

function shipmentSelectionPage(ctx, shipment) {
  const q = String(ctx.url.searchParams.get('q') || '').trim();
  const articles = articleBalances(ctx.db,q).filter(a=>a.stock_pieces>0);
  const currentItems = shipmentArticles(ctx.db,shipment.id);
  const specificationId=Number(ctx.url.searchParams.get('specification_id')||0);
  const editingSpecification=specificationId?currentItems.find(item=>item.id===specificationId):null;
  if(specificationId&&!editingSpecification) throw Object.assign(new Error('Nie znaleziono specyfikacji w tej wysyłce.'),{status:404});
  if(ctx.url.searchParams.get('partial')==='search') return shipmentArticleSearchResults(articles,shipment.id,specificationId,Number(ctx.url.searchParams.get('article_id')||0));
  const articleId = Number(ctx.url.searchParams.get('article_id') || editingSpecification?.article_id || 0);
  const selectedArticle = articles.find(a=>a.id===articleId);
  const articleForm = `<form method="get" action="/shipments/${shipment.id}/select" class="shipment-select-article" data-shipment-live-search><label>Szukaj artykułu<input name="q" value="${V.esc(editingSpecification?.symbol||q)}" placeholder="Wpisz symbol artykułu" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="${q?'true':'false'}" aria-controls="shipment-search-results"${editingSpecification?' readonly':''}></label><input type="hidden" name="article_id" value="${selectedArticle?selectedArticle.id:''}">${editingSpecification?hidden('specification_id',editingSpecification.id):''}<div id="shipment-search-results" class="warehouse-search-results-wrap" data-shipment-search-results>${q&&!editingSpecification?shipmentArticleSearchResults(articles,shipment.id,0,selectedArticle?.id||0):''}</div></form>`;
  const selectionToolbar = `<div class="shipment-selection-toolbar">${articleForm}</div><p class="muted small shipment-select-hint">Wpisz co najmniej 1 znak. Szukamy w symbolu i opisie; wielkość liter, spacje i polskie znaki nie mają znaczenia.</p>`;
  let availableRows = '<tr><td colspan="9">Wybierz artykuł, aby zobaczyć dostępne belki.</td></tr>';
  const selectedBales=editingSpecification?shipmentBales(ctx.db,editingSpecification.id):[];
  const selectedBaleIds=new Set(selectedBales.map(b=>b.local_id));
  if(selectedArticle) {
    const available = ctx.db.prepare(`SELECT b.* FROM production_bales b LEFT JOIN warehouse_bale_flags f ON f.bale_local_id=b.local_id
      WHERE b.article_id=? AND coalesce(f.status,'available')='available'
      AND (NOT EXISTS (SELECT 1 FROM shipment_bales sb WHERE sb.bale_local_id=b.local_id AND sb.removed_at IS NULL)
        OR EXISTS (SELECT 1 FROM shipment_bales sb WHERE sb.bale_local_id=b.local_id AND sb.shipment_article_id=? AND sb.removed_at IS NULL))
      ORDER BY b.production_date,b.local_created_at,b.uploaded_at,b.bale_number COLLATE NOCASE`).all(selectedArticle.id,editingSpecification?.id||0);
    availableRows = available.map((b,i)=>{
      const meters=Number(b.meters).toLocaleString('pl-PL',{minimumFractionDigits:2,maximumFractionDigits:2});
      const lot=b.lot||'—',productionDate=date(b.production_date),weight=money(b.weight_kg);
      return `<tr data-range-row><td><input type="checkbox" value="${V.esc(b.local_id)}" data-range-select${selectedBaleIds.has(b.local_id)?' checked':''} data-bale-number="${V.esc(b.bale_number)}" data-detail-url="/warehouse/bales/${encodeURIComponent(b.local_id)}" data-weight="${V.esc(weight)}" data-meters="${V.esc(meters)}" data-errors="${b.errors}" data-stops="${b.stops}" data-lot="${V.esc(lot)}" data-date="${V.esc(productionDate)}" aria-label="Belka ${V.esc(b.bale_number)}"></td><td>${i+1}</td><td><a href="/warehouse/bales/${encodeURIComponent(b.local_id)}" target="_blank" rel="noopener">${V.esc(b.bale_number)}</a></td><td>${weight}</td><td>${meters}</td><td>${b.errors}</td><td>${b.stops}</td><td>${V.esc(lot)}</td><td>${productionDate}</td></tr>`;
    }).join('')||'<tr><td colspan="9">Brak dostępnych belek.</td></tr>';
  }
  const selectedBaleRows=selectedBales.map((b,index)=>`<tr><td>${index+1}</td><td><a href="/warehouse/bales/${encodeURIComponent(b.local_id)}" target="_blank" rel="noopener">${V.esc(b.bale_number)}</a></td><td>${money(b.weight_kg)}</td><td>${Number(b.meters).toLocaleString('pl-PL',{minimumFractionDigits:2,maximumFractionDigits:2})}</td><td>${b.errors}</td><td>${b.stops}</td><td>${V.esc(b.lot||'—')}</td><td>${date(b.production_date)}</td><td><button type="button" class="shipment-picked-remove" data-range-remove="${V.esc(b.local_id)}">Usuń</button></td></tr>`).join('')||'<tr><td colspan="9">Zaznacz belki z tabeli po lewej.</td></tr>';
  const picker=selectedArticle?`<form id="shipment-picker-form" method="post" action="${editingSpecification?`/shipments/${shipment.id}/specifications/${editingSpecification.id}/edit`:`/shipments/${shipment.id}/add`}" data-range-selection${editingSpecification?' data-allow-empty-selection':''} class="shipment-picker shipment-available-form">${hidden('csrf',ctx.req.session.csrf)}${hidden('article_id',selectedArticle.id)}<input type="hidden" name="bale_ids" value="" data-range-values><section><h2>${editingSpecification?'Belki artykułu':'Dostępne belki'} · ${V.esc(selectedArticle.symbol)}</h2><p class="muted small shipment-picker-hint">${editingSpecification?'Zaznaczone belki są już w tej specyfikacji. Kliknij „Usuń” przy belce, aby ją odłączyć; możesz też odznaczać po lewej.':'Zaznacz belki do nowej specyfikacji.'} Kliknij wiersz, aby zaznaczyć pojedynczą belkę. Shift+klik w innym wierszu zaznacza tylko zakres między nimi. Kliknij numer belki, aby otworzyć szczegóły.</p><div class="panel scroll"><table class="listing compact"><thead><tr><th><input type="checkbox" data-range-all aria-label="Zaznacz wszystkie dostępne belki"></th><th>LP</th><th>Nr szt.</th><th>kg</th><th>metry</th><th>Błędy</th><th>Stopy</th><th>LOT</th><th>Data produkcji</th></tr></thead><tbody>${availableRows}</tbody></table></div></section><section><div class="shipment-picked-heading"><h2>${editingSpecification?'Belki w specyfikacji':'Dodane belki'} · <span data-range-selected-count>${selectedBales.length}</span></h2><button type="submit" class="primary shipment-create-spec-button">${editingSpecification?'Zapisz zmiany':'Utwórz specyfikację'}</button></div><p class="muted small shipment-picker-hint">Belki wybrane do tej specyfikacji.</p><div class="panel scroll"><table class="listing compact"><thead><tr><th>LP</th><th>Nr szt.</th><th>kg</th><th>metry</th><th>Błędy</th><th>Stopy</th><th>LOT</th><th>Data produkcji</th><th>Akcja</th></tr></thead><tbody data-range-picked-rows>${selectedBaleRows}</tbody></table></div></form>`:`<div class="shipment-picker"><section><h2>Dostępne belki</h2><p class="muted small shipment-picker-hint">Wybierz artykuł, aby zobaczyć stan magazynu.</p><div class="panel scroll"><table class="listing compact"><thead><tr><th></th><th>LP</th><th>Nr szt.</th><th>kg</th><th>metry</th><th>Błędy</th><th>Stopy</th><th>LOT</th><th>Data produkcji</th></tr></thead><tbody>${availableRows}</tbody></table></div></section><section><h2>Dodane belki · 0</h2><p class="muted small shipment-picker-hint">Belki wybrane do tej specyfikacji.</p><div class="panel scroll"><table class="listing compact"><thead><tr><th>LP</th><th>Nr szt.</th><th>kg</th><th>metry</th><th>Błędy</th><th>Stopy</th><th>LOT</th><th>Data produkcji</th></tr></thead><tbody><tr><td colspan="8">Wybierz artykuł, a potem belki z tabeli po lewej.</td></tr></tbody></table></div></section></div>`;
  const totals = currentItems.reduce((s,x)=>({pieces:s.pieces+x.bale_count,weight:s.weight+x.weight_kg}),{pieces:0,weight:0});
  const body = `<a class="breadcrumb" href="/shipments/${shipment.id}${editingSpecification?`?open_specification=${editingSpecification.id}#specification-${editingSpecification.id}`:''}">← Wysyłka ${shipmentNo(shipment)}</a><div class="pagehead"><div><span class="eyebrow">WYBÓR BELEK</span><h1>${editingSpecification?`Edytuj specyfikację ${articleNo(shipment,editingSpecification)}`:`Dodaj specyfikację do wysyłki ${shipmentNo(shipment)}`}</h1><p class="muted">${editingSpecification?`Zmień wybór belek w specyfikacji ${V.esc(editingSpecification.symbol)}.`:`Jeden wybór artykułu i belek tworzy jedną nową specyfikację. Ten sam artykuł może mieć kilka specyfikacji.`}</p></div><div class="shipment-totals"><strong>${totals.pieces} szt</strong><strong>${money(totals.weight)} kg</strong></div></div>${selectionToolbar}${picker}`;
  return V.layout({user:ctx.req.user,csrf:ctx.req.session.csrf,flashes:ctx.getFlashes(ctx.req),title:`Wybór belek · ${shipmentNo(shipment)} · Marand`,body});
}

function shipmentArticleSearchResults(articles, shipmentId, specificationId=0, selectedArticleId=0) {
  const matches=articles.filter(article=>article.stock_pieces>0&&article.id!==selectedArticleId);
  if(!matches.length) return '<p class="warehouse-search-empty">Brak artykułów z dostępnymi belkami.</p>';
  return `<div class="warehouse-search-results" role="listbox" aria-label="Pasujące artykuły">${matches.map(article=>`<a id="shipment-article-option-${article.id}" role="option" aria-selected="false" class="warehouse-article-option" href="/shipments/${shipmentId}/select?article_id=${article.id}${specificationId?`&specification_id=${specificationId}`:''}"><strong>${V.esc(article.symbol)}</strong><span>${article.stock_pieces} szt · ${money(article.stock_weight)} kg</span></a>`).join('')}</div>`;
}

function wzPage(ctx, shipment, item) {
  const liveArticle = ctx.db.prepare('SELECT a.*,r.version,r.payload FROM articles a LEFT JOIN records r ON r.id=a.active_spec WHERE a.id=?').get(item.article_id);
  let snapshot=null;try{snapshot=item.closed_snapshot?JSON.parse(item.closed_snapshot):null}catch{}
  const article = snapshot?.article || liveArticle;
  let payload = {};
  try { payload = JSON.parse(article?.payload || '{}'); } catch {}
  const bales = shipmentBales(ctx.db,item.id);
  const rows = bales.map((b,i)=>`<tr><td>${i+1}</td><td>${V.esc(b.symbol)}</td><td>${V.esc(b.bale_number)}</td><td>${money(b.weight_kg)}</td><td>${b.errors}</td><td>${b.stops}</td><td>${V.esc(b.lot||'')}</td><td>${V.esc(b.notes||'')}</td><td>${date(b.production_date)}</td></tr>`).join('');
  const totalWeight = bales.reduce((sum,b)=>sum+b.weight_kg,0);
  return `<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${articleNo(shipment,item)} ${V.esc(article?.symbol||'')} · WZ</title><link rel="icon" type="image/png" href="/static/favicon.png?v=${V.FAVICON_CACHE_VERSION}"><link rel="stylesheet" href="/static/app.css"><script defer src="/static/app.js"></script><style>@page{size:A4 portrait;margin:9mm}.wz-page{max-width:210mm;margin:12px auto;background:#fff;padding:8mm;color:#111;font:10px/1.25 Arial,sans-serif}.wz-toolbar{display:flex;justify-content:space-between;align-items:center;max-width:210mm;margin:12px auto}.wz-page h1{font-size:18px;letter-spacing:0;margin:4px 0;text-align:center}.wz-page h2{background:#555;color:#fff;font-size:10px;text-align:center;padding:4px;margin:10px 0 0}.wz-meta{display:grid;grid-template-columns:1fr 1fr;gap:3px;border:1px solid #555;padding:6px;margin:8px 0}.wz-page table{width:100%;border-collapse:collapse;table-layout:fixed}.wz-page th,.wz-page td{border:1px solid #555;padding:3px 2px;vertical-align:middle;text-align:center;overflow-wrap:anywhere}.wz-page th{background:#eee;font-weight:600}.wz-page td{font-weight:600}.wz-page .bales th:nth-child(1){width:5%}.wz-page .bales th:nth-child(2){width:16%}.wz-page .bales th:nth-child(3){width:11%}.wz-page .bales th:nth-child(4){width:8%}.wz-page .bales th:nth-child(5),.wz-page .bales th:nth-child(6){width:6%}.wz-page .bales th:nth-child(7){width:18%}.wz-page .bales th:nth-child(8){width:17%}.wz-page .bales th:nth-child(9){width:13%}.wz-page .wz-total-row th{font-weight:bold;background:#eee}.wz-page .signatures{display:flex;gap:25px;margin:20px 0}.wz-page .signatures span{flex:1;border-bottom:1px solid #555;padding-bottom:18px}@media print{body{background:#fff}.wz-toolbar{display:none}.wz-page{margin:0;padding:0;max-width:none}.wz-page h2{print-color-adjust:exact;-webkit-print-color-adjust:exact}.bales tr{break-inside:avoid}}</style></head><body data-auto-print="${ctx.url.searchParams.get('pdf')==='1'?'1':'0'}"><div class="wz-toolbar"><button data-print>${ctx.url.searchParams.get('pdf')==='1'?'Zapisz PDF':'Drukuj / zapisz jako PDF'}</button><a href="/shipments/${shipment.id}">Wróć do wysyłki</a></div><main class="wz-page"><h1>SPECYFIKACJA WYSYŁKI · ${V.esc(article?.symbol||'')}</h1><div class="wz-meta"><div><b>Symbol:</b> ${V.esc(payload.symbol||article?.symbol||'')}</div><div><b>Dostawca:</b> MARAND · ul. Szadkowska 72, 98-220 Zduńska Wola</div><div><b>Odbiorca:</b> MARAND · Łódź</div><div><b>Przesunięcie magazynowe:</b> ${shipmentNo(shipment)}</div><div><b>Dnia:</b> ${date(shipment.shipment_date)} · <b>Dokument:</b> ${articleNo(shipment,item)}</div></div><h2>Wykaz belek</h2><table class="bales"><thead><tr><th>Lp.</th><th>Symbol</th><th>Nr szt.</th><th>Masa kg</th><th>Błędy</th><th>Stop</th><th>LOT</th><th>Uwagi</th><th>Data produkcji</th></tr></thead><tbody>${rows||'<tr><td colspan="9">Brak belek.</td></tr>'}<tr class="wz-total-row"><th colspan="3">Razem · ${bales.length} szt.</th><th>${money(totalWeight)} kg</th><th colspan="5"></th></tr></tbody></table><div class="signatures"><span>Wydano</span><span>Odebrano</span></div></main></body></html>`;
}

function correctionPage(ctx, shipment, correctionId) {
  if(ctx.url.searchParams.get('batch')==='1'){
    const correction=ctx.db.prepare(`SELECT c.*,sa.sequence,a.symbol,u.name author
      FROM shipment_correction_batches c JOIN shipment_articles sa ON sa.id=c.shipment_article_id
      JOIN articles a ON a.id=sa.article_id LEFT JOIN users u ON u.id=c.created_by
      WHERE c.id=? AND c.shipment_id=?`).get(correctionId,shipment.id);
    if(!correction) throw Object.assign(new Error('Nie znaleziono korekty.'),{status:404});
    const items=ctx.db.prepare(`SELECT i.action,i.disposition,b.bale_number,b.weight_kg,b.meters,b.lot,a.symbol
      FROM shipment_correction_items i JOIN production_bales b ON b.local_id=i.bale_local_id
      JOIN articles a ON a.id=b.article_id WHERE i.correction_batch_id=?
      ORDER BY CASE i.action WHEN 'removed' THEN 0 ELSE 1 END,b.bale_number COLLATE NOCASE`).all(correctionId);
    const disposition={returned:'Wróciła do bieżącego stanu',mistaken:'Pomylona sztuka · wróciła do bieżącego stanu',lost:'Zagubiona',shipped_out:'Bez zmian'};
    const rows=items.map(item=>`<tr><td>${item.action==='removed'?'Usunięto':'Dodano'}</td><td>${V.esc(item.symbol)}</td><td>${V.esc(item.bale_number)}</td><td>${money(item.weight_kg)} kg</td><td>${Number(item.meters).toLocaleString('pl-PL',{minimumFractionDigits:2,maximumFractionDigits:2})}</td><td>${item.action==='removed'?disposition[item.disposition]:'—'}</td></tr>`).join('');
    const returnToShipment=ctx.url.searchParams.get('return_to_shipment')==='1'?`/shipments/${shipment.id}?open_specification=${correction.shipment_article_id}`:'';
    return `<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Korekta wysyłki ${shipmentNo(shipment)}</title><link rel="icon" type="image/png" href="/static/favicon.png?v=${V.FAVICON_CACHE_VERSION}"><style>@page{size:A4 portrait;margin:12mm}body{font:11px/1.4 Arial,sans-serif;color:#111}.bar{display:flex;justify-content:space-between;margin-bottom:16px}.sheet{max-width:194mm;margin:auto}h1{font-size:19px;margin:0 0 12px}.meta{display:grid;grid-template-columns:1fr 1fr;gap:7px;padding:10px;background:#f0f1f2;margin-bottom:12px}.reason{margin:12px 0;padding:10px;border:1px solid #bbb}table{width:100%;border-collapse:collapse;font-size:9pt}th,td{border:1px solid #777;padding:5px;text-align:left}th{background:#eee}@media print{.bar{display:none}.sheet{margin:0}}</style><script defer src="/static/app.js"></script></head><body${returnToShipment?` data-correction-parent-url="${V.esc(returnToShipment)}"`:''}><div class="bar"><button data-print>Drukuj / zapisz jako PDF</button><a href="/shipments/correct?shipment_id=${shipment.id}&specification_id=${correction.shipment_article_id}">Wróć do korekty wysyłki</a></div><main class="sheet"><h1>KOREKTA WYSYŁKI ${shipmentNo(shipment)}</h1><div class="meta"><div><b>Specyfikacja:</b> ${articleNo(shipment,correction)} · ${V.esc(correction.symbol)}</div><div><b>Data wysyłki:</b> ${date(shipment.shipment_date)}</div><div><b>Numer korekty:</b> ${correctionId}</div><div><b>Data korekty:</b> ${V.datepl(correction.created_at)}</div><div><b>Wystawił(a):</b> ${V.esc(correction.author||'—')}</div></div><div class="reason"><b>Powód:</b> ${V.esc(correction.reason)}</div><table><thead><tr><th>Operacja</th><th>Artykuł</th><th>Nr szt.</th><th>Masa</th><th>Metry</th><th>Rozliczenie</th></tr></thead><tbody>${rows}</tbody></table></main></body></html>`;
  }
  const c=ctx.db.prepare(`SELECT c.*,old.bale_number old_number,old_a.symbol old_symbol,
      new.bale_number new_number,new_a.symbol new_symbol,u.name author
    FROM shipment_corrections c JOIN production_bales old ON old.local_id=c.removed_bale_local_id
    JOIN articles old_a ON old_a.id=old.article_id LEFT JOIN production_bales new ON new.local_id=c.replacement_bale_local_id
    LEFT JOIN articles new_a ON new_a.id=new.article_id LEFT JOIN users u ON u.id=c.created_by
    WHERE c.id=? AND c.shipment_id=?`).get(correctionId,shipment.id);
  if(!c) throw Object.assign(new Error('Nie znaleziono korekty.'),{status:404});
  const disposition={returned:'Wróciła do bieżącego stanu',lost:'Zagubiona',shipped_out:'Bez zmian'}[c.disposition];
  return `<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Korekta WZ ${shipmentNo(shipment)}</title><link rel="icon" type="image/png" href="/static/favicon.png?v=${V.FAVICON_CACHE_VERSION}"><style>@page{size:A4 portrait;margin:15mm}body{font:12px/1.5 Arial,sans-serif;color:#111}.sheet{max-width:180mm;margin:20px auto}.bar{margin-bottom:24px}h1{text-align:center;font-size:21px}.meta{border:1px solid #555;padding:12px;display:grid;grid-template-columns:1fr 1fr;gap:8px}.row{margin:28px 0;padding:16px;border:1px solid #555}.label{color:#666}.sign{display:flex;gap:30px;margin-top:55px}.sign span{flex:1;border-bottom:1px solid #555;padding-bottom:35px}@media print{.bar{display:none}.sheet{margin:0}}</style><script defer src="/static/app.js"></script></head><body><div class="bar"><button data-print>Drukuj / zapisz jako PDF</button> <a href="/shipments/${shipment.id}">Wróć do wysyłki</a></div><main class="sheet"><h1>KOREKTA SPECYFIKACJI WYSYŁKI</h1><div class="meta"><div><b>Wysyłka:</b> ${shipmentNo(shipment)}</div><div><b>Data wysyłki:</b> ${date(shipment.shipment_date)}</div><div><b>Korekta nr:</b> ${correctionId}</div><div><b>Data korekty:</b> ${V.datepl(c.created_at)}</div></div><section class="row"><p><span class="label">Usunięto z wykazu:</span> <b>${V.esc(c.old_symbol)} · ${V.esc(c.old_number)}</b></p>${c.new_number?`<p><span class="label">Dodano:</span> <b>${V.esc(c.new_symbol)} · ${V.esc(c.new_number)}</b></p>`:''}<p><span class="label">Rozliczenie błędnej belki:</span> <b>${disposition}</b></p><p><span class="label">Powód:</span> ${V.esc(c.reason)}</p></section><p>Wystawił(a): ${V.esc(c.author||'')}</p><div class="sign"><span>Wydano</span><span>Odebrano</span></div></main></body></html>`;
}

function syncFinishingOrderBalesForShipmentCorrection(db,shipmentArticleId,removedIds,addedBaleIds,actorId,updatedAt) {
  const orders=db.prepare("SELECT id FROM finishing_orders WHERE shipment_article_id=? AND status<>'cancelled'").all(shipmentArticleId);
  if(!orders.length)return;
  const beforeIds=new Set(db.prepare('SELECT bale_local_id FROM shipment_bales WHERE shipment_article_id=? AND removed_at IS NULL').all(shipmentArticleId).map(row=>row.bale_local_id));
  const removedSet=new Set(removedIds.map(item=>item.id));
  // The caller invokes this inside the correction transaction, before changing
  // shipment_bales, so the finishing snapshot can retain any manual subset.
  const deleteBale=db.prepare('DELETE FROM finishing_order_bales WHERE order_id=? AND bale_local_id=?');
  const addedBales=addedBaleIds.map(item=>db.prepare('SELECT local_id,bale_number,machine,production_date,weight_kg,meters,lot FROM production_bales WHERE local_id=?').get(typeof item==='string'?item:item.local_id)).filter(Boolean);
  const addBale=db.prepare(`INSERT INTO finishing_order_bales(order_id,bale_local_id,bale_number,machine,production_date,weight_kg,meters,lot)
    VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(order_id,bale_local_id) DO UPDATE SET bale_number=excluded.bale_number,machine=excluded.machine,production_date=excluded.production_date,weight_kg=excluded.weight_kg,meters=excluded.meters,lot=excluded.lot`);
  for(const order of orders){
    const saved=db.prepare('SELECT bale_local_id FROM finishing_order_bales WHERE order_id=?').all(order.id);
    if(!saved.length)continue; // legacy orders display the live PM specification
    const savedIds=new Set(saved.map(row=>row.bale_local_id));
    const wasComplete=savedIds.size===beforeIds.size&&[...beforeIds].every(id=>savedIds.has(id));
    const includedRemoved=[...removedSet].filter(id=>savedIds.has(id));
    for(const id of removedSet)deleteBale.run(order.id,id);
    let includedAdditions=[];
    if(wasComplete)includedAdditions=addedBales;
    else if(includedRemoved.length)includedAdditions=addedBales.slice(0,includedRemoved.length);
    for(const bale of includedAdditions)addBale.run(order.id,bale.local_id,bale.bale_number,bale.machine,bale.production_date,bale.weight_kg,bale.meters,bale.lot||'');
    if(removedSet.size||includedAdditions.length){
      const totals=db.prepare('SELECT count(*) pieces,round(coalesce(sum(weight_kg),0),2) weight FROM finishing_order_bales WHERE order_id=?').get(order.id);
      const batches=db.prepare(`SELECT b.id,b.sent_pieces,b.raw_weight_kg,b.closed_at,b.workflow_status,
          EXISTS(SELECT 1 FROM finishing_receipts r WHERE r.batch_id=b.id) has_receipt
        FROM finishing_batches b WHERE b.order_id=? AND b.correction_of_batch_id IS NULL ORDER BY b.id`).all(order.id);
      const fixed=batches.filter(batch=>batch.closed_at||batch.has_receipt);
      const adjustable=batches.filter(batch=>!batch.closed_at&&!batch.has_receipt);
      if(adjustable.length){
        const fixedPieces=fixed.reduce((sum,batch)=>sum+Number(batch.sent_pieces||0),0),fixedWeight=fixed.reduce((sum,batch)=>sum+Number(batch.raw_weight_kg||0),0);
        const targets=[Math.max(0,Number(totals.pieces)-fixedPieces),Math.max(0,Math.round((Number(totals.weight)-fixedWeight)*100)/100)];
        const spread=(field,target,integer)=>{
          let remaining=integer?Math.round(target):Math.round(target*100)/100;
          const currentTotal=adjustable.reduce((sum,batch)=>sum+Number(batch[field]||0),0);
          for(const [index,batch] of adjustable.entries()){
            const proportional=currentTotal>0?target*Number(batch[field]||0)/currentTotal:0;
            const value=index===adjustable.length-1?remaining:Math.min(remaining,Math.max(0,integer?Math.floor(proportional):Math.round(proportional*100)/100));
            if(integer)remaining-=value;else remaining=Math.round((remaining-value)*100)/100;
            db.prepare(`UPDATE finishing_batches SET ${field}=?,updated_at=?,updated_by=? WHERE id=?`).run(value,updatedAt,actorId,batch.id);
          }
        };
        // The common one-batch case is exact. Closed and received batches stay historical.
        spread('sent_pieces',targets[0],true);
        spread('raw_weight_kg',targets[1],false);
      }
      db.prepare('UPDATE finishing_orders SET updated_at=?,updated_by=? WHERE id=?').run(updatedAt,actorId,order.id);
    }
  }
}

function saveShipmentCorrection(ctx) {
  const {req,res,db,transaction}=ctx;
  const shipmentId=Number(ctx.form.shipment_id||0),itemId=Number(ctx.form.specification_id||0),reason=String(ctx.form.reason||'').trim().slice(0,500);
  let removedItems=[];
  try{removedItems=JSON.parse(String(ctx.form.removed_items||'[]'));}catch{throw Object.assign(new Error('Nieprawidłowa lista belek do usunięcia.'),{status:400});}
  if(!Array.isArray(removedItems)||removedItems.length>500||removedItems.some(item=>!item||typeof item.id!=='string'||!item.id||!['returned','lost'].includes(item.disposition))) throw Object.assign(new Error('Nieprawidłowa lista belek do usunięcia.'),{status:400});
  const removedIds=removedItems.map(item=>item.id);
  const addedIds=[...new Set(String(ctx.form.added_bale_ids||'').split(',').filter(Boolean))];
  if(new Set(removedIds).size!==removedIds.length) throw Object.assign(new Error('Ta sama belka została zaznaczona więcej niż raz.'),{status:400});
  if(!removedIds.length&&!addedIds.length) throw Object.assign(new Error('Zaznacz przynajmniej jedną belkę do usunięcia lub dodania.'),{status:400});
  if(!reason) throw Object.assign(new Error('Wpisz powód korekty.'),{status:400});
  const shipment=shipmentRecord(db,shipmentId),item=db.prepare('SELECT * FROM shipment_articles WHERE id=? AND shipment_id=?').get(itemId,shipmentId);
  if(!shipment||!item) throw Object.assign(new Error('Nie znaleziono wysyłki lub specyfikacji.'),{status:404});
  if(shipment.status!=='closed') throw Object.assign(new Error('Korygować można tylko zamkniętą wysyłkę.'),{status:409});
  const correctionId=transaction(()=>{
    const currentShipment=shipmentRecord(db,shipmentId),currentItem=db.prepare('SELECT * FROM shipment_articles WHERE id=? AND shipment_id=?').get(itemId,shipmentId);
    if(!currentShipment||currentShipment.status!=='closed'||!currentItem) throw Object.assign(new Error('Wysyłka lub specyfikacja nie jest już dostępna do korekty.'),{status:409});
    const removals=[];
    for(const selected of removedItems){
      const old=db.prepare(`SELECT sb.id,b.article_id FROM shipment_bales sb JOIN production_bales b ON b.local_id=sb.bale_local_id
        WHERE sb.shipment_article_id=? AND sb.bale_local_id=? AND sb.removed_at IS NULL`).get(itemId,selected.id);
      if(!old) throw Object.assign(new Error(`Belka ${selected.id} nie należy już do tej specyfikacji.`),{status:409});
      removals.push({...selected,rowId:old.id});
    }
    const additions=[];
    for(const baleId of addedIds){
      const bale=baleAvailableForNewShipment(db,baleId);
      if(!bale||Number(bale.article_id)!==Number(currentItem.article_id)) throw Object.assign(new Error(`Belka ${baleId} nie jest już dostępna w bieżącym stanie tego artykułu.`),{status:409});
      additions.push(baleId);
    }
    syncFinishingOrderBalesForShipmentCorrection(db,itemId,removals,additions,req.user.id,ctx.now());
    const batchId=Number(db.prepare('INSERT INTO shipment_correction_batches(shipment_id,shipment_article_id,reason,created_at,created_by) VALUES(?,?,?,?,?)').run(shipmentId,itemId,reason,ctx.now(),req.user.id).lastInsertRowid);
    const addCorrectionItem=db.prepare('INSERT INTO shipment_correction_items(correction_batch_id,bale_local_id,action,disposition) VALUES(?,?,?,?)');
    for(const old of removals){
      db.prepare('UPDATE shipment_bales SET removed_at=?,removed_by=?,removal_reason=? WHERE id=? AND removed_at IS NULL').run(ctx.now(),req.user.id,`Korekta: ${reason}`,old.rowId);
      addCorrectionItem.run(batchId,old.id,'removed',old.disposition);
      if(old.disposition==='lost'||old.disposition==='shipped_out') db.prepare('INSERT INTO warehouse_bale_flags(bale_local_id,status,reason,updated_at,updated_by) VALUES(?,?,?,?,?) ON CONFLICT(bale_local_id) DO UPDATE SET status=excluded.status,reason=excluded.reason,updated_at=excluded.updated_at,updated_by=excluded.updated_by').run(old.id,old.disposition,reason,ctx.now(),req.user.id);
      else db.prepare('DELETE FROM warehouse_bale_flags WHERE bale_local_id=?').run(old.id);
    }
    for(const baleId of additions){
      db.prepare('INSERT INTO shipment_bales(shipment_article_id,bale_local_id,added_at) VALUES(?,?,?)').run(itemId,baleId,ctx.now());
      addCorrectionItem.run(batchId,baleId,'added',null);
    }
    return batchId;
  });
  ctx.audit(req.user,'Skorygowano zamkniętą wysyłkę',null,JSON.stringify({shipmentId,itemId,correctionId,removedItems,addedIds,reason}),null);
  const returnToShipment=ctx.form.return_to_shipment==='1'?'&return_to_shipment=1':'';
  return ctx.redirect(req,res,`/shipments/${shipmentId}/correction/${correctionId}?batch=1${returnToShipment}`,'Korektę wysyłki zapisano.');
}

// Keep the historical single-bale endpoint working for existing integrations
// and references. New corrections are created through /shipments/correct.
function saveLegacyShipmentCorrection(ctx, shipmentId, itemId) {
  const {req,res,db,transaction}=ctx;
  const shipment=shipmentRecord(db,shipmentId),item=db.prepare('SELECT * FROM shipment_articles WHERE id=? AND shipment_id=?').get(itemId,shipmentId);
  if(!shipment||!item) throw Object.assign(new Error('Nie znaleziono wysyłki lub specyfikacji.'),{status:404});
  if(shipment.status!=='closed') throw Object.assign(new Error('Korygować można tylko zamkniętą wysyłkę.'),{status:409});
  const oldId=String(ctx.form.old_bale_id||''),newId=String(ctx.form.new_bale_id||''),disposition=String(ctx.form.disposition||''),reason=String(ctx.form.reason||'').trim().slice(0,500);
  if(!oldId||!reason||!['returned','lost','shipped_out'].includes(disposition)) throw Object.assign(new Error('Uzupełnij błędną belkę, sposób rozliczenia i powód korekty.'),{status:400});
  const correctionId=transaction(()=>{
    const old=db.prepare('SELECT id FROM shipment_bales WHERE shipment_article_id=? AND bale_local_id=? AND removed_at IS NULL').get(itemId,oldId);
    if(!old) throw Object.assign(new Error('Wybrana belka nie należy do tej specyfikacji.'),{status:409});
    let replacement=null;
    if(newId){replacement=baleAvailableForNewShipment(db,newId);if(!replacement||Number(replacement.article_id)!==Number(item.article_id))throw Object.assign(new Error('Belka zastępcza musi być dostępna i należeć do tego samego artykułu.'),{status:409});}
    syncFinishingOrderBalesForShipmentCorrection(db,itemId,[{id:oldId}],replacement?[newId]:[],req.user.id,ctx.now());
    db.prepare('UPDATE shipment_bales SET removed_at=?,removed_by=?,removal_reason=? WHERE id=?').run(ctx.now(),req.user.id,`Korekta: ${reason}`,old.id);
    const result=db.prepare('INSERT INTO shipment_corrections(shipment_id,shipment_article_id,removed_bale_local_id,replacement_bale_local_id,disposition,reason,created_at,created_by) VALUES(?,?,?,?,?,?,?,?)').run(shipmentId,itemId,oldId,newId||null,disposition,reason,ctx.now(),req.user.id);
    if(disposition==='lost'||disposition==='shipped_out') db.prepare('INSERT INTO warehouse_bale_flags(bale_local_id,status,reason,updated_at,updated_by) VALUES(?,?,?,?,?) ON CONFLICT(bale_local_id) DO UPDATE SET status=excluded.status,reason=excluded.reason,updated_at=excluded.updated_at,updated_by=excluded.updated_by').run(oldId,disposition,reason,ctx.now(),req.user.id);
    else db.prepare('DELETE FROM warehouse_bale_flags WHERE bale_local_id=?').run(oldId);
    if(replacement) db.prepare('INSERT INTO shipment_bales(shipment_article_id,bale_local_id,added_at) VALUES(?,?,?)').run(itemId,newId,ctx.now());
    return Number(result.lastInsertRowid);
  });
  ctx.audit(req.user,'Skorygowano specyfikację zamkniętej wysyłki',null,JSON.stringify({shipmentId,itemId,correctionId,oldId,newId,disposition,reason}),null);
  return ctx.redirect(req,res,`/shipments/${shipmentId}/correction/${correctionId}`,'Korektę specyfikacji zapisano.');
}

function handle(ctx) {
  const {req,res,p,db,send,redirect,role,transaction}=ctx;
  if(p==='/shipments/correct'&&req.method==='GET'){role(req.user,...managerRoles);return send(req,res,200,shipmentCorrectionPage(ctx));}
  if(p==='/shipments/correct'&&req.method==='POST'){role(req.user,...managerRoles);return saveShipmentCorrection(ctx);}
  const legacyCorrection=p.match(/^\/shipments\/(\d+)\/specifications\/(\d+)\/correct$/);
  if(legacyCorrection&&req.method==='POST'){role(req.user,...managerRoles);return saveLegacyShipmentCorrection(ctx,Number(legacyCorrection[1]),Number(legacyCorrection[2]));}
  if(p==='/settings'&&req.method==='GET') return redirect(req,res,'/settings/libraries');
  if(p==='/settings/libraries'&&req.method==='GET') return send(req,res,200,finishingPlantsPage(ctx));
  if(p==='/settings/finishing-plants'&&req.method==='POST'){
    role(req.user,...managerRoles);
    const name=String(ctx.form.name||'').trim().replace(/\s+/g,' ').slice(0,100);
    if(!name) throw Object.assign(new Error('Wpisz nazwę wykończalni.'),{status:400});
    try{db.prepare('INSERT INTO finishing_plants(name,name_key,active,created_at,created_by) VALUES(?,?,1,?,?)').run(name,normalizeSearch(name),ctx.now(),req.user.id);}
    catch(error){if(String(error.message).includes('UNIQUE'))throw Object.assign(new Error('Wykończalnia o takiej nazwie już istnieje.'),{status:409});throw error;}
    return redirect(req,res,'/settings/libraries','Dodano wykończalnię.');
  }
  const plantEdit=p.match(/^\/settings\/finishing-plants\/(\d+)\/edit$/);
  if(plantEdit&&req.method==='POST'){
    role(req.user,...managerRoles);
    const name=String(ctx.form.name||'').trim().replace(/\s+/g,' ').slice(0,100);
    if(!name) throw Object.assign(new Error('Wpisz nazwę wykończalni.'),{status:400});
    try{
      const result=db.prepare('UPDATE finishing_plants SET name=?,name_key=? WHERE id=?').run(name,normalizeSearch(name),Number(plantEdit[1]));
      if(!result.changes) throw Object.assign(new Error('Nie znaleziono wykończalni.'),{status:404});
    }catch(error){if(String(error.message).includes('UNIQUE'))throw Object.assign(new Error('Wykończalnia o takiej nazwie już istnieje.'),{status:409});throw error;}
    if(req.headers['x-requested-with']==='fetch') return send(req,res,200,JSON.stringify({ok:true}),'application/json; charset=utf-8');
    return redirect(req,res,'/settings/libraries','Zapisano nazwę wykończalni.');
  }
  const plantDelete=p.match(/^\/settings\/finishing-plants\/(\d+)\/delete$/);
  if(plantDelete){
    role(req.user,...managerRoles);
    const id=Number(plantDelete[1]),plant=db.prepare('SELECT id,name FROM finishing_plants WHERE id=?').get(id);
    if(!plant) throw Object.assign(new Error('Nie znaleziono wykończalni.'),{status:404});
    if(finishingPlantInUse(db,id)) throw Object.assign(new Error('Nie można usunąć wykończalni powiązanej ze specyfikacjami, recepturami lub zleceniami. Możesz ją dezaktywować.'),{status:409});
    if(req.method==='GET') return send(req,res,200,finishingPlantDeletePage(ctx,plant));
    if(req.method==='POST'){
      if(ctx.form.confirm_delete!=='1') throw Object.assign(new Error('Potwierdź usunięcie wykończalni.'),{status:400});
      transaction(()=>{
        if(finishingPlantInUse(db,id)) throw Object.assign(new Error('Wykończalnia została w międzyczasie użyta i nie może być usunięta.'),{status:409});
        const result=db.prepare('DELETE FROM finishing_plants WHERE id=?').run(id);
        if(!result.changes) throw Object.assign(new Error('Nie znaleziono wykończalni.'),{status:404});
        ctx.audit(req.user,'Usunięto wykończalnię z biblioteki',null,JSON.stringify({id,name:plant.name}),null);
      });
      return redirect(req,res,'/settings/libraries','Usunięto wykończalnię.');
    }
  }
  const plantToggle=p.match(/^\/settings\/finishing-plants\/(\d+)\/toggle$/);
  if(plantToggle&&req.method==='POST'){
    role(req.user,...managerRoles);
    const result=db.prepare('UPDATE finishing_plants SET active=1-active WHERE id=?').run(Number(plantToggle[1]));
    if(!result.changes) throw Object.assign(new Error('Nie znaleziono wykończalni.'),{status:404});
    return redirect(req,res,'/settings/libraries','Zmieniono status wykończalni.');
  }
  if(p==='/settings/libraries/workers'&&req.method==='POST'){
    role(req.user,...managerRoles);
    const name=String(ctx.form.name||'').trim().replace(/\s+/g,' ').slice(0,100);
    if(!name) throw Object.assign(new Error('Wpisz imię i nazwisko dziewiarza.'),{status:400});
    const employeeUid=crypto.randomUUID();
    try{db.prepare('INSERT INTO knitting_workers(employee_uid,code,name,active,name_key,created_at,updated_at,updated_by) VALUES(? ,\'\',?,1,?,?,?,?)').run(employeeUid,name,normalizeSearch(name),ctx.now(),ctx.now(),req.user.id);}
    catch(error){if(String(error.message).includes('UNIQUE'))throw Object.assign(new Error('Taki dziewiarz jest już w bibliotece.'),{status:409});throw error;}
    if(req.headers['x-requested-with']==='fetch') return send(req,res,200,JSON.stringify({ok:true}),'application/json; charset=utf-8');
    return redirect(req,res,'/settings/libraries','Dodano dziewiarza.');
  }
  const workerEdit=p.match(/^\/settings\/libraries\/workers\/([0-9a-f-]+)\/edit$/i);
  if(workerEdit&&req.method==='POST'){
    role(req.user,...managerRoles);
    const name=String(ctx.form.name||'').trim().replace(/\s+/g,' ').slice(0,100);
    if(!name) throw Object.assign(new Error('Wpisz imię i nazwisko dziewiarza.'),{status:400});
    let result;
    try{result=db.prepare('UPDATE knitting_workers SET name=?,name_key=?,updated_at=?,updated_by=? WHERE employee_uid=?').run(name,normalizeSearch(name),ctx.now(),req.user.id,workerEdit[1]);}
    catch(error){if(String(error.message).includes('UNIQUE'))throw Object.assign(new Error('Taki dziewiarz jest już w bibliotece.'),{status:409});throw error;}
    if(!result.changes) throw Object.assign(new Error('Nie znaleziono dziewiarza.'),{status:404});
    if(req.headers['x-requested-with']==='fetch') return send(req,res,200,JSON.stringify({ok:true}),'application/json; charset=utf-8');
    return redirect(req,res,'/settings/libraries','Zapisano dane dziewiarza.');
  }
  const workerDelete=p.match(/^\/settings\/libraries\/workers\/([0-9a-f-]+)\/delete$/i);
  if(workerDelete){
    role(req.user,...managerRoles);
    const employeeUid=workerDelete[1],worker=db.prepare('SELECT employee_uid,name FROM knitting_workers WHERE employee_uid=?').get(employeeUid);
    if(!worker) throw Object.assign(new Error('Nie znaleziono dziewiarza.'),{status:404});
    if(req.method==='GET') return send(req,res,200,knittingWorkerDeletePage(ctx,worker));
    if(req.method==='POST'){
      if(ctx.form.confirm_delete_worker!=='1') throw Object.assign(new Error('Potwierdź usunięcie dziewiarza.'),{status:400});
      transaction(()=>{
        const current=db.prepare('SELECT name FROM knitting_workers WHERE employee_uid=?').get(employeeUid);
        if(!current) throw Object.assign(new Error('Nie znaleziono dziewiarza.'),{status:404});
        const result=db.prepare('DELETE FROM knitting_workers WHERE employee_uid=?').run(employeeUid);
        if(!result.changes) throw Object.assign(new Error('Nie znaleziono dziewiarza.'),{status:404});
        ctx.audit(req.user,'Usunięto dziewiarza z biblioteki',null,JSON.stringify({employeeUid,name:current.name}),null);
      });
      return redirect(req,res,'/settings/libraries','Usunięto dziewiarza z biblioteki. Historia zapisanych belek pozostała bez zmian.');
    }
  }
  const workerToggle=p.match(/^\/settings\/libraries\/workers\/([0-9a-f-]+)\/toggle$/i);
  if(workerToggle&&req.method==='POST'){
    role(req.user,...managerRoles);
    const result=db.prepare('UPDATE knitting_workers SET active=1-active,updated_at=?,updated_by=? WHERE employee_uid=?').run(ctx.now(),req.user.id,workerToggle[1]);
    if(!result.changes) throw Object.assign(new Error('Nie znaleziono dziewiarza.'),{status:404});
    return redirect(req,res,'/settings/libraries','Zmieniono status dziewiarza.');
  }
  if(p==='/settings/libraries/finishes'&&req.method==='POST'){
    role(req.user,...managerRoles);
    const name=String(ctx.form.name||'').trim().replace(/\s+/g,' ').slice(0,100);
    if(!name) throw Object.assign(new Error('Wpisz rodzaj wykańczania.'),{status:400});
    try{db.prepare('INSERT INTO finishing_types(name,name_key,active,created_at,updated_at,updated_by) VALUES(?,?,1,?,?,?)').run(name,normalizeSearch(name),ctx.now(),ctx.now(),req.user.id);}
    catch(error){if(String(error.message).includes('UNIQUE'))throw Object.assign(new Error('Taki rodzaj wykańczania już istnieje.'),{status:409});throw error;}
    return redirect(req,res,'/settings/libraries','Dodano rodzaj wykańczania.');
  }
  const finishEdit=p.match(/^\/settings\/libraries\/finishes\/(\d+)\/edit$/);
  if(finishEdit&&req.method==='POST'){
    role(req.user,...managerRoles);
    const name=String(ctx.form.name||'').trim().replace(/\s+/g,' ').slice(0,100);
    if(!name) throw Object.assign(new Error('Wpisz rodzaj wykańczania.'),{status:400});
    try{const result=db.prepare('UPDATE finishing_types SET name=?,name_key=?,updated_at=?,updated_by=? WHERE id=?').run(name,normalizeSearch(name),ctx.now(),req.user.id,Number(finishEdit[1]));if(!result.changes)throw Object.assign(new Error('Nie znaleziono rodzaju wykańczania.'),{status:404});}
    catch(error){if(String(error.message).includes('UNIQUE'))throw Object.assign(new Error('Taki rodzaj wykańczania już istnieje.'),{status:409});throw error;}
    if(req.headers['x-requested-with']==='fetch') return send(req,res,200,JSON.stringify({ok:true}),'application/json; charset=utf-8');
    return redirect(req,res,'/settings/libraries','Zapisano rodzaj wykańczania.');
  }
  const finishToggle=p.match(/^\/settings\/libraries\/finishes\/(\d+)\/toggle$/);
  if(finishToggle&&req.method==='POST'){
    role(req.user,...managerRoles);
    const result=db.prepare('UPDATE finishing_types SET active=1-active,updated_at=?,updated_by=? WHERE id=?').run(ctx.now(),req.user.id,Number(finishToggle[1]));
    if(!result.changes) throw Object.assign(new Error('Nie znaleziono rodzaju wykańczania.'),{status:404});
    return redirect(req,res,'/settings/libraries','Zmieniono status rodzaju wykańczania.');
  }
  if(p==='/warehouse/export.xlsx'&&req.method==='GET') {
    const trialGroup=ctx.url.searchParams.get('trials')==='1';
    const requestedTrialSort=String(ctx.url.searchParams.get('trial_sort')||'date_asc');
    const trialSort=['date_asc','date_desc','symbol_asc'].includes(requestedTrialSort)?requestedTrialSort:'date_asc';
    const articleId=Number(ctx.url.searchParams.get('article_id')||0);
    if(!trialGroup&&(!Number.isSafeInteger(articleId)||articleId<1)) throw Object.assign(new Error('Wybierz artykuł przed eksportem.'),{status:400});
    const article=trialGroup?{id:'trials',symbol:'Próby',isTrialGroup:true}:articleBalances(db,'',{includeTrials:false}).find(row=>row.id===articleId);
    if(!article) throw Object.assign(new Error('Nie znaleziono artykułu w wykazie sztuk.'),{status:404});
    const symbolPart=articleFilenamePart(article);
    const filename=`wykaz-${symbolPart}-${ctx.todayWarsaw()}.xlsx`;
    return send(req,res,200,warehouseExcel(ctx,article,trialSort),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',{ 'Content-Disposition':`attachment; filename="${filename}"` });
  }
  if(p==='/warehouse'&&req.method==='GET') return send(req,res,200,catalogPage(ctx));
  if(p==='/warehouse/bales/create'&&req.method==='POST'){
    role(req.user,...editableRoles);
    const data=parseBaleForm(ctx),localId=crypto.randomUUID(),now=ctx.now();
    transaction(()=>{
      db.prepare(`INSERT INTO production_bales(local_id,article_id,article_symbol,machine,bale_number,production_date,weight_kg,meters,errors,stops,needs_check,lot,notes,trial_symbol,workers_json,local_created_at,uploaded_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(localId,data.articleId,data.articleSymbol,data.machine,data.baleNumber,data.productionDate,data.weightKg,data.meters,data.errors,data.stops,data.needsCheck,data.lot,data.notes,data.trialSymbol,data.workersJson,now,now);
      applyBaleStatus(ctx,localId,data);refreshBaleSnapshots(db,[data.articleId],now);
    });
    ctx.audit(req.user,'Ręcznie dodano sztukę do wykazu',null,JSON.stringify({localId,...data,workersJson:undefined}),data.articleId);
    return redirect(req,res,data.trialSymbol?'/warehouse?trials=1':`/warehouse?article_id=${data.articleId}`,`Dodano sztukę ${data.baleNumber} do wykazu.`);
  }
  const baleEditMatch=p.match(/^\/warehouse\/bales\/([^/]+)\/edit$/);
  if(baleEditMatch){
    role(req.user,...editableRoles);
    const localId=decodeURIComponent(baleEditMatch[1]),bale=baleEditableRecord(db,localId);
    if(!bale)throw Object.assign(new Error('Nie znaleziono sztuki.'),{status:404});
    if(req.method==='GET')return send(req,res,200,baleEditPage(ctx,localId));
    if(req.method==='POST'){
      const data=parseBaleForm(ctx,{existing:bale}),oldArticleId=Number(bale.article_id);
      if(data.articleId!==oldArticleId&&baleHasReferences(db,localId))throw Object.assign(new Error('Nie można przenieść sztuki do innego artykułu, bo ma już powiązaną wysyłkę lub zlecenie.'),{status:409});
      const now=ctx.now();
      transaction(()=>{
        db.prepare(`UPDATE production_bales SET article_id=?,article_symbol=?,machine=?,bale_number=?,production_date=?,weight_kg=?,meters=?,errors=?,stops=?,needs_check=?,lot=?,notes=?,trial_symbol=?,workers_json=?,uploaded_at=? WHERE local_id=?`).run(data.articleId,data.articleSymbol,data.machine,data.baleNumber,data.productionDate,data.weightKg,data.meters,data.errors,data.stops,data.needsCheck,data.lot,data.notes,data.trialSymbol,data.workersJson,now,localId);
        applyBaleStatus(ctx,localId,data);refreshBaleSnapshots(db,[oldArticleId,data.articleId],now);
      });
      ctx.audit(req.user,'Zmieniono dane sztuki w wykazie',null,JSON.stringify({localId,oldArticleId,...data,workersJson:undefined}),data.articleId);
      return redirect(req,res,data.trialSymbol?'/warehouse?trials=1':`/warehouse?article_id=${data.articleId}`,`Zapisano zmiany sztuki ${data.baleNumber}.`);
    }
  }
  const baleDeleteMatch=p.match(/^\/warehouse\/bales\/([^/]+)\/delete$/);
  if(baleDeleteMatch){
    role(req.user,...editableRoles);
    const localId=decodeURIComponent(baleDeleteMatch[1]),bale=baleEditableRecord(db,localId);
    if(!bale)throw Object.assign(new Error('Nie znaleziono sztuki.'),{status:404});
    if(req.method==='GET')return send(req,res,200,baleDeletePage(ctx,localId));
    if(req.method==='POST'){
      if(baleHasReferences(db,localId))throw Object.assign(new Error('Nie można usunąć sztuki powiązanej z wysyłką, korektą lub zleceniem wykończenia.'),{status:409});
      transaction(()=>{db.prepare('DELETE FROM production_bales WHERE local_id=?').run(localId);refreshBaleSnapshots(db,[bale.article_id],ctx.now());});
      ctx.audit(req.user,'Usunięto sztukę z wykazu',null,JSON.stringify({localId,baleNumber:bale.bale_number,symbol:bale.symbol}),bale.article_id);
      return redirect(req,res,bale.trial_symbol?'/warehouse?trials=1':`/warehouse?article_id=${bale.article_id}`,`Usunięto sztukę ${bale.bale_number}.`);
    }
  }
  if(p==='/warehouse/bales/status'&&req.method==='POST') {
    role(req.user,...managerRoles);
    const ids=String(ctx.form.bale_ids||'').split(',').filter(Boolean);
    const status=String(ctx.form.status||''), reason=String(ctx.form.reason||'').trim().slice(0,500), trialGroup=ctx.form.article_id==='trials',articleId=Number(ctx.form.article_id);
    const customStatus=String(ctx.form.custom_status||'').trim().replace(/\s+/g,' ').slice(0,120);
    if(!ids.length||!['lost','available','second_grade','stripe_risk','custom'].includes(status)) throw Object.assign(new Error('Zaznacz prawidłowe belki.'),{status:400});
    if(status==='custom'&&!customStatus) throw Object.assign(new Error('Wpisz własny status dla zaznaczonych belek.'),{status:400});
    transaction(()=>{
      for(const id of ids){
        const bale=db.prepare(`SELECT b.local_id FROM production_bales b WHERE b.local_id=? AND ${trialGroup?"trim(coalesce(b.trial_symbol,''))<>''":"b.article_id=?"} AND NOT EXISTS(SELECT 1 FROM shipment_bales sb JOIN shipment_articles sa ON sa.id=sb.shipment_article_id JOIN shipments sh ON sh.id=sa.shipment_id WHERE sb.bale_local_id=b.local_id AND sb.removed_at IS NULL AND (sh.status='closed' OR sh.status='draft'))`).get(...(trialGroup?[id]:[id,articleId]));
        if(!bale) throw Object.assign(new Error('Niektóre zaznaczone belki są już przypisane do wysyłki lub ich stan się zmienił.'),{status:409});
        if(status==='lost') db.prepare(`INSERT INTO warehouse_bale_flags(bale_local_id,status,reason,updated_at,updated_by) VALUES(?,'lost',?,?,?) ON CONFLICT(bale_local_id) DO UPDATE SET status='lost',reason=excluded.reason,updated_at=excluded.updated_at,updated_by=excluded.updated_by`).run(id,reason,ctx.now(),req.user.id);
        else if(status==='available'){
          db.prepare("DELETE FROM warehouse_bale_flags WHERE bale_local_id=? AND status='lost'").run(id);
          db.prepare('DELETE FROM warehouse_bale_tags WHERE bale_local_id=?').run(id);
          db.prepare('DELETE FROM warehouse_bale_custom_statuses WHERE bale_local_id=?').run(id);
        }else if(status==='custom'){
          db.prepare(`INSERT INTO warehouse_bale_custom_statuses(bale_local_id,status,created_at,created_by,updated_at,updated_by) VALUES(?,?,?,?,?,?)
            ON CONFLICT(bale_local_id) DO UPDATE SET status=excluded.status,updated_at=excluded.updated_at,updated_by=excluded.updated_by`).run(id,customStatus,ctx.now(),req.user.id,ctx.now(),req.user.id);
        }else db.prepare('INSERT OR IGNORE INTO warehouse_bale_tags(bale_local_id,tag,created_at,created_by) VALUES(?,?,?,?)').run(id,status,ctx.now(),req.user.id);
      }
      const action={lost:'Oznaczono belki jako zagubione',available:'Usunięto oznaczenia belek / przywrócono dostępność',second_grade:'Oznaczono belki jako drugi gatunek',stripe_risk:'Oznaczono ryzyko pasiastości belek',custom:'Dodano własny status belek'}[status];
      ctx.audit(req.user,action,null,JSON.stringify({articleId:trialGroup?'trials':articleId,ids,reason}),trialGroup?null:articleId);
    });
    const message={lost:'Belki oznaczono jako zagubione.',available:'Usunięto oznaczenia i przywrócono dostępność.',second_grade:'Oznaczono belki jako drugi gatunek.',stripe_risk:'Oznaczono ryzyko pasiastości belek.',custom:'Dodano własny status do zaznaczonych belek.'}[status];
    return redirect(req,res,trialGroup?'/warehouse?trials=1':`/warehouse?article_id=${articleId}`,message);
  }
  const noteMatch=p.match(/^\/warehouse\/bales\/([^/]+)\/notes$/);
  if(noteMatch&&req.method==='POST'){
    role(req.user,...editableRoles);
    const baleId=decodeURIComponent(noteMatch[1]),note=String(ctx.form.notes||'').trim().slice(0,1000);
    const bale=db.prepare(`SELECT b.article_id FROM production_bales b WHERE b.local_id=? AND NOT EXISTS(SELECT 1 FROM shipment_bales sb JOIN shipment_articles sa ON sa.id=sb.shipment_article_id JOIN shipments sh ON sh.id=sa.shipment_id WHERE sb.bale_local_id=b.local_id AND sb.removed_at IS NULL AND sh.status='closed')`).get(baleId);
    if(!bale) throw Object.assign(new Error('Belka nie jest już w bieżącej kartotece.'),{status:404});
    db.prepare('UPDATE production_bales SET notes=? WHERE local_id=?').run(note,baleId);
    ctx.audit(req.user,'Zmieniono uwagi do belki',null,JSON.stringify({baleId,notes:note}),bale.article_id);
    if(req.headers['x-requested-with']==='fetch') return send(req,res,200,JSON.stringify({ok:true}), 'application/json; charset=utf-8');
    const isTrial=Boolean(db.prepare("SELECT 1 FROM production_bales WHERE local_id=? AND trim(coalesce(trial_symbol,''))<>''").get(baleId));
    return redirect(req,res,isTrial?'/warehouse?trials=1':`/warehouse?article_id=${bale.article_id}`,'Uwagi do belki zapisano.');
  }
  const baleDetailMatch=p.match(/^\/warehouse\/bales\/([^/]+)$/);
  if(baleDetailMatch&&req.method==='GET') return send(req,res,200,baleDetailPage(ctx,decodeURIComponent(baleDetailMatch[1])));
  if(p==='/shipments'&&req.method==='GET') return send(req,res,200,shipmentsPage(ctx));
  if(p==='/shipments/create'&&req.method==='POST'){
    role(req.user,...editableRoles);
    const today=ctx.todayWarsaw(),year=Number(today.slice(0,4));
    const id=transaction(()=>{
      db.prepare('INSERT OR IGNORE INTO shipment_sequence_counters(shipment_year,last_value) VALUES(?,0)').run(year);
      const sequence=nextShipmentSequence(db,year);
      db.prepare('UPDATE shipment_sequence_counters SET last_value=max(last_value,?) WHERE shipment_year=?').run(sequence,year);
      return Number(db.prepare("INSERT INTO shipments(shipment_year,sequence,status,shipment_date,created_at,created_by) VALUES(?,?,'draft',?,?,?)").run(year,sequence,today,ctx.now(),req.user.id).lastInsertRowid);
    });
    ctx.audit(req.user,'Utworzono roboczą wysyłkę',null,JSON.stringify({shipmentId:id,year}),null);
    return redirect(req,res,`/shipments/${id}`,'Utworzono nową wysyłkę.');
  }
  const pathMatch=p.match(/^\/shipments\/(\d+)(?:\/(select|add|remove|date|number|close|cancel|delete|report|wz\/(\d+)|correction\/(\d+)|specifications\/(\d+)\/(delete|edit)))?$/);
  if(pathMatch){
    const id=Number(pathMatch[1]),action=pathMatch[2]||'',itemId=Number(pathMatch[3]||0),correctionId=Number(pathMatch[4]||0),specificationId=Number(pathMatch[5]||0),specificationAction=pathMatch[6]||'',shipment=shipmentRecord(db,id);
    if(!shipment) throw Object.assign(new Error('Nie znaleziono wysyłki.'),{status:404});
    if(action==='report'&&req.method==='GET') {
      if(shipment.status!=='closed') throw Object.assign(new Error('Raport można wydrukować po zamknięciu wysyłki.'),{status:409});
      return send(req,res,200,shipmentReportPage(ctx,shipment),'text/html; charset=utf-8');
    }
    if(action.startsWith('wz/')){
      const item=shipmentArticles(db,id).find(x=>x.id===itemId);
      if(!item) throw Object.assign(new Error('Nie znaleziono dokumentu artykułu w tej wysyłce.'),{status:404});
      return send(req,res,200,wzPage(ctx,shipment,item),'text/html; charset=utf-8');
    }
    if(action.startsWith('correction/')) return send(req,res,200,correctionPage(ctx,shipment,correctionId),'text/html; charset=utf-8');
    if(specificationAction==='edit'&&req.method==='POST'){
      role(req.user,...editableRoles);
      if(shipment.status!=='draft') throw Object.assign(new Error('Zamkniętej wysyłki nie można zmieniać.'),{status:409});
      const item=shipmentArticles(db,id).find(row=>row.id===specificationId);
      if(!item) throw Object.assign(new Error('Nie znaleziono specyfikacji w tej wysyłce.'),{status:404});
      if(Number(ctx.form.specification_id||specificationId)!==specificationId||Number(ctx.form.article_id)!==item.article_id) throw Object.assign(new Error('Dane edytowanej specyfikacji są nieprawidłowe.'),{status:400});
      const selectedIds=[...new Set(String(ctx.form.bale_ids||'').split(',').filter(Boolean))];
      const currentIds=new Set(shipmentBales(db,specificationId).map(bale=>bale.local_id));
      const selectedSet=new Set(selectedIds),removedIds=[...currentIds].filter(baleId=>!selectedSet.has(baleId)),addedIds=selectedIds.filter(baleId=>!currentIds.has(baleId));
      for(const baleId of addedIds){
        const bale=baleAvailableForNewShipment(db,baleId);
        if(!bale) throw Object.assign(new Error(`Belka ${baleId} nie jest już dostępna do wysyłki. Odśwież wybór.`),{status:409});
        if(Number(bale.article_id)!==item.article_id) throw Object.assign(new Error('Do specyfikacji można dodawać tylko belki z tego samego artykułu.'),{status:400});
      }
      transaction(()=>{
        const remove=db.prepare("UPDATE shipment_bales SET removed_at=?,removed_by=?,removal_reason='Usunięto z roboczej wysyłki' WHERE shipment_article_id=? AND bale_local_id=? AND removed_at IS NULL");
        for(const baleId of removedIds){
          const result=remove.run(ctx.now(),req.user.id,specificationId,baleId);
          if(!result.changes) throw Object.assign(new Error('Lista belek w specyfikacji zmieniła się. Odśwież wybór i spróbuj ponownie.'),{status:409});
        }
        const add=db.prepare('INSERT INTO shipment_bales(shipment_article_id,bale_local_id,added_at) VALUES(?,?,?)');
        for(const baleId of addedIds) add.run(specificationId,baleId,ctx.now());
      });
      ctx.audit(req.user,'Zmieniono belki w roboczej specyfikacji wysyłki',null,JSON.stringify({shipmentId:id,specificationId,articleId:item.article_id,addedBaleIds:addedIds,removedBaleIds:removedIds}),null);
      return redirect(req,res,`/shipments/${id}?open_specification=${specificationId}`,'Zapisano zmiany w specyfikacji.');
    }
    if(specificationAction==='delete'){
      role(req.user,...managerRoles);
      if(shipment.status!=='draft') throw Object.assign(new Error('Specyfikację można usunąć tylko z roboczej wysyłki.'),{status:409});
      const item=shipmentArticles(db,id).find(row=>row.id===specificationId);
      if(!item) throw Object.assign(new Error('Nie znaleziono specyfikacji w tej wysyłce.'),{status:404});
      if(req.method==='GET') return send(req,res,200,shipmentArticleDeleteConfirmPage(ctx,shipment,item));
      if(req.method==='POST'){
        if(ctx.form.confirm_delete_specification!=='1') throw Object.assign(new Error('Potwierdź usunięcie specyfikacji.'),{status:400});
        const baleIds=shipmentBales(db,item.id).map(bale=>bale.local_id);
        transaction(()=>{
          db.prepare('DELETE FROM shipment_bales WHERE shipment_article_id=?').run(item.id);
          db.prepare('DELETE FROM shipment_articles WHERE id=? AND shipment_id=?').run(item.id,id);
        });
        ctx.audit(req.user,'Usunięto specyfikację z roboczej wysyłki',null,JSON.stringify({shipmentId:id,specificationId:item.id,sequence:item.sequence,articleId:item.article_id,baleIds}),null);
        return redirect(req,res,`/shipments/${id}`,`Usunięto specyfikację ${articleNo(shipment,item)}; belki zwolniono, a jej numer będzie można wykorzystać ponownie.`);
      }
    }
    if(action==='select'&&req.method==='GET'){
      role(req.user,...editableRoles);
      if(shipment.status!=='draft') throw Object.assign(new Error('Zamkniętej wysyłki nie można zmieniać.'),{status:409});
      return send(req,res,200,shipmentSelectionPage(ctx,shipment));
    }
    if(action==='delete'&&req.method==='GET'){
      role(req.user,...managerRoles);
      if(!['draft','cancelled'].includes(shipment.status)) throw Object.assign(new Error('Można usuwać tylko robocze wysyłki.'),{status:409});
      return send(req,res,200,shipmentConfirmPage(ctx,shipment,'delete'));
    }
    if(action==='delete'&&req.method==='POST'){
      role(req.user,...managerRoles);
      if(!['draft','cancelled'].includes(shipment.status)||ctx.form.confirm_delete!=='1') throw Object.assign(new Error('Potwierdź całkowite usunięcie roboczej wysyłki.'),{status:400});
      transaction(()=>eraseDraftShipment(db,id));
      return redirect(req,res,'/shipments','Usunięto wysyłkę i zwolniono przypisane belki.');
    }
    if(action==='add'&&req.method==='POST'){
      role(req.user,...editableRoles);
      if(shipment.status!=='draft') throw Object.assign(new Error('Zamkniętej wysyłki nie można zmieniać.'),{status:409});
      const ids=[...new Set(String(ctx.form.bale_ids||'').split(',').filter(Boolean))];
      if(!ids.length) throw Object.assign(new Error('Zaznacz belki do dodania.'),{status:400});
      const articleId=Number(ctx.form.article_id),plantId=Number(ctx.form.finishing_plant_id||0);
      if(!articleId) throw Object.assign(new Error('Wybierz artykuł dla tej specyfikacji.'),{status:400});
      if(plantId&&!db.prepare('SELECT id FROM finishing_plants WHERE id=? AND active=1').get(plantId)) throw Object.assign(new Error('Wybrana wykończalnia jest nieaktywna.'),{status:400});
      transaction(()=>{
        const verified=[];
        for(const baleId of ids){
          const bale=baleAvailableForNewShipment(db,baleId);
          if(!bale) throw Object.assign(new Error(`Belka ${baleId} nie jest już dostępna do wysyłki. Odśwież listę.`),{status:409});
          if(Number(bale.article_id)!==articleId) throw Object.assign(new Error('Wszystkie zaznaczone belki muszą pochodzić z wybranego artykułu.'),{status:400});
          verified.push(baleId);
        }
        const seq=nextShipmentArticleSequence(db,id);
        const itemId=Number(db.prepare('INSERT INTO shipment_articles(shipment_id,article_id,sequence,finishing_plant_id) VALUES(?,?,?,?)').run(id,articleId,seq,plantId||null).lastInsertRowid);
        for(const baleId of verified) db.prepare('INSERT INTO shipment_bales(shipment_article_id,bale_local_id,added_at) VALUES(?,?,?)').run(itemId,baleId,ctx.now());
      });
      ctx.audit(req.user,'Utworzono specyfikację i dodano belki do roboczej wysyłki',null,JSON.stringify({shipmentId:id,articleId,baleIds:ids}),null);
      return redirect(req,res,`/shipments/${id}`,'Dodano nową specyfikację do wysyłki.');
    }
    if(action==='remove'&&req.method==='POST'){
      role(req.user,...editableRoles);
      if(shipment.status!=='draft') throw Object.assign(new Error('Zamkniętej wysyłki nie można zmieniać.'),{status:409});
      const baleId=String(ctx.form.bale_id||''),specificationId=Number(ctx.form.specification_id||0);
      if(!Number.isSafeInteger(specificationId)||specificationId<1||!db.prepare('SELECT id FROM shipment_articles WHERE id=? AND shipment_id=?').get(specificationId,id)) throw Object.assign(new Error('Nie znaleziono tej specyfikacji w wysyłce.'),{status:404});
      const result=db.prepare(`UPDATE shipment_bales SET removed_at=?,removed_by=?,removal_reason='Usunięto z roboczej wysyłki' WHERE id=(SELECT sb.id FROM shipment_bales sb WHERE sb.shipment_article_id=? AND sb.bale_local_id=? AND sb.removed_at IS NULL)`).run(ctx.now(),req.user.id,specificationId,baleId);
      if(!result.changes) throw Object.assign(new Error('Belka nie jest przypisana do tej wysyłki.'),{status:404});
      return redirect(req,res,`/shipments/${id}?open_specification=${specificationId}#specification-${specificationId}`,'Belkę usunięto z roboczej wysyłki.');
    }
    if(action==='date'&&req.method==='POST'){
      role(req.user,...editableRoles);
      const shipmentDate=String(ctx.form.shipment_date||'');
      if(shipment.status!=='draft'||!/^\d{4}-\d{2}-\d{2}$/.test(shipmentDate)||Number.isNaN(Date.parse(`${shipmentDate}T12:00:00Z`))) throw Object.assign(new Error('Nieprawidłowa data wysyłki.'),{status:400});
      db.prepare('UPDATE shipments SET shipment_date=? WHERE id=?').run(shipmentDate,id);
      if(req.headers['x-requested-with']==='fetch') return send(req,res,200,JSON.stringify({ok:true}),'application/json; charset=utf-8');
      return redirect(req,res,`/shipments/${id}`,'Zapisano datę wysyłki.');
    }
    if(action==='number'&&req.method==='POST'){
      role(req.user,...editableRoles);
      if(shipment.status!=='draft') throw Object.assign(new Error('Numer można zmienić tylko podczas przygotowywania wysyłki.'),{status:409});
      const raw=String(ctx.form.shipment_number||'').trim(),match=raw.match(/^(\d{1,6})\s*\/\s*(\d{2}|\d{4})$/);
      if(!match) throw Object.assign(new Error('Wpisz numer wysyłki w formacie np. 12/2026.'),{status:400});
      const sequence=Number(match[1]),yearPart=match[2],year=Number(yearPart.length===2?`20${yearPart}`:yearPart);
      if(!Number.isInteger(sequence)||sequence<1||!Number.isInteger(year)||year<2000||year>9999) throw Object.assign(new Error('Numer wysyłki musi zawierać dodatni numer i prawidłowy rok.'),{status:400});
      transaction(()=>{
        const duplicate=db.prepare('SELECT id FROM shipments WHERE shipment_year=? AND sequence=? AND id<>?').get(year,sequence,id);
        if(duplicate) throw Object.assign(new Error(`Numer wysyłki ${String(sequence).padStart(2,'0')}/${year} jest już zajęty.`),{status:409});
        const changed=db.prepare('UPDATE shipments SET shipment_year=?,sequence=? WHERE id=? AND status=\'draft\'').run(year,sequence,id);
        if(!changed.changes) throw Object.assign(new Error('Wysyłka przestała być robocza. Odśwież stronę i spróbuj ponownie.'),{status:409});
        db.prepare('INSERT OR IGNORE INTO shipment_sequence_counters(shipment_year,last_value) VALUES(?,0)').run(year);
        db.prepare('UPDATE shipment_sequence_counters SET last_value=max(last_value,?) WHERE shipment_year=?').run(sequence,year);
      });
      ctx.audit(req.user,'Zmieniono numer roboczej wysyłki',null,JSON.stringify({shipmentId:id,from:shipmentNo(shipment),to:`${String(sequence).padStart(2,'0')}/${year}`}),null);
      return redirect(req,res,`/shipments/${id}`,`Zapisano numer wysyłki ${String(sequence).padStart(2,'0')}/${year}.`);
    }
    if(action==='close'&&req.method==='POST'){
      role(req.user,...managerRoles);
      if(shipment.status!=='draft'||ctx.form.confirm_close!=='1') throw Object.assign(new Error('Potwierdź zamknięcie roboczej wysyłki.'),{status:400});
      const active=transaction(()=>{
        const count=db.prepare('SELECT count(*) n FROM shipment_bales sb JOIN shipment_articles sa ON sa.id=sb.shipment_article_id WHERE sa.shipment_id=? AND sb.removed_at IS NULL').get(id).n;
        if(!count) throw Object.assign(new Error('Nie można zamknąć pustej wysyłki.'),{status:409});
        for(const item of shipmentArticles(db,id)){
          const bales=shipmentBales(db,item.id),article=db.prepare('SELECT a.symbol,r.version,r.payload FROM articles a LEFT JOIN records r ON r.id=a.active_spec WHERE a.id=?').get(item.article_id);
          db.prepare('UPDATE shipment_articles SET closed_snapshot=? WHERE id=?').run(JSON.stringify({bales,article,finishingPlant:item.finishing_plant_name||''}),item.id);
        }
        db.prepare("UPDATE shipments SET status='closed',closed_at=?,closed_by=? WHERE id=? AND status='draft'").run(ctx.now(),req.user.id,id);
        return count;
      });
      ctx.audit(req.user,'Zamknięto wysyłkę',null,JSON.stringify({shipmentId:id,bales:active}),null);
      return redirect(req,res,`/shipments/${id}`,'Wysyłka została zamknięta. Belki zniknęły z bieżącej kartoteki.');
    }
    if(action==='cancel'&&req.method==='GET'){
      role(req.user,...managerRoles);
      if(shipment.status!=='draft') throw Object.assign(new Error('Można anulować tylko roboczą wysyłkę.'),{status:409});
      return send(req,res,200,shipmentConfirmPage(ctx,shipment,'cancel'));
    }
    if(action==='cancel'&&req.method==='POST'){
      role(req.user,...managerRoles);
      if(shipment.status!=='draft'||ctx.form.confirm_cancel!=='1') throw Object.assign(new Error('Potwierdź anulowanie i całkowite usunięcie roboczej wysyłki.'),{status:400});
      transaction(()=>eraseDraftShipment(db,id));
      return redirect(req,res,'/shipments','Wysyłkę usunięto. Belki są ponownie dostępne.');
    }
    if(req.method==='GET'&&!action) return send(req,res,200,shipmentPage(ctx,shipment));
  }
  return false;
}

module.exports = { initialize, handle, articleBalances, activeStockSql };
