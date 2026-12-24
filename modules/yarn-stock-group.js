'use strict';
function stockGroup(label){
 const name=String(label||'').trim();
 const match=name.match(/^(PA|PES)\s*(\d+(?:[.,]\d+)?)/i);
 return match?match[1].toUpperCase()+' '+match[2].replace(',','.'):name?'name:'+name:'';
}
function stockGroupLabel(key){return String(key||'').replace(/^name:/,'');}
module.exports={stockGroup,stockGroupLabel};
