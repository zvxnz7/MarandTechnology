'use strict';
const Orders=require('./yarn-order-support');
const Owners=require('./yarn-owners');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=v=>String(v||'').trim().toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l').replace(/\s+/g,' ');
function dateKey(value){
 const s=String(value||'').trim(),iso=s.match(/^(\d{4})-(\d{2})-(\d{2})/),local=s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})$/);
 const pad=v=>String(v).padStart(2,'0');
 const key=iso?iso[1]+'-'+iso[2]+'-'+iso[3]:local?(local[3].length===2?'20':'')+local[3]+'-'+pad(local[2])+'-'+pad(local[1]):'';
 return validDate(key)?key:'';
}
function validDate(s){return /^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;}
function periods(today){
 const [y,m]=today.split('-').map(Number),previous=new Date(Date.UTC(y,m-2,1)).toISOString().slice(0,7);
 const lastDay=month=>{const [yr,mo]=month.split('-').map(Number);return month+'-'+new Date(Date.UTC(yr,mo,0)).getUTCDate();};
 return {month:[today.slice(0,7)+'-01',lastDay(today.slice(0,7))],previous:[previous+'-01',lastDay(previous)],year:[y+'-01-01',y+'-12-31']};
}
function selectedPeriod(year,month){
 if(!/^\d{4}$/.test(year||'')||Number(year)<1900)return null;
 if(month==='all')return [year+'-01-01',year+'-12-31'];
 if(!/^(0[1-9]|1[0-2])$/.test(month||''))return null;
 const last=new Date(Date.UTC(Number(year),Number(month),0)).getUTCDate();
 return [year+'-'+month+'-01',year+'-'+month+'-'+last];
}
function build(db,query,today){
 const defaults=periods(today).month,period=selectedPeriod(query.get('period_year'),query.get('period_month'));
 const from=period?.[0]||query.get('from')||defaults[0],to=period?.[1]||query.get('to')||defaults[1];
 const owner=query.get('owner')||'',purpose=['Snucie','Osnowy'].includes(query.get('purpose'))?query.get('purpose'):'',search=query.get('q')||'';
 const error=!validDate(from)||!validDate(to)||from>to?'Podaj poprawny okres. Data „Od” musi być wcześniejsza lub równa dacie „Do”.':'';
 const records=db.prepare(`SELECT m.date,m.kg,m.purpose,m.stock_id,coalesce(s.data,m.history_data,'{}') data
  FROM yw_moves m LEFT JOIN yw_stock s ON s.id=m.stock_id WHERE m.type='wydanie' AND m.cancelled=0`).all();
 const owners=new Map(),groups=new Map(),labels=new Map();let total=0,count=0,undated=0;
 for(const r of records){
  let d;try{d=JSON.parse(r.data);}catch{d={};}
  const o=Owners.canonical(d.owner||(r.stock_id?'Marand':''))||'Nieznany';owners.set(Owners.key(o),o);
  const date=dateKey(r.date);if(!date){undated++;continue;}
  if(error||date<from||date>to||owner&&Owners.key(o)!==Owners.key(owner)||purpose&&(r.purpose||'Snucie')!==purpose)continue;
  const raw=String(d.yarn||'').trim(),key=norm(raw);
  if(!labels.has(key))labels.set(key,raw?(Orders.findYarn(db,raw)?.label||Orders.yarnLabel(raw)):'Nieznana przędza');
  const label=labels.get(key),groupKey=norm(label);
  if(search&&!norm(label+' '+raw).includes(norm(search)))continue;
  if(!groups.has(groupKey))groups.set(groupKey,{label,kg:0,count:0});
  const g=groups.get(groupKey);g.kg+=Number(r.kg)||0;g.count++;total+=Number(r.kg)||0;count++;
 }
 const years=[...new Set([today.slice(0,4),from.slice(0,4),to.slice(0,4),...records.map(r=>dateKey(r.date).slice(0,4))].filter(y=>/^\d{4}$/.test(y)))].sort().reverse();
 return {from,to,owner,purpose,search,error,years,owners:[...owners.values()].sort((a,b)=>a.localeCompare(b,'pl')),rows:[...groups.values()].sort((a,b)=>b.kg-a.kg||a.label.localeCompare(b.label,'pl')),total,count,undated};
}
const mass=n=>Number(n).toLocaleString('pl-PL',{minimumFractionDigits:1,maximumFractionDigits:1});
const url=(base,values)=>base+'?'+new URLSearchParams({tab:'moves',report:'1',...values}).toString();
function render(report,base,today){
 const r=report,p=periods(today),selected={from:r.from,to:r.to,owner:r.owner,purpose:r.purpose,q:r.search};
 const option=(v,l,cur)=>`<option value="${esc(v)}"${v===cur?' selected':''}>${esc(l)}</option>`;
 const year=r.from.slice(0,4)===r.to.slice(0,4)?r.from.slice(0,4):'';
 const fullYear=selectedPeriod(year,'all'),fullMonth=selectedPeriod(year,r.from.slice(5,7));
 const month=fullYear&&r.from===fullYear[0]&&r.to===fullYear[1]?'all':fullMonth&&r.from===fullMonth[0]&&r.to===fullMonth[1]?r.from.slice(5,7):'custom';
 const months=Array.from({length:12},(_,i)=>[String(i+1).padStart(2,'0'),new Intl.DateTimeFormat('pl-PL',{month:'long',timeZone:'UTC'}).format(new Date(Date.UTC(2026,i,1)))]);
 const shortcut=(label,range)=>`<a class="button" href="${esc(url(base,{...selected,from:range[0],to:range[1]}))}">${label}</a>`;
 return `<div class="yw-order-toolbar"><a class="button" href="${base}?tab=moves">← Wróć do wydań</a></div>
 <section class="panel padded"><h2>Raport wydań przędzy</h2><p>Rzeczywiste wydania w wybranym okresie. Zwroty i anulowane wydania nie są uwzględniane.</p>
 <div class="yw-report-shortcuts">${shortcut('Bieżący miesiąc',p.month)}${shortcut('Poprzedni miesiąc',p.previous)}${shortcut('Bieżący rok',p.year)}</div>
 <form class="yw-form" method="get" action="${base}" data-yarn-issue-report><input type="hidden" name="tab" value="moves"><input type="hidden" name="report" value="1">
 <label>Rok<select name="period_year" data-report-year>${option('','Własny zakres',year)}${r.years.map(y=>option(y,y,year)).join('')}</select></label>
 <label>Miesiąc<select name="period_month" data-report-month>${option('custom','Własny zakres',month)}${option('all','Cały rok',month)}${months.map(([v,l])=>option(v,l,month)).join('')}</select></label>
 <label>Od<input type="date" name="from" required value="${esc(r.from)}"></label><label>Do<input type="date" name="to" required value="${esc(r.to)}"></label>
 <label>Właściciel<select name="owner">${option('','Wszyscy',r.owner)}${r.owners.map(o=>option(o,o,r.owner)).join('')}</select></label>
 <label>Przeznaczenie<select name="purpose">${[['','Wszystkie'],['Snucie','Snucie'],['Osnowy','Na maszynę']].map(([v,l])=>option(v,l,r.purpose)).join('')}</select></label>
 <label>Przędza<input type="search" name="q" value="${esc(r.search)}" placeholder="Nazwa przędzy"></label><button class="primary">Pokaż raport</button></form></section>
 <link rel="stylesheet" href="/static/yarn-issue-report.css"><script defer src="/static/yarn-issue-report.js"></script>
 ${r.error?`<p class="notice" role="alert">${esc(r.error)}</p>`:`<section class="panel padded"><div class="pagehead"><div><strong>${esc(mass(r.total))} kg</strong> · ${r.count} wydań · ${r.rows.length} rodzajów przędzy</div><a class="button" href="${esc(url(base,{...selected,format:'csv'}))}">Pobierz CSV</a></div>
 ${r.undated?`<p class="muted">Pominięto wydania bez poprawnej daty: ${r.undated}.</p>`:''}
 <div class="scroll"><table class="listing compact yw-list"><thead><tr><th>Przędza</th><th>Wydania</th><th>Wydana masa [kg]</th></tr></thead><tbody>
 ${r.rows.map(g=>`<tr><td>${esc(g.label)}</td><td>${g.count}</td><td>${esc(mass(g.kg))}</td></tr>`).join('')||'<tr><td colspan="3">Brak wydań w wybranym okresie.</td></tr>'}</tbody>
 ${r.rows.length?`<tfoot><tr><th>Razem</th><th>${r.count}</th><th>${esc(mass(r.total))}</th></tr></tfoot>`:''}</table></div></section>`}`;
}
function csv(r){
 const cell=v=>{let s=String(v??'');if(/^[\s]*[=+@-]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
 const rows=[['Przędza','Liczba wydań','Masa [kg]'],...r.rows.map(g=>[g.label,g.count,g.kg.toFixed(1).replace('.',',')]),['Razem',r.count,r.total.toFixed(1).replace('.',',')]];
 return '\uFEFF'+rows.map(row=>row.map(cell).join(';')).join('\r\n')+'\r\n';
}
module.exports={dateKey,periods,selectedPeriod,build,render,csv};
