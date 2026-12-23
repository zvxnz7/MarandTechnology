'use strict';
// Rebuild the vector illustration used on the start page.
const fs=require('node:fs');
const path=require('node:path');
const columns=27,rows=9;
const point=(u,v)=>[68+600*u+70*v+10*Math.sin(3*v+4*u),96-36*u+133*v+26*Math.sin(5.7*u+1.8*v)];
const fmt=p=>p.map(n=>n.toFixed(1)).join(' ');
const at=(c,r,x,y)=>fmt(point((c+x)/columns,(r+y)/rows));
const loop=(c,r)=>`M${at(c,r,.08,-.14)} C${at(c,r,.02,.22)} ${at(c,r,.27,.77)} ${at(c,r,.48,1.02)} Q${at(c,r,.50,1.08)} ${at(c,r,.53,1.02)} C${at(c,r,.73,.77)} ${at(c,r,.98,.22)} ${at(c,r,.92,-.14)}`;
const outline=(v)=>Array.from({length:61},(_,i)=>fmt(point(i/60,v)));
const top=outline(0),front=outline(1);
let svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 340" fill="none">
<defs>
 <linearGradient id="thread" x1="0" y1="0" x2=".8" y2="1" gradientUnits="objectBoundingBox"><stop stop-color="#b9e8ef"/><stop offset=".25" stop-color="#60b4c5"/><stop offset=".53" stop-color="#318699"/><stop offset=".79" stop-color="#1d596e"/><stop offset="1" stop-color="#69aebd"/></linearGradient>
 <linearGradient id="base" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#193e51"/><stop offset=".55" stop-color="#0c293b"/><stop offset="1" stop-color="#1d5263"/></linearGradient>
 <linearGradient id="trace" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ffd4b9"/><stop offset=".4" stop-color="#f98166"/><stop offset="1" stop-color="#a93c3c"/></linearGradient>
 <filter id="shadow" x="-20%" y="-35%" width="145%" height="180%"><feGaussianBlur stdDeviation="9"/></filter>
</defs>`;
const end=[...top,...front.slice().reverse()].join(' L');
svg+=`<path d="M${end}Z" transform="translate(0 17)" fill="#020b14" opacity=".8" filter="url(#shadow)"/>`;
svg+=`<path d="M${front.join(' L')} L${front.slice().reverse().map(p=>{const [x,y]=p.split(' ').map(Number);return fmt([x,y+12]);}).join(' L')}Z" fill="#12384c" stroke="#2c6579" stroke-width="1.5"/>`;
svg+=`<path d="M${end}Z" fill="url(#base)" stroke="#39758a" stroke-width="1.2"/>`;
for(let r=0;r<rows;r++)for(let c=0;c<columns;c++){
 const d=loop(c,r),accent=r===4&&c>=12&&c<=18;
 const paint=accent?'url(#trace)':'url(#thread)';
 svg+=`<g stroke-linecap="round" stroke-linejoin="round"><path d="${d}" stroke="#061d2a" stroke-width="7.5"/><path d="${d}" stroke="${paint}" stroke-width="5.5"/><path d="${d}" transform="translate(-.65 -1)" stroke="${accent?'#ffe3ca':'#bdeaf0'}" stroke-width="1.15" opacity=".72"/><path d="${d}" transform="translate(.6 .8)" stroke="#17485a" stroke-width=".8" stroke-dasharray="1 3.2" opacity=".7"/></g>`;
}
// Loops along the cut edge reveal the thickness of the knitted sheet.
for(let c=0;c<columns;c++){
 const [x,y]=point((c+.5)/columns,1);
 svg+=`<path d="M${fmt([x-7,y+1])} q2 11 8 10 q6 -1 8 -8" stroke="#082536" stroke-width="5"/><path d="M${fmt([x-7,y+1])} q2 11 8 10 q6 -1 8 -8" stroke="#438da0" stroke-width="3"/><path d="M${fmt([x-6,y+2])} q2 7 6 8" stroke="#83c9d3" stroke-width=".9"/>`;
}
const [labelX,labelY]=point(.35,.25).map(n=>Number(n.toFixed(1)));
svg+=`<g stroke="#7aaabd" stroke-width="1" opacity=".85"><path d="M92 271 L682 239 M92 265v13 M682 233v13" stroke-dasharray="4 4"/><path d="M${labelX} ${labelY} L265 43 L190 43"/><circle cx="${labelX}" cy="${labelY}" r="3" fill="#a9dce6"/></g>
<g fill="#a9c5d5" font-family="Consolas,monospace" font-size="12" letter-spacing="1.1"><text x="190" y="35">OCZKO</text><text x="79" y="294">KIERUNEK RZĘDÓW</text><text x="588" y="279">DZIANINA / 01</text></g>
</svg>`;
fs.writeFileSync(path.join(__dirname,'../static/knit-structure.svg'),svg);
const graphite={
 '#b9e8ef':'#e5e9ec','#60b4c5':'#9eacb5','#318699':'#637481','#1d596e':'#394957','#69aebd':'#a2b3bf',
 '#193e51':'#35434e','#0c293b':'#19232c','#1d5263':'#43525e','#2c6579':'#556673','#39758a':'#73808a',
 '#061d2a':'#151d25','#17485a':'#344551','#082536':'#15232d','#438da0':'#718491','#83c9d3':'#c3cdd5',
 '#7aaabd':'#81939f','#a9dce6':'#c6d0d7','#a9c5d5':'#a5b1bb','#bdeaf0':'#e3eaef','#12384c':'#293946','#2e6579':'#475965'
};
let grey=svg;for(const [from,to] of Object.entries(graphite))grey=grey.replaceAll(from,to);
fs.writeFileSync(path.join(__dirname,'../static/knit-structure-graphite.svg'),grey);
const steel=grey.replaceAll('#a5b1bb','#526574').replaceAll('#81939f','#607483').replaceAll('#c6d0d7','#455c6c');
fs.writeFileSync(path.join(__dirname,'../static/knit-structure-steel.svg'),steel);
