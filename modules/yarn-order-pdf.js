'use strict';
// Small dependency-free PDF writer using the standard PDF Helvetica font.
const names={'ą':'aogonek','ć':'cacute','ę':'eogonek','ł':'lslash','ń':'nacute','ó':'oacute','ś':'sacute','ź':'zacute','ż':'zdotaccent','Ą':'Aogonek','Ć':'Cacute','Ę':'Eogonek','Ł':'Lslash','Ń':'Nacute','Ó':'Oacute','Ś':'Sacute','Ź':'Zacute','Ż':'Zdotaccent','€':'Euro'};
const chars=Object.keys(names);
function hex(s){return Buffer.from([...String(s??'')].map(c=>c.charCodeAt(0)>=32&&c.charCodeAt(0)<127?c.charCodeAt(0):chars.includes(c)?128+chars.indexOf(c):32)).toString('hex');}
function create(o){
 const lines=['MARAND — Zamówienie przędzy','Zamówienie '+o.number+(o.correction?' · Korekta '+o.correction:''),'Data: '+(o.date||''),'','Dostawca: '+(o.supplier||''),'Kontakt: '+(o.contact||''),'Adres: '+(o.address||''),'','Przędza: '+(o.yarn||''),'Ilości i terminy: '+(o.quantity||''),'Cena za kg: '+(o.price||''),'ETA: '+(o.eta||''),'Uwagi: '+(o.note||'')];
 const wrapped=[];for(const line of lines){let current='';for(const word of String(line).split(/\s+/)){if(current.length+word.length>83){wrapped.push(current);current='';}current+=(current?' ':'')+word;}wrapped.push(current);}
 const pages=[];for(let i=0;i<wrapped.length;i+=48)pages.push(wrapped.slice(i,i+48));
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','',`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding << /Type /Encoding /BaseEncoding /WinAnsiEncoding /Differences [128 ${chars.map(c=>'/'+names[c]).join(' ')}] >> >>`];
 const kids=[];for(const page of pages){const id=objects.length+1;kids.push(id+' 0 R');const stream='BT /F1 12 Tf 48 790 Td 16 TL\n'+page.map((l,i)=>(i?'T* ':'')+'<'+hex(l)+'> Tj').join('\n')+'\nET';objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${id+1} 0 R >>`);objects.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);}
 objects[1]=`<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;
 let out='%PDF-1.4\n',offsets=[0];for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(out));out+=(i+1)+' 0 obj\n'+objects[i]+'\nendobj\n';}
 const start=Buffer.byteLength(out);out+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n';return Buffer.from(out);
}
module.exports={create};
