'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Sheet=require('../modules/technical-sheet');
test('technical sheets use article parameters and escape editable data in both languages',()=>{
  const article={symbol:'TDZ 3 33-25'};
  const spec={tech:{machine_type:'HKS2',gauge:'E28',density:'25'},raw:{width:'163'},targets:{weight:'25 +/- 3',width:'160',pk:'12',pr:'21'},finished_comments:'<test>'};
  const pl=Sheet.render(article,spec,'pl',true),en=Sheet.render(article,spec,'en',false);
  assert.match(pl,/KARTA TECHNICZNA DZIANINY/);assert.match(pl,/163 cm/);
  assert.match(pl,/25 g\/m²/);assert.match(pl,/\+\/- 3 g\/m²/);assert.match(pl,/&lt;test&gt;/);
  assert.match(en,/TECHNICAL DATA SHEET/);assert.match(en,/Greige Index/);
  assert.match(en,/No approved specification/);assert.match(en,/contenteditable="true"/);
});
test('units follow the complete value and tolerance',()=>{
  const spec={tech:{density:'22 courses/cm'},targets:{weight:'25g/m² +/- 3g',width:'160cm +/- 3cm',pk:'12',pr:'21'}};
  const pl=Sheet.render({symbol:'A'},spec,'pl',true),en=Sheet.render({symbol:'A'},spec,'en',true);
  assert.ok(pl.includes('22 ocz/cm'));assert.ok(pl.includes('25 g/m²'));assert.ok(pl.includes('+/- 3 g/m²'));assert.ok(pl.includes('160 cm'));assert.ok(pl.includes('+/- 3 cm'));
  assert.ok(en.includes('22 courses/cm'));assert.ok(en.includes('12 wales/cm'));assert.ok(en.includes('21 courses/cm'));
});
