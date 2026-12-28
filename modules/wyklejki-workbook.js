'use strict';
const {unzip,decodeXml,attributes,normalizeHeader}=require('./xlsx-reader');
const clean=v=>String(v??'').trim();
const fail=m=>{throw Object.assign(Error(m),{status:400});};
function cellText(body,attr){
 const paragraphs=[...body.matchAll(/<text:p\b[^>]*>([\s\S]*?)<\/text:p>/g)];
 if(paragraphs.length)return paragraphs.map(m=>decodeXml(m[1].replace(/<text:s\b[^>]*\/>/g,' ').replace(/<[^>]*>/g,''))).join(' ').trim();
 return clean(attr['office:date-value']||attr['office:value']||attr['office:string-value']);
}
function rowsFromOds(bytes,name){
 let xml;
 try{xml=unzip(bytes).get('content.xml');}catch{fail('Nie można odczytać pliku ODS.');}
 if(!xml||!xml.includes('office:spreadsheet'))fail('Plik nie jest arkuszem ODS.');
 const tables=[...xml.matchAll(/<table:table\b([^>]*)>([\s\S]*?)<\/table:table>/g)];
 const sheet=tables.find(m=>normalizeHeader(attributes(m[1])['table:name']).replace(/_/g,' ')==='stan magazynow');
 if(!sheet)fail('Brak arkusza Stan_magazynów.');
 const rows=[];let columns=null,rowNumber=0,skipped=0;
 for(const r of sheet[2].matchAll(/<table:table-row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/table:table-row>)/g)){
  const repeat=Number(attributes(r[1])['table:number-rows-repeated']||1);
  const cells=[];
  for(const c of (r[2]||'').matchAll(/<table:(?:table-cell|covered-table-cell)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/table:(?:table-cell|covered-table-cell)>)/g)){
   const a=attributes(c[1]),n=Math.min(32-cells.length,Number(a['table:number-columns-repeated']||1));
   if(n<=0)break;
   const value=cellText(c[2]||'',a);for(let i=0;i<n;i++)cells.push(value);
  }
  const headers=cells.map(normalizeHeader);
  if(headers.includes('symbol')&&headers.includes('ilosc szpul')){
   const find=fn=>headers.findIndex(fn);
   columns={date:headers.indexOf('data'),yarn:headers.indexOf('symbol'),lot:headers.indexOf('lot'),
    spool:headers.indexOf('ilosc szpul'),ends:find(v=>v==='nici'||v.startsWith('nici-')),
    kg:find(v=>v.startsWith('masa')),circ:find(v=>v.startsWith('obwod')),
    note:headers.indexOf('uwagi'),location:headers.indexOf('lokalizacja')};
   if([columns.date,columns.kg,columns.circ].some(i=>i<0))fail('Brak kolumn Data, Masa lub Obwód.');
  }else if(columns&&cells.some(Boolean)){
   const get=k=>columns[k]>=0?clean(cells[columns[k]]):'';
   const date=get('date'),yarn=get('yarn'),spool=get('spool');
   if(yarn&&/^\d{1,2}[./-]\d{1,2}[./-]\d{4}$|^\d{4}-\d{2}-\d{2}$/.test(date)){
    const m=spool.match(/^\s*(\d+)\s*(?:szt\.?\s*)?(.*)$/i),rawKg=get('kg');
    const kg=/^\d+(?:[.,]\d+)?$/.test(rawKg)?Number(rawKg.replace(',','.')):null;
    if(!m||Number(m[1])<=0){skipped++;}
    else rows.push({yarn,lot:get('lot'),qty:Number(m[1]),size:m[2].trim(),ends:get('ends'),kg,
     sourceMass:rawKg, circumference:get('circ'),date:isoDate(date),note:[get('note'),...cells.slice(9).filter(Boolean)].filter(Boolean).join(' · '),location:get('location'),
     sourceFile:name,sourceRow:rowNumber+1});
   }else if(date&&yarn)skipped++;
  }
  rowNumber+=Number.isSafeInteger(repeat)&&repeat>0?repeat:1;
  if(rows.length>10000)fail('Arkusz zawiera zbyt wiele rekordów.');
 }
 if(!columns)fail('Nie znaleziono nagłówków stanów wyklejek.');
 return {rows,skipped};
}
function isoDate(v){
 const m=String(v).match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
 return m?m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0'):v;
}
module.exports={rowsFromOds,isoDate};
