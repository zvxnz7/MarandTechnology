'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const Quotes=require('../modules/sales-quotes');
const PDF=require('../modules/sales-quote-pdf');
test('nagłówki gramatury i szerokości mają jednostki w języku oferty',()=>{
 const weight={pl:'Gramatura',en:'gsm'},width={pl:'Szerokość',en:'Width'};
 assert.equal(PDF.parameterHeading(weight,'pl'),'Gramatura [g/m²]');
 assert.equal(PDF.parameterHeading(weight,'en'),'Grammage [g/m²]');
 assert.equal(PDF.parameterHeading(width,'pl'),'Szerokość [cm]');
 assert.equal(PDF.parameterHeading(width,'en'),'Width [cm]');
 assert.equal(PDF.parameterHeading({pl:'Szerokość [cm]'},'pl'),'Szerokość [cm]');
 assert.equal(PDF.parameterHeading({pl:'Kolor'},'pl'),'Kolor');
});
test('oferta: waluty, jednostki i parametry są zachowywane',()=>{
 const q=Quotes.validate(JSON.stringify({company:'Test',date:'2026-12-23',language:'en',
  params:[{label:'Width',pl:'Szerokość',en:'Width'}],
  rows:[{product:'A',price:'3,50',currency:'PLN',unit:'m²',values:{p0:'140 cm'}}]}));
 assert.equal(q.rows[0].unit,'m²');assert.equal(q.params[0].pl,'Szerokość');
 assert.throws(()=>Quotes.validate('{}'));
 const pdf=PDF.create({...q,number:'1/TEST/2026'});
 assert.equal(pdf.subarray(0,8).toString(),'%PDF-1.4');
 assert.match(pdf.toString('latin1'),/\/Type \/Page /);
});
test('oferta: wiele parametrów przechodzi na kolejne strony',()=>{
 const params=Array.from({length:12},(_,i)=>({key:'p'+i,label:'Parametr '+i}));
 const pdf=PDF.create({number:'1/TEST/2026',date:'2026-12-23',company:'Test',params,rows:[{product:'A',values:{},price:'1',currency:'EUR',unit:'kg'}]});
 assert.match(pdf.toString('latin1'),/\/Count 3\b/);
});

test('oferta: osadzone czcionki Unicode i stopka generowania',()=>{
 const pdf=PDF.create({number:'1/ŁÓDŹ/2026',date:'2026-12-23',company:'Łódź',author:'Wojtek Mantusz',generatedBy:'WM',generatedAt:'2026-12-23T12:00:00Z',rows:[{product:'Przędza'}]});
 const text=pdf.toString('latin1');
 assert.equal((text.match(/\/Subtype \/Type0\b/g)||[]).length,2);
 assert.equal((text.match(/\/FontFile2\b/g)||[]).length,2);
 assert.equal((text.match(/\/ToUnicode\b/g)||[]).length,2);
});

test('cena netto w pozycjach PDF jest pogrubiona',()=>{
 const pdf=PDF.create({number:'1/TEST/2026',date:'2026-12-23',company:'Test',params:[],
  rows:[{product:'A',price:'21,38',currency:'EUR',unit:'mb'},{product:'B',price:'25,00',currency:'PLN',unit:'kg'}]});
 assert.equal((pdf.toString('latin1').match(/BT \/F2 8\.5 Tf/g)||[]).length,2);
});
test('oferty: inicjalizacja i pusty widok',()=>{
 const db=new DatabaseSync(':memory:');try{
  Quotes.init(db);Quotes.init(db);let html='';
  assert.equal(Quotes.handle({db,p:'/sales/quotes',req:{method:'GET',user:{name:'Test'},session:{csrf:'x'}},
   res:{},url:new URL('http://localhost/sales/quotes'),todayWarsaw:()=> '2026-12-23',getFlashes:()=>[],
   send:(req,res,status,body)=>{html=body;}}),true);
  assert.match(html,/Dodaj ofertę/);assert.match(html,/class="quote-items" data-quote-items/);
  assert.doesNotMatch(html,/<thead data-quote-head>/);
 }finally{db.close();}
});
