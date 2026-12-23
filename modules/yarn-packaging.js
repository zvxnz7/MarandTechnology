'use strict';
const packageNames={'tarczówki':['beam','beams'],'kopsy':['cone','cones'],'kontenery':['container','containers']};
function packageType(kind){return packageNames[kind]?.[0]||kind;}
function packageLabel(count,kind){
 const names=packageNames[kind];return [count,names?names[Number(count)===1?0:1]:kind].filter(v=>v!==undefined&&v!==null&&v!=='').join(' ');
}
function legacyQuantity(value){
 return String(value||'').replace(/(\d+)\s+(tarczówk(?:a|i|ę|ek)|kops(?:y|ów)?|kontener(?:y|ów)?)(?![\p{L}])/giu,(match,n,word)=>{
  const w=word.toLocaleLowerCase('pl'),kind=w.startsWith('tarcz')?'tarczówki':w.startsWith('kops')?'kopsy':'kontenery';
  return packageLabel(n,kind);
 });
}
module.exports={packageType,packageLabel,legacyQuantity};
