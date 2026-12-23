'use strict';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const date=v=>/^\d{4}-\d\d-\d\d$/.test(v||'')?v.split('-').reverse().join('.'):v||'';
function render(o){
 const schedule=Array.isArray(o.schedule)&&o.schedule.length?o.schedule:[{legacy:o.quantity,eta:o.eta}];
 const box=(title,name,fields)=>`<section class="box"><h2>${title}</h2><strong>${esc(name)}</strong><dl>${fields.map(([k,v])=>`<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl></section>`;
 const rows=schedule.map((s,i)=>`<tr><td>${i+1}</td><td>${esc(i===0?o.yarn:'')}</td><td>${esc(s.legacy||[s.packages?s.packages+' '+s.kind:'',s.size,s.kg==null||s.kg===''?'':s.kg+' kg'].filter(Boolean).join(' · '))}</td><td>${esc(i===0?o.price:'')}</td><td>${esc([s.info,date(s.eta)].filter(Boolean).join(' · '))}</td></tr>`).join('');
 const dates=[...new Set(schedule.map(s=>date(s.eta)).filter(Boolean))].join(' · ');
 const stamp=new Intl.DateTimeFormat('pl-PL',{timeZone:'Europe/Warsaw',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date());
 return `<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Zamówienie ${esc(o.number)}</title>
 <style>
 *{box-sizing:border-box}body{font:12pt Arial,sans-serif;color:#111;max-width:175mm;margin:12mm auto}header img{width:85mm;height:auto}
 .bar,h2,th{background:#d9d9d9;print-color-adjust:exact;-webkit-print-color-adjust:exact}.bar{display:flex;justify-content:space-between;align-items:center;padding:3mm;margin:5mm 0}
 .parties{display:grid;grid-template-columns:1fr 1fr;gap:5mm}.box{border:1px solid #444;margin:0 0 5mm;break-inside:avoid}
 h2{font-size:11pt;margin:0 0 2mm;padding:1.5mm;text-align:center}.box>strong{display:block;text-align:center}.box dl{display:grid;grid-template-columns:auto 1fr;gap:1mm 3mm;margin:2mm 3mm;font-size:10pt}dd{margin:0;overflow-wrap:anywhere}
 table{width:100%;border-collapse:collapse;font-size:10pt}th,td{border:1px solid #444;padding:2mm;text-align:center;overflow-wrap:anywhere}tr{break-inside:avoid}thead{display:table-header-group}
 .notes{white-space:pre-wrap;overflow-wrap:anywhere}.buyer{text-align:right;margin:10mm 0}.footer{font-size:8pt;color:#555;text-align:right;margin-top:8mm}
 .controls{display:flex;gap:10px;margin-bottom:8mm}button{padding:8px 16px;cursor:pointer}
 @page{size:A4;margin:16mm 18mm}@media print{body{margin:0;max-width:none}.controls{display:none}}
 </style><script defer src="/static/yarn-order-print.js"></script></head><body>
 <div class="controls"><button type="button" data-print-order>Drukuj</button><button type="button" data-close-print>Zamknij</button></div>
 <header><img src="/static/technical-sheet-logo.jpeg" alt="MARAND"></header>
 <div class="bar"><strong>Zamówienie nr / Purchase no: ${esc(o.number)}${o.correction?' · K'+esc(o.correction):''}</strong><span>Data: ${esc(date(o.date))}</span></div>
 <div class="parties">${box('Zamawiający / Buyer',o.buyerCompany||'MARAND',[['Adres',o.buyerAddress],['Tel',o.buyerPhone],['E-mail',o.buyerEmail],['NIP',o.buyerTax]])}
 ${box('Dostawca / Supplier',o.contact||o.supplier,[['Adres',o.address||o.supplier],['Tel',o.phone],['E-mail',o.email],['NIP',o.tax]])}</div>
 ${box('Adres dostawy / Delivery address',o.deliveryName||'MARAND Produkcja',[['Adres',o.deliveryAddress],['Kontakt',o.deliveryContact],['Godziny',o.deliveryHours]])}
 <table><thead><tr><th>Lp</th><th>Artykuł / Article</th><th>Ilość / Quantity</th><th>Cena / Price</th><th>Info</th></tr></thead><tbody>${rows}</tbody></table>
 <p><strong>Termin dostawy / Requested delivery time</strong><br>${esc(dates||date(o.eta))}</p>
 <p class="notes"><strong>Uwagi / Additional information</strong><br>${esc(o.note)}</p>
 <div class="buyer">Zamawiający / Buyer<br><strong>${esc(o.buyerName)}</strong><br>${esc(o.buyerPhonePersonal)}<br>${esc(o.buyerEmailPersonal)}</div>
 <div class="footer">Wygenerowano w MarandTech® · ${esc(stamp)} · ${esc(o.generatedBy||'—')} · © Marand</div></body></html>`;
}
module.exports={render};
