'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const Y=require('../modules/yarn-warehouse');
const O=require('../modules/yarn-order-support');
const C=require('../modules/yarn-colors');
test('odcienie rodzin różnią się, niższy numer jest jaśniejszy',()=>{
 const light=c=>[1,3,5].reduce((n,i)=>n+parseInt(c.slice(i,i+2),16),0);
 for(const family of ['PA','PES']){
  const a=C.automatic(family+' 22f1'),b=C.automatic(family+' 76f1');
  assert.notEqual(a,b);assert.ok(light(a)>light(b));
 }
 assert.notEqual(C.automatic('PA 22f1'),C.automatic('PES 22f1'));
});
test('kolor wzorca działa też dla powiązanych nazw i można go przywrócić',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);const standard=O.addYarn(db,'PA 22f1');
  O.linkYarn(db,'Stara nazwa',standard.id);
  C.save(db,standard.id,'#abcdef');
  assert.equal(C.forYarn(db,'Stara nazwa'),'#abcdef');
  assert.match(C.rowAttr(db,'PA 22f1'),/#abcdef/);
  assert.throws(()=>C.save(db,standard.id,'red'));
  C.save(db,standard.id,'');assert.equal(C.forYarn(db,'PA 22f1'),C.automatic('PA 22f1 dtex'));
 }finally{db.close();}
});
test('LOT ma własny, powtarzalny kolor i bezpieczną etykietę',()=>{
 assert.equal(C.lotColor(' LOT-1 '),C.lotColor('lot-1'));
 assert.notEqual(C.lotColor('LOT-1'),C.lotColor('LOT-2'));
 assert.match(C.lotBadge('<script>'),/&lt;script&gt;/);
});
