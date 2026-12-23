'use strict';
const O=require('./yarn-order-support');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const field=(label,key,value='',type='text')=>
 `<label>${esc(label)}<input type="${type}" name="${key}" value="${esc(value)}"></label>`;
function sources(db){
 const names=new Map();
 const add=v=>{if(typeof v==='string'&&v.trim()&&!names.has(O.norm(v)))names.set(O.norm(v),v.trim());};
 for(const table of ['yw_stock','yw_orders','yw_deliveries'])for(const row of db.prepare(`SELECT data FROM ${table}`).all()){
  try{add(JSON.parse(row.data).yarn);}catch{}
 }
 for(const y of db.prepare('SELECT label FROM yw_yarns ORDER BY label').all())add(y.label);
 for(const a of db.prepare('SELECT label FROM yw_yarn_aliases').all())add(a.label);
 return [...names.values()].sort((a,b)=>a.localeCompare(b,'pl'));
}
function render(db,base,csrf,section){
 const tabs=[['suppliers','Dostawcy'],['delivery','Dane zamawiającego i dostawy'],['yarns','Przędze wzorcowe'],['links','Powiązania nazw']];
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
 }else if(section==='delivery'){
  const d=O.profile(db);
  body=`<section class="panel padded"><h2>Domyślne dane na zamówieniu</h2>${form('profile',
   [['Firma','buyerCompany'],['Adres zamawiającego','buyerAddress'],['Telefon','buyerPhone'],['E-mail','buyerEmail'],['NIP','buyerTax'],['Nazwa miejsca dostawy','deliveryName'],['Adres dostawy','deliveryAddress'],['Kontakt magazynu','deliveryContact'],['Godziny pracy magazynu','deliveryHours']].map(([l,k])=>field(l,k,d[k])).join(''),'Zapisz dane')}</section>`;
 }else if(section==='yarns'){
  body=`<section class="panel padded"><h2>Nowa przędza wzorcowa</h2>${form('yarn',field('Pełna, standardowa nazwa','yarn'),'Dodaj przędzę')}</section><section class="panel padded"><h2>Kartoteka wzorcowa</h2><ul>${O.yarnCatalog(db).map(y=>`<li>${esc(y.label)}</li>`).join('')}</ul></section>`;
 }else{
  const catalog=O.yarnCatalog(db);
  const rows=sources(db).map(label=>{
   const y=O.findYarn(db,label),alias=db.prepare('SELECT 1 FROM yw_yarn_aliases WHERE alias_key=?').get(O.norm(label));
   const options=`<option value="">Bez ręcznego powiązania</option>`+catalog.map(c=>`<option value="${c.id}" ${alias&&c.id===y?.id?'selected':''}>${esc(c.label)}</option>`).join('');
   return `<tr><td>${esc(label)}</td><td><form method="post" action="${base}/settings" class="yw-form"><input type="hidden" name="csrf" value="${esc(csrf)}"><input type="hidden" name="action" value="link"><input type="hidden" name="label" value="${esc(label)}"><select name="yarn_id" aria-label="Przędza wzorcowa">${options}</select><button class="button">Zapisz</button></form></td></tr>`;
  });
  body=`<p>Przypisz zapisy z magazynu do przędzy wzorcowej. Nazwy na historycznych przyjęciach pozostaną bez zmian.</p><div class="panel scroll"><table class="listing compact yw-list"><thead><tr><th>Nazwa źródłowa</th><th>Przędza wzorcowa</th></tr></thead><tbody>${rows.join('')||'<tr><td colspan="2">Brak nazw źródłowych.</td></tr>'}</tbody></table></div>`;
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
  case 'link':O.linkYarn(db,f.label,f.yarn_id);return 'links';
  default:throw Object.assign(Error('Nieznana operacja.'),{status:400});
 }
}
module.exports={render,save,sources};
