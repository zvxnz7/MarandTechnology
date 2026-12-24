'use strict';
function unitKg(value){
 return Number(value).toLocaleString('pl-PL',{minimumFractionDigits:1,maximumFractionDigits:1,useGrouping:false});
}
module.exports={unitKg};
