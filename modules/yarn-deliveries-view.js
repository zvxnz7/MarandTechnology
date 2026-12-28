'use strict';
const Owners=require('./yarn-owners');
function dateParts(value){
 const s=String(value||''),iso=s.match(/^(\d{4})-(\d{2})/),local=s.match(/^\d{2}[./-](\d{2})[./-](\d{4})/);
 return iso?[iso[1],iso[2]]:local?[local[2],local[1]]:['',''];
}
function render({db,base,all,table,post,esc,fmt,Colors,StockActions,currentYear}){
 const deliveries=db.prepare("SELECT * FROM yw_deliveries WHERE coalesce(json_extract(data,'$.voided_at'),'')=''").all().map(d=>({...d,entry:JSON.parse(d.data)}));
 deliveries.sort((a,b)=>dateParts(b.entry.date).join('').localeCompare(dateParts(a.entry.date).join(''))||String(b.entry.date||'').localeCompare(String(a.entry.date||''))||b.id-a.id);
 const years=[...new Set([currentYear,...deliveries.map(d=>dateParts(d.entry.date)[0])].filter(Boolean))].sort().reverse();
 const months=Array.from({length:12},(_,i)=>[String(i+1).padStart(2,'0'),new Intl.DateTimeFormat('pl-PL',{month:'long',timeZone:'UTC'}).format(new Date(Date.UTC(2026,i,1)))]);
 const filter=(label,key,items,selected)=>'<label>'+label+'<select data-delivery-filter="'+key+'"><option value="">Wszystkie</option>'+items.map(([v,l])=>'<option value="'+esc(v)+'"'+(v===selected?' selected':'')+'>'+esc(l)+'</option>').join('')+'</select></label>';
 return '<div class="yw-order-toolbar"><button type="button" class="primary" data-open-receipt>+ Przyjmij dostawę</button></div>'+
 '<div class="yw-form yw-delivery-filters" data-delivery-filters>'+filter('Rok','year',years.map(y=>[y,y]),currentYear)+filter('Miesiąc','month',months)+'</div><script defer src="/static/yarn-delivery-filters.js"></script>'+
 table(['Data','Dostawca','Właściciel','Przędza','LOT','Szt.','Kg','WZ','Status',''],deliveries.map(d=>{
  const a=d.entry,s=all.find(s=>s.id===a.stock_id),[year,month]=dateParts(a.date);
  return '<tr data-delivery-row data-year="'+esc(year)+'" data-month="'+esc(month)+'"'+(currentYear&&year!==currentYear?' hidden':'')+'>'+
   [esc(a.date),esc(a.supplier),Owners.badge(a.owner||'Marand'),esc(a.yarn),Colors.lotBadge(a.lot),esc(a.qty||a.quantity),a.kg?esc(fmt(a.kg)):'',esc(a.wz),esc(d.review+(a.differences?.length?' · '+a.differences.join('; '):''))].map(v=>'<td>'+v+'</td>').join('')+
   '<td><div class="yw-actions">'+StockActions.editButton(s||{...a,id:''},d.id,a,require('node:crypto').createHash('sha256').update(JSON.stringify([undefined,undefined,undefined,undefined,undefined,undefined,d.id,d.data])).digest('hex'))+(d.review==='Do sprawdzenia'?post('review','<input type="hidden" name="id" value="'+d.id+'">','Potwierdź'):'')+'</div></td></tr>';
 }));
}
module.exports={render,dateParts};
