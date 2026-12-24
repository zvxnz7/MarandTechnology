'use strict';
const hex=v=>/^#[0-9a-f]{6}$/i.test(String(v||''))?String(v).toLowerCase():'';
function hsl(h,s,l){
 s/=100;l/=100;const c=(1-Math.abs(2*l-1))*s,x=c*(1-Math.abs((h/60)%2-1)),m=l-c/2;
 const rgb=h<60?[c,x,0]:h<120?[x,c,0]:h<180?[0,c,x]:h<240?[0,x,c]:h<300?[x,0,c]:[c,0,x];
 return '#'+rgb.map(v=>Math.round((v+m)*255).toString(16).padStart(2,'0')).join('');
}
function hash(s){let n=2166136261;for(const c of String(s).trim().toUpperCase()){n^=c.codePointAt(0);n=Math.imul(n,16777619);}return n>>>0;}
function automatic(label){
 const m=String(label||'').trim().match(/^(PA|PES)\s*(\d+(?:[.,]\d+)?)/i);if(!m)return '';
 const n=Number(m[2].replace(',','.')),fraction=(hash(label)%1000)/1000*.7;
 if(m[1].toUpperCase()==='PA'){
  const light=Math.max(68,Math.min(99,98-(n-22)*.38-fraction*.8));
  return hsl(0,0,light);
 }
 const light=97-20*((n+fraction)/(n+fraction+70));
 return hsl(210,58,light);
}
function purple(value){
 const color=hex(value);if(!color)return false;
 const [r,g,b]=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255);
 const max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;
 if(d<.015||max===0||d/max<.06)return false;
 let hue=max===r?60*((g-b)/d%6):max===g?60*((b-r)/d+2):60*((r-g)/d+4);
 if(hue<0)hue+=360;
 return hue>=245&&hue<=315;
}
function migratePaGrays(db){
 const marker='pa-gray-colors-v1';
 if(db.prepare('SELECT 1 FROM yw_meta WHERE key=?').get(marker))return;
 const rows=db.prepare('SELECT id,label,row_color FROM yw_yarns WHERE row_color IS NOT NULL').all()
  .filter(r=>/^PA\s*\d/i.test(r.label)&&purple(r.row_color));
 db.exec('BEGIN IMMEDIATE');
 try{
  const update=db.prepare('UPDATE yw_yarns SET row_color=NULL WHERE id=?');
  for(const row of rows)update.run(row.id);
  if(rows.length)db.prepare('INSERT OR REPLACE INTO yw_meta(key,value) VALUES(?,?)').run(marker+'-previous',JSON.stringify(rows));
  db.prepare('INSERT INTO yw_meta(key,value) VALUES(?,?)').run(marker,'1');db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}
}
function forYarn(db,label){
 const row=require('./yarn-order-support').findYarn(db,label);
 return hex(row?.row_color)||automatic(row?.label||label);
}
function rowAttr(db,label){
 const color=forYarn(db,label);return color?' class="yw-colored-row" style="--yw-row-color:'+color+'"':'';
}
function lotColor(lot){const n=hash(lot);return hsl(n%360,55,88);}
function lotBadge(lot){
 if(!String(lot||'').trim())return '';
 const label=String(lot).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 return '<span class="yw-lot-badge" style="--yw-lot-color:'+lotColor(lot)+'">'+label+'</span>';
}
function save(db,id,value){
 const color=hex(value);
 if(value&&!color)throw Object.assign(Error('Wybierz poprawny kolor.'),{status:400});
 const result=db.prepare('UPDATE yw_yarns SET row_color=? WHERE id=? AND is_standard=1').run(color||null,Number(id));
 if(!result.changes)throw Object.assign(Error('Nie znaleziono wzorca.'),{status:404});
}
module.exports={hex,automatic,forYarn,rowAttr,lotColor,lotBadge,save,migratePaGrays};
