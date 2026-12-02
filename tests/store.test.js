import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import initSqlJs from 'sql.js';
import { openStore } from '../src/core/db.js';
import { rankHospitals, rankItems } from '../src/core/search.js';

const require = createRequire(import.meta.url);
const wasm = fs.readFileSync(require.resolve('sql.js/dist/sql-wasm.wasm'));
const SQL = await initSqlJs({ wasmBinary: wasm });

test('建立醫院與品項、匯出後重開仍在', () => {
  let store = openStore(SQL, null);
  const h = store.createHospital({ name: '嘉義長庚', note: '固定窗口' });
  store.saveItem({ hospitalId: h.id, model: 'ASH4250-01', name: '服務費', price: 10500 });
  const bytes = store.exportBytes();
  store.close();

  store = openStore(SQL, bytes);
  const list = store.listHospitals();
  assert.equal(list.length, 1);
  assert.equal(list[0].name, '嘉義長庚');
  assert.equal(list[0].note, '固定窗口');
  assert.equal(list[0].itemCount, 1);
  const items = store.listItems(h.id);
  assert.equal(items[0].model, 'ASH4250-01');
  assert.equal(items[0].name, '服務費');
  assert.equal(items[0].price, 10500);
  assert.equal(items[0].lastQty, 1);
  store.close();
});

test('同型號同名品項會更新而不是重複新增', () => {
  const store = openStore(SQL, null);
  const h = store.createHospital({ name: 'A 醫院', note: '' });
  const a = store.saveItem({ hospitalId: h.id, model: 'ASH4250-01', name: '服務費', price: 100 });
  const b = store.saveItem({ hospitalId: h.id, model: 'ASH4250-01', name: '服務費', price: 200 });
  assert.equal(a.id, b.id);
  assert.equal(store.listItems(h.id).length, 1);
  assert.equal(store.listItems(h.id)[0].price, 200);
  store.close();
});

test('品項依商品型號排序', () => {
  const store = openStore(SQL, null);
  const h = store.createHospital({ name: 'B 醫院', note: '' });
  store.saveItem({ hospitalId: h.id, model: 'ZZZ-2', name: 'B', price: 1 });
  store.saveItem({ hospitalId: h.id, model: 'ASH4250-01', name: 'A', price: 1 });
  assert.deepEqual(store.listItems(h.id).map((i) => i.model), ['ASH4250-01', 'ZZZ-2']);
  store.close();
});

test('刪除醫院會連品項一起刪', () => {
  const store = openStore(SQL, null);
  const h = store.createHospital({ name: 'C 醫院', note: '' });
  store.saveItem({ hospitalId: h.id, model: 'X', name: 'X', price: 1 });
  store.deleteHospital(h.id);
  assert.equal(store.listHospitals().length, 0);
  store.close();
});

test('搜尋：醫院名稱、品項型號', () => {
  const hospitals = [
    { name: '嘉義陽明', note: '', lastUsedAt: '2026-12-02T00:00:00.000Z' },
    { name: '嘉義長庚', note: '', lastUsedAt: '' },
    { name: '台北榮總', note: '', lastUsedAt: '' },
  ];
  assert.equal(rankHospitals(hospitals, '嘉義')[0].name, '嘉義陽明');
  const items = [
    { model: 'ZZZ-2', name: 'B', lastUsedAt: '', useCount: 1 },
    { model: 'ASH4250-01', name: 'A', lastUsedAt: '', useCount: 2 },
  ];
  assert.equal(rankItems(items, 'ASH')[0].model, 'ASH4250-01');
});
