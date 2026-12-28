'use strict';
// Spreadsheet cells may contain an integer written as 580.0 or 580,0.
function wholeLabel(value){
 const s=String(value??'').trim();
 const m=s.match(/^(\d+)(?:[.,]0+)?$/);
 return m&&Number.isSafeInteger(Number(m[1]))?String(Number(m[1])):s;
}
function ends(value){
 const s=String(value??'').trim();if(!s)return '';
 const normalized=wholeLabel(s);
 if(!/^\d+$/.test(normalized)||!Number.isSafeInteger(Number(normalized)))
  throw Object.assign(Error('Ends musi być liczbą całkowitą, bez ułamków.'),{status:400});
 return normalized;
}
module.exports={wholeLabel,ends};
