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
  const h = store.createHospital({ shortName: '嘉義長庚', title: '嘉義長庚紀念醫院', taxId: '22099131', address: '嘉義縣朴子市' });
  store.saveItem({ hospitalId: h.id, name: '服務費', price: 10000, priceMode: 'excl', lastQty: 2 });
  const bytes = store.exportBytes();
  store.close();

  store = openStore(SQL, bytes);
  const list = store.listHospitals();
  assert.equal(list.length, 1);
  assert.equal(list[0].shortName, '嘉義長庚');
  assert.equal(list[0].itemCount, 1);
  const items = store.listItems(h.id);
  assert.equal(items[0].name, '服務費');
  assert.equal(items[0].price, 10000);
  assert.equal(items[0].lastQty, 2);
  store.close();
});

test('同名品項會更新而不是重複新增', () => {
  const store = openStore(SQL, null);
  const h = store.createHospital({ shortName: 'A', title: 'A 醫院' });
  const a = store.saveItem({ hospitalId: h.id, name: '服務費', price: 100, priceMode: 'excl', lastQty: 1 });
  const b = store.saveItem({ hospitalId: h.id, name: '服務費', price: 200, priceMode: 'excl', lastQty: 3 });
  assert.equal(a.id, b.id);
  assert.equal(store.listItems(h.id).length, 1);
  assert.equal(store.listItems(h.id)[0].price, 200);
  store.close();
});

test('刪除醫院會連品項一起刪', () => {
  const store = openStore(SQL, null);
  const h = store.createHospital({ shortName: 'B', title: 'B 醫院' });
  store.saveItem({ hospitalId: h.id, name: 'X', price: 1, priceMode: 'excl', lastQty: 1 });
  store.deleteHospital(h.id);
  assert.equal(store.listHospitals().length, 0);
  store.close();
});

test('搜尋：前綴優先、統編可搜', () => {
  const hospitals = [
    { shortName: '嘉義陽明', title: '嘉義陽明醫院', taxId: '11111111', lastUsedAt: '2026-12-02T00:00:00.000Z' },
    { shortName: '嘉義長庚', title: '嘉義長庚紀念醫院', taxId: '22099131', lastUsedAt: '' },
    { shortName: '台北榮總', title: '臺北榮民總醫院', taxId: '22222222', lastUsedAt: '' },
  ];
  assert.equal(rankHospitals(hospitals, '嘉義')[0].shortName, '嘉義陽明');
  assert.equal(rankHospitals(hospitals, '2209')[0].shortName, '嘉義長庚');
  const items = [
    { name: '服務費', lastUsedAt: '', useCount: 1 },
    { name: '衛材費', lastUsedAt: '', useCount: 2 },
  ];
  assert.equal(rankItems(items, '衛')[0].name, '衛材費');
});
