'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Sheet=require('../modules/technical-sheet');
test('technical sheets use article parameters and escape editable data in both languages',()=>{
  const article={symbol:'TDZ 3 33-25'};
  const spec={tech:{machine_type:'HKS2',gauge:'E28',density:'25'},raw:{width:'163'},targets:{weight:'25 +/- 3',width:'160',pk:'12',pr:'21'},finished_comments:'<test>'};
  const pl=Sheet.render(article,spec,'pl',true),en=Sheet.render(article,spec,'en',false);
  assert.match(pl,/KARTA TECHNICZNA DZIANINY/);assert.match(pl,/Szerokość robocza \[cm\]/);assert.match(pl,/>163</);
  assert.match(pl,/Gramatura \[g\/m²\]/);assert.match(pl,/>25</);assert.match(pl,/\+\/- 3/);assert.match(pl,/&lt;test&gt;/);
  assert.match(en,/TECHNICAL DATA SHEET/);assert.match(en,/Greige Index/);
  assert.match(en,/No approved specification/);assert.match(en,/contenteditable="true"/);
  assert.match(pl,/Dodaj parametr/);assert.match(pl,/Drukuj również puste pola/);
  assert.match(en,/Add parameter/);assert.match(en,/Print empty fields too/);
});
test('units follow the complete value and tolerance',()=>{
  const spec={tech:{density:'22 courses/cm'},targets:{weight:'25g/m² +/- 3g',width:'160cm +/- 3cm',pk:'12',pr:'21'}};
  const pl=Sheet.render({symbol:'A'},spec,'pl',true),en=Sheet.render({symbol:'A'},spec,'en',true);
  assert.ok(pl.includes('22 ocz/cm'));assert.ok(pl.includes('Gramatura [g/m²]'));assert.ok(pl.includes('>25<'));assert.ok(pl.includes('+/- 3'));assert.ok(pl.includes('Szerokość [cm]'));assert.ok(pl.includes('>160<'));assert.ok(pl.includes('Grubość / dystans [mm]'));
  assert.ok(en.includes('22 courses/cm'));assert.ok(en.includes('Wale density [wales/cm]'));assert.ok(en.includes('Course density [courses/cm]'));
  assert.ok(pl.includes('Ścisłość kolumienkowa [kol/cm]'));assert.ok(pl.includes('Ścisłość rządkowa [rz/cm]'));
});
