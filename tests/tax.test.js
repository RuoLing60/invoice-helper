import test from 'node:test';
import assert from 'node:assert/strict';
import { computeInvoice, allocate } from '../src/core/tax.js';

test('二聯式：總計含稅，稅額僅供顯示', () => {
  const r = computeInvoice([{ qty: 1, price: 10000 }], '2');
  assert.equal(r.total, 10000);
  assert.equal(r.tax, 476);
  assert.equal(r.sales, 9524);
  assert.equal(r.lines[0].amount, 10000);
});

test('三聯式未稅：銷售額＋5%', () => {
  const r = computeInvoice([{ qty: 1, price: 10000 }], '3', 'excl');
  assert.equal(r.sales, 10000);
  assert.equal(r.tax, 500);
  assert.equal(r.total, 10500);
});

test('三聯式含稅：反推銷售額', () => {
  const r = computeInvoice([{ qty: 1, price: 10500 }], '3', 'incl');
  assert.equal(r.total, 10500);
  assert.equal(r.tax, 500);
  assert.equal(r.sales, 10000);
  assert.equal(r.lines[0].amount, 10000);
});

test('營業稅可以手動調整（三聯未稅）', () => {
  const r = computeInvoice([{ qty: 1, price: 10000 }], '3', 'excl', 501);
  assert.equal(r.sales, 10000);
  assert.equal(r.tax, 501);
  assert.equal(r.total, 10501);
  assert.equal(r.override, true);
});

test('營業稅可以手動調整（三聯含稅）', () => {
  const r = computeInvoice([{ qty: 1, price: 10500 }], '3', 'incl', 600);
  assert.equal(r.total, 10500);
  assert.equal(r.tax, 600);
  assert.equal(r.sales, 9900);
  assert.equal(r.lines.reduce((a, l) => a + l.amount, 0), 9900);
});

test('營業稅可以手動調整（二聯，總計不變）', () => {
  const r = computeInvoice([{ qty: 1, price: 10000 }], '2', 'incl', 500);
  assert.equal(r.total, 10000);
  assert.equal(r.tax, 500);
  assert.equal(r.sales, 9500);
});

test('三聯含稅：多列金額分攤後加總等於銷售額', () => {
  const r = computeInvoice([{ qty: 1, price: 100 }, { qty: 1, price: 100 }, { qty: 1, price: 99 }], '3', 'incl');
  const sum = r.lines.reduce((a, l) => a + l.amount, 0);
  assert.equal(sum, r.sales);
  assert.equal(r.total, 299);
  assert.equal(r.tax, 14);
  assert.equal(r.sales, 285);
});

test('數量可以有兩位小數', () => {
  const r = computeInvoice([{ qty: 1.5, price: 100 }], '3', 'excl');
  assert.equal(r.sales, 150);
  assert.equal(r.tax, 8);
  assert.equal(r.total, 158);
});

test('最大餘數法總和固定', () => {
  const parts = allocate([1, 1, 1], 100);
  assert.equal(parts.reduce((a, b) => a + b, 0), 100);
  assert.deepEqual(parts, [34, 33, 33]);
});
