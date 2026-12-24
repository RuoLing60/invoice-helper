import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import initSqlJs from 'sql.js';
import { calcFromExcl, calcFromTax, calcFromGross, calcContractAllowance, sumAllowance, scaleAllowanceForQty } from '../src/core/allowance.js';
import { openStore } from '../src/core/db.js';
import { renderAllowancePaper } from '../src/ui/allowance-paper.js';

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
test('品項型號：新存與修改一律大寫，舊的小寫資料讀取也顯示大寫', () => {
  const store = openStore(SQL, null);
  const h = store.createHospital({ name: '大寫醫院', code: 'UP' });
  const item = store.saveItem({ hospitalId: h.id, model: 'asc4250-01', name: '服務費', price: 16700 });
  assert.equal(item.model, 'ASC4250-01');
  const updated = store.updateItem(item.id, { model: 'lower-2', name: '服務費', price: 16700 });
  assert.equal(updated.model, 'LOWER-2');
  // 模擬改版前已存在的小寫資料：不改資料庫結構，讀取時轉大寫、查詢仍找得到
  store.db.run("UPDATE items SET model = 'old-lower' WHERE id = ?", [item.id]);
  assert.equal(store.getItem(item.id).model, 'OLD-LOWER');
  assert.equal(store.listItems(h.id)[0].model, 'OLD-LOWER');
  assert.equal(store.findItem(h.id, 'old-lower', '服務費').id, item.id);
  store.close();
});

test('折讓預覽：買受人名稱顯示醫院名，其他買受人欄位與賣方欄位保持空白', () => {
  const html = renderAllowancePaper({
    rows: [],
    dateText: '2026年12月24日',
    totals: { excl: 0, tax: 0 },
    buyer: '長庚醫院',
  });
  assert.match(html, /原進貨營業人（或買受人）名稱：<\/span><span class="al-buyer-name">長庚醫院<\/span>/);
  assert.match(html, /營利事業統一編號：<\/span><i><\/i>/);
  assert.match(html, /聯絡地址：<\/span><i><\/i>/);
  assert.doesNotMatch(html, /al-seller-value">[^<]+</);
});
test('折讓預覽：有內容的列也不打勾，填寫資料欄位有對應樣式', () => {
  const html = renderAllowancePaper({
    rows: [{ key: 'a_1', model: 'ASC4250-01', name: '服務費', qty: 2, excl: 108, tax: 5, gross: 113, invType: '三', invDate: '2026/12/24', invNumber: 'AB12345678' }],
    dateText: '2026年12月24日',
    totals: { excl: 108, tax: 5 },
    buyer: '長庚醫院',
  });
  // 表頭的「（打✓處）」是固定格式文字；資料列的應稅／零稅率／免稅格不得有任何勾選
  assert.doesNotMatch(html, /<td class="al-check">[^<]+<\/td>/);
  assert.match(html, /class="al-name-cell">服務費<\/td>/);
  assert.match(html, /class="al-num">108<\/td>/);
  assert.match(html, /class="al-buyer-name">長庚醫院<\/span>/);
});
test('手動折讓：數量 1→2 時含稅 37,000 變 74,000、未稅與稅額同步倍數，回到 1 還原', () => {
  const row = { ...calcFromGross(37000), amountBasis: 'gross' };
  assert.deepEqual(row, { excl: 35238, tax: 1762, gross: 37000, amountBasis: 'gross' });
  const doubled = scaleAllowanceForQty(row, 1, 2);
  assert.deepEqual(doubled, { excl: 70476, tax: 3524, gross: 74000 });
  const tripled = scaleAllowanceForQty({ ...row, ...doubled }, 2, 3);
  assert.deepEqual(tripled, { excl: 105714, tax: 5286, gross: 111000 });
  const back = scaleAllowanceForQty({ ...row, ...doubled }, 2, 1);
  assert.deepEqual(back, { excl: 35238, tax: 1762, gross: 37000 });
});

test('手動折讓：含稅 3,700 的數量倍數', () => {
  const row = { ...calcFromGross(3700), amountBasis: 'gross' };
  assert.deepEqual(scaleAllowanceForQty(row, 1, 2), { excl: 7048, tax: 352, gross: 7400 });
  assert.deepEqual(scaleAllowanceForQty({ ...row, ...scaleAllowanceForQty(row, 1, 2) }, 2, 3), { excl: 10571, tax: 529, gross: 11100 });
});

test('手動折讓：照最後編輯欄位縮放（未稅、稅額）', () => {
  const exclRow = { ...calcFromExcl(3524), amountBasis: 'excl' };
  assert.deepEqual(scaleAllowanceForQty(exclRow, 1, 2), { excl: 7048, tax: 352, gross: 7400 });
  const taxRow = { ...calcFromTax(3524, 180), amountBasis: 'tax' };
  assert.deepEqual(scaleAllowanceForQty(taxRow, 1, 2), { excl: 7048, tax: 360, gross: 7408 });
  assert.deepEqual(scaleAllowanceForQty({ excl: 0, tax: 0, gross: 0, amountBasis: 'gross' }, 1, 3), { excl: 0, tax: 0, gross: 0 });
});
