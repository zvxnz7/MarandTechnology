'use strict';
const {randomUUID}=require('node:crypto');
const Orders=require('./yarn-order-support');
const Counts=require('./yarn-counts');
const Owners=require('./yarn-owners');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function render(db,base,csrf,orders,today,initial={}){
 const ownerOptions=[];
 const ownerKeys=new Set();
 for(const value of Owners.names(initial.owners||[])){
  const label=String(value||'').trim(),key=label.toLocaleLowerCase('pl');
  if(label&&!ownerKeys.has(key)){ownerKeys.add(key);ownerOptions.push(label);}
 }
 const catalog=db?Orders.yarnCatalog(db).map(y=>y.label):[];
 const suppliers=db?db.prepare('SELECT name FROM yw_suppliers WHERE active=1 ORDER BY name').all().map(s=>s.name):[];
 const standard=v=>{const y=db&&Orders.findYarn(db,v);return y?.is_standard?y.label:'';};
 const open=orders.filter(o=>['open','partial'].includes(o.status)).map(o=>({id:o.id,number:o.number,yarn:standard(o.yarn),supplier:o.supplier,owner:o.owner||o.buyerCompany||'',price_value:o.price_value??String(o.price||'').match(/\d+(?:[.,]\d+)?/)?.[0]??'',currency:o.currency||String(o.price||'').match(/EUR|PLN|USD|GBP/i)?.[0]?.toUpperCase()||'EUR',schedule:(o.schedule||[]).map(s=>({...s,threads:Counts.wholeLabel(s.threads),meters:Counts.wholeLabel(s.meters)})),orderedKg:o.orderedKg,receivedQty:Orders.receivedQty(db,o.id),receivedKg:Orders.receivedKg(db,o.id)}));
 const field=(label,name,value='',type='text',extra='')=>'<label>'+esc(label)+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+extra+'></label>';
 const select=(label,name,options)=>'<label>'+esc(label)+'<select name="'+name+'">'+options.map(([v,l])=>'<option value="'+esc(v)+'">'+esc(l)+'</option>').join('')+'</select></label>';
 return '<link rel="stylesheet" href="/static/yarn-orders.css"><script defer src="/static/yarn-receipt.js"></script>'+
 '<dialog class="form-dialog yw-order-dialog yw-receipt-dialog" data-draggable-dialog data-yw-receipt-dialog data-initial-order="'+esc(initial.order||'')+'" data-initial-owner="'+esc(initial.owner||'Marand')+'" data-auto-open="'+(initial.open?'1':'')+'">'+
 '<div class="yw-dialog-head" data-dialog-drag-handle><div><span class="eyebrow">MAGAZYN PRZĘDZY</span><h2>Przyjmij dostawę</h2><p class="muted" data-receipt-subtitle>Przyjęcie bez zamówienia</p></div><button type="button" class="yw-close" data-close-receipt aria-label="Zamknij">×</button></div>'+
 '<form method="post" action="'+base+'/receive" data-receipt-form><input type="hidden" name="csrf" value="'+esc(csrf)+'"><input type="hidden" name="submission_token" value="'+randomUUID()+'"><input type="hidden" name="return_tab" value="'+(['deliveries','moves'].includes(initial.tab)?initial.tab:'stock')+'">'+
 '<textarea hidden data-receipt-orders>'+esc(JSON.stringify(open))+'</textarea>'+
 '<datalist id="yw-receipt-suppliers">'+suppliers.map(s=>'<option value="'+esc(s)+'"></option>').join('')+'</datalist>'+
 '<div class="yw-receipt-fields">'+select('Zamówienie','order_id',[['','Bez zamówienia'],...open.map(o=>[o.id,o.number+' · '+o.supplier+' · '+o.yarn])])+select('Właściciel','owner',[...ownerOptions.map(o=>[o,o]),['__new__','+ Dodaj właściciela']])+
 '<div data-new-owner hidden>'+field('Nowy właściciel','owner_new')+'</div></div>'+
 '<table class="yw-receipt-compare"><thead><tr><th>Parametr</th><th data-ordered-head>Zamówiono</th><th>Przyjęto</th></tr></thead><tbody>'+
 '<tr><th>Dostawca</th><td data-ordered="supplier">—</td><td>'+field('Dostawca','supplier','','text','list="yw-receipt-suppliers" autocomplete="off"')+'</td></tr>'+
 '<tr><th>Przędza</th><td data-ordered="yarn">—</td><td><div class="yw-yarn-choice"><label>Przędza<select name="yarn" required><option value="">Wybierz wzorzec</option>'+catalog.map(y=>'<option value="'+esc(y)+'">'+esc(y)+'</option>').join('')+'</select></label><button type="button" class="button" data-receipt-add-yarn>+ Dodaj</button></div></td></tr>'+
 '<tr><th>Rodzaj</th><td data-ordered="kind">—</td><td>'+select('Rodzaj','kind',[['beam','beams'],['cone','cones'],['container','containers']])+'</td></tr>'+
 '<tr data-container-row hidden><th>Liczba kontenerów</th><td data-ordered="containers">—</td><td>'+field('Liczba kontenerów','container_qty','','number','min="1" step="1"')+'</td></tr>'+
 '<tr><th data-qty-label>Liczba sztuk</th><td data-ordered="qty">—</td><td>'+field('Liczba sztuk','qty','','number','min="1" step="1" required')+'</td></tr>'+
 '<tr data-beam-row><th>Rozmiar tarczówki</th><td data-ordered="size">—</td><td>'+select('Rozmiar tarczówki','size',[['','Wybierz'],...['21x21','30x21','21x42','30x42'].map(x=>[x,x])])+'</td></tr>'+
 '<tr data-beam-row><th>Ends / metry</th><td data-ordered="threads_meters">—</td><td><div class="yw-pair">'+field('Ends','threads','text','inputmode="numeric" pattern="[0-9]+([.,]0+)?" title="Ends musi być liczbą całkowitą"')+field('Liczba metrów','meters')+'</div></td></tr>'+
 '<tr><th>Masa łączna [kg]</th><td data-ordered="kg">—</td><td>'+field('Masa łączna [kg]','kg','','number','min="0.001" step="any" required')+'</td></tr>'+
 '<tr data-price-row><th>Cena za 1 kg</th><td data-ordered="price">—</td><td><div class="yw-pair">'+field('Cena','price_value','','text','inputmode="decimal"')+select('Waluta','currency',[['EUR','EUR'],['PLN','PLN'],['USD','USD']])+'</div></td></tr>'+
 '<tr><th>Waga jednej sztuki</th><td data-ordered="unit">—</td><td><output data-unit-weight>—</output></td></tr></tbody></table>'+
 '<div class="yw-receipt-hint" data-check-result role="status" aria-live="polite"></div>'+
 '<div class="yw-receipt-fields">'+field('LOT *','lot','','text','required')+field('Miejsce magazynowe','location')+field('Data przyjęcia','date',today,'date','required')+field('WZ','wz')+'</div>'+
 '<label>Uwagi<textarea name="note" rows="2"></textarea></label>'+
 '<label data-complete-order hidden><input type="checkbox" name="complete" value="1"> Całe zamówienie dostarczone</label>'+
 '<div class="yw-nok-box" data-nok-box hidden><label>Opis NOK<textarea name="nok_comment" rows="2" maxlength="3000"></textarea></label></div>'+
 '<div class="yw-dialog-actions"><button type="button" data-close-receipt>Anuluj</button><button type="button" data-toggle-nok aria-expanded="false">Zgłoś NOK</button><input type="hidden" name="report_nok" value="0"><button class="primary" data-save-receipt>Przyjmij dostawę</button></div></form></dialog>'+
 '<dialog class="form-dialog yw-small-dialog" data-receipt-yarn-dialog><div class="yw-dialog-head"><h2>Dodaj przędzę wzorcową</h2><button type="button" data-receipt-yarn-close aria-label="Zamknij">×</button></div><form data-receipt-yarn-form><input type="hidden" name="csrf" value="'+esc(csrf)+'">'+field('Nazwa przędzy','yarn','','text','required')+'<p data-receipt-yarn-message role="status"></p><div class="yw-dialog-actions"><button type="button" data-receipt-yarn-close>Anuluj</button><button class="primary">Dodaj do kartoteki</button></div></form></dialog>';
}
module.exports={render};
