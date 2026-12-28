'use strict';
const fs=require('node:fs');
const path=require('node:path');
const zlib=require('node:zlib');

// Embed an installed TrueType font so PDF viewers use its actual glyphs and metrics.
function loadFont(bold,italic=false){
 const win=process.env.WINDIR||'C:/Windows';
 const style=bold?(italic?'BoldItalic':'Bold'):(italic?'Italic':'Regular');
 const candidates=[path.join(win,'Fonts',bold?(italic?'arialbi.ttf':'arialbd.ttf'):(italic?'ariali.ttf':'arial.ttf')),
  `/usr/share/fonts/truetype/liberation2/LiberationSans-${style}.ttf`,
  `/usr/share/fonts/truetype/liberation/LiberationSans-${style}.ttf`,
  `/usr/share/fonts/truetype/dejavu/DejaVuSans${bold?(italic?'-BoldOblique':'-Bold'):(italic?'-Oblique':'')}.ttf`,
  `/Library/Fonts/Arial${bold?(italic?' Bold Italic':' Bold'):(italic?' Italic':'')}.ttf`];
 let b;
 for(const file of candidates){
  try{
   const data=fs.readFileSync(file);
   const tables={};for(let i=0;i<data.readUInt16BE(4);i++){
    const p=12+i*16;tables[data.toString('ascii',p,p+4)]=data.readUInt32BE(p+8);
   }
   if(!tables.glyf||!tables.cmap||!tables.head||!tables.hhea||!tables.hmtx)continue;
   const flags=tables['OS/2']?data.readUInt16BE(tables['OS/2']+8):0;
   if(flags & 0x0202)continue;
   b={data,tables,file};break;
  }catch{}
 }
 if(!b)throw Error('Brak czcionki TrueType z możliwością osadzenia w PDF (np. Arial lub Liberation Sans).');
 const {data:d,tables:t}=b,head=t.head,hhea=t.hhea,units=d.readUInt16BE(head+18);
 const scale=n=>Math.round(n*1000/units),count=d.readUInt16BE(hhea+34);
 let cmap=0,format=0;
 for(let i=0;i<d.readUInt16BE(t.cmap+2);i++){
  const p=t.cmap+4+i*8,platform=d.readUInt16BE(p),encoding=d.readUInt16BE(p+2);
  const off=t.cmap+d.readUInt32BE(p+4),f=d.readUInt16BE(off);
  if((platform===0||platform===3&&[1,10].includes(encoding))&&(f===4||f===12)&&f>format){cmap=off;format=f;}
 }
 if(!cmap)throw Error('Brak mapy znaków Unicode w czcionce.');
 function glyph(cp){
  if(format===12){const n=d.readUInt32BE(cmap+12);for(let i=0;i<n;i++){
   const p=cmap+16+i*12,a=d.readUInt32BE(p),z=d.readUInt32BE(p+4);
   if(cp>=a&&cp<=z)return d.readUInt32BE(p+8)+cp-a;
  }return 0;}
  if(cp>65535)return 0;
  const n=d.readUInt16BE(cmap+6)/2,end=cmap+14,start=end+2*n+2,delta=start+2*n,range=delta+2*n;
  for(let i=0;i<n;i++)if(cp<=d.readUInt16BE(end+2*i)){
   if(cp<d.readUInt16BE(start+2*i))return 0;
   const dif=d.readInt16BE(delta+2*i),r=d.readUInt16BE(range+2*i);
   if(!r)return (cp+dif)&65535;
   const g=d.readUInt16BE(range+2*i+r+2*(cp-d.readUInt16BE(start+2*i)));
   return g?(g+dif)&65535:0;
  }return 0;
 }
 const used=new Map();
 function width(g){return scale(d.readUInt16BE(t.hmtx+4*Math.min(g,count-1)));}
 function encode(value){return [...String(value??'')].map(c=>{
  const cp=c.codePointAt(0),g=glyph(cp)||glyph(0xfffd)||glyph(63);
  if(!used.has(g))used.set(g,c);
  return g.toString(16).padStart(4,'0');
 }).join('');}
 function measure(value,size){return [...String(value??'')].reduce((n,c)=>n+width(glyph(c.codePointAt(0))||glyph(63)),0)*size/1000;}
 let name='Arial';
 if(t.name){const n=d.readUInt16BE(t.name+2),base=t.name+d.readUInt16BE(t.name+4);
  for(let i=0;i<n;i++){const p=t.name+6+i*12;if(d.readUInt16BE(p)===3&&d.readUInt16BE(p+6)===6){
   const len=d.readUInt16BE(p+8),off=base+d.readUInt16BE(p+10),s=[];
   for(let j=0;j<len;j+=2)s.push(String.fromCharCode(d.readUInt16BE(off+j)));
   name=s.join('').replace(/[^A-Za-z0-9_-]/g,'')||name;break;
  }}
 }
 function embed(add,stream){
  const compressed=zlib.deflateSync(d),file=add(stream(`/Filter /FlateDecode /Length1 ${d.length}`,compressed));
  const bbox=[36,38,40,42].map(o=>scale(d.readInt16BE(head+o))).join(' ');
  const ascent=scale(d.readInt16BE(hhea+4)),descent=scale(d.readInt16BE(hhea+6));
  const desc=add(`<< /Type /FontDescriptor /FontName /${name} /Flags ${italic?96:32} /FontBBox [${bbox}] /ItalicAngle ${italic?-12:0} /Ascent ${ascent} /Descent ${descent} /CapHeight ${ascent} /StemV ${bold?120:80} /FontFile2 ${file} 0 R >>`);
  const widths=[...used.keys()].sort((a,b)=>a-b).map(g=>`${g} [${width(g)}]`).join(' ');
  const cid=add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${desc} 0 R /CIDToGIDMap /Identity /DW 1000 /W [${widths}] >>`);
  const pairs=[...used].map(([g,c])=>{
   const u=Buffer.from(c,'utf16le');u.swap16();return `<${g.toString(16).padStart(4,'0')}> <${u.toString('hex')}>`;
  });
  let cmapText='/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Unicode def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <ffff>\nendcodespacerange\n';
  for(let i=0;i<pairs.length;i+=100){const part=pairs.slice(i,i+100);cmapText+=`${part.length} beginbfchar\n${part.join('\n')}\nendbfchar\n`;}
  cmapText+='endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n';
  const unicode=add(stream('',Buffer.from(cmapText)));
  return add(`<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${cid} 0 R] /ToUnicode ${unicode} 0 R >>`);
 }
 return {encode,measure,embed};
}
module.exports={loadFont};
