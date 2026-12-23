'use strict';
const {randomUUID}=require('node:crypto');
const Orders=require('./yarn-order-support');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function render(db,base,csrf,orders,today,initial={}){
 const open=orders.filter(o=>['open','partial'].includes(o.status)).map(o=>({id:o.id,number:o.number,yarn:o.yarn,supplier:o.supplier,price_value:o.price_value??String(o.price||'').match(/\d+(?:[.,]\d+)?/)?.[0]??'',currency:o.currency||String(o.price||'').match(/EUR|PLN|USD|GBP/i)?.[0]?.toUpperCase()||'EUR',schedule:o.schedule||[],receivedQty:Orders.receivedQty(db,o.id),receivedKg:Orders.receivedKg(db,o.id)}));
 const field=(label,name,value='',type='text',extra='')=>`<label>${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
 const select=(label,name,options)=>`<label>${esc(label)}<select name="${name}">${options.map(([v,l])=>`<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select></label>`;
 return `<link rel="stylesheet" href="/static/yarn-orders.css"><script defer src="/static/yarn-receipt.js"></script>
 <dialog class="form-dialog yw-order-dialog" data-yw-receipt-dialog data-initial-order="${esc(initial.order||'')}" data-initial-owner="${esc(initial.owner||'Marand')}" data-auto-open="${initial.open?'1':''}">
 <div class="yw-dialog-head"><div><span class="eyebrow">MAGAZYN PRZĘDZY</span><h2>Przyjmij dostawę</h2></div><button type="button" class="yw-close" data-close-receipt aria-label="Zamknij">×</button></div>
 <form method="post" action="${base}/receive" data-receipt-form><input type="hidden" name="csrf" value="${esc(csrf)}"><input type="hidden" name="submission_token" value="${randomUUID()}">
 <textarea hidden data-receipt-orders>${esc(JSON.stringify(open))}</textarea>
 <div class="yw-order-grid"><section><h3>Dostawa</h3>${select('Zamówienie','order_id',[['','Bez zamówienia'],...open.map(o=>[o.id,o.number+' · '+o.supplier+' · '+o.yarn])])}
 ${field('Właściciel','owner','Marand','text','list="yw-receipt-owners" required')}<datalist id="yw-receipt-owners"><option value="Marand"></option><option value="Baltex"></option>${(initial.owners||[]).map(o=>`<option value="${esc(o)}"></option>`).join('')}</datalist>${field('Dostawca','supplier')}${field('Przędza','yarn','','text','required')}${field('Data przyjęcia','date',today,'date','required')}${field('WZ','wz')}</section>
 <section><h3>Przędza i ilość</h3>${select('Rodzaj','kind',[['tarczówki','beam'],['kopsy','cone']])}${field('Liczba sztuk','qty','','number','min="1" step="1" required')}${field('Rzeczywista masa kg','kg','','number','min="0.001" step="any" required')}
 ${field('LOT (opcjonalnie)','lot')}${field('Ilość nici','threads')}${field('Rozmiar','size')}${field('Metry','meters')}${field('Miejsce magazynowe','location')}</section>
 <section><h3>Cena za 1 kg</h3>${field('Cena','price_value','','text','inputmode="decimal"')}${select('Waluta','currency',[['EUR','EUR'],['PLN','PLN'],['USD','USD'],['GBP','GBP']])}</section></div>
 <label>Uwagi<textarea name="note" rows="2"></textarea></label>
 <section class="panel padded" data-receipt-check hidden><h3>Kontrola względem zamówienia</h3><div data-check-result role="status" aria-live="polite"></div>
 <label data-confirm-differences hidden><input type="checkbox" name="confirm_differences" value="1"> Potwierdzam przyjęcie mimo wskazanych różnic</label>
 <label data-complete-order hidden><input type="checkbox" name="complete" value="1"> Całe zamówienie dostarczone</label></section>
 <div class="yw-dialog-actions"><button type="button" data-close-receipt>Anuluj</button><button class="primary" data-save-receipt>Przyjmij dostawę</button></div></form></dialog>`;
}
module.exports={render};
