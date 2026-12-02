import test from 'node:test';
import assert from 'node:assert/strict';
import { checkTaxId, normalizeTaxId } from '../src/core/tax-id.js';

test('台積電統編通過', () => {
  assert.equal(checkTaxId('22099131').ok, true);
});

test('錯誤統編不通過', () => {
  assert.equal(checkTaxId('12345678').ok, false);
});

test('長度不足給出提示', () => {
  const r = checkTaxId('123');
  assert.equal(r.ok, false);
  assert.match(r.message, /5 位/);
});

test('只保留數字', () => {
  assert.equal(normalizeTaxId('22-099-131'), '22099131');
});
