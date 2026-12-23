'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {loadFont}=require('./pdf-truetype');
let fontPair;
function jpegSize(b){for(let i=2;i<b.length-9;){if(b[i++]!==255)continue;const m=b[i++],len=b.readUInt16BE(i);if([0xc0,0xc1,0xc2,0xc3].includes(m))return [b.readUInt16BE(i+5),b.readUInt16BE(i+3)];i+=len;}throw Error('Nieprawidłowe logo JPEG.');}
const date=v=>/^\d{4}-\d\d-\d\d$/.test(v||'')?v.split('-').reverse().join('.'):v||'';
const packageNames={'tarczówki':['beam','beams'],'kopsy':['cone','cones'],'kontenery':['container','containers']};
function packageLabel(count,kind){
 const names=packageNames[kind];return [count,names?names[Number(count)===1?0:1]:kind].filter(v=>v!==undefined&&v!==null&&v!=='').join(' ');
}
function legacyQuantity(value){
 return String(value||'').replace(/(\d+)\s+(tarczówk(?:a|i|ę|ek)|kops(?:y|ów)?|kontener(?:y|ów)?)(?![\p{L}])/giu,(match,n,word)=>{
  const w=word.toLocaleLowerCase('pl'),kind=w.startsWith('tarcz')?'tarczówki':w.startsWith('kops')?'kopsy':'kontenery';
  return packageLabel(n,kind);
 });
}
function create(o){
 const fonts=fontPair||=( [loadFont(false),loadFont(true)] );
 const logo=fs.readFileSync(path.join(__dirname,'../static/technical-sheet-logo.jpeg')),[iw,ih]=jpegSize(logo);
 const pages=[];let ops='';
 const rect=(x,y,w,h,fill=false)=>{ops+=`${fill?'0.85 g ':''}${x} ${842-y-h} ${w} ${h} re ${fill?'f 0 g ':''}S\n`;};
 const txt=(x,y,v,size=9,bold=false)=>{ops+=`BT /F${bold?2:1} ${size} Tf 1 0 0 1 ${x} ${842-y-size} Tm <${fonts[bold?1:0].encode(v)}> Tj ET\n`;};
 const center=(x,y,w,v,size=9,bold=false)=>txt(x+Math.max(3,(w-fonts[bold?1:0].measure(v,size))/2),y,v,size,bold);
 function wrap(v,w,size=9){const lines=[];for(const paragraph of String(v||'').split(/\r?\n/)){let line='';for(let word of paragraph.split(/\s+/)){while(fonts[0].measure(word,size)>w&&word.length>1){let n=1;while(n<word.length&&fonts[0].measure(word.slice(0,n+1),size)<=w)n++;if(line){lines.push(line);line='';}lines.push(word.slice(0,n));word=word.slice(n);}const next=line?line+' '+word:word;if(line&&fonts[0].measure(next,size)>w){lines.push(line);line=word;}else line=next;}lines.push(line);}return lines;}
 const header=()=>{
  ops='0.35 w 0 G 0 g\n';const lw=260,lh=lw*ih/iw;ops+=`q ${lw} 0 0 ${lh} 64 ${842-28-lh} cm /Logo Do Q\n`;
  rect(64,130,486,26,true);txt(68,132,'Zamówienie nr:',10,true);txt(68,144,'Purchase no:',9);center(205,136,140,o.number,10,true);center(430,136,120,'Data / Date: '+date(o.date),8,true);
  const boxes=[[64,'Zamawiający / Buyer',o.buyerCompany||'MARAND',[['Adres',o.buyerAddress],['Tel',o.buyerPhone],['E-mail',o.buyerEmail],['NIP',o.buyerTax]]],
   [318,'Dostawca / Supplier',o.contact||o.supplier,[['Adres',o.address||o.supplier],['Tel',o.phone],['E-mail',o.email],['NIP',o.tax]]]];
  for(const [x,title,name,lines] of boxes){rect(x,168,232,13,true);center(x,168,232,title,9,true);rect(x,181,232,13);center(x,182,232,name||'',9);rect(x,194,232,49);
   lines.forEach(([label,value],i)=>{txt(x+5,195+i*11,label+':',7.4);txt(x+47,195+i*11,String(value||'').slice(0,51),7.4);});
  }
  rect(64,268,486,o.deliveryHours?64:50);rect(64,268,486,13,true);center(64,269,486,'Adres dostawy   /   Delivery address',9,true);center(64,282,486,o.deliveryName||'MARAND Produkcja',9);
  txt(68,294,'Adres / Address:',8,true);txt(147,294,o.deliveryAddress||'',8.5);txt(68,305,'Kontakt / Contact:',8,true);txt(147,305,o.deliveryContact||'',8.5);
  if(o.deliveryHours){txt(68,320,'Godziny pracy magazynu:',8,true);txt(180,320,o.deliveryHours,8.5,true);}
 };
 const head=y=>{let x=64;for(const [w,label] of [[23,'Lp'],[137,'Artykuł / Article'],[91,'Ilość / Quantity'],[65,'Cena / Price'],[170,'Info']]){rect(x,y,w,16,true);center(x,y+3,w,label,9,true);x+=w;}return y+16;};
 const grid=(top,bottom)=>{
  ops+='0.35 w\n';
  for(const x of [64,87,224,315,380,550])ops+=`${x} ${842-top} m ${x} ${842-bottom} l S\n`;
  ops+=`64 ${842-top} m 550 ${842-top} l S\n64 ${842-bottom} m 550 ${842-bottom} l S\n0.35 w\n`;
 };
 const schedule=Array.isArray(o.schedule)&&o.schedule.length?o.schedule:[{info:'',legacy:o.quantity||'',eta:o.eta}];
 let index=0;
 while(index<schedule.length){
  header();let y=head(345),start=index;
  for(;index<schedule.length&&index-start<12;index++){
   const s=schedule[index],qty=s.legacy?legacyQuantity(s.legacy):[packageLabel(s.packages,s.kind),s.size,s.kg==null||s.kg===''?'':s.kg+' kg'].filter(Boolean).join('\n');
   const info=[s.info,date(s.eta)].filter(Boolean).join('\n'),cells=[String(index+1),index===0?o.yarn:'',qty,index===0?(o.price||''):'',info];
   const widths=[23,137,91,65,170],lines=cells.map((v,i)=>wrap(v,widths[i]-8,8.5)),h=Math.max(24,...lines.map(l=>l.length*10+5));
   if(y+h>700&&index>start)break;
   let x=64;lines.forEach((ls,i)=>{const offset=(h-((ls.length-1)*10+8.5))/2;ls.forEach((v,j)=>center(x,y+offset+j*10,widths[i],v,8.5,i>0));x+=widths[i];});ops+=`64 ${842-y-h} m 550 ${842-y-h} l S\n`;y+=h;
  }
  if(index===schedule.length){
   for(let j=index-start;j<5&&y+24<700;j++){ops+=`64 ${842-y-24} m 550 ${842-y-24} l S\n`;center(64,y+7.75,23,String(j+1),8.5);y+=24;}
   grid(345,y);
   if(y>630){pages.push(ops);header();y=350;}
   y+=18;txt(66,y,'TERMIN DOSTAWY / REQUESTED DELIVERY TIME:',9,true);y+=14;
   const dates=[...new Set(schedule.map(s=>date(s.eta)).filter(Boolean))].join(' · ')||date(o.eta);
   for(const line of wrap(dates,470,9)){txt(66,y,line,9);y+=11;}y+=14;txt(66,y,'Uwagi / Additional information:',9);y+=14;
   for(const line of wrap(o.note||'',470,9)){if(y>770){pages.push(ops);header();y=350;txt(66,y,'Uwagi / Additional information (cd.)',9);y+=14;}txt(66,y,line,9);y+=11;}
   y=Math.max(y+20,650);if(y>748){pages.push(ops);header();y=365;}
   center(330,y,180,'Zamawiający / Buyer',8);center(330,y+13,180,o.buyerName||'',9,true);if(o.buyerPhonePersonal)center(330,y+25,180,'Tel: '+o.buyerPhonePersonal,8);if(o.buyerEmailPersonal)center(330,y+36,180,'E-mail: '+o.buyerEmailPersonal,8);
  }else grid(345,y);
  pages.push(ops);
 }
 const stamp=new Intl.DateTimeFormat('pl-PL',{timeZone:'Europe/Warsaw',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date());
 const footer=`Wygenerowano w MarandTech® · ${stamp} · ${o.generatedBy||'—'} · © Marand`;
 for(let i=0;i<pages.length;i++){ops=pages[i]+'0.33 g\n';txt(Math.max(64,550-fonts[0].measure(footer,7)),813,footer,7);pages[i]=ops;}
 const objects=[null,null,null],add=v=>{objects.push(Buffer.isBuffer(v)?v:Buffer.from(v,'binary'));return objects.length-1;};
 const stream=(dict,b)=>Buffer.concat([Buffer.from(`<< ${dict} /Length ${b.length} >>\nstream\n`),b,Buffer.from('\nendstream')]);
 const regular=fonts[0].embed(add,stream),bold=fonts[1].embed(add,stream),img=add(stream(`/Type /XObject /Subtype /Image /Width ${iw} /Height ${ih} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,logo));
 const ids=[];for(const page of pages){const data=add(stream('',Buffer.from(page,'binary')));ids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${regular} 0 R /F2 ${bold} 0 R >> /XObject << /Logo ${img} 0 R >> >> /Contents ${data} 0 R >>`));}
 objects[1]=Buffer.from('<< /Type /Catalog /Pages 2 0 R >>');objects[2]=Buffer.from(`<< /Type /Pages /Count ${ids.length} /Kids [${ids.map(id=>id+' 0 R').join(' ')}] >>`);
 const chunks=[Buffer.from('%PDF-1.4\n')],offsets=[0];let pos=chunks[0].length;
 for(let i=1;i<objects.length;i++){offsets.push(pos);const b=Buffer.concat([Buffer.from(i+' 0 obj\n'),objects[i],Buffer.from('\nendobj\n')]);chunks.push(b);pos+=b.length;}
 const xref='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+pos+'\n%%EOF\n';
 return Buffer.concat([...chunks,Buffer.from(xref)]);
}
module.exports={create,packageLabel,legacyQuantity};
