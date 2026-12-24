'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
test('okno wydania pokazuje partie od razu i filtruje je podczas pisania',()=>{
 class Element{
  constructor(){this.dataset={};this.children=[];this.events={};this.attrs={};this.value='';}
  addEventListener(name,fn){this.events[name]=fn;}
  fire(name,event={}){this.events[name]?.(event);}
  append(...items){this.children.push(...items);}
  replaceChildren(...items){this.children=items;}
  setAttribute(name,value){this.attrs[name]=value;}
  setCustomValidity(value){this.validityMessage=value;}
  reportValidity(){}
  querySelectorAll(){return this.children.filter(c=>c.dataset.lotId);}
  querySelector(){return this.children.find(c=>c.attrs['aria-pressed']==='true');}
  getBoundingClientRect(){return {top:0};}
 }
 const fields=Object.fromEntries(['owner_filter','stock_id','qty','kg','purpose'].map(k=>[k,new Element()]));
 const form=new Element();form.elements={namedItem:k=>fields[k]};form.reset=()=>{};
 const search=new Element(),count=new Element(),lots=new Element(),available=new Element(),open=new Element(),dialog=new Element();
 const stock=[{id:1,yarn:'PA 22',owner:'Marand',lot:'A1',kind:'kopsy',available_qty:10,available_kg:50},
  {id:2,yarn:'PES 167/48',owner:'Kambra',lot:'B2',kind:'kopsy',available_qty:400,available_kg:2400},
  {id:3,yarn:'PA 44',owner:'Marand',lot:'C3',kind:'tarczówki',package_kind:'beam',available_qty:10,available_kg:1052.5}];
 const nodes={'form':form,'[data-issue-stock-data]':{value:JSON.stringify(stock)},'[data-issue-available]':available,
  '[data-issue-search]':search,'[data-issue-count]':count,'[data-issue-lots]':lots};
 dialog.dataset.stockDialog='send';dialog.querySelector=k=>nodes[k];dialog.showModal=()=>{};
 const document={querySelectorAll:k=>k==='[data-stock-dialog]'?[dialog]:k==='[data-yw-open-issue]'?[open]:[],createElement:()=>new Element()};
 const Option=function(text,value){this.text=text;this.value=value;};
 vm.runInNewContext(fs.readFileSync(require.resolve('../static/yarn-stock-actions.js'),'utf8'),{document,Option});
 open.fire('click');assert.equal(lots.children.length,3);
 search.value='PES 167';search.fire('input');assert.equal(lots.children.length,1);
 lots.children[0].fire('click');assert.equal(fields.stock_id.value,'2');assert.equal(lots.children[0].attrs['aria-pressed'],'true');
 fields.qty.value='2';fields.qty.fire('input');assert.equal(fields.kg.value,'12.0');
 fields.qty.value='200';fields.qty.fire('change');assert.equal(fields.kg.value,'1200.0');
 search.value='PA 22';search.fire('input');assert.equal(fields.stock_id.value,'');assert.equal(fields.qty.value,'');
 search.value='PA 44';search.fire('input');lots.children[0].fire('click');
 fields.qty.value='8';fields.qty.fire('input');assert.equal(fields.kg.value,'842.0');
 fields.qty.value='10';fields.qty.fire('change');assert.equal(fields.kg.value,'1052.5');
 fields.kg.value='1052.456';fields.kg.fire('change');assert.equal(fields.kg.value,'1052.5');
});
