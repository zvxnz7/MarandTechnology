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
  assert.match(html,/aria-sort="none"><button[^>]*data-yw-sort-yarn/);
  assert.doesNotMatch(html,/data-yw-group-link/);
 }finally{db.close();}
});
test('kliknięcie nagłówka przełącza kolejność z uwzględnieniem numerów',()=>{
 const names=['PA 44f1','PES 22f1','PA 2f1','PA 22f12','PA 22f1'];
 const ordered=[],body={appendChild:r=>ordered.push(r.dataset.yarn)};
 const rows=names.map(yarn=>({dataset:{yarn,owner:'Marand',family:yarn.split(' ')[0],kg:'1',qty:'1',search:yarn},parentElement:body}));
 const attrs={'aria-sort':'none'},heading={getAttribute:k=>attrs[k],setAttribute:(k,v)=>{attrs[k]=v;}},arrow={textContent:'↕'},events={};
 const button={closest:()=>heading,querySelector:()=>arrow,addEventListener:(k,fn)=>{events[k]=fn;}};
 const fields={owner:{value:'all'},family:{value:''},yarn:{value:'',replaceChildren:()=>{}},q:{value:''}};
 const filter={elements:fields,addEventListener:()=>{}};
 const totalFields={};const totals={querySelector:k=>totalFields[k]||=( {textContent:''} )};
 const document={querySelector:k=>({'[data-yw-filter]':filter,'[data-yw-totals]':totals,'[data-yw-sort-yarn]':button}[k]||null),querySelectorAll:k=>k==='[data-yw-row]'?rows:[]};
 class Option{constructor(text,value){this.text=text;this.value=value;}}
 vm.runInNewContext(fs.readFileSync(require.resolve('../static/yarn-import.js'),'utf8'),{document,Option,Intl});
 events.click();assert.deepEqual(ordered,['PA 2f1','PA 22f1','PA 22f12','PA 44f1','PES 22f1']);
 assert.equal(attrs['aria-sort'],'ascending');assert.equal(arrow.textContent,'↑');
 ordered.length=0;events.click();assert.equal(ordered[0],'PES 22f1');assert.equal(attrs['aria-sort'],'descending');
});
