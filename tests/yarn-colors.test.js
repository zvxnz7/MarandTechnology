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

test('PA 22 jest niemal białe, a wyższe numery mają wyraźnie ciemniejsze szarości',()=>{
 const gray=c=>{const rgb=[1,3,5].map(i=>parseInt(c.slice(i,i+2),16));assert.equal(rgb[0],rgb[1]);assert.equal(rgb[1],rgb[2]);return rgb[0];};
 const a=gray(C.automatic('PA 22f1')),b=gray(C.automatic('PA 44f1')),c=gray(C.automatic('PA 76f1'));
 assert.ok(a>=245);assert.ok(a-b>=15);assert.ok(b-c>=25);
});
test('stare fiolety PA przechodzą na szarości, pozostałe kolory są zachowane',()=>{
 const db=new DatabaseSync(':memory:');try{
  Y.init(db);
  const pa=O.addYarn(db,'PA 22f1'),other=O.addYarn(db,'PA 44f1'),pes=O.addYarn(db,'PES 22f1');
  C.save(db,pa.id,'#e5d4fa');C.save(db,other.id,'#abcdef');C.save(db,pes.id,'#e5d4fa');
  db.prepare('DELETE FROM yw_meta WHERE key=?').run('pa-gray-colors-v1');
  C.migratePaGrays(db);
  assert.equal(C.forYarn(db,pa.label),C.automatic(pa.label));
  assert.equal(C.forYarn(db,other.label),'#abcdef');assert.equal(C.forYarn(db,pes.label),'#e5d4fa');
  assert.ok(db.prepare('SELECT value FROM yw_meta WHERE key=?').get('pa-gray-colors-v1-previous'));
 }finally{db.close();}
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
