// 主程式：表單、記憶、試算與發票示意圖
import { computeInvoice } from './core/tax.js';
import { formatInt, formatPrice, formatQty, parseMoney, toInputNumber, convertPrice } from './core/format.js';
import { invoiceDate } from './core/date.js';
import { checkTaxId, normalizeTaxId } from './core/tax-id.js';
import { openStore } from './core/db.js';
import { rankHospitals, rankItems } from './core/search.js';
import { Combo } from './ui/combobox.js';
import { renderPaper as renderPaperHtml, escapeHtml } from './ui/paper.js';
import { toast, confirmDialog } from './ui/toast.js';
import { openManage } from './ui/manage.js';
import { openUpdateDialog } from './ui/update.js';
import pkg from '../package.json';
import { createStorage } from './storage.js';

const $ = (id) => document.getElementById(id);

const el = {
  hospitalInput: $('hospital-input'),
  hospitalList: $('hospital-list'),
  hospitalClear: $('hospital-clear'),
  hospitalHint: $('hospital-hint'),
  taxField: $('taxid-field'),
  taxInput: $('taxid'),
  taxMsg: $('taxid-msg'),
  buyer: $('buyer'),
  rows: $('rows'),
  addRow: $('add-row'),
  priceMode: $('price-mode'),
  priceHint: $('price-hint'),
  saveBar: $('save-bar'),
  saveText: $('save-text'),
  saveBtn: $('save-btn'),
  saveDismiss: $('save-dismiss'),
  summary: $('summary'),
  paper: $('paper'),
  paperScroll: $('paper-scroll'),
  zoomBtn: $('zoom-btn'),
  updateBtn: $('btn-update'),
  appVersion: $('app-version'),
  modeCards: { 2: $('mode-2-card'), 3: $('mode-3-card') },
};

const state = {
  mode: '2',
  priceMode: 'excl',
  hospitalId: null,
  taxId: '',
  buyer: '',
  rows: [],
  hospitals: [],
  items: [],
  dismissed: '',
  zoom: false,
  store: null,
  storage: null,
  SQL: null,
};

let store = null;
let storage = null;
let saveTimer = null;

function maxRows() {
  return state.mode === '3' ? 5 : 7;
}

function makeId() {
  return 'r_' + Math.random().toString(36).slice(2, 10);
}

// ---------- 資料列 ----------

function makeRow(data = {}) {
  const row = {
    key: makeId(),
    name: data.name ?? '',
    qty: data.qty ?? 1,
    price: data.price ?? 0,
    itemId: data.itemId ?? null,
    basePrice: null,
    baseQty: null,
    touched: false,
    el: null,
    inputs: null,
    combo: null,
  };

  const wrap = document.createElement('div');
  wrap.className = 'row';
  wrap.dataset.key = row.key;
  wrap.innerHTML = [
    '<div class="combo item-combo">',
    '<input class="item-name" type="text" placeholder="品名" autocomplete="off" role="combobox" aria-expanded="false">',
    '<div class="combo-list" role="listbox" hidden></div>',
    '</div>',
    '<input class="qty" type="text" inputmode="decimal" placeholder="1" autocomplete="off" aria-label="數量">',
    '<input class="price" type="text" inputmode="decimal" placeholder="0" autocomplete="off" aria-label="單價">',
    '<button class="del" type="button" title="刪除" aria-label="刪除品項">×</button>',
  ].join('');

  const nameInput = wrap.querySelector('.item-name');
  const qtyInput = wrap.querySelector('.qty');
  const priceInput = wrap.querySelector('.price');
  const list = wrap.querySelector('.combo-list');
  row.el = wrap;
  row.inputs = { name: nameInput, qty: qtyInput, price: priceInput };

  nameInput.value = row.name;
  qtyInput.value = formatQty(row.qty);
  priceInput.value = formatPrice(row.price);

  row.combo = new Combo({
    input: nameInput,
    list,
    openAllOnFocus: false,
    getOptions: (q) => (state.hospitalId ? rankItems(state.items, q) : []),
    emptyText: () =>
      state.hospitalId
        ? '這家醫院還沒存過品項；直接輸入品名，改好價格後按下方「儲存」。'
        : '先選醫院，才會出現這家醫院存過的品項。',
    renderOption: (it) => {
      const shown = convertPrice(it.price, it.priceMode, state.priceMode);
      const converted = it.priceMode !== state.priceMode;
      return (
        '<div class="ci-main"><div class="ci-name">' + escapeHtml(it.name) + '</div>' +
        '<div class="ci-meta">' + (it.priceMode === 'incl' ? '含稅' : '未稅') + ' ' + formatPrice(it.price) +
        '・上次數量 ' + formatQty(it.lastQty) + '</div></div>' +
        '<div class="ci-side">' + formatPrice(shown) + (converted ? '*' : '') + '</div>'
      );
    },
    onPick: (it) => pickItem(row, it),
  });

  nameInput.addEventListener('input', () => {
    row.name = nameInput.value;
    if (row.itemId) {
      row.itemId = null;
      row.basePrice = null;
      row.baseQty = null;
    }
    row.touched = true;
    update();
  });

  qtyInput.addEventListener('focus', () => {
    qtyInput.value = toInputNumber(row.qty);
  });
  qtyInput.addEventListener('input', () => {
    row.qty = parseMoney(qtyInput.value) ?? '';
    row.touched = true;
    update();
  });
  qtyInput.addEventListener('blur', () => {
    let n = parseMoney(qtyInput.value);
    if (n == null || n <= 0) n = 1;
    row.qty = n;
    qtyInput.value = formatQty(n);
    update();
  });

  priceInput.addEventListener('focus', () => {
    priceInput.value = toInputNumber(row.price);
  });
  priceInput.addEventListener('input', () => {
    row.price = parseMoney(priceInput.value) ?? '';
    row.touched = true;
    update();
  });
  priceInput.addEventListener('blur', () => {
    let n = parseMoney(priceInput.value);
    if (n == null || n < 0) n = 0;
    row.price = n;
    priceInput.value = formatPrice(n);
    update();
  });

  wrap.querySelector('.del').addEventListener('click', () => removeRow(row));

  el.rows.appendChild(wrap);
  return row;
}

function pickItem(row, item) {
  row.itemId = item.id;
  row.name = item.name;
  row.qty = item.lastQty;
  row.price = convertPrice(item.price, item.priceMode, state.priceMode);
  row.basePrice = row.price;
  row.baseQty = row.qty;
  row.touched = true;
  row.inputs.name.value = item.name;
  row.inputs.qty.value = formatQty(row.qty);
  row.inputs.price.value = formatPrice(row.price);
  update();
  row.inputs.qty.focus();
  row.inputs.qty.select();
}

function removeRow(row) {
  if (state.rows.length <= 1) return;
  row.combo?.destroy();
  row.el.remove();
  state.rows = state.rows.filter((r) => r !== row);
  renderAll();
}

function addRow() {
  if (state.rows.length >= maxRows()) return;
  const row = makeRow({ name: '', qty: 1, price: 0 });
  state.rows.push(row);
  renderAll();
  row.inputs.name.focus();
}

// ---------- 醫院 ----------

function currentHospital() {
  return state.hospitals.find((h) => h.id === state.hospitalId) || null;
}

function selectHospitalById(id) {
  const h = store.getHospital(id);
  if (h) selectHospital(h);
}

function selectHospital(h) {
  state.hospitalId = h.id;
  state.buyer = h.title || h.shortName;
  state.taxId = h.taxId || '';
  state.items = store.listItems(h.id);
  store.touchHospital(h.id);
  scheduleSave();

  el.hospitalInput.value = h.shortName || h.title;
  el.hospitalClear.hidden = false;
  el.buyer.value = state.buyer;
  el.taxInput.value = state.taxId;
  renderTaxHint();

  for (const row of state.rows) {
    row.itemId = null;
    row.basePrice = null;
    row.baseQty = null;
    row.touched = false;
  }
  renderAll();
}

function renderTaxHint() {
  const v = state.taxId;
  if (!v) {
    el.taxMsg.textContent = '8 位數字。';
    el.taxMsg.className = 'hint';
    return;
  }
  const check = checkTaxId(v);
  el.taxMsg.textContent = check.message;
  el.taxMsg.className = 'hint ' + (check.ok ? 'good' : 'bad');
}

function detachHospital({ clearProfile = true } = {}) {
  const h = currentHospital();
  state.hospitalId = null;
  state.items = [];
  el.hospitalClear.hidden = true;
  if (h && clearProfile) {
    if (state.buyer === (h.title || h.shortName)) {
      state.buyer = '';
      el.buyer.value = '';
    }
    if (state.taxId === h.taxId) {
      state.taxId = '';
      el.taxInput.value = '';
    }
  }
  for (const row of state.rows) {
    row.itemId = null;
    row.basePrice = null;
    row.baseQty = null;
    row.touched = false;
  }
  renderAll();
}

function renderHospitalHint() {
  const h = currentHospital();
  if (!h) {
    el.hospitalHint.textContent = '打兩個字就會跳出存過的醫院。';
    el.hospitalHint.className = 'hint';
    return;
  }
  const bits = [];
  if (h.taxId) bits.push('統編 ' + h.taxId);
  if (h.address) bits.push(h.address);
  el.hospitalHint.textContent = '已連結 ' + (h.shortName || h.title) + (bits.length ? '・' + bits.join('・') : '');
  el.hospitalHint.className = 'hint';
}

// ---------- 試算與畫面 ----------

function currentTotals() {
  return computeInvoice(
    state.rows.map((r) => ({ qty: r.qty, price: r.price })),
    state.mode,
    state.priceMode,
  );
}

function renderModeUI() {
  el.modeCards['2'].classList.toggle('is-on', state.mode === '2');
  el.modeCards['3'].classList.toggle('is-on', state.mode === '3');
  el.taxField.hidden = state.mode !== '3';
  el.priceMode.hidden = state.mode !== '3';
  el.addRow.hidden = state.rows.length >= maxRows();
  el.addRow.textContent = '＋ 再加一項（最多 ' + maxRows() + ' 項）';
  for (const row of state.rows) {
    row.el.querySelector('.del').disabled = state.rows.length <= 1;
  }
  el.priceHint.textContent =
    state.mode === '3'
      ? state.priceMode === 'excl'
        ? '發票上的單價、金額都寫未稅價，最後再加 5% 營業稅。'
        : '你填的是含稅價，會先換算成未稅價再寫在發票上。'
      : '二聯式的單價、金額都直接寫含稅價格。';
}

function renderSummary(totals) {
  const is3 = state.mode === '3';
  const overflow = totals.overflow;
  let verdictTitle = is3 ? '三聯式：銷售額和稅額分開寫' : '二聯式：只寫含稅總計';
  let verdictSub = is3
    ? '品項寫未稅價，下面再分別寫銷售額合計、營業稅、總計，並寫上買方統編。'
    : '單價、金額、總計都寫含稅價格，稅額不另外寫出來。';
  if (overflow) {
    verdictTitle = '金額太大了';
    verdictSub = '發票上的中文大寫只到「億」，總計請在 9 億 9,999 萬 9,999 元以內。';
  }

  const rows = [];
  if (is3) {
    rows.push('<div class="sum-row"><span class="k">銷售額合計</span><span class="v">' + formatInt(totals.sales) + ' 元</span></div>');
    rows.push('<div class="sum-row"><span class="k">營業稅（5%）</span><span class="v">' + formatInt(totals.tax) + ' 元</span></div>');
    rows.push('<div class="sum-row total"><span class="k">總計</span><span class="v">' + formatInt(totals.total) + ' 元</span></div>');
  } else {
    rows.push('<div class="sum-row total"><span class="k">總計（含稅）</span><span class="v">' + formatInt(totals.total) + ' 元</span></div>');
    rows.push('<div class="sum-row sub"><span class="k">裡面包含的營業稅</span><span class="v">' + formatInt(totals.tax) + ' 元</span></div>');
  }

  let note = '';
  if (is3 && state.priceMode === 'incl') {
    note = '稅額＝總計 ÷ 1.05 × 5% ＝ ' + formatInt(totals.tax) + '，四捨五入到元；銷售額＝總計 − 稅額。';
  } else if (is3) {
    note = '稅額＝銷售額 ' + formatInt(totals.sales) + ' × 5% ＝ ' + formatInt(totals.tax) + '（四捨五入）。';
  } else {
    note = '稅額＝總計 ' + formatInt(totals.total) + ' ÷ 1.05 × 5% ＝ ' + formatInt(totals.tax) + '（四捨五入）。';
  }

  const badTax = is3 && state.taxId.length === 8 && !checkTaxId(state.taxId).ok;
  el.summary.innerHTML =
    '<div class="verdict' + (overflow || badTax ? ' warn' : '') + '"><b>' + verdictTitle + '</b><span>' + verdictSub + '</span></div>' +
    '<div class="sum-rows">' + rows.join('') + '</div>' +
    '<p class="calc-note">' + note + '</p>' +
    (badTax ? '<div class="badge-warn">統編格式不對，買方可能不能扣抵，請再確認。</div>' : '');
}

function renderPaper(totals) {
  const date = invoiceDate();
  const lines = totals.lines.map((line, i) => ({
    ...line,
    name: state.rows[i]?.name || '',
  }));
  el.paper.innerHTML = renderPaperHtml({
    mode: state.mode,
    buyer: state.buyer,
    taxId: state.taxId,
    lines,
    totals,
    date,
  });
  requestAnimationFrame(fitPaper);
}

function dirtyInfo() {
  const changes = [];
  const news = [];
  for (const row of state.rows) {
    const name = String(row.name || '').trim();
    if (!name) continue;
    if (row.itemId) {
      if (Number(row.price) !== Number(row.basePrice) || Number(row.qty) !== Number(row.baseQty)) {
        changes.push(row);
      }
    } else if (row.touched) {
      news.push(row);
    }
  }
  return { changes, news };
}

function signatureOf(dirty) {
  return JSON.stringify({
    h: state.hospitalId,
    c: dirty.changes.map((r) => [r.key, r.price, r.qty]),
    n: dirty.news.map((r) => [r.key, r.name, r.price, r.qty]),
  });
}

function renderSaveBar() {
  const dirty = dirtyInfo();
  if (!dirty.changes.length && !dirty.news.length) {
    el.saveBar.hidden = true;
    return;
  }
  const sig = signatureOf(dirty);
  if (sig === state.dismissed) {
    el.saveBar.hidden = true;
    return;
  }
  const h = currentHospital();
  const parts = [];
  if (dirty.changes.length) {
    const r = dirty.changes[0];
    parts.push(
      '價格或數量有變更：' + r.name + ' ' + formatPrice(r.basePrice) + ' → ' + formatPrice(r.price) +
        (dirty.changes.length > 1 ? '，共 ' + dirty.changes.length + ' 項' : ''),
    );
  }
  if (dirty.news.length) {
    parts.push('要記住 ' + dirty.news.length + ' 個品項' + (h ? '到「' + (h.shortName || h.title) + '」' : ''));
  }
  el.saveText.textContent = h ? parts.join('；') : '先選一家醫院，才能記住品項與價格。';
  el.saveBtn.textContent = h ? '儲存到「' + (h.shortName || h.title) + '」' : '選醫院';
  el.saveBar.hidden = false;
}

function renderAll() {
  renderModeUI();
  const totals = currentTotals();
  renderSummary(totals);
  renderPaper(totals);
  renderSaveBar();
  renderHospitalHint();
}

function update() {
  const totals = currentTotals();
  renderSummary(totals);
  renderPaper(totals);
  renderSaveBar();
  renderModeUI();
}

// ---------- 儲存價格 ----------

async function saveDirty() {
  const h = currentHospital();
  if (!h) {
    el.saveBar.hidden = true;
    el.hospitalInput.focus();
    toast('先選一家醫院（或按「新增醫院」），才能記住品項。');
    return;
  }
  const dirty = dirtyInfo();
  if (!dirty.changes.length && !dirty.news.length) return;

  const undo = { updated: [], created: [] };
  const savedNames = [];

  for (const row of dirty.changes) {
    const before = store.getItem(row.itemId);
    if (!before) continue;
    store.updateItem(row.itemId, {
      name: row.name,
      price: row.price,
      priceMode: state.priceMode,
      lastQty: row.qty,
    });
    undo.updated.push(before);
    savedNames.push(row.name);
  }

  for (const row of dirty.news) {
    const before = store.findItemByName(h.id, row.name);
    const saved = store.saveItem({
      hospitalId: h.id,
      name: row.name,
      price: row.price,
      priceMode: state.priceMode,
      lastQty: row.qty,
    });
    row.itemId = saved.id;
    if (before) undo.updated.push(before);
    else undo.created.push(saved.id);
    savedNames.push(row.name);
  }

  state.items = store.listItems(h.id);
  for (const row of state.rows) {
    if (!row.itemId) continue;
    const item = state.items.find((i) => i.id === row.itemId);
    if (!item) continue;
    row.basePrice = row.price;
    row.baseQty = row.qty;
    row.touched = false;
  }
  state.dismissed = '';
  scheduleSave();
  renderAll();

  const count = savedNames.length;
  toast('已儲存 ' + count + ' 個品項到「' + (h.shortName || h.title) + '」', {
    actionLabel: '復原',
    onAction: () => undoSave(undo),
  });
}

function undoSave(undo) {
  for (const before of undo.updated) {
    store.updateItem(before.id, before);
  }
  for (const id of undo.created) {
    store.deleteItem(id);
  }
  if (state.hospitalId) state.items = store.listItems(state.hospitalId);
  for (const row of state.rows) {
    if (!row.itemId) continue;
    const item = state.items.find((i) => i.id === row.itemId);
    if (!item) {
      row.itemId = null;
      row.basePrice = null;
      row.baseQty = null;
      continue;
    }
    row.basePrice = convertPrice(item.price, item.priceMode, state.priceMode);
    row.baseQty = item.lastQty;
  }
  state.dismissed = '';
  scheduleSave();
  renderAll();
  toast('已復原');
}

// ---------- 切換模式 ----------

async function setMode(next, source) {
  if (next === state.mode) return;
  const limit = next === '3' ? 5 : 7;
  if (state.rows.length > limit) {
    const ok = await confirmDialog({
      title: '切換成三聯式',
      message: '三聯式發票最多 ' + limit + ' 項，切換後會移除最後 ' + (state.rows.length - limit) + ' 項。要繼續嗎？',
      okText: '切換',
    });
    if (!ok) {
      if (source) source.checked = false;
      const prev = document.querySelector('input[name="form-mode"][value="' + state.mode + '"]');
      if (prev) prev.checked = true;
      return;
    }
  }
  state.mode = next;
  while (state.rows.length > limit) {
    const row = state.rows[state.rows.length - 1];
    row.combo?.destroy();
    row.el.remove();
    state.rows.pop();
  }
  renderAll();
}

// ---------- 縮放 ----------

function fitPaper() {
  if (!el.paper.firstElementChild) return;
  const width = el.paperScroll.clientWidth - 4;
  const base = Math.min(1, width / 900);
  const scale = state.zoom ? Math.max(1.25, base) : base;
  el.paper.style.zoom = String(Math.max(0.35, Math.round(scale * 1000) / 1000));
  el.zoomBtn.textContent = state.zoom ? '縮小' : '放大';
}

function toggleZoom() {
  state.zoom = !state.zoom;
  fitPaper();
}

// ---------- 資料庫與儲存 ----------

let saveChain = Promise.resolve();

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    persistNow();
  }, 300);
}

function persistNow() {
  if (!store || !storage) return Promise.resolve();
  const bytes = store.exportBytes();
  saveChain = saveChain.then(
    () => storage.save(bytes).catch((err) => toast('資料儲存失敗：' + (err?.message || err), { duration: 10000 })),
    () => storage.save(bytes).catch((err) => toast('資料儲存失敗：' + (err?.message || err), { duration: 10000 })),
  );
  return saveChain;
}

async function replaceDatabase(bytes) {
  try {
    const next = openStore(state.SQL, bytes);
    if (store) store.close();
    store = next;
    state.store = store;
    state.hospitalId = null;
    state.items = [];
    state.hospitals = store.listHospitals();
    await persistNow();
    renderAll();
    toast('已匯入資料庫');
    return true;
  } catch (err) {
    toast('匯入失敗：' + (err?.message || err), { duration: 9000 });
    return false;
  }
}

function syncFromStore() {
  state.hospitals = store.listHospitals();
  if (state.hospitalId) {
    const h = store.getHospital(state.hospitalId);
    if (h) {
      state.items = store.listItems(h.id);
      el.hospitalInput.value = h.shortName || h.title;
      el.hospitalClear.hidden = false;
    } else {
      state.hospitalId = null;
      state.items = [];
    }
  }
  renderAll();
}

// ---------- 啟動 ----------

async function renderVersion() {
  let version = pkg.version;
  try {
    const info = await window.invoiceAPI?.info?.();
    if (info?.version) version = info.version;
  } catch {
    /* 單檔版用 package 版本 */
  }
  el.appVersion.textContent = 'v' + version;
}

async function checkUpdates({ silent = false } = {}) {
  if (!window.invoiceAPI?.checkUpdate) {
    if (!silent) toast('單檔版沒有自動更新；請到 GitHub Releases 下載新版 exe。');
    return;
  }
  if (el.updateBtn.disabled) return;
  el.updateBtn.disabled = true;
  if (!silent) el.updateBtn.textContent = '檢查中…';
  try {
    const info = await window.invoiceAPI.checkUpdate();
    if (!info.ok) {
      el.updateBtn.disabled = false;
      el.updateBtn.textContent = '檢查更新';
      if (!silent) toast('檢查更新失敗：' + info.error);
      return;
    }
    el.updateBtn.disabled = false;
    if (info.isNewer) {
      el.updateBtn.textContent = '有新版本 v' + info.latest;
      el.updateBtn.classList.add('has-update');
      if (!silent) openUpdateDialog(info);
    } else {
      el.updateBtn.textContent = '檢查更新';
      el.updateBtn.classList.remove('has-update');
      if (!silent) openUpdateDialog(info);
    }
  } catch (err) {
    el.updateBtn.disabled = false;
    el.updateBtn.textContent = '檢查更新';
    if (!silent) toast('檢查更新失敗：' + (err?.message || err));
  }
}

async function boot() {
  storage = createStorage();
  state.storage = storage;

  try {
    state.SQL = await initSqlJs({ wasmBinary: window.SQL_WASM_BINARY });
  } catch (err) {
    document.body.innerHTML = '<div style="padding:40px;font-size:14px">初始化失敗：' + escapeHtml(err?.message || err) + '</div>';
    return;
  }

  const loaded = await storage.load();
  try {
    store = openStore(state.SQL, loaded.bytes);
  } catch (err) {
    store = openStore(state.SQL, null);
    setTimeout(() => toast('資料檔讀取失敗，已開啟新檔；舊檔已保留。', { duration: 10000 }), 500);
  }
  state.store = store;

  const h = new Combo({
    input: el.hospitalInput,
    list: el.hospitalList,
    getOptions: (q) => rankHospitals(state.hospitals, q),
    emptyText: () => (state.hospitals.length ? '沒有符合的醫院' : '還沒有存過醫院，輸入名稱後可按下方新增。'),
    renderOption: (item) => {
      const meta = [item.title, item.taxId ? '統編 ' + item.taxId : '', item.address].filter(Boolean).join('・');
      return (
        '<div class="ci-main"><div class="ci-name">' + escapeHtml(item.shortName || item.title) + '</div>' +
        '<div class="ci-meta">' + escapeHtml(meta) + '</div></div>' +
        '<div class="ci-side">' + (item.itemCount ? item.itemCount + ' 項' : '') + '</div>'
      );
    },
    getFooter: (q) => {
      const text = String(q || '').trim();
      if (!text) return null;
      const exact = state.hospitals.some((item) => item.shortName === text || item.title === text);
      return exact ? null : '＋ 新增醫院「' + escapeHtml(text) + '」';
    },
    onFooter: (q) => {
      openManage({ initialTab: 'hospitals', initialNew: { shortName: String(q || '').trim(), taxId: state.taxId } });
    },
    onPick: (item) => selectHospital(item),
  });

  el.hospitalInput.addEventListener('input', () => {
    if (!state.hospitalId) return;
    const current = currentHospital();
    if (!current) return;
    const name = current.shortName || current.title;
    const val = el.hospitalInput.value.trim();
    if (val === name) return;
    const related = Boolean(val) && (name.includes(val) || val.includes(name));
    detachHospital({ clearProfile: !related });
    if (!related) renderTaxHint();
  });
  el.hospitalClear.addEventListener('click', () => {
    el.hospitalInput.value = '';
    detachHospital();
    renderTaxHint();
    el.hospitalInput.focus();
  });

  el.taxInput.addEventListener('input', () => {
    const v = normalizeTaxId(el.taxInput.value);
    el.taxInput.value = v;
    state.taxId = v;
    renderTaxHint();
    update();
  });
  el.buyer.addEventListener('input', () => {
    state.buyer = el.buyer.value;
    update();
  });

  el.addRow.addEventListener('click', addRow);
  el.saveBtn.addEventListener('click', saveDirty);
  el.saveDismiss.addEventListener('click', () => {
    const dirty = dirtyInfo();
    state.dismissed = signatureOf(dirty);
    el.saveBar.hidden = true;
  });

  document.querySelectorAll('input[name="form-mode"]').forEach((radio) => {
    radio.addEventListener('change', () => setMode(radio.value, radio));
  });
  document.querySelectorAll('input[name="price-mode"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      state.priceMode = radio.value;
      update();
    });
  });

  el.zoomBtn.addEventListener('click', toggleZoom);
  $('btn-manage').addEventListener('click', () => openManage({ initialTab: 'hospitals' }));
  $('btn-backup').addEventListener('click', () => openManage({ initialTab: 'backup' }));
  el.updateBtn.addEventListener('click', () => checkUpdates({ silent: false }));
  renderVersion();
  setTimeout(() => checkUpdates({ silent: true }), 5000);

  window.addEventListener('resize', fitPaper);
  if (window.ResizeObserver) new ResizeObserver(() => fitPaper()).observe(el.paperScroll);
  window.addEventListener('beforeunload', () => {
    if (store && storage) storage.save(store.exportBytes());
  });

  state.hospitals = store.listHospitals();

  // 第一列：預設空白一列，對應發票紙上的「填入品項名稱」
  state.rows.push(makeRow({ name: '', qty: 1, price: 0 }));
  renderAll();

  if (loaded.recovered) {
    setTimeout(() => toast('上次的資料檔讀取異常，已自動使用備份。', { duration: 8000 }), 600);
  }
}

// 供資料管理視窗使用
window.__invoiceApp = {
  state,
  get store() { return store; },
  get storage() { return storage; },
  openManage: (opts) => openManage(opts),
  syncFromStore,
  replaceDatabase,
  persistNow,
  selectHospitalById,
  renderAll,
  toast,
};

boot().catch((err) => {
  console.error(err);
  toast('啟動失敗：' + (err?.message || err), { duration: 12000 });
});