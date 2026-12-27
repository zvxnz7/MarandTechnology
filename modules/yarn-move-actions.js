'use strict';
function version(move){
 const fields=['id','stock_id','type','qty','kg','date','destination','note','cancelled','user_id','purpose','source_key','history_data'];
 return require('node:crypto').createHash('sha256').update(JSON.stringify(fields.map(k=>move[k]??null))).digest('hex');
}
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icons={edit:'<path d="M4 20l4-1 12-12-3-3L5 16zM14 7l3 3"/>',delete:'<path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>'};
function buttons(move,stock){
 const payload=esc(JSON.stringify({...move,version:version(move),yarn:stock.yarn,lot:stock.lot,owner:stock.owner}));
 return '<div class="yw-actions">'+[['edit','Edytuj wydanie'],['delete','Usuń wydanie']].map(([key,label])=>
 '<button type="button" class="yw-icon-button" data-move-action="'+key+'" data-move="'+payload+'" title="'+label+'" aria-label="'+label+'"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[key]+'</svg></button>').join('')+'</div>';
}
function dialogs(base,csrf,owners=[]){
 const head=label=>'<div class="yw-dialog-head" data-dialog-drag-handle><h2>'+label+'</h2><button type="button" data-move-close aria-label="Zamknij">×</button></div>';
 const start=action=>'<form method="post" action="'+base+'/'+action+'"><input type="hidden" name="csrf" value="'+esc(csrf)+'"><input type="hidden" name="id"><input type="hidden" name="version">';
 const field=(label,name,type='text',extra='')=>'<label>'+label+'<input name="'+name+'" type="'+type+'" '+extra+'></label>';
 const end=label=>'<div class="yw-dialog-actions"><button type="button" data-move-close>Anuluj</button><button class="primary">'+label+'</button></div></form></dialog>';
 return '<script defer src="/static/yarn-move-actions.js"></script>'+
 '<dialog class="form-dialog yw-order-dialog yw-receipt-dialog" data-draggable-dialog data-move-dialog="edit">'+head('Edytuj wydanie')+start('edit-move')+
 '<p data-move-description></p>'+field('Ilość','qty','number','min="1" step="1" required')+field('Masa [kg]','kg','number','min="0.001" step="any" required')+
 field('Data','date','date','required')+'<label data-move-owner hidden>Właściciel<select name="owner"><option value="">Nie podano</option>'+owners.map(o=>'<option value="'+esc(o)+'">'+esc(o)+'</option>').join('')+'</select></label>'+
 '<label>Rodzaj wydania<select name="purpose"><option value="Snucie">Snucie</option><option value="Osnowy">Na maszynę</option></select></label>'+
 field('Przeznaczenie','destination')+field('Uwagi','note')+end('Zapisz korektę')+
 '<dialog class="form-dialog yw-small-dialog" data-move-dialog="delete">'+head('Usuń wydanie')+start('cancel-move')+
 '<p data-move-description></p><p>Stan magazynowy zostanie przeliczony. Jeśli wydanie należy do planu, jego realizacja zostanie przeliczona, a zakończony plan zostanie wznowiony. Historia operacji pozostanie w bazie.</p>'+end('Potwierdź usunięcie');
}
module.exports={buttons,dialogs,version};
