'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Sheet=require('../modules/technical-sheet');
test('technical sheets use article parameters and escape editable data in both languages',()=>{
  const article={symbol:'TDZ 3 33-25'};
  const spec={tech:{machine_type:'HKS2',gauge:'E28',density:'25'},raw:{width:'163'},targets:{weight:'25 +/- 3',width:'160',pk:'12',pr:'21'},finished_comments:'<test>'};
  const pl=Sheet.render(article,spec,'pl',true),en=Sheet.render(article,spec,'en',false);
  assert.match(pl,/KARTA TECHNICZNA DZIANINY/);assert.match(pl,/163 cm/);
  assert.match(pl,/25 \+\/- 3 g\/m²/);assert.match(pl,/&lt;test&gt;/);
  assert.match(en,/TECHNICAL DATA SHEET/);assert.match(en,/Greige Index/);
  assert.match(en,/No approved specification/);assert.match(en,/contenteditable="true"/);
});
