'use strict';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths={
 send:'<path d="M3 9l9-5 9 5v10l-9 5-9-5zM3 9l9 5 9-5M12 14v10M12 2v7m-3-3 3 3 3-3"/>',
 edit:'<path d="M4 20l4-1 12-12-3-3L5 16zM14 7l3 3"/>',
 delete:'<path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>'
};
function button(action,label,data,caption=''){
 return '<button type="button" class="'+(caption?'button yw-delivery-edit':'yw-icon-button')+'" data-yw-stock-action="'+action+'" data-yw-stock="'+esc(JSON.stringify(data))+'" title="'+esc(label)+'" aria-label="'+esc(label)+'"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[action]+'</svg>'+esc(caption)+'</button>';
}
function data(s,deliveryId){return {id:s.id,delivery_id:deliveryId||'',yarn:s.yarn,supplier:s.supplier,owner:s.owner,lot:s.lot,kind:s.kind,package_kind:s.package_kind,qty:s.qty,kg:s.kg,available_qty:s.available_qty,available_kg:s.available_kg,threads:s.threads,size:s.size,meters:s.meters,date:s.date,location:s.location,note:s.note};}
function stockButtons(s){return '<div class="yw-actions">'+button('send','Wyślij do snucia / na maszynę',data(s))+button('delete','Usuń ze stanu',data(s))+'</div>';}
function editButton(s,deliveryId,entry={}){return button('edit','Edytuj dostawę',{...data(s,deliveryId),wz:entry.wz,price_value:entry.price_value,currency:entry.currency},'Edytuj');}
function dialogs(base,csrf,today){
 const field=(label,name,type='text',extra='')=>'<label>'+label+'<input name="'+name+'" type="'+type+'" '+extra+'></label>';
 const head=title=>'<div class="yw-dialog-head"><div><span class="eyebrow">MAGAZYN PRZĘDZY</span><h2>'+title+'</h2></div><button type="button" data-stock-close aria-label="Zamknij">×</button></div>';
 const start=action=>'<form method="post" action="'+base+'/'+action+'"><input type="hidden" name="csrf" value="'+esc(csrf)+'"><input type="hidden" name="id"><input type="hidden" name="stock_id"><input type="hidden" name="delivery_id">';
 const end=label=>'<div class="yw-dialog-actions"><button type="button" data-stock-close>Anuluj</button><button class="primary">'+label+'</button></div></form></dialog>';
 return '<link rel="stylesheet" href="/static/yarn-orders.css"><script defer src="/static/yarn-stock-actions.js"></script>'+
 '<dialog class="form-dialog yw-small-dialog" data-stock-dialog="send">'+head('Wydanie przędzy')+start('move')+
 '<input type="hidden" name="type" value="wydanie"><p data-stock-description></p><label>Rodzaj wydania<select name="purpose"><option value="Snucie">Snucie</option><option value="Osnowy">Na maszynę</option></select></label>'+
 field('Ilość','qty','number','min="1" step="1" required')+field('Rzeczywista masa [kg]','kg','number','min="0.001" step="any" required')+field('Data','date','date','value="'+esc(today)+'" required')+field('Przeznaczenie','destination')+field('Uwagi','note')+end('Wydaj')+
 '<dialog class="form-dialog yw-small-dialog" data-stock-dialog="edit">'+head('Popraw przyjęcie')+start('edit-stock')+
 field('Przędza','yarn','text','required')+field('Dostawca','supplier')+field('Właściciel','owner')+field('LOT','lot')+
 '<label>Rodzaj<select name="kind"><option value="tarczówki">beam</option><option value="kopsy">cone</option><option value="container">container</option></select></label>'+
 field('Ilość','qty','number','min="1" step="1" required')+field('Masa [kg]','kg','number','min="0.001" step="any" required')+
 field('Data','date','date','required')+field('Miejsce','location')+field('Liczba nici','threads')+field('Rozmiar','size')+field('Metry','meters')+field('Uwagi','note')+
 '<div data-delivery-only hidden>'+field('WZ','wz')+field('Cena za 1 kg','price_value')+'<label>Waluta<select name="currency"><option value="">Wybierz</option><option>EUR</option><option>PLN</option><option>USD</option><option>GBP</option></select></label></div>'+end('Zapisz korektę')+
 '<dialog class="form-dialog yw-small-dialog" data-stock-dialog="delete">'+head('Usuń ze stanu')+start('delete-stock')+
 '<p data-stock-description></p><p>Partia zniknie ze stanów i dostaw. Powiązane zamówienie zostanie przeliczone. Historia pozostanie w bazie.</p><input type="hidden" name="confirm" value="1">'+end('Potwierdź usunięcie');
}
module.exports={stockButtons,editButton,dialogs};
