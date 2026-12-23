'use strict';
// Schematic technical face of a one-bar tricot (1-0/1-2//).
// Each warp end alternates between two adjacent needle wales.
const fs=require('node:fs');
const path=require('node:path');
const ends=17,courses=10,columns=18;
const point=(x,y)=>{
 const u=x/columns,v=y/courses;
 return [72+590*u+65*v+8*Math.sin(3*v+4*u),88-32*u+142*v+17*Math.sin(5.2*u+1.5*v)];
};
const p=(x,y)=>point(x,y).map(n=>n.toFixed(1)).join(' ');
const head=(x,y,s)=>`M${p(x-.23*s,y-.32)} C${p(x-.19*s,y-.62)} ${p(x+.19*s,y-.62)} ${p(x+.23*s,y-.32)}`;
const legs=(x,y,s)=>`M${p(x+.07*s,y+.48)} C${p(x-.03*s,y+.24)} ${p(x-.22*s,y-.08)} ${p(x-.23*s,y-.32)} M${p(x+.23*s,y-.32)} C${p(x+.23*s,y-.06)} ${p(x+.06*s,y+.25)} ${p(x-.07*s,y+.48)}`;
const join=(x,y,s,next)=>`M${p(x-.07*s,y+.48)} C${p(x+.24*s,y+.58)} ${p(next-.07*s,y+1.20)} ${p(next-.07*s,y+1.48)}`;
const edge=Array.from({length:49},(_,i)=>p(i/48*columns,0)).concat(Array.from({length:49},(_,i)=>p((48-i)/48*columns,courses)));
let svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 340" fill="none"><defs>
<linearGradient id="base" x2="1" y2="1"><stop stop-color="#193e51"/><stop offset=".55" stop-color="#0c293b"/><stop offset="1" stop-color="#1d5263"/></linearGradient>
<linearGradient id="thread" x2=".8" y2="1"><stop stop-color="#b9e8ef"/><stop offset=".25" stop-color="#60b4c5"/><stop offset=".53" stop-color="#318699"/><stop offset=".79" stop-color="#1d596e"/><stop offset="1" stop-color="#69aebd"/></linearGradient>
<linearGradient id="under" x2="1" y2="1"><stop stop-color="#81beca"/><stop offset=".42" stop-color="#397e91"/><stop offset="1" stop-color="#214e64"/></linearGradient>
<linearGradient id="trace" x2="1" y2="1"><stop stop-color="#ffd4b9"/><stop offset=".4" stop-color="#f98166"/><stop offset="1" stop-color="#a93c3c"/></linearGradient>
<filter id="shadow" x="-20%" y="-35%" width="145%" height="180%"><feGaussianBlur stdDeviation="8"/></filter></defs>`;
svg+=`<path d="M${edge.join(' L')}Z" transform="translate(0 13)" fill="#020b14" opacity=".8" filter="url(#shadow)"/><path d="M${edge.join(' L')}Z" fill="url(#base)" stroke="#39758a" stroke-width="1"/>`;
function strand(d,paint,highlight,width){
 return `<g stroke-linecap="round" stroke-linejoin="round"><path d="${d}" stroke="#061d2a" stroke-width="${width+2.2}"/><path d="${d}" stroke="${paint}" stroke-width="${width}"/><path d="${d}" transform="translate(-.6 -.8)" stroke="${highlight}" stroke-width=".9" opacity=".75"/><path d="${d}" transform="translate(.5 .6)" stroke="#17485a" stroke-width=".65" stroke-dasharray="1 3" opacity=".65"/></g>`;
}
// Underlaps and loop heads lie behind the visible loop legs on the technical face.
for(let r=0;r<courses-1;r++)for(let j=0;j<ends;j++){
 const s=r%2?-1:1,x=j+(r%2)+.5,next=j+((r+1)%2)+.5,accent=j===8;
 svg+=`<g opacity="${accent ? .62 : .30}">${strand(join(x,r+.55,s,next),accent?'url(#trace)':'url(#under)',accent?'#ffe3ca':'#83c9d3',3.8)}</g>`;
}
for(let r=0;r<courses;r++)for(let j=0;j<ends;j++){
 const s=r%2?-1:1,x=j+(r%2)+.5,accent=j===8;
 svg+=strand(head(x,r+.55,s),accent?'url(#trace)':'url(#under)',accent?'#ffe3ca':'#83c9d3',4.1);
}
for(let r=courses-1;r>=0;r--)for(let j=0;j<ends;j++){
 const s=r%2?-1:1,x=j+(r%2)+.5,accent=j===8;
 svg+=strand(legs(x,r+.55,s),accent?'url(#trace)':'url(#thread)',accent?'#ffe3ca':'#bdeaf0',4.5);
}
const a=point(9.4,4.1),b=point(5.9,6.45);
svg+=`<g stroke="#7aaabd" stroke-width="1" opacity=".9"><path d="M${a[0]} ${a[1]} L340 37 H255"/><circle cx="${a[0]}" cy="${a[1]}" r="3" fill="#f98166"/><path d="M${b[0]} ${b[1]} L205 265 H130"/><circle cx="${b[0]}" cy="${b[1]}" r="3" fill="#a9dce6"/></g><g fill="#a9c5d5" font-family="Consolas,monospace" font-size="12" letter-spacing="1"><text x="255" y="29">OCZKA OSNOWOWE</text><text x="79" y="285">KOLUMIENKI</text><text x="518" y="290">TRIKOT · PRAWA STRONA</text></g></svg>`;
fs.writeFileSync(path.join(__dirname,'../static/knit-structure.svg'),svg);
const graphite={'#b9e8ef':'#e5e9ec','#60b4c5':'#9eacb5','#318699':'#637481','#1d596e':'#394957','#69aebd':'#a2b3bf','#193e51':'#35434e','#0c293b':'#19232c','#1d5263':'#43525e','#397e91':'#687d8b','#214e64':'#344551','#81beca':'#aebdc6','#39758a':'#73808a','#061d2a':'#151d25','#17485a':'#344551','#438da0':'#718491','#83c9d3':'#c3cdd5','#7aaabd':'#81939f','#a9dce6':'#c6d0d7','#a9c5d5':'#a5b1bb','#bdeaf0':'#e3eaef'};
let grey=svg;for(const [from,to] of Object.entries(graphite))grey=grey.replaceAll(from,to);
fs.writeFileSync(path.join(__dirname,'../static/knit-structure-graphite.svg'),grey);
const steel=grey.replaceAll('#a5b1bb','#526574').replaceAll('#81939f','#607483').replaceAll('#c6d0d7','#455c6c');
fs.writeFileSync(path.join(__dirname,'../static/knit-structure-steel.svg'),steel);
