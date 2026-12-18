'use strict';

const crypto=require('node:crypto');

const FORMAT='marand-stock-import-v1';
const MAX_PACKAGE_BYTES=25*1024*1024;
const text=(value,max=2000)=>String(value??'').trim().slice(0,max);
const finite=(value,label,{integer=false,positive=false}={})=>{
  if(value===null||value===undefined||value==='')return null;
  const n=Number(value);
  if(!Number.isFinite(n)||(integer&&!Number.isSafeInteger(n))||(positive?n<=0:n<0))throw new Error(`${label}: nieprawidłowa wartość.`);
  return n;
};
const validDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''))&&Number.isFinite(Date.parse(`${value}T12:00:00Z`))&&new Date(`${value}T12:00:00Z`).toISOString().slice(0,10)===value;
const norm=value=>String(value||'').toLocaleUpperCase('pl-PL').replace(/\s+/g,'');

function validate(data){
  if(!data||data.format!==FORMAT)throw new Error('To nie jest paczka stanu magazynowego Marand.');
  if(!validDate(data.as_of_date))throw new Error('Paczka musi podawać prawidłową datę stanu magazynowego.');
  if(!Array.isArray(data.bales)||!data.bales.length||data.bales.length>20000)throw new Error('Paczka musi zawierać od 1 do 20 000 sztuk.');
  const ids=new Set();
  for(const [i,bale] of data.bales.entries()){
    const n=i+1;
    if(!text(bale.article_symbol,150)||!text(bale.bale_number,80))throw new Error(`Sztuka ${n}: wymagane są symbol artykułu i numer sztuki.`);
    if(bale.source_key!==undefined){const key=text(bale.source_key,250);if(!key||ids.has(key))throw new Error(`Sztuka ${n}: pusty lub powtórzony klucz źródłowy.`);ids.add(key);}
    finite(bale.weight_kg,`Sztuka ${n}, kg`,{positive:true});finite(bale.meters,`Sztuka ${n}, metry`,{positive:true});
    finite(bale.errors,`Sztuka ${n}, błędy`,{integer:true});finite(bale.stops,`Sztuka ${n}, stopy`,{integer:true});
    if(bale.production_date&&!validDate(bale.production_date))throw new Error(`Sztuka ${n}: data produkcji musi mieć format RRRR-MM-DD.`);
  }
  return data;
}
function readPackageBuffer(bytes,sourceName='paczka stanu magazynowego'){
  const buffer=Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes);
  if(buffer.length>MAX_PACKAGE_BYTES)throw new Error('Paczka stanu magazynowego przekracza limit 25 MB.');
  let data;try{data=JSON.parse(buffer.toString('utf8'));}catch{throw new Error('Nie można odczytać JSON paczki stanu magazynowego.');}
  validate(data);
  return {data,digest:crypto.createHash('sha256').update(buffer).digest('hex'),sourceName:text(sourceName,250)};
}
function exists(db,table){return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table));}
function preview(db,pkg){
  validate(pkg.data);
  const symbols=[...new Set(pkg.data.bales.map(b=>norm(b.article_symbol)))];
  const matches=new Map();const conflicts=[];
  for(const key of symbols){
    const found=db.prepare('SELECT id,symbol FROM articles WHERE symbol_key=? AND purged_at IS NULL').all(key);
    if(found.length>1)conflicts.push({symbol:key,message:'W kartotece jest więcej niż jeden artykuł o tym symbolu.'});
    else if(found.length===1)matches.set(key,found[0]);
  }
  const importedBefore=exists(db,'warehouse_stock_import_runs')&&Boolean(db.prepare('SELECT 1 FROM warehouse_stock_import_runs WHERE digest=?').get(pkg.digest));
  if(importedBefore)conflicts.push({message:'Ta paczka stanu magazynowego została już wcześniej zaimportowana.'});
  const baleCount=Number(db.prepare('SELECT count(*) n FROM production_bales').get().n);
  if(baleCount&&!pkg.data.clear_operational_data)conflicts.push({message:`W bazie jest już ${baleCount} sztuk. Paczka nie ma włączonego czyszczenia danych operacyjnych.`});
  const clearTables=['finishing_settlement_history','finishing_settlements','finishing_incidents','finishing_return_bales','finishing_receipts','finishing_order_bales','finishing_batches','finishing_orders','finishing_import_runs','finishing_calculation_prices','finishing_calculation_imports','shipment_correction_items','shipment_correction_batches','shipment_corrections','shipment_bales','shipment_articles','shipments','shipment_sequence_counters','warehouse_bale_flags','warehouse_bale_tags','warehouse_bale_custom_statuses','production_stock_snapshots','production_bales','production_article_status'];
  const willClear=pkg.data.clear_operational_data?clearTables.filter(table=>exists(db,table)).map(table=>({table,count:Number(db.prepare(`SELECT count(*) n FROM "${table}"`).get().n)})).filter(row=>row.count):[];
  const missingWeight=pkg.data.bales.filter(b=>b.weight_kg===null||b.weight_kg===undefined||b.weight_kg==='').length;
  const missingMeters=pkg.data.bales.filter(b=>b.meters===null||b.meters===undefined||b.meters==='').length;
  const bySymbol=new Map();
  for(const bale of pkg.data.bales){const key=norm(bale.article_symbol),r=bySymbol.get(key)||{symbol:bale.article_symbol,pieces:0,kg:0,missingKg:0,meters:0,missingMeters:0};r.pieces++;const kg=finite(bale.weight_kg,'Masa',{positive:true});const meters=finite(bale.meters,'Metry',{positive:true});if(kg===null)r.missingKg++;else r.kg+=kg;if(meters===null)r.missingMeters++;else r.meters+=meters;bySymbol.set(key,r);}
  return {
    package_type:'stock',package_sha256:pkg.digest,as_of_date:pkg.data.as_of_date,
    existing:{articles:Number(db.prepare('SELECT count(*) n FROM articles WHERE archived_at IS NULL AND purged_at IS NULL').get().n),production_bales:baleCount,stock_snapshots:exists(db,'production_stock_snapshots')?Number(db.prepare('SELECT count(*) n FROM production_stock_snapshots').get().n):0,shipments:exists(db,'shipments')?Number(db.prepare('SELECT count(*) n FROM shipments').get().n):0,finishing_orders:exists(db,'finishing_orders')?Number(db.prepare('SELECT count(*) n FROM finishing_orders').get().n):0},
    incoming:{pieces:pkg.data.bales.length,articles:symbols.length,matched_articles:matches.size,new_articles:symbols.length-matches.size,weight_kg:Number(pkg.data.bales.reduce((s,b)=>s+(finite(b.weight_kg,'Masa',{positive:true})||0),0).toFixed(2)),meters:Number(pkg.data.bales.reduce((s,b)=>s+(finite(b.meters,'Metry',{positive:true})||0),0).toFixed(2)),missing_weight:missingWeight,missing_meters:missingMeters,errors:pkg.data.bales.reduce((s,b)=>s+(Number(b.errors)||0),0),stops:pkg.data.bales.reduce((s,b)=>s+(Number(b.stops)||0),0)},
    excluded:Array.isArray(pkg.data.excluded)?pkg.data.excluded.map(row=>({symbol:text(row.symbol,150),pieces:Number(row.pieces)||0,weight_kg:Number(row.weight_kg)||0,reason:text(row.reason,500)})):[],
    by_symbol:[...bySymbol.values()].map(r=>({...r,kg:Number(r.kg.toFixed(2)),meters:Number(r.meters.toFixed(2))})).sort((a,b)=>a.symbol.localeCompare(b.symbol,'pl-PL',{numeric:true,sensitivity:'base'})),
    preserved:['artykuły i kartoteka','specyfikacje i karty','projekty i komentarze','receptury oraz słowniki wykańczania','konta użytkowników i historia audytu'],
    will_clear:willClear,
    conflicts,ai_notice:[pkg.data.notice,pkg.data.clear_operational_data?'Przed wgraniem stanu zostaną wyczyszczone bieżące belki magazynowe, wysyłki i powiązane dane wykańczania. Kopia bazy zostanie wykonana przed zmianą. Artykuły, specyfikacje, projekty, receptury, słowniki, konta i historia audytu pozostaną.':'', 'Wgrywany jest stan otwarcia magazynu na podaną datę. Nieznane kg lub metry pozostaną puste; program ich nie wylicza ani nie dopisuje sztucznych danych. Dane źródłowe pozostają w uwagach sztuki.',...(Array.isArray(pkg.data.review_notes)?pkg.data.review_notes.map(note=>`DO WYJAŚNIENIA: ${text(note,1000)}`):[])].filter(Boolean).join(' ')
  };
}
function ensureRuns(db){db.exec('CREATE TABLE IF NOT EXISTS warehouse_stock_import_runs(digest TEXT PRIMARY KEY,imported_at TEXT NOT NULL,as_of_date TEXT NOT NULL,backup_path TEXT NOT NULL,result_json TEXT NOT NULL); CREATE TABLE IF NOT EXISTS marand_source_import_runs(package_hash TEXT PRIMARY KEY,imported_at TEXT NOT NULL,backup_path TEXT NOT NULL,result_json TEXT NOT NULL);');}
function clearOperationalData(db){
  const order=['finishing_settlement_history','finishing_settlements','finishing_incidents','finishing_return_bales'];
  for(const table of order)if(exists(db,table))db.prepare(`DELETE FROM "${table}"`).run();
  if(exists(db,'finishing_receipts')){db.prepare('UPDATE finishing_receipts SET comment_consumed_by=NULL').run();db.prepare('DELETE FROM finishing_receipts').run();}
  if(exists(db,'finishing_order_bales'))db.prepare('DELETE FROM finishing_order_bales').run();
  if(exists(db,'finishing_batches')){db.prepare('UPDATE finishing_batches SET correction_of_batch_id=NULL,correction_parent_batch_id=NULL').run();db.prepare('DELETE FROM finishing_batches').run();}
  for(const table of ['finishing_orders','finishing_import_runs','finishing_calculation_prices','finishing_calculation_imports','shipment_correction_items','shipment_correction_batches','shipment_corrections','shipment_bales','shipment_articles','shipments','shipment_sequence_counters','warehouse_bale_flags','warehouse_bale_tags','warehouse_bale_custom_statuses','production_stock_snapshots','production_bales','production_article_status'])if(exists(db,table))db.prepare(`DELETE FROM "${table}"`).run();
}
function importData(db,pkg,backupPath,{userId,now,audit}){
  const before=preview(db,pkg);if(before.conflicts.length)throw new Error(before.conflicts.map(c=>c.message).join(' '));
  const stamp=now(),articles=new Map();db.exec('BEGIN IMMEDIATE');
  try{
    ensureRuns(db);
    const locked=preview(db,pkg);if(locked.conflicts.length)throw new Error(locked.conflicts.map(c=>c.message).join(' '));
    if(pkg.data.clear_operational_data)clearOperationalData(db);
    const find=db.prepare('SELECT id,symbol FROM articles WHERE symbol_key=? AND purged_at IS NULL');
    const insertArticle=db.prepare('INSERT INTO articles(project_id,symbol,symbol_key,created_at,updated_at,description,created_by,updated_by) VALUES(NULL,?,?,?,?,?,?,?)');
    for(const bale of pkg.data.bales){const symbol=text(bale.article_symbol,150),key=norm(symbol);if(articles.has(key))continue;let row=find.get(key);if(row){const id=require('./article-merge').resolve(db,row.id);row=db.prepare('SELECT id,symbol FROM articles WHERE id=?').get(id);}else{const id=Number(insertArticle.run(symbol,key,stamp,stamp,text(bale.article_description,500),userId,userId).lastInsertRowid);row={id,symbol};}articles.set(key,row);}
    const insert=db.prepare(`INSERT INTO production_bales(local_id,article_id,article_symbol,machine,bale_number,production_date,weight_kg,meters,errors,stops,needs_check,lot,notes,trial_symbol,workers_json,local_created_at,uploaded_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const articleIds=new Set(),sourceStamp=pkg.data.as_of_date;
    for(const [index,bale] of pkg.data.bales.entries()){
      const symbol=text(bale.article_symbol,150),article=articles.get(norm(symbol)),sourceKey=text(bale.source_key,250)||`${symbol}:${bale.bale_number}:${index}`;
      const localId=crypto.createHash('sha256').update(`${pkg.digest}:${sourceKey}`).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5');
      const notes=[text(bale.notes,1000),text(bale.source_file,250)?`Źródło: ${text(bale.source_file,250)}`:'',text(bale.additional_info,500)].filter(Boolean).join(' · ').slice(0,1000);
      const kg=finite(bale.weight_kg,'Masa',{positive:true}),meters=finite(bale.meters,'Metry',{positive:true});
      insert.run(localId,article.id,symbol,text(bale.machine,40),text(bale.bale_number,80),bale.production_date||sourceStamp,kg,meters,finite(bale.errors,'Błędy',{integer:true})??0,finite(bale.stops,'Stopy',{integer:true})??0,0,text(bale.lot,120),notes,text(bale.trial_symbol,150),'[]',stamp,stamp);articleIds.add(article.id);
    }
    db.prepare('DELETE FROM production_stock_snapshots').run();
    const snapshots=db.prepare('INSERT INTO production_stock_snapshots(snapshot_date,article_id,pieces,weight_kg,uploaded_at) SELECT ?,article_id,count(*),round(coalesce(sum(weight_kg),0),2),? FROM production_bales WHERE article_id=? GROUP BY article_id ON CONFLICT(snapshot_date,article_id) DO UPDATE SET pieces=excluded.pieces,weight_kg=excluded.weight_kg,uploaded_at=excluded.uploaded_at');
    for(const id of articleIds)snapshots.run(sourceStamp,stamp,id);
    const imported={articles:articles.size,bales:pkg.data.bales.length,weight_kg:before.incoming.weight_kg,meters:before.incoming.meters,missing_weight:before.incoming.missing_weight,missing_meters:before.incoming.missing_meters};
    const result={status:'import stanu magazynowego zakończony',package_sha256:pkg.digest,backup:backupPath,as_of_date:sourceStamp,imported};
    db.prepare('INSERT INTO warehouse_stock_import_runs(digest,imported_at,as_of_date,backup_path,result_json) VALUES(?,?,?,?,?)').run(pkg.digest,stamp,sourceStamp,backupPath,JSON.stringify(result));
    db.prepare('INSERT INTO marand_source_import_runs(package_hash,imported_at,backup_path,result_json) VALUES(?,?,?,?)').run(pkg.digest,stamp,backupPath,JSON.stringify(result));
    audit({id:userId},'Zaimportowano stan początkowy magazynu',null,JSON.stringify({packageHash:pkg.digest,asOfDate:sourceStamp,...imported}),null);
    db.exec('COMMIT');return result;
  }catch(error){try{db.exec('ROLLBACK')}catch{}throw error;}
}
module.exports={format:FORMAT,readPackageBuffer,preview,importData};
