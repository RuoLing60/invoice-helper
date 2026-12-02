import test from 'node:test';
import assert from 'node:assert/strict';
import { invoiceDate, periodMonths, rocYear } from '../src/core/date.js';

test('民國年與雙月份', () => {
  const d = new Date(2026, 11, 2);
  assert.equal(rocYear(d), 115);
  assert.equal(periodMonths(d), '十一、十二月份');
  const parts = invoiceDate(d);
  assert.equal(parts.year, 115);
  assert.equal(parts.month2, '12');
  assert.equal(parts.day2, '02');
});

test('單數月從前一個月開始', () => {
  assert.equal(periodMonths(new Date(2026, 0, 15)), '一、二月份');
});
