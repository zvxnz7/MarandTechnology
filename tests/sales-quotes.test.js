'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const Quotes=require('../modules/sales-quotes');
const PDF=require('../modules/sales-quote-pdf');
const {loadFont}=require('../modules/pdf-truetype');
test('nagłówki gramatury i szerokości mają jednostki w języku oferty',()=>{
 const weight={pl:'Gramatura',en:'gsm'},width={pl:'Szerokość',en:'Width'};
 assert.equal(PDF.parameterHeading(weight,'pl'),'Gram [g/m²]');
 assert.equal(PDF.parameterHeading(weight,'en'),'gsm');
 assert.equal(PDF.parameterHeading({en:'Composition'},'en'),'Yarn');
 assert.equal(PDF.parameterHeading(width,'pl'),'Szer. [cm]');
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
test('oferta: dodatkowe parametry są w kolejnych wierszach na tej samej stronie',()=>{
 const params=Array.from({length:12},(_,i)=>({key:'p'+i,label:'Parametr '+i}));
 const pdf=PDF.create({number:'1/TEST/2026',date:'2026-12-23',company:'Test',params,rows:[{product:'A',values:{},price:'1',currency:'EUR',unit:'kg'}]});
 assert.match(pdf.toString('latin1'),/\/Count 1\b/);
});

test('oferta: cztery parametry pozostają w kolumnach także przy długich nagłówkach i wartościach',()=>{
 const params=['Composition','Grammage','Width','Colour'].map((en,i)=>({key:'p'+i,en}));
 assert.equal(PDF.useParameterRows(params),false);
 assert.equal(PDF.useParameterRows([...params,{key:'p4',en:'Finish'}]),true);
 const value='Long composition '.repeat(5).trim();
 const pdf=PDF.create({number:'8/ITECO/2026',date:'2026-12-28',company:'Iteco',language:'en',params,
  rows:[{product:'PTS III',values:{p0:value},price:'0,94',currency:'EUR',unit:'mb'}]}).toString('latin1');
 const regular=loadFont(false),bold=loadFont(true);
 assert.ok(pdf.includes('<'+bold.encode('gsm')+'> Tj'));
 assert.ok(pdf.includes('<'+bold.encode('Yarn')+'> Tj'));
 assert.ok(pdf.includes('<'+regular.encode(value)+'> Tj'));
});

test('oferta: cena, waluta i jednostka są w jednej komórce',()=>{
 const pdf=PDF.create({number:'1/TEST/2026',date:'2026-12-23',company:'Test',params:[],
  rows:[{product:'A',price:'21,38',currency:'EUR',unit:'mb'}]}).toString('latin1');
 const regular=loadFont(false),bold=loadFont(true);
 assert.ok(pdf.includes('<'+bold.encode('21,38')+'> Tj'));
 assert.ok(pdf.includes('<'+regular.encode(' EUR/mb')+'> Tj'));
});

test('oferta: nagłówek Product jest wyśrodkowany w kolumnie',()=>{
 const pdf=PDF.create({number:'1/TEST/2026',date:'2026-12-28',company:'Test',language:'en',
  params:[{key:'p0',en:'Yarn'}],rows:[{product:'A',values:{p0:'PA'},price:'1',currency:'EUR',unit:'mb'}]}).toString('latin1');
 const product=loadFont(true).encode('Product');
 const match=pdf.match(new RegExp('BT /F2 8 Tf 1 0 0 1 ([\\d.]+) [\\d.]+ Tm <'+product+'> Tj'));
 assert.ok(match);assert.ok(Number(match[1])>100);
});

test('oferta: warunki zamówienia są drukowane małą czcionką pod informacjami',()=>{
 assert.equal(PDF.orderTerms('pl'),'Zamówienie produktu oznacza akceptację warunków oferty oraz Regulaminu zamówień.');
 const pdf=PDF.create({number:'1/TEST/2026',date:'2026-12-28',company:'Test',notes:'Uwagi klienta',
  rows:[{product:'A',price:'1',currency:'EUR',unit:'mb'}]}).toString('latin1');
 const italic=loadFont(false,true);
 assert.ok(pdf.includes('BT /F3 7.5 Tf'));
 assert.ok(pdf.includes('<'+italic.encode(PDF.orderTerms('pl'))+'> Tj'));
 assert.match(PDF.orderTerms('en'),/acceptance of the terms/);
});

test('oferta bez informacji dodatkowych nie drukuje pustej sekcji',()=>{
 const pdf=PDF.create({number:'1/TEST/2026',date:'2026-12-28',company:'Test',notes:'  ',
  rows:[{product:'A',price:'1',currency:'EUR',unit:'mb'}]}).toString('latin1');
 const bold=loadFont(true),italic=loadFont(false,true);
 assert.ok(!pdf.includes('<'+bold.encode('Uwagi:')+'> Tj'));
 assert.ok(pdf.includes('<'+italic.encode(PDF.orderTerms('pl'))+'> Tj'));
});

test('oferta: osadzone czcionki Unicode i stopka generowania',()=>{
 const pdf=PDF.create({number:'1/ŁÓDŹ/2026',date:'2026-12-23',company:'Łódź',author:'Wojtek Mantusz',generatedBy:'WM',generatedAt:'2026-12-23T12:00:00Z',rows:[{product:'Przędza'}]});
 const text=pdf.toString('latin1');
 assert.equal((text.match(/\/Subtype \/Type0\b/g)||[]).length,3);
 assert.equal((text.match(/\/FontFile2\b/g)||[]).length,3);
 assert.equal((text.match(/\/ToUnicode\b/g)||[]).length,3);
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
  assert.doesNotMatch(html,/<thead data-quote-head>/);assert.match(html,/data-quote-preview/);
 }finally{db.close();}
});

test('lista ofert pokazuje inicjały autora i podgląd w programie',()=>{
 const db=new DatabaseSync(':memory:');try{
  Quotes.init(db);
  const data={company:'Test',date:'2026-12-23',author:'Wojtek Mantusz',rows:[{product:'A',values:{}}],params:[]};
  db.prepare('INSERT INTO sales_quotes(year,sequence,number,company,date,data,updated_at) VALUES(?,?,?,?,?,?,?)')
   .run(2026,1,'1/TEST/2026','Test',data.date,JSON.stringify(data),data.date);
  let html='';
  Quotes.handle({db,p:'/sales/quotes',req:{method:'GET',user:{name:'Test'},session:{csrf:'x'}},res:{},
   url:new URL('http://localhost/sales/quotes'),todayWarsaw:()=>data.date,getFlashes:()=>[],
   send:(req,res,status,body)=>{html=body;}});
  assert.match(html,/<th>Autor<\/th>/);assert.match(html,/<td>WM<\/td>/);
  assert.match(html,/data-quote-preview-id="1"/);assert.match(html,/data-saved-quote-dialog/);
  assert.doesNotMatch(html,/action="\/sales\/quotes\/save-pdf"/);
  assert.doesNotMatch(html,/title="Otwórz PDF"/);
 }finally{db.close();}
});

test('lista ofert domyślnie pokazuje 50 najnowszych i udostępnia pozostałe do filtrowania',()=>{
 const db=new DatabaseSync(':memory:');try{
  Quotes.init(db);
  const insert=db.prepare('INSERT INTO sales_quotes(year,sequence,number,company,date,data,updated_at) VALUES(?,?,?,?,?,?,?)');
  for(let i=1;i<=105;i++){
   const data={company:'Firma '+i,date:'2026-12-23',rows:[{product:'Artykuł '+i}],params:[]};
   insert.run(2026,i,i+'/FIRMA/2026',data.company,data.date,JSON.stringify(data),data.date);
  }
  let html='';Quotes.handle({db,p:'/sales/quotes',req:{method:'GET',user:{name:'Test'},session:{csrf:'x'}},res:{},
   url:new URL('http://localhost/sales/quotes'),todayWarsaw:()=> '2026-12-23',getFlashes:()=>[],
   send:(req,res,status,body)=>{html=body;}});
  assert.match(html,/data-quote-page-size><option selected>50<\/option><option>100<\/option>/);
  assert.equal((html.match(/<tr data-quote-row hidden/g)||[]).length,55);
  assert.equal((html.match(/<tr data-quote-row/g)||[]).length,105);
  assert.match(html,/data-quote-pagination/);
 }finally{db.close();}
});
