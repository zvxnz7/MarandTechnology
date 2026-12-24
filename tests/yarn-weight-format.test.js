'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {unitKg}=require('../modules/yarn-weight-format');
test('masa na sztukę jest wyświetlana z jednym miejscem po przecinku',()=>{
 assert.equal(unitKg(105.25),'105,3');
 assert.equal(unitKg(105.05),'105,1');
 assert.equal(unitKg(105),'105,0');
 assert.equal(unitKg(105.24),'105,2');
});
