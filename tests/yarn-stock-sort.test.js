'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {DatabaseSync}=require('node:sqlite');
const Y=require('../modules/yarn-warehouse');

test('nagłówek stanów umożliwia sortowanie przędzy',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);let html='';
  Y.handle({db,p:'/magazyn-przedzy',req:{method:'GET',session:{csrf:'x'},user:{id:1,role:'admin'}},res:{},url:new URL('http://localhost/magazyn-przedzy?tab=stock'),send:(a,b,c,body)=>{html=body;},getFlashes:()=>[]});
  for(const key of ['yarn','supplier','lot','date'])assert.match(html,new RegExp('aria-sort="none"><button[^>]*data-yw-sort="'+key+'"'));
  assert.match(html,/class="panel scroll yw-table-scroll yw-stock-table-scroll"/);
  assert.doesNotMatch(html,/data-yw-group-link/);
 }finally{db.close();}
});
test('kliknięcie nagłówka przełącza kolejność z uwzględnieniem numerów',()=>{
 const names=['PA 44f1','PES 22f1','PA 2f1','PA 22f12','PA 22f1'];
 const ordered=[],body={appendChild:r=>ordered.push(r.dataset.yarn)};
 const rows=names.map(yarn=>({dataset:{yarn,owner:'Marand',family:yarn.split(' ')[0],kg:'1',qty:'1',search:yarn},parentElement:body}));
 const buttons=Object.fromEntries(['yarn','supplier','lot','date'].map(key=>{
  const attrs={'aria-sort':'none'},heading={getAttribute:k=>attrs[k],setAttribute:(k,v)=>{attrs[k]=v;}},arrow={textContent:'↕'},events={};
  return [key,{dataset:{ywSort:key},closest:()=>heading,querySelector:()=>arrow,addEventListener:(k,fn)=>{events[k]=fn;},attrs,arrow,events}];
 }));
 const fields={owner:{value:'all'},family:{value:''},yarn:{value:'',replaceChildren:()=>{}},q:{value:''}};
 const filter={elements:fields,addEventListener:()=>{}};
 const totalFields={};const totals={querySelector:k=>totalFields[k]||=( {textContent:''} )};
 const document={querySelector:k=>({'[data-yw-filter]':filter,'[data-yw-totals]':totals}[k]||null),querySelectorAll:k=>k==='[data-yw-row]'?rows:k==='[data-yw-sort]'?Object.values(buttons):[]};
 class Option{constructor(text,value){this.text=text;this.value=value;}}
 vm.runInNewContext(fs.readFileSync(require.resolve('../static/yarn-import.js'),'utf8'),{document,Option,Intl});
 buttons.yarn.events.click();assert.deepEqual(ordered,['PA 2f1','PA 22f1','PA 22f12','PA 44f1','PES 22f1']);
 assert.equal(buttons.yarn.attrs['aria-sort'],'ascending');assert.equal(buttons.yarn.arrow.textContent,'↑');
 ordered.length=0;buttons.yarn.events.click();assert.equal(ordered[0],'PES 22f1');assert.equal(buttons.yarn.attrs['aria-sort'],'descending');
 const dates=['01.01.27','2026-12-24','31.12.2025','25/12/2026',''];
 rows.forEach((r,i)=>Object.assign(r.dataset,{date:dates[i],supplier:['KSO','A','B','C',''][i],lot:['L10','L2','L1','L3',''][i]}));
 ordered.length=0;buttons.date.events.click();assert.deepEqual(ordered,['PA 2f1','PES 22f1','PA 22f12','PA 44f1','PA 22f1']);
 assert.equal(buttons.yarn.attrs['aria-sort'],'none');
 ordered.length=0;buttons.date.events.click();assert.deepEqual(ordered,['PA 44f1','PA 22f12','PES 22f1','PA 2f1','PA 22f1']);
 ordered.length=0;buttons.lot.events.click();assert.deepEqual(ordered,['PA 2f1','PES 22f1','PA 22f12','PA 44f1','PA 22f1']);
 ordered.length=0;buttons.supplier.events.click();assert.deepEqual(ordered,['PES 22f1','PA 2f1','PA 22f12','PA 44f1','PA 22f1']);
});
