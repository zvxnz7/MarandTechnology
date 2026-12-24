'use strict';
const O=require('./yarn-order-support');
const Colors=require('./yarn-colors');
const PdfStorage=require('./yarn-pdf-storage');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const field=(label,key,value='',type='text')=>
 `<label>${esc(label)}<input type="${type}" name="${key}" value="${esc(value)}"></label>`;
function sources(db){
 const names=new Map();
 const add=v=>{if(typeof v==='string'&&v.trim()&&!names.has(O.norm(v)))names.set(O.norm(v),v.trim());};
 for(const table of ['yw_stock','yw_orders','yw_deliveries'])for(const row of db.prepare(`SELECT data FROM ${table}`).all()){
  try{add(JSON.parse(row.data).yarn);}catch{}
 }
 for(const a of db.prepare('SELECT label FROM yw_yarn_aliases').all())add(a.label);
 for(const a of db.prepare('SELECT label FROM yw_yarn_source_names').all())add(a.label);
 const hidden=new Set(db.prepare('SELECT key FROM yw_hidden_yarn_sources').all().map(r=>r.key));
 return [...names.entries()].filter(([key])=>!hidden.has(key)).map(([,label])=>label).sort((a,b)=>a.localeCompare(b,'pl'));
}
function render(db,base,csrf,section,admin=false,pdfRoot=''){
 const tabs=[['suppliers','Dostawcy'],['delivery','Dane zamawiającego i dostawy'],['yarns','Przędze wzorcowe']];
 if(admin)tabs.push(['pdf','Folder do zapisywania zamówień']);
 const nav=`<nav class="module-tabs">${tabs.map(([k,l])=>`<a class="${section===k?'selected':''}" href="${base}?tab=settings&amp;section=${k}">${l}</a>`).join('')}</nav>`;
 const form=(action,body,label)=>`<form class="yw-form" method="post" action="${base}/settings">`+
  `<input type="hidden" name="csrf" value="${esc(csrf)}"><input type="hidden" name="action" value="${action}">${body}<button class="primary">${label}</button></form>`;
 const supplierFields=s=>field('Nazwa dostawcy','supplier',s.name)+field('Kontakt','contact',s.contact)+field('Adres','address',s.address)+field('Telefon','phone',s.phone)+field('E-mail','email',s.email,'email');
 const supplierAction=(s,action,label)=>form(action,`<input type="hidden" name="id" value="${s.id}">`,label);
 let body='';
 if(section==='suppliers'){
  body=`<section class="panel padded"><h2>Dodaj dostawcę</h2>${form('supplier',supplierFields({}),'Dodaj')}</section>`
   +db.prepare('SELECT * FROM yw_suppliers WHERE active=1 ORDER BY name').all().map(s=>`<details class="panel padded"><summary>${esc(s.name)}</summary>${form('supplier',`<input type="hidden" name="id" value="${s.id}">`+supplierFields(s),'Zapisz')}<details><summary>Usuń dostawcę</summary><p>Dostawca zniknie z listy wyboru. Wcześniejsze zamówienia pozostaną bez zmian.</p>${supplierAction(s,'remove-supplier','Potwierdź usunięcie')}</details></details>`).join('')
   +`<details class="panel padded"><summary>Usunięci dostawcy</summary>${db.prepare('SELECT * FROM yw_suppliers WHERE active=0 ORDER BY name').all().map(s=>`<div><strong>${esc(s.name)}</strong>${supplierAction(s,'restore-supplier','Przywróć')}</div>`).join('')||'<p>Brak usuniętych dostawców.</p>'}</details>`;
 }else if(section==='pdf'&&admin){
  const current=PdfStorage.configured(db);
  body=`<section class="panel padded"><h2>Folder do zapisywania zamówień</h2><p>Obecny folder na serwerze: <strong>${esc(pdfRoot)}</strong></p><p>Program zapisuje PDF w podfolderach według roku. Folder musi być dostępny dla konta uruchamiającego aplikację.</p>${form('pdf-folder',field('Ścieżka folderu na serwerze','folder',current),'Sprawdź i zapisz')}</section>`;
 }else if(section==='delivery'){
  const d=O.profile(db);
  body=`<section class="panel padded"><h2>Domyślne dane na zamówieniu</h2>${form('profile',
   [['Firma','buyerCompany'],['Adres zamawiającego','buyerAddress'],['Telefon','buyerPhone'],['E-mail','buyerEmail'],['NIP','buyerTax'],['Nazwa miejsca dostawy','deliveryName'],['Adres dostawy','deliveryAddress'],['Kontakt magazynu','deliveryContact'],['Godziny pracy magazynu','deliveryHours']].map(([l,k])=>field(l,k,d[k])).join(''),'Zapisz dane')}</section>`;
 }else{
  const catalog=O.yarnCatalog(db);
  const allNames=sources(db),assigned=new Map(allNames.map(label=>[label,O.findYarn(db,label)]));
  const used=allNames.filter(label=>!assigned.get(label)?.is_standard);
  const links=db.prepare(`SELECT a.label,a.yarn_id,y.label standard FROM yw_yarn_aliases a JOIN yw_yarns y ON y.id=a.yarn_id
   WHERE y.is_standard=1 ORDER BY coalesce((SELECT max(h.id) FROM yw_yarn_link_history h WHERE h.alias_key=a.alias_key AND h.new_id=a.yarn_id AND h.undone=0),0) DESC,a.label`).all();
  const linkRows=links.map(l=>`<tr><td>${esc(l.label)}</td><td>${esc(l.standard)}</td><td>${form('undo-link',`<input type="hidden" name="label" value="${esc(l.label)}"><input type="hidden" name="yarn_id" value="${l.yarn_id}">`,'Cofnij przypisanie')}</td></tr>`).join('');
  const standards=catalog.map(y=>{
   const id=`<input type="hidden" name="id" value="${y.id}">`;
   const linked=allNames.filter(label=>assigned.get(label)?.id===y.id);
   const linkedList=linked.map(label=>`<div>${esc(label)}</div>`).join('');
   const color=Colors.forYarn(db,y.label)||'#f2f4f6';
   return `<tr><td><span class="yw-color-swatch" style="--yw-swatch:${color}"></span> ${esc(y.label)}<details><summary>Powiązane nazwy (${linked.length})</summary>${linkedList||'<p>Brak powiązań.</p>'}</details></td><td><button type="button" class="button" data-choose-yarns="${y.id}" data-standard-name="${esc(y.label)}">Powiąż używane nazwy</button>
    <details><summary>Kolor wiersza</summary>${form('color-standard',id+field('Kolor','color',color,'color'),'Zapisz kolor')}${form('color-standard',id+'<input type="hidden" name="color" value="">','Kolor automatyczny')}</details>
    <details><summary>Edytuj wzorzec</summary>${form('rename-standard',id+field('Nazwa wzorca','yarn',y.label),'Zapisz nazwę')}</details>
    <details><summary>Usuń wzorzec</summary><p>Powiązane nazwy stracą przypisanie. Stany i historia pozostaną bez zmian.</p>${form('remove-standard',id,'Potwierdź usunięcie')}</details></td></tr>`;
  }).join('');
  const rows=used.map(label=>{
   const y=O.findYarn(db,label);
   const hidden=`<input type="hidden" name="label" value="${esc(label)}">`;
   return `<tr><td>${esc(label)}</td><td>${y?.is_standard?esc(y.label):'Bez przypisania'}</td><td>${y?.is_standard?form('link',hidden,'Odłącz'):''}${form('hide-source',hidden,'Usuń z listy')}</td></tr>`;
  });
  const choices=used.map(label=>{
   const y=O.findYarn(db,label);
   return `<label class="warehouse-article-option" data-yarn-choice data-label="${esc(label)}" data-assigned="${y?.is_standard?y.id:''}"><input type="checkbox" value="${esc(label)}"><span><strong>${esc(label)}</strong><small>${y?.is_standard?'Przypisano: '+esc(y.label):'Bez przypisania'}</small></span></label>`;
  }).join('');
  const hidden=db.prepare('SELECT label FROM yw_hidden_yarn_sources ORDER BY label').all();
  const fold=(title,body)=>`<details class="panel padded yw-settings-section"><summary><h2>${esc(title)}</h2></summary>${body}</details>`;
  body=fold('Powiązane nazwy',`<p>Najnowsze przypisania są na górze. Cofnięcie przywraca poprzednie powiązanie lub odłącza nazwę.</p><div class="scroll yw-table-scroll"><table class="listing compact yw-list"><thead><tr><th>Nazwa używana</th><th>Wzorzec</th><th>Akcje</th></tr></thead><tbody>${linkRows||'<tr><td colspan="3">Brak powiązań.</td></tr>'}</tbody></table></div>`)
  +fold('Nowa przędza wzorcowa',form('yarn',field('Pełna, standardowa nazwa','yarn'),'Dodaj wzorzec'))
  +fold('Przędze wzorcowe',`<div class="scroll yw-table-scroll"><table class="listing compact yw-list"><thead><tr><th>Wzorzec</th><th>Akcje</th></tr></thead><tbody>${standards||'<tr><td colspan="2">Brak wzorców.</td></tr>'}</tbody></table></div>`)
  +fold('Używane nazwy bez przypisania',`<p>Przypisane nazwy pojawiają się przy wzorcu. Odłączenie przywraca je do tej listy.</p><div class="scroll yw-table-scroll"><table class="listing compact yw-list"><thead><tr><th>Nazwa używana</th><th>Przędza wzorcowa</th><th>Akcje</th></tr></thead><tbody>${rows.join('')||'<tr><td colspan="3">Brak nieprzypisanych nazw.</td></tr>'}</tbody></table></div>`)
  +`<link rel="stylesheet" href="/static/yarn-settings.css"><dialog class="form-dialog" id="yw-link-dialog"><div class="dialog-head"><h2>Powiąż używane nazwy</h2></div><div class="dialog-body">
   <p>Wzorzec <strong data-standard-label></strong></p><label>Szukaj nazwy<input type="search" data-yarn-choice-search placeholder="Wpisz nazwę przędzy"></label>
   <form method="post" action="${base}/settings" data-yarn-link-form><input type="hidden" name="csrf" value="${esc(csrf)}"><input type="hidden" name="action" value="link-many"><input type="hidden" name="yarn_id"><input type="hidden" name="labels">
   <div class="warehouse-search-results" style="max-height:45vh;overflow:auto">${choices||'<p>Brak używanych nazw.</p>'}</div>
   <div class="actions"><button type="button" data-close-yarn-link>Anuluj</button><button class="primary" data-save-yarn-link>Powiąż wybrane</button></div></form></div></dialog>
  <script defer src="/static/yarn-settings.js"></script>
  <details class="panel padded"><summary>Ukryte nazwy</summary>${hidden.map(h=>`<div>${esc(h.label)}${form('restore-source',`<input type="hidden" name="label" value="${esc(h.label)}">`,'Przywróć')}</div>`).join('')||'<p>Brak ukrytych nazw.</p>'}</details>`;
 }
 return nav+body;
}
function save(db,f){
 switch(f.action){
  case 'supplier':O.saveSupplier(db,f);return 'suppliers';
  case 'remove-supplier':O.setSupplierActive(db,f.id,false);return 'suppliers';
  case 'restore-supplier':O.setSupplierActive(db,f.id,true);return 'suppliers';
  case 'profile':O.saveProfile(db,f);return 'delivery';
  case 'yarn':if(!String(f.yarn||'').trim())throw Object.assign(Error('Podaj nazwę przędzy.'),{status:400});O.addYarn(db,f.yarn);return 'yarns';
  case 'remove-standard':O.removeStandard(db,f.id);return 'yarns';
  case 'rename-standard':O.renameStandard(db,f.id,f.yarn);return 'yarns';
  case 'color-standard':Colors.save(db,f.id,f.color);return 'yarns';
  case 'hide-source':O.hideSource(db,f.label,true);return 'yarns';
  case 'restore-source':O.hideSource(db,f.label,false);return 'yarns';
  case 'link':O.linkYarn(db,f.label,f.yarn_id);return 'yarns';
  case 'undo-link':O.undoLink(db,f.label,f.yarn_id);return 'yarns';
  case 'link-many':{
   let labels;try{labels=JSON.parse(f.labels||'[]');}catch{throw Object.assign(Error('Nieprawidłowa lista nazw.'),{status:400});}
   O.linkMany(db,f.yarn_id,labels);return 'yarns';
  }
  default:throw Object.assign(Error('Nieznana operacja.'),{status:400});
 }
}
module.exports={render,save,sources};
