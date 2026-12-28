'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {loadFont}=require('./pdf-truetype');
let fontPair;
function orderTerms(lang){
 return lang==='en'
  ?'Placing an order for the product constitutes acceptance of the terms of the offer and the Order Terms and Conditions.'
  :'Zamówienie produktu oznacza akceptację warunków oferty oraz Regulaminu zamówień.';
}
function parameterHeading(p,lang){
 const label=String(p[lang]??p.label??'').trim();
 const key=label.toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l');
 if(lang==='en'&&key==='composition')return 'Yarn';
 if(['gramatura','grammage','gsm'].includes(key))return lang==='en'?'gsm':'Gram [g/m²]';
 if(['szerokosc','width'].includes(key))return (lang==='en'?'Width':'Szer.')+' [cm]';
 return label;
}
function useParameterRows(params){return params.length>4;}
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
 const fonts=fontPair||=( [loadFont(false),loadFont(true),loadFont(false,true)] );
 const en=q.language==='en',l=en?{
  offer:'Offer No.',date:'Date',sender:'Marand',customer:'Client',company:'Company',address:'Address',phone:'Tel.',email:'E-mail',tax:'Tax number',product:'Product',price:'Net price',currency:'Currency',unit:'Unit',notes:'Additional information',prepared:'Prepared by'
 }:{offer:'Oferta nr',date:'Data sporządzenia',sender:'Marand',customer:'Klient',company:'Firma',address:'Adres',phone:'Tel.',email:'E-mail',tax:'NIP',product:'Nazwa',price:'Cena netto',currency:'Waluta',unit:'J.m.',notes:'Uwagi',prepared:'Przygotował(a)'};
 const logo=fs.readFileSync(path.join(__dirname,'../static/technical-sheet-logo.jpeg')),[iw,ih]=jpegSize(logo);
 const pages=[];let ops='',y=0;
 const rect=(x,t,w,h,fill=false)=>{ops+=`${fill?'0.85 g ':''} ${x} ${842-t-h} ${w} ${h} re ${fill?'B 0 g':'S'}\n`;};
 const txt=(x,t,v,size=10,bold=false,italic=false)=>{const f=italic?2:bold?1:0;ops+=`BT /F${f+1} ${size} Tf 1 0 0 1 ${x} ${842-t-size} Tm <${fonts[f].encode(v)}> Tj ET\n`;};
 const image=(x,t,w,h)=>{ops+=`q ${w} 0 0 ${h} ${x} ${842-t-h} cm /Logo Do Q\n`;};
 const wrap=(v,width,size,bold=false,italic=false)=>{
  const measure=s=>fonts[italic?2:bold?1:0].measure(s,size),out=[];
  for(const line of String(v??'').split(/\r?\n/)){
   let cur='';for(let word of line.split(/\s+/)){
    if(cur&&measure(cur+' '+word)>width){out.push(cur);cur='';}
    while(measure(word)>width&&word.length>1){let n=1;while(n<word.length&&measure(word.slice(0,n+1))<=width)n++;out.push(word.slice(0,n));word=word.slice(n);}
    cur+=(cur?' ':'')+word;
   }out.push(cur);
  }return out;
 };
 const date=String(q.date||'').split('-').reverse().join('.');
 const parties=[
  [57,l.sender,['MARAND',l.address+': 93-478 Łódź, ul. Burtowa 10',l.phone+': +48426800200',l.email+': biuro@marand.pl',l.tax+': 729-000-65-39']],
  [305,l.customer,[q.contact||'',l.company+': '+q.company,l.address+': '+(q.address||''),l.phone+': '+(q.phone||''),l.email+': '+(q.email||'')]]
 ];
 let partySize=8.5,partyLines;
 do{
  partyLines=parties.map(([, ,lines])=>lines.filter(Boolean).flatMap(line=>wrap(line,219,partySize)));
  if(Math.max(...partyLines.map(lines=>lines.length))<=10||partySize<=4)break;
  partySize-=0.25;
 }while(true);
 const partyLeading=partySize+2,partyHeight=Math.max(54,Math.max(...partyLines.map(lines=>lines.length))*partyLeading+8);
 const header=()=>{
  ops='0.5 w 0 G 0 g\n';image(57,18,245,245*ih/iw);
  const dateLabel=l.date+': '+date;
  rect(57,89,481,16,true);txt(62,91.5,l.offer+':  '+q.number,11,true);txt(533-fonts[0].measure(dateLabel,8),93,dateLabel,8);
  parties.forEach(([x,title],i)=>{
   rect(x,112,233,16,true);txt(x+7,114,title,10,true);rect(x,128,233,partyHeight);
   partyLines[i].forEach((line,j)=>txt(x+6,132+j*partyLeading,line,partySize));
  });
  y=128+partyHeight+8;
 };
 const allParams=q.params||[];
 let params=[],headers=[],widths=[];
 function setup(group){
  params=group;headers=[en?'No.':'Lp',l.product,...params.map(p=>parameterHeading(p,en?'en':'pl')),l.price];
  widths=[22,105,...params.map(()=>258/Math.max(1,params.length)),96];
  widths[1]+=481-widths.reduce((a,b)=>a+b,0);
 }
 function cellText(x,top,width,height,lines,size,bold,alignLeft=false,lineHeight=11){
  const start=top+Math.max(3,(height-lines.length*lineHeight)/2);
  lines.forEach((v,j)=>{const tx=alignLeft?x+3:x+(width-fonts[bold?1:0].measure(v,size))/2;txt(tx,start+j*lineHeight,v,size,bold);});
 }
 function priceLines(r){
  const single=v=>String(v||'').replace(/\s+/g,' ').trim();
  const price=single(r.price),suffix=[r.currency,r.unit].map(single).filter(Boolean).join('/');
  return [[{s:price,b:true},{s:(price&&suffix?' ':'')+suffix,b:false}]];
 }
 function priceText(x,top,width,height,lines){
  if(!lines.length)return;
  const total=lines[0].reduce((n,p)=>n+fonts[p.b?1:0].measure(p.s,8.5),0);
  const size=Math.min(8.5,total?((width-6)/total)*8.5:8.5);
  const start=top+Math.max(3,(height-size)/2);
  lines.forEach((parts,j)=>{
   const w=parts.reduce((n,p)=>n+fonts[p.b?1:0].measure(p.s,size),0);
   let px=x+(width-w)/2;
   parts.forEach(p=>{txt(px,start+j*11,p.s,size,p.b);px+=fonts[p.b?1:0].measure(p.s,size);});
  });
 }
 function fitText(x,top,width,height,value,size,bold,alignLeft=false){
  const s=String(value??'').replace(/\s+/g,' ').trim(),measured=fonts[bold?1:0].measure(s,size);
  const fitted=Math.min(size,measured?(width-6)/measured*size:size);
  const tx=alignLeft?x+3:x+(width-fonts[bold?1:0].measure(s,fitted))/2;
  txt(tx,top+(height-fitted)/2,s,fitted,bold);
 }
 function tableHead(){
  const height=22;let x=57;
  headers.forEach((h,i)=>{rect(x,y,widths[i],height,true);fitText(x,y,widths[i],height,h,i>=2&&i<headers.length-1?7:8,true,i===1);x+=widths[i];});y+=height;
 }
 function next(){pages.push(ops);header();tableHead();}
 const rowLayout=useParameterRows(allParams);
 if(!rowLayout){
  setup(allParams);header();tableHead();
  (q.rows||[]).forEach((r,index)=>{
  const values=[index+1,r.product,...params.map(p=>r.values?.[p.key]||''),r.price];
  const priceColumn=params.length+2;
  const cells=values.map((v,i)=>i>=2&&i<priceColumn?[String(v??'')]:wrap(v,widths[i]-6,8.5,i===priceColumn)),prices=priceLines(r);
  cells[priceColumn]=prices.map(()=> '');
  let remaining=Math.max(...cells.map(c=>c.length)),offset=0;
  while(remaining>0){
   if(y>765)next();
   const take=Math.min(remaining,Math.max(1,Math.floor((785-y-6)/11))),h=take*11+6;let x=57;
   cells.forEach((lines,i)=>{rect(x,y,widths[i],h);if(i===priceColumn)priceText(x,y,widths[i],h,prices.slice(offset,offset+take));else if(i>=2){if(offset===0)fitText(x,y,widths[i],h,lines[0],8,false);}else cellText(x,y,widths[i],h,lines.slice(offset,offset+take),8.5,false,i===1);x+=widths[i];});
   y+=h;offset+=take;remaining-=take;if(remaining)next();
  }
  });
 }else{
  // Keep the article and price in merged cells beside the parameter rows.
  params=allParams;headers=[en?'No.':'Lp',l.product,en?'Parameters':'Parametry',l.price];
  widths=[22,105,258,96];header();tableHead();
  const xs=widths.map((_,i)=>57+widths.slice(0,i).reduce((a,b)=>a+b,0));
  const pageBottom=785;
  for(const [index,r] of (q.rows||[]).entries()){
   const product=wrap(r.product,99,8.5),prices=priceLines(r);
   const bands=params.map(p=>({label:parameterHeading(p,en?'en':'pl'),value:r.values?.[p.key]||'—',height:20}));
   let offset=0;
   while(offset<bands.length){
    const available=pageBottom-y,remaining=bands.slice(offset),sum=remaining.reduce((n,b)=>n+b.height,0);
    const fixedHeight=product.length*11+6;
    if(fixedHeight>available||available<20||((sum>available)&&y>320&&sum<=480)){next();continue;}
    let take=0,height=0;
    while(take<remaining.length&&height+remaining[take].height<=available){height+=remaining[take].height;take++;}
    if(!take){next();continue;}
    if(offset===0)height=Math.max(height,fixedHeight);
    for(const i of [0,1,3]){
     rect(xs[i],y,widths[i],height);
     if(offset===0){if(i===3)priceText(xs[i],y,widths[i],height,prices);else cellText(xs[i],y,widths[i],height,i===0?[String(index+1)]:product,8.5,false,i===1);}
    }
    let by=y;
    const extra=height-remaining.slice(0,take).reduce((n,b)=>n+b.height,0);
    remaining.slice(0,take).forEach((b,j)=>{
     const extra=j===take-1?height-remaining.slice(0,take).reduce((n,b)=>n+b.height,0):0;
     const h=b.height+extra;
     rect(xs[2],by,100,h,true);fitText(xs[2],by,100,h,b.label,7,true,true);
     rect(xs[2]+100,by,158,h);fitText(xs[2]+100,by,158,h,b.value,8,false,true);
     by+=h;
    });
    y+=height;offset+=take;if(offset<bands.length)next();
   }
  }
 }
 if(y>660){pages.push(ops);header();}
 const hasNotes=Boolean(String(q.notes||'').trim());
 y+=18;
 if(hasNotes){
  txt(57,y,l.notes+':',10,true);y+=17;
  for(const line of wrap(q.notes,475,9)){if(y>780){pages.push(ops);header();}txt(57,y,line,9);y+=12;}
 }
 const terms=wrap(orderTerms(en?'en':'pl'),475,7.5,false,true);
 const termsGap=hasNotes?48:4;
 if(y+termsGap+terms.length*10+6>785){pages.push(ops);header();}
 else y+=termsGap;
 for(const line of terms){txt(57,y,line,7.5,false,true);y+=10;}
 y+=24;if(y>730){pages.push(ops);header();y+=20;}
 txt(345,y,l.prepared+':',9);txt(345,y+15,q.author||'',10,true);txt(345,y+30,q.authorPhone||'',9);txt(345,y+43,q.authorEmail||'',9);
 pages.push(ops);
 const stamp=new Intl.DateTimeFormat(en?'en-GB':'pl-PL',{timeZone:'Europe/Warsaw',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(q.generatedAt||Date.now()));
 const footer=`${en?'Generated in':'Wygenerowano w'} MarandTech® · ${stamp} · ${q.generatedBy||'—'} · © Marand`;
 for(let i=0;i<pages.length;i++){
  ops=pages[i]+'0.33 g\n';txt(Math.max(57,538-fonts[0].measure(footer,8)),811,footer,8);ops+='0 g\n';pages[i]=ops;
 }
 const objects=[null,null,null];
 const add=v=>{objects.push(Buffer.isBuffer(v)?v:Buffer.from(v,'binary'));return objects.length-1;};
 const stream=(dict,b)=>Buffer.concat([Buffer.from(`<< ${dict} /Length ${b.length} >>\nstream\n`),b,Buffer.from('\nendstream')]);
 const regular=fonts[0].embed(add,stream),bold=fonts[1].embed(add,stream),italic=fonts[2].embed(add,stream);
 const img=add(stream(`/Type /XObject /Subtype /Image /Width ${iw} /Height ${ih} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,logo));
 const ids=[];
 for(const page of pages){
  const data=add(stream('',Buffer.from(page,'binary')));
  ids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${regular} 0 R /F2 ${bold} 0 R /F3 ${italic} 0 R >> /XObject << /Logo ${img} 0 R >> >> /Contents ${data} 0 R >>`));
 }
 objects[1]=Buffer.from('<< /Type /Catalog /Pages 2 0 R >>');
 objects[2]=Buffer.from(`<< /Type /Pages /Count ${ids.length} /Kids [${ids.map(id=>id+' 0 R').join(' ')}] >>`);
 const chunks=[Buffer.from('%PDF-1.4\n')],offsets=[0];let pos=chunks[0].length;
 for(let i=1;i<objects.length;i++){offsets.push(pos);const b=Buffer.concat([Buffer.from(i+' 0 obj\n'),objects[i],Buffer.from('\nendobj\n')]);chunks.push(b);pos+=b.length;}
 const xref='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+pos+'\n%%EOF\n';
 return Buffer.concat([...chunks,Buffer.from(xref)]);
}
module.exports={create,parameterHeading,useParameterRows,orderTerms};
