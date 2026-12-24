'use strict';
const defaults=['Marand','Kambra','Martis','Baltex'];
function key(value){return String(value??'').trim().replace(/\s+/g,' ').toLocaleLowerCase('pl');}
function names(values=[]){
 const result=[],seen=new Set();
 for(const value of [...defaults,...values]){
  const label=String(value??'').trim().replace(/\s+/g,' '),k=key(label);
  if(k&&!seen.has(k)){seen.add(k);result.push(label);}
 }
 return result;
}
function canonical(value){const label=String(value??'').trim().replace(/\s+/g,' ');return defaults.find(n=>key(n)===key(label))||label;}
function color(value){
 const k=key(value),fixed={marand:355,kambra:280,martis:32,baltex:215};
 let hash=0;for(const c of k)hash=(hash*31+c.codePointAt(0))>>>0;
 return fixed[k]??hash%360;
}
function badge(value){
 const label=String(value||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 if(key(value)==='marand')return '<span class="yw-owner-logo" title="MARAND"><img src="/static/technical-sheet-logo.jpeg" alt="MARAND"></span>';
 if(key(value)==='baltex')return '<span class="yw-owner-logo yw-owner-logo--baltex" title="Baltex"><img src="/static/baltex-owner-logo.png" alt="Baltex"></span>';
 return label?'<span class="yw-owner-badge" style="--owner-hue:'+color(value)+'">'+label+'</span>':'—';
}
function inLabel(value){
 const text=String(value||'');
 return defaults.find(n=>new RegExp('(^|[^\\p{L}\\p{N}])'+n+'(?=$|[^\\p{L}\\p{N}])','iu').test(text))||'';
}
function labelStyle(value){
 const owner=inLabel(value);return owner?' style="--owner-hue:'+color(owner)+'" class="yw-owner-text"':'';
}
function articleOwner(db,id,symbol){
 try{if(db.prepare("SELECT 1 FROM production_article_status WHERE article_id=? AND status='baltex'").get(Number(id)))return 'Baltex';}catch{}
 return inLabel(symbol);
}
module.exports={names,key,canonical,color,badge,inLabel,labelStyle,articleOwner};
