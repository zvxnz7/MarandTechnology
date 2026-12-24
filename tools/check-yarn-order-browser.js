'use strict';
// Optional browser regression check. Set CHROME_PATH if Chrome is installed elsewhere.
const {spawn}=require('node:child_process');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const Y=require('../modules/yarn-warehouse'),O=require('../modules/yarn-order-support'),D=require('../modules/yarn-receipt-dialog');
const V=require('../views');
const root=path.resolve(__dirname,'..'),chrome=process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const containerText="container 40'";
async function main(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'marand-browser-')),db=new DatabaseSync(':memory:');
 Y.init(db,dir);O.addYarn(db,'PES 22f1');
 const data={number:'1/2026',supplier:'KSO',yarn:'PES 22f1 dtex',price_value:3.47,currency:'EUR',price:'3,47 EUR',schedule:[{kind:'tarczówki',packages:9,size:'30x21',eta:'styczeń'}]};
 if(process.env.LEGACY_ORDER==='1'){delete data.schedule;delete data.price_value;data.quantity='9 tarczówki · 30x21';data.eta='styczeń';}
 if(process.env.NEW_ORDER!=='1')db.prepare("INSERT INTO yw_orders(id,number,data,status) VALUES(1,?,?,'open')").run(data.number,JSON.stringify(data));
 let posted='',failNext=process.env.FAIL_ORDER==='1';
 const server=http.createServer((req,res)=>{
  if(req.url.startsWith('/static/')){const f=path.join(root,req.url.split('?')[0]);if(!fs.existsSync(f)){res.statusCode=404;return res.end();}res.setHeader('content-type',f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'application/octet-stream');return res.end(fs.readFileSync(f));}
  if(req.method==='POST'){posted='';req.on('data',c=>posted+=c);return req.on('end',()=>{
   if(failNext){failNext=false;res.writeHead(503,{'content-type':'text/html'});return res.end('<main><div class="notice warning">Testowy błąd zapisu</div></main>');}
   try{Y.handle({db,p:'/magazyn-przedzy/order',req:{method:'POST',session:{csrf:'test'},user:{id:1,name:'Test',role:'admin'}},res,form:Object.fromEntries(new URLSearchParams(posted)),redirect:()=>{res.writeHead(303,{Location:'/magazyn-przedzy?tab=orders'});res.end();}});}
   catch(e){res.statusCode=400;res.end(e.stack);}
  });}
  if(process.env.MISSING_YARN==='1'&&db.prepare('SELECT count(*) n FROM yw_orders').get().n)db.exec('UPDATE yw_yarns SET is_standard=0');
  const orders=db.prepare('SELECT * FROM yw_orders').all().map(o=>O.statusAndEta(db,o));
  const user={id:1,name:'Test',role:'admin'};
  res.setHeader('content-type','text/html; charset=utf-8');res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; form-action 'self'");
  res.end(V.layout({user,csrf:'test',body:O.render(db,orders,'/magazyn-przedzy','test',user)+D.render(db,'/magazyn-przedzy','test',orders,'2026-01-01')}));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const proc=spawn(chrome,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+dir,'about:blank'],{windowsHide:true,stdio:'ignore'});
 try{
  const active=path.join(dir,'DevToolsActivePort');for(let i=0;i<100&&!fs.existsSync(active);i++)await sleep(100);
  const port=fs.readFileSync(active,'utf8').split(/\r?\n/)[0];
  const target=await (await fetch(`http://127.0.0.1:${port}/json/new?http://127.0.0.1:${server.address().port}/`,{method:'PUT'})).json();
  const ws=new WebSocket(target.webSocketDebuggerUrl),pending=new Map(),errors=[];let seq=0;
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);};
  await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
  const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
  const evaluate=async expression=>(await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})).result;
  await call('Runtime.enable');for(let i=0;i<60;i++){if((await evaluate("document.readyState==='complete' && !!document.querySelector('[data-yw-new]')")).value)break;await sleep(100);}
  if(process.env.NEW_ORDER==='1'){
   await evaluate("document.querySelector('[data-yw-new]').click();const f=document.querySelector('[data-yw-order-form]');f.elements.supplier.value='KSO';f.elements.yarn.value='PES 22f1 dtex';f.elements.price_value.value='3,47';"+
    (process.env.CONTAINER_ORDER==='1'?"const k=f.querySelector('[data-kind]');k.value='kopsy';k.dispatchEvent(new Event('change',{bubbles:true}));f.querySelector('[data-packages]').value="+JSON.stringify(containerText)+";f.querySelector('[data-packages]').dispatchEvent(new Event('input',{bubbles:true}));":"f.querySelector('[data-packages]').value='9';")+"f.requestSubmit()");
   if(process.env.FAIL_ORDER==='1'){
    for(let i=0;i<60;i++){if((await evaluate("!document.querySelector('[data-yw-save-error]').hidden")).value)break;await sleep(100);}
    const state=await evaluate("({open:document.querySelector('[data-yw-order-dialog]').open,qty:document.querySelector('[data-packages]').value,error:document.querySelector('[data-yw-save-error]').textContent})");
    if(!state.value?.open||state.value.qty!==containerText||!state.value.error)throw Error('Failed save lost form data: '+JSON.stringify(state.value));
    await evaluate("document.querySelector('[data-yw-order-form]').requestSubmit()");
   }
   for(let i=0;i<60;i++){if(db.prepare('SELECT count(*) n FROM yw_orders').get().n&&((await evaluate("document.readyState==='complete' && !!document.querySelector('[data-yw-edit]')")).value))break;await sleep(100);}
   if(!db.prepare('SELECT count(*) n FROM yw_orders').get().n)throw Error('New order failed: '+JSON.stringify(errors));
   if(process.env.CONTAINER_ORDER==='1'){
    const saved=JSON.parse(db.prepare('SELECT data FROM yw_orders WHERE id=1').get().data);
    if(saved.schedule[0].containerQty!==1||saved.schedule[0].containerLabel!==containerText)throw Error('Container quantity was not saved');
   }
  }
  await evaluate("document.querySelector('[data-yw-edit]').click()");await sleep(200);
  const state=await evaluate("({open:document.querySelector('[data-yw-order-dialog]').open,id:document.querySelector('[data-yw-order-form]').elements.namedItem('id').value,supplier:document.querySelector('[data-yw-order-form]').elements.namedItem('supplier').value})");
  console.log('Edit state:',state.value,'Errors:',errors);
  if(!state.value?.open||state.value.id!=='1')throw Error('Edit dialog failed: '+JSON.stringify(errors));
  await evaluate("document.querySelector('[data-yw-order-form]').requestSubmit()");await sleep(500);
  const saved=JSON.parse(db.prepare('SELECT data FROM yw_orders WHERE id=1').get().data);
  console.log('Submitted:',Boolean(posted),'Correction:',saved.correction,'Errors:',errors);if(!posted.includes('id=1')||saved.correction!==1)throw Error('Edit submission failed');ws.close();
 }finally{proc.kill();server.close();db.close();await sleep(300);try{fs.rmSync(dir,{recursive:true,force:true});}catch{}}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
