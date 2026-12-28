'use strict';
const {randomUUID}=require('node:crypto');
const {wholeLabel}=require('./yarn-counts');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths={
 send:'<path d="M3 9l9-5 9 5v10l-9 5-9-5zM3 9l9 5 9-5M12 14v10M12 2v7m-3-3 3 3 3-3"/>',
 edit:'<path d="M4 20l4-1 12-12-3-3L5 16zM14 7l3 3"/>',
 delete:'<path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>'
};
function button(action,label,data,caption=''){
 return '<button type="button" class="'+(caption?'button yw-delivery-edit':'yw-icon-button')+'" data-yw-stock-action="'+action+'" data-yw-stock="'+esc(JSON.stringify(data))+'" title="'+esc(label)+'" aria-label="'+esc(label)+'"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[action]+'</svg>'+esc(caption)+'</button>';
}
function data(s,deliveryId){return {id:s.id,version:s.version,delivery_id:deliveryId||'',yarn:s.yarn,supplier:s.supplier,owner:s.owner,lot:s.lot,kind:s.kind,package_kind:s.package_kind,qty:s.qty,kg:s.kg,available_qty:s.available_qty,available_kg:s.available_kg,threads:wholeLabel(s.threads),size:s.size,meters:wholeLabel(s.meters),date:s.date,location:s.location,note:s.note};}
function stockButtons(s){return '<div class="yw-actions">'+button('send','Wyślij do snucia / na maszynę',data(s))+button('edit','Edytuj stan',{...data(s),edit_scope:'stock'})+button('delete','Usuń ze stanu',data(s))+'</div>';}
function editButton(s,deliveryId,entry={},deliveryVersion=''){return button('edit','Edytuj dostawę',{...data(s,deliveryId),delivery_version:deliveryVersion,wz:entry.wz,price_value:entry.price_value,currency:entry.currency},'Edytuj');}
function dialogs(base,csrf,today,suggestions={}){
 const field=(label,name,type='text',extra='')=>'<label>'+label+'<input name="'+name+'" type="'+type+'" '+extra+'></label>';
 const head=title=>'<div class="yw-dialog-head" data-dialog-drag-handle><div><span class="eyebrow">MAGAZYN PRZĘDZY</span><h2>'+title+'</h2></div><button type="button" data-stock-close aria-label="Zamknij">×</button></div>';
 const start=action=>'<form method="post" action="'+base+'/'+action+'"><input type="hidden" name="csrf" value="'+esc(csrf)+'"><input type="hidden" name="id">'+(action==='move'?'':'<input type="hidden" name="stock_id">')+'<input type="hidden" name="delivery_id"><input type="hidden" name="version"><input type="hidden" name="delivery_version">';
 const end=label=>'<div class="yw-dialog-actions"><button type="button" data-stock-close>Anuluj</button><button class="primary">'+label+'</button></div></form></dialog>';
 const input=(name,label,type='text',extra='')=>'<input name="'+name+'" type="'+type+'" aria-label="'+esc(label)+'" '+extra+'>';
 const row=(label,control,extra='')=>'<tr '+extra+'><th scope="row">'+esc(label)+'</th><td>'+control+'</td></tr>';
 const list=(id,values)=>'<datalist id="'+id+'">'+(values||[]).map(v=>'<option value="'+esc(v)+'"></option>').join('')+'</datalist>';
 return '<link rel="stylesheet" href="/static/yarn-orders.css"><script defer src="/static/yarn-stock-actions.js"></script>'+
 '<dialog class="form-dialog yw-order-dialog yw-receipt-dialog" data-draggable-dialog data-stock-dialog="send">'+head('Wydanie do snucia / na maszynę')+start('move')+
 '<input type="hidden" name="submission_token" value="'+randomUUID()+'">'+
 '<input type="hidden" name="type" value="wydanie"><textarea hidden data-issue-stock-data>'+esc(JSON.stringify((suggestions.stock||[]).map(s=>data(s))))+'</textarea>'+
 '<table class="yw-receipt-compare"><thead><tr><th>Parametr</th><th>Dane wydania</th></tr></thead><tbody>'+
 row('Właściciel','<select name="owner_filter" aria-label="Właściciel"></select>')+
 row('Szukaj artykułu','<input type="search" data-issue-search placeholder="np. PES 167" autocomplete="off" aria-label="Szukaj artykułu"><small data-issue-count aria-live="polite"></small>')+
 row('Dostępne partie','<input type="hidden" name="stock_id"><div class="yw-issue-lots" data-issue-lots role="group" aria-label="Dostępne partie"></div>')+
 row('Dostępny stan','<output data-issue-available>—</output>')+
 row('Rodzaj wydania','<select name="purpose" aria-label="Rodzaj wydania"><option value="Snucie">Snucie</option><option value="Osnowy">Na maszynę</option></select>')+
 row('Ilość',input('qty','Ilość','number','min="1" step="1" required'))+
 row('Rzeczywista masa [kg]',input('kg','Rzeczywista masa [kg]','number','min="0.001" step="any" required'))+
 row('Data',input('date','Data','date','value="'+esc(today)+'" required'))+
 row('Przeznaczenie',input('destination','Przeznaczenie'))+row('Uwagi','<textarea name="note" aria-label="Uwagi" rows="2"></textarea>')+
 '</tbody></table>'+end('Wydaj')+
 '<dialog class="form-dialog yw-order-dialog yw-receipt-dialog" data-draggable-dialog data-stock-dialog="edit">'+head('Korekta dostawy')+start('edit-stock')+
 '<input type="hidden" name="edit_scope" value="">'+
 '<table class="yw-receipt-compare"><thead><tr><th>Parametr</th><th>Dane dostawy</th></tr></thead><tbody>'+
 row('Dostawca',input('supplier','Dostawca','text','list="yw-edit-suppliers" autocomplete="off"'))+
 row('Przędza',input('yarn','Przędza','text','list="yw-edit-yarns" required'))+
 row('Właściciel',input('owner','Właściciel','text','list="yw-edit-owners"'))+
 row('Rodzaj','<select name="kind" aria-label="Rodzaj"><option value="tarczówki">beam</option><option value="kopsy">cone</option><option value="container">container</option></select>')+
 row('Ilość',input('qty','Ilość','number','min="1" step="1" required'))+
 row('Masa łączna [kg]',input('kg','Masa łączna [kg]','number','min="0.001" step="any" required'))+
 row('Waga jednej sztuki','<output data-edit-unit>—</output>')+
 row('Rozmiar',input('size','Rozmiar','text','list="yw-edit-sizes"'),'data-edit-beam')+
 row('Ends',input('threads','Ends','text','inputmode="numeric" pattern="[0-9]+([.,]0+)?" title="Ends musi być liczbą całkowitą"'),'data-edit-beam')+
 row('Liczba metrów',input('meters','Liczba metrów'),'data-edit-beam')+
 '</tbody><tbody data-delivery-only hidden>'+row('WZ',input('wz','WZ'))+
 row('Cena za 1 kg','<div class="yw-pair">'+input('price_value','Cena za 1 kg','text','inputmode="decimal"')+'<select name="currency" aria-label="Waluta"><option value="">Wybierz</option><option>EUR</option><option>PLN</option><option>USD</option><option>GBP</option></select></div>')+
 '</tbody><tbody>'+row('LOT',input('lot','LOT'))+row('Miejsce magazynowe',input('location','Miejsce magazynowe'))+
 row('Data przyjęcia',input('date','Data przyjęcia','date','required'))+
 row('Uwagi','<textarea name="note" aria-label="Uwagi" rows="2"></textarea>')+'</tbody></table>'+
 list('yw-edit-suppliers',suggestions.suppliers)+list('yw-edit-yarns',suggestions.yarns)+list('yw-edit-owners',suggestions.owners)+list('yw-edit-sizes',['21x21','30x21','21x42','30x42'])+end('Zapisz korektę')+
 '<dialog class="form-dialog yw-small-dialog" data-stock-dialog="delete">'+head('Usuń ze stanu')+start('delete-stock')+
 '<p data-stock-description></p><p>Partia zniknie ze stanów i dostaw. Powiązane zamówienie zostanie przeliczone. Historia pozostanie w bazie.</p><input type="hidden" name="confirm" value="1">'+end('Potwierdź usunięcie');
}
module.exports={stockButtons,editButton,dialogs};
