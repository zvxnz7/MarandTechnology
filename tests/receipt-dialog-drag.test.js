'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const Owners=require('../modules/yarn-owners');
test('MARAND ma małe logo, pozostali właściciele zachowują oznaczenia',()=>{
 assert.match(Owners.badge(' marand '),/<img[^>]*alt="MARAND"/);
 assert.match(Owners.badge('Baltex'),/<img[^>]*alt="Baltex"/);
});
test('nagłówek przesuwa okno i przy zamknięciu przywraca położenie',()=>{
 const source=fs.readFileSync(require.resolve('../static/app.js'),'utf8');
 const start=source.indexOf("document.querySelectorAll('dialog[data-draggable-dialog]')");
 const end=source.indexOf("\ndocument.addEventListener('click'",start);
 assert.ok(start>=0&&end>start);
 const events={},close={},attrs={},style={removeProperty(k){delete this[k];}};
 const handle={setAttribute:(k,v)=>attrs[k]=v,addEventListener:(k,fn)=>events[k]=fn,setPointerCapture:()=>{}};
 const dialog={style,offsetWidth:600,querySelector:()=>handle,getBoundingClientRect:()=>({left:100,top:80}),addEventListener:(k,fn)=>close[k]=fn};
 vm.runInNewContext(source.slice(start,end),{document:{querySelectorAll:()=>[dialog]},window:{innerWidth:1000,innerHeight:800}});
 events.pointerdown({button:0,pointerId:1,clientX:120,clientY:100,target:{closest:()=>null}});
 events.pointermove({pointerId:1,clientX:320,clientY:200});
 assert.equal(style.left,'300px');assert.equal(style.top,'180px');
 events.pointermove({pointerId:1,clientX:5000,clientY:-5000});
 assert.equal(style.left,'900px');assert.equal(style.top,'0px');
 close.close();assert.equal(style.left,undefined);assert.equal(style.top,undefined);
});
