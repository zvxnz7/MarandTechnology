'use strict';
const fs=require('node:fs');
const path=require('node:path');
const glyphs={'ą':'aogonek','ć':'cacute','ę':'eogonek','ł':'lslash','ń':'nacute','ó':'oacute','ś':'sacute','ź':'zacute','ż':'zdotaccent','Ą':'Aogonek','Ć':'Cacute','Ę':'Eogonek','Ł':'Lslash','Ń':'Nacute','Ó':'Oacute','Ś':'Sacute','Ź':'Zacute','Ż':'Zdotaccent','€':'Euro','–':'endash','—':'emdash','·':'periodcentered','²':'twosuperior','³':'threesuperior','×':'multiply','°':'degree'};
const chars=Object.keys(glyphs);
function hex(value){
 return Buffer.from([...String(value??'')].map(c=>c.charCodeAt(0)>=32&&c.charCodeAt(0)<127?c.charCodeAt(0):chars.includes(c)?128+chars.indexOf(c):32)).toString('hex');
}
function jpegSize(b){
 for(let i=2;i<b.length-9;){
  if(b[i++]!==255)continue;
  const marker=b[i++],len=b.readUInt16BE(i);
  if([0xc0,0xc1,0xc2,0xc3].includes(marker))return [b.readUInt16BE(i+5),b.readUInt16BE(i+3)];
  i+=len;
 }
 throw Error('Nieprawidłowe logo JPEG.');
}
function create(q){
 const en=q.language==='en',l=en?{
  offer:'Offer No.',date:'Date',sender:'Company',customer:'Customer',company:'Company',address:'Address',phone:'Tel.',email:'E-mail',tax:'Tax number',product:'Product',price:'Net price',currency:'Currency',unit:'Unit',notes:'Additional information',prepared:'Prepared by'
 }:{offer:'Oferta nr',date:'Data sporządzenia',sender:'Oferent',customer:'Adresat oferty',company:'Firma',address:'Adres',phone:'Tel.',email:'E-mail',tax:'NIP',product:'Nazwa',price:'Cena netto',currency:'Waluta',unit:'J.m.',notes:'Uwagi',prepared:'Ofertę przygotował(a)'};
 const logo=fs.readFileSync(path.join(__dirname,'../static/technical-sheet-logo.jpeg')),[iw,ih]=jpegSize(logo);
 const pages=[];let ops='',y=0;
 const rect=(x,t,w,h,fill=false)=>{ops+=`${fill?'0.85 g ':''} ${x} ${842-t-h} ${w} ${h} re ${fill?'f 0 g ':''}S\n`;};
 const txt=(x,t,v,size=10,bold=false)=>{ops+=`BT /F${bold?2:1} ${size} Tf 1 0 0 1 ${x} ${842-t-size} Tm <${hex(v)}> Tj ET\n`;};
 const image=(x,t,w,h)=>{ops+=`q ${w} 0 0 ${h} ${x} ${842-t-h} cm /Logo Do Q\n`;};
 const wrap=(v,width,size)=>{const max=Math.max(2,Math.floor(width/(size*.53)));const out=[];for(const line of String(v??'').split(/\r?\n/)){let cur='';for(let word of line.split(/\s+/)){while(word.length>max){if(cur){out.push(cur);cur='';}out.push(word.slice(0,max));word=word.slice(max);}if(cur&&cur.length+word.length+1>max){out.push(cur);cur='';}cur+=(cur?' ':'')+word;}out.push(cur);}return out;};
 const date=String(q.date||'').split('-').reverse().join('.');
 const header=()=>{
  ops='0.5 w 0 G 0 g\n';image(57,45,245,245*ih/iw);
  rect(57,119,481,22,true);txt(62,123,l.offer+':  '+q.number,12,true);txt(427,125,l.date+': '+date,8);
  for(const [x,title,lines] of [
   [57,l.sender,['MARAND',l.address+': 93-478 Łódź, ul. Burtowa 10',l.phone+': +48426800200',l.email+': biuro@marand.pl',l.tax+': 729-000-65-39']],
   [305,l.customer,[q.contact||'',l.company+': '+q.company,l.address+': '+(q.address||''),l.phone+': '+(q.phone||''),l.email+': '+(q.email||'')]]
  ]){
   rect(x,154,233,18,true);txt(x+7,157,title,10,true);rect(x,172,233,84);
   let yy=176;for(const line of lines){for(const part of wrap(line,219,8.5)){if(yy<248)txt(x+6,yy,part,8.5);yy+=13;}}
  }
  y=268;
 };
 const allParams=q.params||[],groups=[];
 for(let i=0;i<allParams.length;i+=5)groups.push(allParams.slice(i,i+5));
 if(!groups.length)groups.push([]);
 let params=[],headers=[],widths=[];
 function setup(group){
  params=group;headers=[en?'No.':'Lp',l.product,...params.map(p=>p.label),l.price,l.currency,l.unit];
  widths=[22,105,...params.map(()=>224/Math.max(1,params.length)),47,40,43];
  widths[1]+=481-widths.reduce((a,b)=>a+b,0);
 }
 function tableHead(){let x=57;headers.forEach((h,i)=>{rect(x,y,widths[i],22,true);const lines=wrap(h,widths[i]-6,8);lines.slice(0,2).forEach((v,j)=>txt(x+3,y+3+j*9,v,8,true));x+=widths[i];});y+=22;}
 function next(){pages.push(ops);header();tableHead();}
 for(const group of groups){
  if(ops)pages.push(ops);
  setup(group);header();tableHead();
  (q.rows||[]).forEach((r,index)=>{
  const values=[index+1,r.product,...params.map(p=>r.values?.[p.key]||''),r.price,r.currency,r.unit];
  const cells=values.map((v,i)=>wrap(v,widths[i]-6,8.5));
  let remaining=Math.max(...cells.map(c=>c.length)),offset=0;
  while(remaining>0){
   if(y>765)next();
   const take=Math.min(remaining,Math.max(1,Math.floor((785-y-6)/11))),h=take*11+6;let x=57;
   cells.forEach((lines,i)=>{rect(x,y,widths[i],h);lines.slice(offset,offset+take).forEach((v,j)=>txt(x+3,y+3+j*11,v,8.5));x+=widths[i];});
   y+=h;offset+=take;remaining-=take;if(remaining)next();
  }
  });
 }
 if(y>660){pages.push(ops);header();}
 y+=18;txt(57,y,l.notes+':',10,true);y+=17;
 for(const line of wrap(q.notes||'',475,9)){if(y>780){pages.push(ops);header();}txt(57,y,line,9);y+=12;}
 y+=24;if(y>745){pages.push(ops);header();y+=20;}
 txt(345,y,l.prepared+':',9);txt(345,y+15,q.author||'',10,true);txt(345,y+30,q.authorPhone||'',9);txt(345,y+43,q.authorEmail||'',9);
 pages.push(ops);
 const objects=[null,null,null];
 const add=v=>{objects.push(Buffer.isBuffer(v)?v:Buffer.from(v,'binary'));return objects.length-1;};
 const enc=`/Encoding << /Type /Encoding /BaseEncoding /WinAnsiEncoding /Differences [128 ${chars.map(c=>'/'+glyphs[c]).join(' ')}] >>`;
 const regular=add(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica ${enc} >>`);
 const bold=add(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold ${enc} >>`);
 const stream=(dict,b)=>Buffer.concat([Buffer.from(`<< ${dict} /Length ${b.length} >>\nstream\n`),b,Buffer.from('\nendstream')]);
 const img=add(stream(`/Type /XObject /Subtype /Image /Width ${iw} /Height ${ih} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,logo));
 const ids=[];
 for(const page of pages){
  const data=add(stream('',Buffer.from(page,'binary')));
  ids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${regular} 0 R /F2 ${bold} 0 R >> /XObject << /Logo ${img} 0 R >> >> /Contents ${data} 0 R >>`));
 }
 objects[1]=Buffer.from('<< /Type /Catalog /Pages 2 0 R >>');
 objects[2]=Buffer.from(`<< /Type /Pages /Count ${ids.length} /Kids [${ids.map(id=>id+' 0 R').join(' ')}] >>`);
 const chunks=[Buffer.from('%PDF-1.4\n')],offsets=[0];let pos=chunks[0].length;
 for(let i=1;i<objects.length;i++){offsets.push(pos);const b=Buffer.concat([Buffer.from(i+' 0 obj\n'),objects[i],Buffer.from('\nendobj\n')]);chunks.push(b);pos+=b.length;}
 const xref='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+pos+'\n%%EOF\n';
 return Buffer.concat([...chunks,Buffer.from(xref)]);
}
module.exports={create};
