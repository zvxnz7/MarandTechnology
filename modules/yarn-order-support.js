'use strict';
const Counts=require('./yarn-counts');
const {randomUUID}=require('node:crypto');
const {legacyQuantity,packageLabel}=require('./yarn-packaging');
const Colors=require('./yarn-colors');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const clean=(v,n=250)=>String(v??'').trim().slice(0,n);
const num=v=>Number(String(v??'').replace(',','.'));
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw'}).format(new Date());
const norm=v=>clean(v).toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l').replace(/\s+/g,'');
function yarnLabel(v){
 const s=clean(v).replace(/\s+/g,' '),m=s.match(/^(pes|pa)\s*(\d+(?:[.,]\d+)?)\s*f\s*(\d+)\s*(?:dtex)?\s*(.*)$/i);
 return m?`${m[1].toUpperCase()} ${m[2].replace(',','.')}f${m[3]} dtex${m[4]?' '+m[4]:''}`:s;
}
function init(db){
 db.exec(`CREATE TABLE IF NOT EXISTS yw_yarns(id INTEGER PRIMARY KEY, label TEXT NOT NULL, key TEXT NOT NULL UNIQUE);
 CREATE TABLE IF NOT EXISTS yw_suppliers(id INTEGER PRIMARY KEY, name TEXT NOT NULL, key TEXT NOT NULL UNIQUE, contact TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', tax TEXT NOT NULL DEFAULT '');
 CREATE TABLE IF NOT EXISTS yw_document_profile(id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS yw_yarn_aliases(alias_key TEXT PRIMARY KEY, label TEXT NOT NULL, yarn_id INTEGER NOT NULL REFERENCES yw_yarns(id));
 CREATE TABLE IF NOT EXISTS yw_hidden_yarn_sources(key TEXT PRIMARY KEY, label TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS yw_yarn_source_names(key TEXT PRIMARY KEY, label TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS yw_yarn_previous_links(alias_key TEXT PRIMARY KEY, label TEXT NOT NULL, yarn_id INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS yw_yarn_link_history(id INTEGER PRIMARY KEY,alias_key TEXT NOT NULL,label TEXT NOT NULL,previous_id INTEGER,previous_label TEXT,new_id INTEGER NOT NULL,created_at TEXT NOT NULL,undone INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS yw_buyer_profiles(user_id INTEGER PRIMARY KEY, phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '');`);
 if(!db.prepare('PRAGMA table_info(yw_suppliers)').all().some(c=>c.name==='tax'))db.exec("ALTER TABLE yw_suppliers ADD COLUMN tax TEXT NOT NULL DEFAULT ''");
 if(!db.prepare('PRAGMA table_info(yw_suppliers)').all().some(c=>c.name==='active'))db.exec('ALTER TABLE yw_suppliers ADD COLUMN active INTEGER NOT NULL DEFAULT 1');
 if(!db.prepare('PRAGMA table_info(yw_yarns)').all().some(c=>c.name==='is_standard'))db.exec('ALTER TABLE yw_yarns ADD COLUMN is_standard INTEGER NOT NULL DEFAULT 1');
 if(!db.prepare('PRAGMA table_info(yw_yarns)').all().some(c=>c.name==='row_color'))db.exec('ALTER TABLE yw_yarns ADD COLUMN row_color TEXT');
 Colors.migratePaGrays(db);
 if(!db.prepare("SELECT 1 FROM yw_meta WHERE key='yarn-curation-reset-v1'").get()){
  db.exec(`INSERT OR IGNORE INTO yw_yarn_source_names(key,label) SELECT key,label FROM yw_yarns;
   INSERT OR IGNORE INTO yw_yarn_source_names(key,label) SELECT alias_key,label FROM yw_yarn_aliases;
   INSERT OR IGNORE INTO yw_yarn_previous_links(alias_key,label,yarn_id) SELECT alias_key,label,yarn_id FROM yw_yarn_aliases;
   DELETE FROM yw_yarn_aliases;
   UPDATE yw_yarns SET is_standard=0;
   INSERT INTO yw_meta(key,value) VALUES('yarn-curation-reset-v1','1');`);
 }
 for(const table of ['yw_stock','yw_orders','yw_deliveries'])for(const row of db.prepare(`SELECT data FROM ${table}`).all()){
  try{const d=JSON.parse(row.data);if(d.yarn)addYarn(db,d.yarn,false);if(d.supplier)addSupplier(db,d,true);}catch{}
 }
}
function addYarn(db,v,standard=true){
 const label=yarnLabel(v),key=norm(label);if(!key)return null;
 if(standard){
  db.prepare('DELETE FROM yw_yarn_aliases WHERE alias_key IN (?,?) AND yarn_id NOT IN (SELECT id FROM yw_yarns WHERE key=?)').run(norm(v),key,key);
  db.prepare('INSERT INTO yw_yarns(label,key,is_standard) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET is_standard=1').run(label,key);
  return db.prepare('SELECT * FROM yw_yarns WHERE key=?').get(key);
 }
 db.prepare('INSERT OR IGNORE INTO yw_yarn_source_names(key,label) VALUES(?,?)').run(norm(v),clean(v));
 const linked=findYarn(db,v);
 if(linked)return linked;
 db.prepare('INSERT OR IGNORE INTO yw_yarns(label,key,is_standard) VALUES(?,?,0)').run(label,key);
 return db.prepare('SELECT * FROM yw_yarns WHERE key=?').get(key);
}
function linkMany(db,id,labels){
 if(!Array.isArray(labels)||!labels.length||labels.length>500)throw Object.assign(Error('Wybierz używane nazwy.'),{status:400});
 db.exec('BEGIN IMMEDIATE');
 try{
  for(const label of [...new Set(labels.map(v=>clean(v)))])linkYarn(db,label,id);
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
}
function findYarn(db,v){
 return db.prepare('SELECT y.* FROM yw_yarn_aliases a JOIN yw_yarns y ON y.id=a.yarn_id WHERE a.alias_key=?').get(norm(v))
  ||db.prepare('SELECT * FROM yw_yarns WHERE key=?').get(norm(v))
  ||db.prepare('SELECT * FROM yw_yarns WHERE key=?').get(norm(yarnLabel(v)));
}
function yarnCatalog(db){
 return db.prepare('SELECT * FROM yw_yarns WHERE is_standard=1 ORDER BY label').all().filter(y=>findYarn(db,y.label)?.id===y.id);
}
function removeStandard(db,id){
 const y=db.prepare('SELECT * FROM yw_yarns WHERE id=? AND is_standard=1').get(Number(id));
 if(!y)throw Object.assign(Error('Nie znaleziono przędzy wzorcowej.'),{status:404});
 db.exec('BEGIN IMMEDIATE');
 try{
  db.prepare('DELETE FROM yw_yarn_aliases WHERE yarn_id=?').run(y.id);
  db.prepare('UPDATE yw_yarns SET is_standard=0 WHERE id=?').run(y.id);
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
}
function renameStandard(db,id,value){
 const current=db.prepare('SELECT * FROM yw_yarns WHERE id=? AND is_standard=1').get(Number(id));
 const label=yarnLabel(value),key=norm(label);
 if(!current||!key)throw Object.assign(Error('Podaj nazwę istniejącego wzorca.'),{status:400});
 const collision=db.prepare('SELECT * FROM yw_yarns WHERE key=?').get(key);
 const alias=db.prepare('SELECT yarn_id FROM yw_yarn_aliases WHERE alias_key=?').get(key);
 if((collision&&collision.id!==current.id&&collision.is_standard)||(alias&&alias.yarn_id!==current.id))
  throw Object.assign(Error('Ta nazwa jest już przypisana do innego wzorca.'),{status:400});
 db.exec('BEGIN IMMEDIATE');
 try{
  if(collision&&collision.id!==current.id){
   db.prepare('UPDATE yw_yarn_aliases SET yarn_id=? WHERE yarn_id=?').run(current.id,collision.id);
   db.prepare('UPDATE yw_yarns SET key=? WHERE id=?').run('__source_'+collision.id,collision.id);
  }
  db.prepare('DELETE FROM yw_yarn_aliases WHERE alias_key=?').run(key);
  db.prepare('UPDATE yw_yarns SET label=?,key=? WHERE id=?').run(label,key,current.id);
  if(current.key!==key){
   db.prepare('INSERT OR IGNORE INTO yw_yarn_source_names(key,label) VALUES(?,?)').run(current.key,current.label);
   db.prepare('INSERT INTO yw_yarn_aliases(alias_key,label,yarn_id) VALUES(?,?,?) ON CONFLICT(alias_key) DO UPDATE SET yarn_id=excluded.yarn_id')
    .run(current.key,current.label,current.id);
  }
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
}
function hideSource(db,label,hide){
 label=clean(label);const key=norm(label);
 if(!key)throw Object.assign(Error('Podaj nazwę przędzy.'),{status:400});
 if(hide)db.prepare('INSERT OR REPLACE INTO yw_hidden_yarn_sources(key,label) VALUES(?,?)').run(key,label);
 else db.prepare('DELETE FROM yw_hidden_yarn_sources WHERE key=?').run(key);
}
function linkYarn(db,label,id){
 label=clean(label);const key=norm(label),target=db.prepare('SELECT * FROM yw_yarns WHERE id=?').get(Number(id));
 if(!key)throw Object.assign(Error('Podaj nazwę źródłową.'),{status:400});
 if(!id){db.prepare('DELETE FROM yw_yarn_aliases WHERE alias_key=?').run(key);return;}
 if(!target||!target.is_standard||findYarn(db,target.label)?.id!==target.id)throw Object.assign(Error('Wybierz przędzę wzorcową.'),{status:400});
 const source=db.prepare('SELECT * FROM yw_yarns WHERE key=?').get(norm(yarnLabel(label)));
 if(source?.id===target.id&&key===target.key){db.prepare('DELETE FROM yw_yarn_aliases WHERE alias_key=?').run(key);return;}
 if(source&&source.id!==target.id&&db.prepare('SELECT 1 FROM yw_yarn_aliases WHERE yarn_id=? AND alias_key<>? LIMIT 1').get(source.id,key))throw Object.assign(Error('Ta przędza ma już przypisane nazwy. Najpierw przenieś jej powiązania.'),{status:400});
 const previous=db.prepare('SELECT * FROM yw_yarn_aliases WHERE alias_key=?').get(key);
 if(previous?.yarn_id===target.id)return;
 db.prepare('INSERT INTO yw_yarn_aliases(alias_key,label,yarn_id) VALUES(?,?,?) ON CONFLICT(alias_key) DO UPDATE SET label=excluded.label,yarn_id=excluded.yarn_id').run(key,label,target.id);
 db.prepare('INSERT INTO yw_yarn_link_history(alias_key,label,previous_id,previous_label,new_id,created_at) VALUES(?,?,?,?,?,?)')
  .run(key,label,previous?.yarn_id??null,previous?.label??null,target.id,new Date().toISOString());
}
function undoLink(db,label,expectedId){
 const key=norm(label);
 db.exec('BEGIN IMMEDIATE');
 try{
  const current=db.prepare('SELECT * FROM yw_yarn_aliases WHERE alias_key=?').get(key);
  if(!current||current.yarn_id!==Number(expectedId))throw Object.assign(Error('Powiązanie już się zmieniło. Odśwież listę.'),{status:400});
  db.prepare('INSERT OR IGNORE INTO yw_yarn_source_names(key,label) VALUES(?,?)').run(key,current.label);
  const change=db.prepare('SELECT * FROM yw_yarn_link_history WHERE alias_key=? AND new_id=? AND undone=0 ORDER BY id DESC LIMIT 1').get(key,current.yarn_id);
  const previous=change?.previous_id&&db.prepare('SELECT id FROM yw_yarns WHERE id=? AND is_standard=1').get(change.previous_id);
  if(previous)db.prepare('UPDATE yw_yarn_aliases SET yarn_id=?,label=? WHERE alias_key=?').run(previous.id,change.previous_label||label,key);
  else db.prepare('DELETE FROM yw_yarn_aliases WHERE alias_key=?').run(key);
  if(change)db.prepare('UPDATE yw_yarn_link_history SET undone=1 WHERE id=?').run(change.id);
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
}
function saveSupplier(db,d){
 const name=clean(d.supplier),key=norm(name),id=Number(d.id||0);
 if(!key)throw Object.assign(Error('Podaj nazwę dostawcy.'),{status:400});
 const duplicate=db.prepare('SELECT id,active FROM yw_suppliers WHERE key=?').get(key);
 if(duplicate&&duplicate.id!==id&&!(id===0&&!duplicate.active))throw Object.assign(Error('Dostawca o tej nazwie już istnieje.'),{status:400});
 const current=id?db.prepare('SELECT * FROM yw_suppliers WHERE id=?').get(id):duplicate?db.prepare('SELECT * FROM yw_suppliers WHERE id=?').get(duplicate.id):null;
 const values=['contact','address','phone','email','tax'].map(k=>clean(d[k]===undefined?current?.[k]:d[k]));
 if(!id&&duplicate&&!duplicate.active){
  db.prepare('UPDATE yw_suppliers SET name=?,contact=?,address=?,phone=?,email=?,tax=?,active=1 WHERE id=?').run(name,...values,duplicate.id);
 }else if(id){
  if(!db.prepare('SELECT 1 FROM yw_suppliers WHERE id=?').get(id))throw Object.assign(Error('Nie znaleziono dostawcy.'),{status:400});
  db.prepare('UPDATE yw_suppliers SET name=?,key=?,contact=?,address=?,phone=?,email=?,tax=? WHERE id=?').run(name,key,...values,id);
 }else db.prepare('INSERT INTO yw_suppliers(name,key,contact,address,phone,email,tax) VALUES(?,?,?,?,?,?,?)').run(name,key,...values);
}
function setSupplierActive(db,id,active){
 const result=db.prepare('UPDATE yw_suppliers SET active=? WHERE id=?').run(active?1:0,Number(id));
 if(!result.changes)throw Object.assign(Error('Nie znaleziono dostawcy.'),{status:404});
}
function addSupplier(db,d,seed=false){
 const name=clean(d.supplier),key=norm(name);if(!key)return null;
 const fields=['contact','address','phone','email','tax'];
 const updates=fields.map(k=>`${k}=${seed?`coalesce(nullif(${k},''),excluded.${k})`:`coalesce(nullif(excluded.${k},''),${k})`}`).join(',');
 db.prepare(`INSERT INTO yw_suppliers(name,key,contact,address,phone,email,tax) VALUES(?,?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET ${updates}`)
 .run(name,key,...fields.map(k=>clean(d[k])));
 return db.prepare('SELECT * FROM yw_suppliers WHERE key=?').get(key);
}
const profileDefaults={buyerCompany:'MARAND',buyerAddress:'93-478 Łódź, ul. Burtowa 10',buyerPhone:'+48426800200',buyerEmail:'biuro@marand.pl',buyerTax:'729-000-65-39',deliveryName:'MARAND Produkcja',deliveryAddress:'98-220 Zduńska Wola, Szadkowska 72, POLAND',deliveryContact:'',deliveryHours:''};
const profileKeys=Object.keys(profileDefaults);
function profile(db){const row=db.prepare('SELECT data FROM yw_document_profile WHERE id=1').get();return {...profileDefaults,...(row?JSON.parse(row.data):{})};}
function saveProfile(db,d){const data={...profile(db)};for(const k of profileKeys)if(d[k]!==undefined)data[k]=clean(d[k]);db.prepare('INSERT INTO yw_document_profile(id,data) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(JSON.stringify(data));return data;}
function saveBuyer(db,id,d){db.prepare('INSERT INTO yw_buyer_profiles(user_id,phone,email) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET phone=excluded.phone,email=excluded.email').run(id,clean(d.buyerPhonePersonal),clean(d.buyerEmailPersonal));}
function parseOrder(f){
 let schedule=[];try{schedule=JSON.parse(f.schedule||'[]');}catch{}
 if(!Array.isArray(schedule))schedule=[];
 const optional=v=>clean(v)===''?null:num(v);
 schedule=schedule.slice(0,30).map(s=>{
  const kind=s.kind==='kopsy'?'kopsy':'tarczówki',legacyContainer=s.kind==='kontenery';
  const containerAmount=kind==='kopsy'?clean(s.packages,80).match(/^(?:(\d+)\s*)?(?:containers?|kontener(?:y|ów)?)(?:\s+(\d{2})\s*(?:['’′]|ft|feet)?)?$/iu):null;
  const containerQty=containerAmount?Number(containerAmount[1]||1):null;
  const containerLabel=containerAmount&&containerAmount[2]?`${containerAmount[1]?packageLabel(containerQty,'kontenery'):'container'} ${containerAmount[2]}'`:'';
  if(containerQty!==null&&(!Number.isSafeInteger(containerQty)||containerQty<=0))throw Object.assign(Error('Podaj poprawną liczbę kontenerów.'),{status:400});
  return {kind,packages:containerAmount?null:optional(s.packages),containerQty,containerLabel,kg:optional(s.kg),unitKg:optional(s.unitKg),container:kind==='kopsy'?clean(s.container,100):'',size:clean(s.size,80),threads:kind==='tarczówki'?Counts.ends(clean(s.threads,80)):'',meters:clean(s.meters,80),eta:clean(s.eta,100),info:clean(s.info,400),
   ...(legacyContainer?{kind:'kopsy',packages:null,info:[clean(s.info,400),'kontener'+(s.packages?' · '+s.packages+' szt.':'')].filter(Boolean).join(' · ').slice(0,400)}:{})};
 });
 if(!schedule.length||schedule.some(s=>
  (s.packages!==null&&(!Number.isInteger(s.packages)||s.packages<=0))||
  (s.kind==='tarczówki'&&s.packages===null)||
  [s.kg,s.unitKg].some(v=>v!==null&&(!Number.isFinite(v)||v<=0))
 ))throw Object.assign(Error('Sprawdź ilość i wagę. Ilość beam jest wymagana, dane cone są opcjonalne.'),{status:400});
 for(const s of schedule){
  if(s.kind!=='kopsy'||s.containerQty!==null)continue;
  if(s.packages&&s.kg!==null&&s.unitKg===null)s.unitKg=s.kg/s.packages;
  else if(s.packages&&s.unitKg!==null&&s.kg===null)s.kg=s.packages*s.unitKg;
  else if(s.kg!==null&&s.unitKg!==null&&s.packages===null){
   const qty=s.kg/s.unitKg;if(Math.abs(qty-Math.round(qty))<0.000001&&Math.round(qty)>0)s.packages=Math.round(qty);
  }
 }
 const price=num(f.price_value);if(!Number.isFinite(price)||price<=0)throw Object.assign(Error('Podaj cenę za 1 kg.'),{status:400});
 const currency=['EUR','PLN','USD'].includes(f.currency)||f.id&&f.currency==='GBP'?f.currency:'EUR';
 const d={};for(const k of ['supplier','contact','address','phone','email','yarn','note','buyerName','buyerPhonePersonal','buyerEmailPersonal',...profileKeys])d[k]=clean(f[k],k==='note'?3000:250);
 if(!d.supplier||!d.yarn)throw Object.assign(Error('Podaj dostawcę i rodzaj przędzy.'),{status:400});
 const total=schedule.every(s=>s.kg!==null)?schedule.reduce((n,s)=>n+s.kg,0):null,etas=schedule.map(s=>s.eta).filter(Boolean);
 return {...d,yarn:yarnLabel(d.yarn),schedule,orderedKg:total,quantity:schedule.map(s=>[s.containerQty?(s.containerLabel||s.containerQty+' '+(s.containerQty===1?'container':'containers')):s.packages===null?(s.kind==='kopsy'?'cone':'beam'):s.packages+' '+s.kind,s.size,s.kg===null?'':s.kg+' kg'].filter(Boolean).join(' · ')).join('; '),price_value:price,currency,price:`${price.toLocaleString('pl-PL',{minimumFractionDigits:2,maximumFractionDigits:4})} ${currency}`,eta:etas[0]||''};
}
function receivedKg(db,id){return db.prepare("SELECT data FROM yw_deliveries WHERE order_id=? AND coalesce(json_extract(data,'$.voided_at'),'')=''").all(id).reduce((sum,r)=>{const d=JSON.parse(r.data);return sum+(Number(d.kg)||0);},0);}
function receivedQty(db,id){return db.prepare("SELECT data FROM yw_deliveries WHERE order_id=? AND coalesce(json_extract(data,'$.voided_at'),'')=''").all(id).reduce((sum,r)=>sum+(Number(JSON.parse(r.data).qty)||0),0);}
function deliveredDate(db,id){
 return db.prepare("SELECT data FROM yw_deliveries WHERE order_id=? AND coalesce(json_extract(data,'$.voided_at'),'')=''").all(id)
  .map(r=>JSON.parse(r.data).date||'').filter(d=>orderDateKey(d))
  .sort((a,b)=>orderDateKey(b).localeCompare(orderDateKey(a)))[0]||'';
}
function complete(db,id,d){
 const schedule=Array.isArray(d.schedule)?d.schedule:[],byPieces=schedule.length&&schedule.every(s=>s.kind===schedule[0].kind&&s.kind!=='kontenery'&&Number(s.packages)>0);
 const target=byPieces?schedule.reduce((n,s)=>n+Number(s.packages||0),0):Number(d.orderedKg)||0;
 return target>0&&(byPieces?receivedQty(db,id):receivedKg(db,id))+0.001>=target;
}
function statusAndEta(db,o){
 const d=JSON.parse(o.data),received=receivedKg(db,o.id);
 const status=o.status==='cancelled'?'cancelled':o.status==='received'?'received':complete(db,o.id,d)?'received':received>0||receivedQty(db,o.id)>0?'partial':o.status;
 let eta=d.eta||'';
 if(Array.isArray(d.schedule)&&d.schedule.length){
  const sorted=d.schedule.slice();
  if(sorted.every(s=>/^\d{4}-\d{2}-\d{2}$/.test(s.eta||'')))sorted.sort((a,b)=>a.eta.localeCompare(b.eta));
  const byPieces=sorted.every(s=>s.kind===sorted[0].kind&&s.kind!=='kontenery'&&Number(s.packages)>0);
  if(!byPieces&&sorted.some(s=>!(Number(s.kg)>0)))eta=sorted.find(s=>s.eta)?.eta||'';
  else{
   const done=byPieces?receivedQty(db,o.id):received;let sum=0;eta=sorted.at(-1).eta||'';
   for(const s of sorted){sum+=Number(byPieces?s.packages:s.kg)||0;if(sum>done+0.001){eta=s.eta||'';break;}}
  }
 }
 return {...d,...o,yarn:yarnLabel(d.yarn),status,eta,receivedKg:received,deliveredDate:status==='received'?deliveredDate(db,o.id):''};
}
const icons={receive:'<path d="M4 10l8-5 8 5v9H4zM4 10l8 5 8-5M12 15v4"/><path d="M12 2v7m-3-3 3 3 3-3"/>',pdf:'<path d="M6 3h8l5 5v13H6zM14 3v6h5M9 15h7m-7 3h5"/>',edit:'<path d="M4 20l4-1 12-12-3-3L5 16zM14 7l3 3"/>',cancel:'<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6m0-6-6 6"/>'};
icons.delete='<path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>';
function icon(id){return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[id]}</svg>`;}
function dateLabel(v){if(/^\d{4}-\d\d-\d\d$/.test(v||''))return v.split('-').reverse().join('.');return v||'—';}
function orderDateKey(value){
 const s=String(value||'').trim(),iso=s.match(/^(\d{4})-(\d{2})-(\d{2})/),local=s.match(/^(\d{2})[./-](\d{2})[./-](\d{4})/);
 return iso?iso[1]+iso[2]+iso[3]:local?local[3]+local[2]+local[1]:'';
}
function orderNumberParts(value){
 const s=String(value||'').trim(),m=s.match(/^(\d+)\s*[/.-]\s*(\d{4})$/);
 if(m)return {year:Number(m[2]),number:Number(m[1])};
 if(/^\d+$/.test(s))return {year:0,number:Number(s)};
 return {year:0,number:0};
}
function newestFirst(a,b){
 const x=orderNumberParts(a.number),y=orderNumberParts(b.number);
 return y.year-x.year||y.number-x.number||orderDateKey(b.date).localeCompare(orderDateKey(a.date))||Number(b.id)-Number(a.id);
}
const statusLabels={open:'Oczekuje',partial:'Częściowo przyjęte',received:'Dostarczono',cancelled:'Anulowane',unknown:'Do ustalenia'};
function orderQuantityLabel(order){
 const schedule=Array.isArray(order.schedule)?order.schedule:[];
 if(!schedule.some(s=>s.containerQty||String(s.container||'').trim()||s.kind==='kontenery'))return legacyQuantity(order.quantity);
 return schedule.map(s=>{
  let label;
  if(s.containerQty)label=s.containerLabel||packageLabel(s.containerQty,'kontenery');
  else if(s.kind==='kontenery')label=packageLabel(s.packages,'kontenery');
  else if(String(s.container||'').trim()){
   const container=String(s.container).trim();
   label=/container|kontener/i.test(container)?container:'Container: '+container;
   if(Number(s.packages)>0)label=packageLabel(s.packages,s.kind)+' · '+label;
  }else label=s.packages?packageLabel(s.packages,s.kind):s.kind==='kopsy'?'cone':'beam';
  return [label,s.size,s.kg==null||s.kg===''?'':s.kg+' kg'].filter(Boolean).join(' · ');
 }).join('; ');
}

function render(db,orders,base,csrf,user){
 const catalog=yarnCatalog(db).map(r=>r.label),suppliers=db.prepare('SELECT * FROM yw_suppliers WHERE active=1 ORDER BY name').all(),defaults=profile(db);
 const inp=(label,name,value='',type='text',extra='')=>`<label>${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
 const opts=(arr)=>arr.map(v=>`<option value="${esc(v)}"></option>`).join('');
 const buyer=db.prepare('SELECT * FROM yw_buyer_profiles WHERE user_id=?').get(user.id);
 const blank={...defaults,buyerName:user.name||'',buyerPhonePersonal:buyer?.phone||'',buyerEmailPersonal:buyer?.email||'',schedule:[{kind:'tarczówki'}]};
 const form=`<dialog class="form-dialog yw-order-dialog" data-yw-order-dialog><div class="yw-dialog-head"><div><span class="eyebrow">MAGAZYN PRZĘDZY</span><h2 data-yw-dialog-title>Nowe zamówienie</h2></div><button type="button" class="yw-close" data-yw-close aria-label="Zamknij">×</button></div>
<form method="post" action="${base}/order" data-yw-order-form><input type="hidden" name="csrf" value="${esc(csrf)}"><input type="hidden" name="submission_token" value="${randomUUID()}"><input type="hidden" name="id"><input type="hidden" name="version"><input type="hidden" name="schedule">
 <div class="yw-order-grid">
 <section><h3>Dostawca</h3>${inp('Nazwa dostawcy','supplier','','text','list="yw-suppliers" required autocomplete="off"')}${inp('Kontakt','contact')}<input type="hidden" name="address"><input type="hidden" name="phone"><input type="hidden" name="email"></section>
 <section><h3>Przędza i cena</h3><div class="yw-yarn-choice">${inp('Rodzaj przędzy','yarn','','text','list="yw-yarns" required autocomplete="off"')}<button type="button" class="button" data-yw-add-yarn>+ Nowa przędza</button></div><div class="yw-pair">${inp('Cena za 1 kg','price_value','','text','inputmode="decimal" required')}<label>Waluta<select name="currency">${['EUR','PLN','USD'].map(c=>`<option>${c}</option>`).join('')}</select></label></div></section></div>
 <section class="yw-schedule"><div class="sectionhead"><h3>Szczegóły zamówienia</h3><button type="button" class="button" data-yw-add-delivery>+ Pozycja</button></div><div data-yw-schedule></div><p class="muted small" data-yw-total></p></section>
 <datalist id="yw-suppliers">${opts(suppliers.map(s=>s.name))}</datalist><datalist id="yw-yarns">${opts(catalog)}</datalist><textarea hidden data-yw-supplier-data>${esc(JSON.stringify(suppliers))}</textarea><textarea hidden data-yw-defaults>${esc(JSON.stringify(blank))}</textarea>
 <div hidden>${[...profileKeys,'buyerName','buyerPhonePersonal','buyerEmailPersonal'].map(k=>`<input type="hidden" name="${k}">`).join('')}</div><p class="muted small">Dane zamawiającego i dostawy są pobierane z ustawień magazynu przędzy.</p>
 <label>Uwagi / Additional information<textarea name="note" rows="2"></textarea></label><div class="notice warning" data-yw-save-error role="alert" hidden></div><div class="yw-dialog-actions"><button type="button" data-yw-close>Anuluj</button><button class="primary" data-yw-save>Zapisz zamówienie</button></div></form></dialog>
 <dialog class="form-dialog yw-small-dialog" data-yw-yarn-dialog><div class="yw-dialog-head"><h2>Dodaj przędzę</h2><button type="button" data-yw-yarn-close aria-label="Zamknij">×</button></div><form data-yw-yarn-form><input type="hidden" name="csrf" value="${esc(csrf)}">${inp('Nazwa przędzy','yarn','','text','required placeholder="np. PES 22f1 dtex"')}<p class="muted small" data-yw-yarn-message role="status"></p><div class="yw-dialog-actions"><button type="button" data-yw-yarn-close>Anuluj</button><button class="primary">Dodaj do kartoteki</button></div></form></dialog>`;
 const filterYarn=o=>findYarn(db,o.yarn)?.label||yarnLabel(o.yarn)||'';
 const yarns=[...new Set(orders.map(filterYarn))].filter(Boolean).sort((a,b)=>a.localeCompare(b,'pl'));
 const supplierMap=new Map();for(const o of orders)if(o.supplier&&!supplierMap.has(norm(o.supplier)))supplierMap.set(norm(o.supplier),o.supplier);
 const supplierOptions=[...supplierMap].sort((a,b)=>a[1].localeCompare(b[1],'pl'));
 const currentYear=today().slice(0,4),orderYear=o=>orderDateKey(o.date).slice(0,4)||String(orderNumberParts(o.number).year||'');
 const years=[...new Set([currentYear,...orders.map(orderYear)].filter(Boolean))].sort().reverse();
 const filter=(label,key,items,selected='')=>`<label>${label}<select data-yw-order-filter="${key}"><option value="">Wszystkie</option>${items.map(([v,l])=>`<option value="${esc(v)}"${v===selected?' selected':''}>${esc(l)}</option>`).join('')}</select></label>`;
 const filters=`<div class="yw-order-filters" aria-label="Filtry zamówień"><label>Szukaj<input type="search" data-yw-order-search placeholder="Numer, przędza, dostawca…" autocomplete="off"></label>${filter('Rodzaj przędzy','yarn',yarns.map(y=>[y,y]))}${filter('Status','status',Object.entries(statusLabels))}${filter('Dostawca','supplier',supplierOptions)}${filter('Rok','year',years.map(y=>[y,y]),currentYear)}<button type="button" class="button" data-yw-clear-filters>Wyczyść filtry</button></div>`;
 const rows=orders.slice().sort(newestFirst).map(o=>{
  const status=statusLabels[o.status]||statusLabels.unknown;
  const quantity=orderQuantityLabel(o);
  const searchText=[o.number,o.date,o.supplier,o.yarn,o.quantity,quantity,o.price,o.eta,status,filterYarn(o)].join(' ');
  const action=(id,label,content)=>`<span class="yw-action" title="${esc(label)}">${content||''}</span>`;
  const edit=`<button type="button" class="yw-icon-button" data-yw-edit="${esc(JSON.stringify(o))}" aria-label="Popraw">${icon('edit')}</button>`;
  const cancel=`<form method="post" action="${base}/order-action" data-yw-cancel><input type="hidden" name="csrf" value="${esc(csrf)}"><input type="hidden" name="id" value="${o.id}"><input type="hidden" name="action" value="cancelled"><button class="yw-icon-button" aria-label="Anuluj">${icon('cancel')}</button></form>`;
  const active=['open','partial'].includes(o.status);
  const statusBadge=o.status==='received'
   ?`<span class="yw-status yw-status--received" title="Dostarczono, data: ${esc(o.deliveredDate?dateLabel(o.deliveredDate):'brak daty przyjęcia')}">${esc(status)}</span>`
   :`<span class="yw-status yw-status--${esc(o.status)}">${esc(status)}</span>`;
  const remove=user.role==='admin'?action('delete','Usuń zamówienie',`<a class="yw-icon-button" href="${base}?tab=orders&amp;delete-order=${o.id}" aria-label="Usuń zamówienie">${icon('delete')}</a>`):'';
  const receive=active?action('receive','Przyjmij dostawę',`<button type="button" class="yw-icon-button" data-open-receipt data-order-id="${o.id}" aria-label="Przyjmij dostawę">${icon('receive')}</button>`):'';
  return `<tr${Colors.rowAttr(db,o.yarn)} data-yw-order-row data-year="${esc(orderYear(o))}"${orderYear(o)===currentYear?'':' hidden'} data-search="${esc(searchText)}" data-yarn="${esc(filterYarn(o))}" data-status="${esc(statusLabels[o.status]?o.status:'unknown')}" data-supplier="${esc(norm(o.supplier))}"><td><strong>${esc(o.number)}</strong></td><td>${esc(dateLabel(o.date))}</td><td>${esc(o.supplier)}</td><td>${esc(o.yarn)}</td><td>${esc(quantity)}</td><td>${esc(o.price)}</td><td>${esc(dateLabel(o.eta))}</td><td>${statusBadge}</td><td><div class="yw-actions">${receive}${action('pdf','Zapisz PDF',`<a class="yw-icon-button" href="${base}?pdf=${o.id}" aria-label="Zapisz PDF">${icon('pdf')}</a>`)}${o.status!=='cancelled'?action('edit','Popraw',edit):''}${active?action('cancel','Anuluj',cancel):''}${remove}</div></td></tr>`;
 });
 return `<link rel="stylesheet" href="/static/yarn-orders.css"><script defer src="/static/yarn-orders.js"></script><div class="yw-order-toolbar"><button class="primary" type="button" data-yw-new>+ Nowe zamówienie</button></div>${filters}<div class="panel scroll yw-table-scroll"><table class="listing compact yw-list"><thead><tr>${['Numer','Data','Dostawca','Przędza','Ilość','Cena','ETA','Status','Akcje'].map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')||'<tr><td colspan="9">Brak zamówień.</td></tr>'}<tr data-yw-no-results hidden><td colspan="9">Brak zamówień dla wybranych filtrów.</td></tr></tbody></table></div>${form}`;
}
module.exports={newestFirst,orderQuantityLabel,init,addYarn,findYarn,yarnCatalog,linkYarn,linkMany,undoLink,removeStandard,renameStandard,hideSource,saveSupplier,setSupplierActive,norm,addSupplier,yarnLabel,parseOrder,profile,saveProfile,saveBuyer,receivedKg,receivedQty,complete,statusAndEta,render,today};
