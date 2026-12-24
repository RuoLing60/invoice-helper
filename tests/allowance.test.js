import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import initSqlJs from 'sql.js';
import { calcFromExcl, calcFromTax, calcFromGross, calcContractAllowance, sumAllowance } from '../src/core/allowance.js';
import { openStore } from '../src/core/db.js';

const require = createRequire(import.meta.url);
const wasm = fs.readFileSync(require.resolve('sql.js/dist/sql-wasm.wasm'));
const SQL = await initSqlJs({ wasmBinary: wasm });

test('折讓：未稅 3524 自動算出稅 176、含稅 3700', () => {
  assert.deepEqual(calcFromExcl(3524), { excl: 3524, tax: 176, gross: 3700 });
});

test('折讓：含稅 3370 立即反推未稅 3210、稅 160', () => {
  assert.deepEqual(calcFromGross(3370), { excl: 3210, tax: 160, gross: 3370 });
});

test('折讓：可直接改營業稅，含稅跟著變', () => {
  assert.deepEqual(calcFromTax(3524, 180), { excl: 3524, tax: 180, gross: 3704 });
});

test('折讓：合計為各列加總', () => {
  const rows = [calcFromExcl(3524), calcFromGross(3370), calcFromTax(1000, 49)];
  assert.deepEqual(sumAllowance(rows), { excl: 7734, tax: 385, gross: 8119 });
});

test('折讓草稿：可自訂名稱、更新同一張、載入、刪除，匯出重開仍在', () => {
  let store = openStore(SQL, null);
  const first = store.saveAllowanceDraft({
    name: '我的草稿',
    hospitalId: 'h-1',
    hospitalName: 'A 醫院',
    payload: { dateText: '2026年12月24日', rows: [{ name: '品項', excl: 100 }] },
  });
  assert.equal(first.name, '我的草稿');
  assert.equal(first.payload.rows[0].name, '品項');
  const second = store.saveAllowanceDraft({
    id: first.id,
    name: '改名後的草稿',
    hospitalId: 'h-1',
    hospitalName: 'A 醫院',
    payload: { dateText: '2026年12月25日', rows: [] },
  });
  assert.equal(second.id, first.id);
  assert.equal(second.name, '改名後的草稿');
  assert.equal(store.listAllowanceDrafts().length, 1);
  const bytes = store.exportBytes();
  store.close();
  store = openStore(SQL, bytes);
  const loaded = store.getAllowanceDraft(first.id);
  assert.equal(loaded.name, '改名後的草稿');
  assert.equal(loaded.payload.dateText, '2026年12月25日');
  assert.equal(store.deleteAllowanceDraft(first.id).id, first.id);
  assert.equal(store.listAllowanceDrafts().length, 0);
  store.close();
});
test('進階合約：售價 16700、1%、一倍數量 → 含稅折讓 167、未稅 159、稅 8', () => {
  assert.deepEqual(calcContractAllowance(16700, 1, 1, 'incl'), { excl: 159, tax: 8, gross: 167 });
});

test('進階合約：數量 2 會照數量累乘', () => {
  assert.deepEqual(calcContractAllowance(16700, 2, 1, 'incl'), { excl: 318, tax: 16, gross: 334 });
});

test('進階合約：未稅基礎與含稅基礎可切換', () => {
  assert.deepEqual(calcContractAllowance(105, 1, 5, 'incl'), calcFromGross(5));
  assert.deepEqual(calcContractAllowance(105, 1, 5, 'excl'), calcFromExcl(5));
});
