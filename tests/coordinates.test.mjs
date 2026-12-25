import test from 'node:test';
import assert from 'node:assert/strict';
import {makePlace, numberText, samePosition} from '../firmware/src/coordinates.mjs';
test('zero and negative coordinates are valid; blank fields are not zero', () => {
  assert.equal(makePlace('零点', '0', '-180').latitude,0);
  assert.throws(() => makePlace('零点','','0'));
  assert.throws(() => makePlace('零点','0',''));
  assert.throws(() => makePlace('零点','1e309','0'));
});
test('Chinese and emoji name limits use Unicode code points', () => {
  assert.equal(makePlace(' 沪 '.trim(),31,121).name,'沪');
  assert.doesNotThrow(() => makePlace('🏠'.repeat(64),31,121));
  assert.throws(() => makePlace('沪'.repeat(65),31,121));
  assert.throws(() => makePlace('甲\n乙',31,121));
});
test('display precision preserves integer coordinates and identifies the active place', () => {
  assert.equal(numberText(100),'100'); assert.equal(numberText(0),'0'); assert.equal(numberText(-0.000000001),'0');
  assert(samePosition({latitude:31.230400001,longitude:121.4737},{latitude:31.2304,longitude:121.4737}));
});
