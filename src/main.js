// 主程式：表單、記憶、試算與發票示意圖
import { computeInvoice } from './core/tax.js';
import { formatInt, formatPrice, formatQty, parseMoney, toInputNumber, convertPrice } from './core/format.js';
import { invoiceDate } from './core/date.js';
import { openStore } from './core/db.js';
import { rankHospitals, rankItems } from './core/search.js';
import { Combo } from './ui/combobox.js';
import { renderPaper, escapeHtml } from './ui/paper.js';
import { toast, confirmDialog } from './ui/toast.js';
import { openManage } from './ui/manage.js';
import { createAllowance } from './ui/allowance-view.js';
import { openUpdateDialog } from './ui/update.js';
import html2canvas from 'html2canvas';
import { createStorage } from './storage.js';
import pkg from '../package.json';

const $ = (id) => document.getElementById(id);

// 預覽縮放：每個模式各自記住比例（localStorage），沒調過時依可用寬度自動縮放
const PREVIEW_SCALE_KEY = 'invoice-helper.preview-scales.v1';
const PREVIEW_SCALE_MIN = 40;
const PREVIEW_SCALE_MAX = 200;
const PREVIEW_FIT_MAX = 1.15;

function readPreviewScales() {
  try {
    const raw = localStorage.getItem(PREVIEW_SCALE_KEY);
    if (!raw) return {};
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return {};
    const scales = {};
    for (const mode of ['2', '3', 'allowance']) {
      const value = Number(data[mode]);
      if (Number.isFinite(value) && value >= PREVIEW_SCALE_MIN / 100 && value <= PREVIEW_SCALE_MAX / 100) {
        scales[mode] = value;
      }
    }
    return scales;
  } catch {
    return {};
  }
}

function savePreviewScale(mode, scale) {
  state.previewScales[mode] = scale;
  try {
    localStorage.setItem(PREVIEW_SCALE_KEY, JSON.stringify(state.previewScales));
  } catch {
    /* 沒有 localStorage 時只在本次工作階段記住比例 */
  }
}

const el = {
  toolGrid: $('tool-grid'),
  invoiceSection: $('invoice-section'),
  allowanceSection: $('allowance-section'),
  summaryCard: $('summary-card'),
  paperTitle: $('paper-title'),
  hospitalInput: $('hospital-input'),
  hospitalList: $('hospital-list'),
  hospitalClear: $('hospital-clear'),
  hospitalHint: $('hospital-hint'),
  rows: $('rows'),
  addRow: $('add-row'),
  priceMode: $('price-mode'),
  priceHint: $('price-hint'),
  noteTemplate: $('note-template'),
  priceNoteTemplate: $('price-note-template'),
  invoiceNote: $('invoice-note'),
  summary: $('summary'),
  paper: $('paper'),
  paperScroll: $('paper-scroll'),
  zoomRange: $('zoom-range'),
  zoomValue: $('zoom-value'),
  copyImage: $('copy-image'),
  downloadImage: $('download-image'),
  modeCards: { 2: $('mode-2-card'), 3: $('mode-3-card'), allowance: $('mode-allowance-card') },
  updateBtn: $('btn-update'),
  appVersion: $('app-version'),
  saveBar: $('save-bar'),
  saveText: $('save-text'),
  saveBtn: $('save-btn'),
  saveDismiss: $('save-dismiss'),
};

const state = {
  mode: '2',
  priceMode: 'incl',
  hospitalId: null,
  note: '',
  dismissed: '',
  taxOverride: null,
  rows: [],
  hospitals: [],
  items: [],
  previewScales: readPreviewScales(),
  store: null,
  storage: null,
  SQL: null,
};

let store = null;
let storage = null;
let allowance = null;
let saveTimer = null;
let currentDay = new Date().toDateString();

function makeId() {
  return 'r_' + Math.random().toString(36).slice(2, 10);
}

// ---------- 資料列 ----------

function makeRow(data = {}) {
  const row = {
    key: makeId(),
    model: data.model ?? '',
    name: data.name ?? '',
    qty: data.qty ?? 1,
    price: data.price ?? 0,
    itemId: data.itemId ?? null,
    newTouched: false,
    el: null,
    inputs: null,
    combo: null,
  };

  const wrap = document.createElement('div');
  wrap.className = 'row';
  wrap.dataset.key = row.key;
  wrap.innerHTML = [
    '<div class="combo model-combo">',
    '<input class="item-model" type="text" placeholder="商品型號" autocomplete="off" role="combobox" aria-expanded="false">',
    '<div class="combo-list" role="listbox" hidden></div>',
    '</div>',
    '<input class="item-name" type="text" placeholder="品名" autocomplete="off" aria-label="品名">',
    '<div class="qty-stepper">' +
    '<button class="qty-btn qty-dec" type="button" aria-label="數量減一">−</button>' +
    '<input class="qty" type="text" inputmode="decimal" placeholder="1" autocomplete="off" aria-label="數量">' +
    '<button class="qty-btn qty-inc" type="button" aria-label="數量加一">＋</button>' +
    '</div>',
    '<input class="price" type="text" inputmode="decimal" placeholder="0" autocomplete="off" aria-label="單價">',
    '<button class="del" type="button" title="刪除" aria-label="刪除品項">×</button>',
  ].join('');

  const modelInput = wrap.querySelector('.item-model');
  const nameInput = wrap.querySelector('.item-name');
  const qtyInput = wrap.querySelector('.qty');
  const priceInput = wrap.querySelector('.price');
  const list = wrap.querySelector('.combo-list');
  row.el = wrap;
  row.inputs = { model: modelInput, name: nameInput, qty: qtyInput, price: priceInput };

  modelInput.value = row.model;
  nameInput.value = row.name;
  qtyInput.value = formatQty(row.qty);
  priceInput.value = formatPrice(row.price);

  row.combo = new Combo({
    input: modelInput,
    list,
    openAllOnFocus: false,
    getOptions: (q) => (state.hospitalId ? rankItems(state.items, q) : []),
    emptyText: () =>
      state.hospitalId
        ? '這家醫院還沒存過品項；直接輸入型號與品名，價格記憶要到「醫院與品項」維護。'
        : '先選醫院，才會出現這家醫院存過的品項。',
    renderOption: (it) => {
      const shown = convertPrice(it.price, 'incl', state.priceMode);
      return (
        '<div class="ci-main"><div class="ci-name">' + escapeHtml(it.model || '（無型號）') + '</div>' +
        '<div class="ci-meta">' + escapeHtml(it.name) + '・含稅 ' + formatPrice(it.price) + '</div></div>' +
        '<div class="ci-side">' + formatPrice(shown) + '</div>'
      );
    },
    onPick: (it) => applyItem(row, it),
  });

  modelInput.addEventListener('input', () => {
    const upper = modelInput.value.toUpperCase();
    if (upper !== modelInput.value) {
      const pos = modelInput.selectionStart;
      modelInput.value = upper;
      try {
        modelInput.setSelectionRange(pos, pos);
      } catch {
        /* 忽略不支援選取範圍的環境 */
      }
    }
    row.model = modelInput.value;
    row.newTouched = true;
    if (row.itemId) {
      const item = state.items.find((i) => i.id === row.itemId);
      if (!item || item.model !== row.model.trim()) row.itemId = null;
    }
    update();
  });

  nameInput.addEventListener('input', () => {
    row.name = nameInput.value;
    row.newTouched = true;
    if (row.itemId) {
      const item = state.items.find((i) => i.id === row.itemId);
      if (!item || item.name !== row.name.trim()) row.itemId = null;
    }
    update();
  });

  qtyInput.addEventListener('focus', () => {
    qtyInput.value = toInputNumber(row.qty);
  });
  qtyInput.addEventListener('input', () => {
    row.qty = parseMoney(qtyInput.value) ?? '';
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
    row.newTouched = true;
    update();
  });
  priceInput.addEventListener('blur', () => {
    let n = parseMoney(priceInput.value);
    if (n == null || n < 0) n = 0;
    row.price = n;
    priceInput.value = formatPrice(n);
    update();
  });

  function stepQty(delta) {
    const n = Number(row.qty);
    const base = Number.isFinite(n) && n > 0 ? n : 1;
    row.qty = Math.max(1, Math.round((base + delta) * 100) / 100);
    qtyInput.value = formatQty(row.qty);
    update();
  }

  wrap.querySelector('.qty-dec').addEventListener('click', () => stepQty(-1));
  wrap.querySelector('.qty-inc').addEventListener('click', () => stepQty(1));

  [['name', nameInput], ['qty', qtyInput], ['price', priceInput]].forEach(([field, input]) => {
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      moveRowFocus(row, field, e.key === 'ArrowDown' ? 1 : -1);
    });
  });

  wrap.querySelector('.del').addEventListener('click', () => removeRow(row));

  el.rows.appendChild(wrap);
  return row;
}

function applyItem(row, item) {
  row.itemId = item.id;
  row.newTouched = false;
  row.model = String(item.model || '').toUpperCase();
  row.name = item.name;
  row.qty = 1;
  row.price = convertPrice(item.price, 'incl', state.priceMode);
  row.inputs.model.value = row.model;
  row.inputs.name.value = item.name;
  row.inputs.qty.value = '1';
  row.inputs.price.value = formatPrice(row.price);
  update();
  row.inputs.qty.focus();
  row.inputs.qty.select();
}

function moveRowFocus(row, field, dir) {
  const index = state.rows.indexOf(row);
  const target = state.rows[index + dir];
  if (!target) return;
  const input = target.inputs[field];
  input.focus();
  input.select?.();
}

function removeRow(row) {
  row.combo?.destroy();
  row.el.remove();
  if (state.rows.length <= 1) {
    const fresh = makeRow({ model: '', name: '', qty: 1, price: 0 });
    state.rows = [fresh];
    renderAll();
    fresh.inputs.model.focus();
    return;
  }
  state.rows = state.rows.filter((r) => r !== row);
  renderAll();
}

function addRow() {
  const row = makeRow({ model: '', name: '', qty: 1, price: 0 });
  state.rows.push(row);
  renderAll();
  row.inputs.model.focus();
}

// ---------- 醫院 ----------

function currentHospital() {
  return state.hospitals.find((h) => h.id === state.hospitalId) || null;
}

function selectHospital(h) {
  state.hospitalId = h.id;
  state.items = store.listItems(h.id);
  store.touchHospital(h.id);
  allowance?.onHospitalChanged();
  scheduleSave();

  el.hospitalInput.value = h.name;
  el.hospitalClear.hidden = false;

  for (const row of state.rows) row.itemId = null;
  renderAll();
}

function selectHospitalById(id) {
  const h = store.getHospital(id);
  if (h) selectHospital(h);
}

function setHospitalByIdForAllowance(id) {
  const h = id ? store.getHospital(id) : null;
  if (h) {
    state.hospitalId = h.id;
    state.items = store.listItems(h.id);
    el.hospitalInput.value = h.name;
    el.hospitalClear.hidden = false;
  } else {
    state.hospitalId = null;
    state.items = [];
    el.hospitalInput.value = '';
    el.hospitalClear.hidden = true;
  }
}

function detachHospital() {
  state.hospitalId = null;
  state.items = [];
  el.hospitalClear.hidden = true;
  for (const row of state.rows) row.itemId = null;
  allowance?.onHospitalChanged();
  renderAll();
}

function renderHospitalHint() {
  const h = currentHospital();
  if (!h) {
    el.hospitalHint.textContent = '打兩個字就會跳出存過的醫院。';
    return;
  }
  el.hospitalHint.textContent = '已連結 ' + h.name + (h.itemCount ? '・' + h.itemCount + ' 個品項' : '');
}

function renderNoteTemplate() {
  const h = currentHospital();
  if (!el.noteTemplate) return;
  if (!h) {
    el.noteTemplate.textContent = '選醫院後會顯示醫院備註';
    if (el.priceNoteTemplate) el.priceNoteTemplate.textContent = '選醫院後會顯示醫院備註';
    return;
  }
  el.noteTemplate.textContent = h.note || '（這家醫院沒有備註）';
  if (el.priceNoteTemplate) el.priceNoteTemplate.textContent = h.priceNote || '（這家醫院沒有備註）';
}

// ---------- 試算與畫面 ----------

function currentTotals() {
  return computeInvoice(
    state.rows.map((r) => ({ qty: r.qty, price: r.price })),
    state.mode,
    state.priceMode,
    state.taxOverride,
  );
}

function renderModeUI() {
  const isAllowance = state.mode === 'allowance';
  el.modeCards['2'].classList.toggle('is-on', state.mode === '2');
  el.modeCards['3'].classList.toggle('is-on', state.mode === '3');
  el.modeCards.allowance.classList.toggle('is-on', isAllowance);
  el.invoiceSection.hidden = isAllowance;
  el.allowanceSection.hidden = !isAllowance;
  el.summaryCard.hidden = isAllowance;
  el.toolGrid.classList.toggle('allowance-mode', isAllowance);
  el.paperTitle.textContent = isAllowance ? '折讓證明單預覽' : '發票示意圖';
  el.priceMode.hidden = state.mode !== '3';
  el.addRow.hidden = false;
  el.addRow.textContent = '＋ 再加一項';
  for (const row of state.rows) {
    row.el.querySelector('.del').disabled = false;
  }
  if (isAllowance) {
    el.saveBar.hidden = true;
    return;
  }
  el.priceHint.textContent =
    state.mode === '3'
      ? state.priceMode === 'excl'
        ? '發票上的單價、金額都寫未稅價，最後再加 5% 營業稅。'
        : '單價與金額直接寫含稅價；發票上的未稅金額由系統換算。'
      : '二聯式的單價、金額都直接寫含稅價格。';
}

function taxRowHtml(totals, is3) {
  const value = state.taxOverride == null ? formatInt(totals.tax) : String(Math.round(state.taxOverride));
  const reset = state.taxOverride != null ? '<button id="tax-reset" class="tax-reset" type="button">重設</button>' : '';
  return (
    '<div class="sum-row"><span class="k">' + (is3 ? '營業稅（5%）' : '裡面包含的營業稅') + '</span>' +
    '<span class="v tax-edit"><input id="tax-override" class="tax-input" type="text" inputmode="numeric" value="' + value + '" aria-label="營業稅，可手動修改"> 元' + reset + '</span></div>'
  );
}

function renderSummary(totals) {
  if (state.mode === 'allowance') return;
  const is3 = state.mode === '3';
  const overflow = totals.overflow;
  let title = is3 ? '三聯式：銷售額和稅額分開寫' : '二聯式：只寫含稅總計';
  let sub = is3 ? '品項寫未稅價，下面再分別寫銷售額合計、營業稅、總計。' : '單價、金額、總計都寫含稅價格，稅額不另外寫出來。';
  if (overflow) {
    title = '金額太大了';
    sub = '發票上的中文大寫只到「億」，總計請在 9 億 9,999 萬 9,999 元以內。';
  }

  const rows = [];
  if (is3) {
    rows.push('<div class="sum-row"><span class="k">銷售額合計</span><span class="v" id="sum-sales">' + formatInt(totals.sales) + ' 元</span></div>');
    rows.push(taxRowHtml(totals, true));
    rows.push('<div class="sum-row total"><span class="k">總計</span><span class="v" id="sum-total">' + formatInt(totals.total) + ' 元</span></div>');
  } else {
    rows.push('<div class="sum-row total"><span class="k">總計（含稅）</span><span class="v" id="sum-total">' + formatInt(totals.total) + ' 元</span></div>');
    rows.push(taxRowHtml(totals, false));
  }

  let note = '';
  if (is3 && state.priceMode === 'incl') {
    note = '稅額＝總計 ÷ 1.05 × 5% ＝ ' + formatInt(totals.tax) + '（四捨五入）；銷售額＝總計 − 稅額。';
  } else if (is3) {
    note = '稅額＝銷售額 ' + formatInt(totals.sales) + ' × 5% ＝ ' + formatInt(totals.tax) + '（四捨五入）。';
  } else {
    note = '稅額＝總計 ' + formatInt(totals.total) + ' ÷ 1.05 × 5% ＝ ' + formatInt(totals.tax) + '（四捨五入）。';
  }
  if (totals.override) note += ' 營業稅已手動調整。';

  el.summary.innerHTML =
    '<div class="verdict' + (overflow ? ' warn' : '') + '"><b>' + title + '</b><span>' + sub + '</span></div>' +
    '<div class="sum-rows">' + rows.join('') + '</div>' +
    '<p class="calc-note">' + note + '</p>';

  const taxInput = el.summary.querySelector('#tax-override');
  if (taxInput) {
    taxInput.addEventListener('input', () => {
      const v = parseMoney(taxInput.value);
      state.taxOverride = v == null ? 0 : v;
      const caret = taxInput.selectionStart;
      update();
      const again = document.getElementById('tax-override');
      if (again) {
        again.focus();
        const pos = Math.min(caret ?? again.value.length, again.value.length);
        again.setSelectionRange(pos, pos);
      }
    });
    taxInput.addEventListener('blur', () => update());
  }
  el.summary.querySelector('#tax-reset')?.addEventListener('click', () => {
    state.taxOverride = null;
    update();
  });
}

function renderPaperView(totals) {
  if (state.mode === 'allowance') {
    allowance?.renderPreview();
    return;
  }
  const date = invoiceDate();
  const lines = totals.lines.map((line, i) => ({
    ...line,
    model: state.rows[i]?.model || '',
    name: state.rows[i]?.name || '',
  }));
  const h = currentHospital();
  el.paper.innerHTML = renderPaper({ mode: state.mode, buyer: h ? h.name : '', note: state.note, lines, totals, date });
  requestAnimationFrame(fitPaper);
}

function newItemCandidates() {
  return state.rows.filter((row) => !row.itemId && row.newTouched && (row.model.trim() || row.name.trim()));
}

function newItemSignature() {
  const rows = newItemCandidates();
  return JSON.stringify({
    h: state.hospitalId,
    rows: rows.map((r) => [r.key, r.model, r.name, r.price, state.priceMode]),
  });
}

function renderSaveBar() {
  if (state.mode === 'allowance') {
    el.saveBar.hidden = true;
    return;
  }
  const h = currentHospital();
  if (!h) {
    el.saveBar.hidden = true;
    return;
  }
  const rows = newItemCandidates();
  if (!rows.length) {
    el.saveBar.hidden = true;
    return;
  }
  const sig = newItemSignature();
  if (sig === state.dismissed) {
    el.saveBar.hidden = true;
    return;
  }
  const first = rows[0];
  const label = (first.model ? first.model + ' ' : '') + (first.name || '');
  el.saveText.textContent =
    (rows.length > 1 ? '有 ' + rows.length + ' 個新項目' : '「' + label + '」') +
    '，要存到「' + h.name + '」嗎？（價格以含稅記錄，數量不記錄）';
  el.saveBtn.textContent = '儲存到「' + h.name + '」';
  el.saveBar.hidden = false;
}

function saveNewItems() {
  const h = currentHospital();
  if (!h) {
    el.saveBar.hidden = true;
    el.hospitalInput.focus();
    toast('先選一家醫院，才能記住品項。');
    return;
  }
  const rows = newItemCandidates();
  if (!rows.length) return;
  for (const row of rows) {
    const model = row.model.trim().toUpperCase();
    const name = row.name.trim() || model;
    if (!model && !name) continue;
    let price = Number(row.price);
    if (!Number.isFinite(price) || price < 0) price = 0;
    if (state.priceMode === 'excl') price = convertPrice(price, 'excl', 'incl');
    const saved = store.saveItem({ hospitalId: h.id, model, name, price });
    row.itemId = saved.id;
    row.newTouched = false;
  }
  state.items = store.listItems(h.id);
  state.dismissed = '';
  scheduleSave();
  renderAll();
  toast('已儲存 ' + rows.length + ' 個品項到「' + h.name + '」');
}

function renderAll() {
  renderModeUI();
  if (state.mode === 'allowance') {
    renderPaperView(null);
  } else {
    const totals = currentTotals();
    renderSummary(totals);
    renderPaperView(totals);
  }
  renderSaveBar();
  renderHospitalHint();
  renderNoteTemplate();
  allowance?.setVisible(state.mode === 'allowance');
}

function update() {
  renderModeUI();
  if (state.mode === 'allowance') {
    renderSaveBar();
    allowance?.refreshDraftUI?.();
    return;
  }
  const totals = currentTotals();
  renderSummary(totals);
  renderPaperView(totals);
  renderSaveBar();
}

// ---------- 模式 ----------

function setMode(next) {
  if (next === state.mode) return;
  if (next === '2' && state.priceMode === 'excl') {
    for (const row of state.rows) {
      if (Number.isFinite(Number(row.price))) {
        row.price = convertPrice(row.price, 'excl', 'incl');
        row.inputs.price.value = formatPrice(row.price);
      }
    }
    state.priceMode = 'incl';
    const incl = document.querySelector('input[name="price-mode"][value="incl"]');
    if (incl) incl.checked = true;
  }
  state.mode = next;
  state.taxOverride = null;
  renderAll();
}

// ---------- 縮放 ----------

function fitPaper() {
  const paper = el.paper.firstElementChild;
  if (!paper) return;
  const width = paper.offsetWidth || (state.mode === '3' ? 806 : 809);
  // 沒調過比例時依可用寬度自動縮放（最多 115%）；調過就固定用記住的比例
  const auto = Math.min(PREVIEW_FIT_MAX, (el.paperScroll.clientWidth - 4) / width);
  const saved = state.previewScales[state.mode];
  const scale = Number.isFinite(saved) ? saved : auto;
  el.paper.style.zoom = String(Math.max(0.3, Math.round(scale * 1000) / 1000));
  const percent = Math.round(scale * 100);
  if (el.zoomRange) el.zoomRange.value = String(Math.max(PREVIEW_SCALE_MIN, Math.min(PREVIEW_SCALE_MAX, percent)));
  if (el.zoomValue) el.zoomValue.textContent = percent + '%';
}

function freezePaperControls(source) {
  const clone = source.cloneNode(true);
  clone.querySelectorAll('input, select, textarea').forEach((node) => {
    const cs = window.getComputedStyle(node);
    const span = document.createElement('span');
    span.className = 'preview-static ' + (node.className || '');
    let text = '';
    if (node.tagName === 'SELECT') text = node.options[node.selectedIndex]?.textContent || '';
    else text = node.value || '';
    span.textContent = text;
    span.style.display = 'inline-block';
    span.style.width = cs.width;
    span.style.height = cs.height;
    span.style.lineHeight = cs.lineHeight;
    span.style.fontFamily = cs.fontFamily;
    span.style.fontSize = cs.fontSize;
    span.style.fontWeight = cs.fontWeight;
    span.style.color = cs.color;
    span.style.textAlign = cs.textAlign;
    span.style.verticalAlign = 'middle';
    span.style.whiteSpace = 'pre';
    span.style.padding = '0';
    span.style.border = '0';
    span.style.background = 'transparent';
    span.style.boxSizing = 'border-box';
    node.replaceWith(span);
  });
  return clone;
}

async function paperToCanvas() {
  const source = el.paper.querySelector('.paper');
  if (!source) throw new Error('目前沒有可複製的單據');
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
  const clone = freezePaperControls(source);
  clone.style.zoom = '1';
  const holder = document.createElement('div');
  holder.style.cssText = 'position:fixed;left:0;top:0;z-index:-1;pointer-events:none;background:#fff;';
  holder.appendChild(clone);
  document.body.appendChild(holder);
  try {
    return await html2canvas(clone, {
      scale: 2,
      backgroundColor: '#ffffff',
      useCORS: true,
      logging: false,
      width: clone.offsetWidth,
      height: clone.offsetHeight,
    });
  } finally {
    holder.remove();
  }
}

function paperFileName() {
  if (state.mode === 'allowance' && allowance) return allowance.getExportFileName();
  const d = invoiceDate();
  const mode = state.mode === '3' ? '三聯' : '二聯';
  return '發票-' + mode + '-' + d.year + String(d.month).padStart(2, '0') + d.day2 + '.png';
}

async function copyPaperImage() {
  const btn = el.copyImage;
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = '處理中…';
  try {
    const canvas = await paperToCanvas();
    const dataUrl = canvas.toDataURL('image/png');
    let copied = false;
    if (window.invoiceAPI?.copyImage) {
      try {
        await window.invoiceAPI.copyImage(dataUrl);
        copied = true;
      } catch {
        copied = false;
      }
    }
    if (!copied && navigator.clipboard && window.ClipboardItem) {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      copied = true;
    }
    if (!copied) throw new Error('這個瀏覽器不支援複製圖片，請用下載');
    toast((state.mode === 'allowance' ? '折讓單' : '發票') + '圖片已複製到剪貼簿');
  } catch (error) {
    toast('複製失敗：' + (error.message || error));
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

async function downloadPaperImage() {
  const btn = el.downloadImage;
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = '處理中…';
  try {
    const canvas = await paperToCanvas();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = paperFileName();
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('已下載' + (state.mode === 'allowance' ? '折讓單' : '發票') + '圖片');
  } catch (error) {
    toast('下載失敗：' + (error.message || error));
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

function onPreviewScaleInput() {
  const percent = Number(el.zoomRange.value);
  if (!Number.isFinite(percent)) return;
  const clamped = Math.max(PREVIEW_SCALE_MIN, Math.min(PREVIEW_SCALE_MAX, Math.round(percent)));
  savePreviewScale(state.mode, clamped / 100);
  fitPaper();
}

// ---------- 資料庫與儲存 ----------

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => persistNow(), 300);
}

let saveChain = Promise.resolve();

function persistNow() {
  if (!store || !storage) return Promise.resolve();
  const bytes = store.exportBytes();
  saveChain = saveChain.then(
    () => storage.save(bytes).catch((err) => toast('資料儲存失敗：' + (err?.message || err), { duration: 10000 })),
    () => storage.save(bytes).catch((err) => toast('資料儲存失敗：' + (err?.message || err), { duration: 10000 })),
  );
  return saveChain;
}

function syncFromStore() {
  state.hospitals = store.listHospitals();
  if (state.hospitalId) {
    const h = store.getHospital(state.hospitalId);
    if (h) {
      state.items = store.listItems(h.id);
      el.hospitalInput.value = h.name;
      el.hospitalClear.hidden = false;
    } else {
      state.hospitalId = null;
      state.items = [];
    }
  }
  renderAll();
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
    allowance?.refreshDraftUI?.();
    toast('已匯入資料庫');
    return true;
  } catch (err) {
    toast('匯入失敗：' + (err?.message || err), { duration: 9000 });
    return false;
  }
}

// ---------- 版本與更新 ----------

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

// ---------- 啟動 ----------

async function boot() {
  state.rows.push(makeRow({ model: '', name: '', qty: 1, price: 0 }));
  renderAll();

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

  new Combo({
    input: el.hospitalInput,
    list: el.hospitalList,
    minChars: 1,
    openAllOnFocus: false,
    getOptions: (q) => rankHospitals(state.hospitals, q),
    emptyText: () => (state.hospitals.length ? '沒有符合的醫院' : '還沒有存過醫院，輸入名稱後可按下方新增。'),
    renderOption: (item) =>
      '<div class="ci-main"><div class="ci-name">' + escapeHtml(item.name) + (item.code ? '<span class="ci-code">' + escapeHtml(item.code) + '</span>' : '') + '</div>' +
      '<div class="ci-meta">' + (item.note ? escapeHtml(item.note.slice(0, 40)) : '沒有備註') + '</div></div>' +
      '<div class="ci-side">' + (item.itemCount ? item.itemCount + ' 項' : '') + '</div>',
    getFooter: (q) => {
      const text = String(q || '').trim();
      if (!text) return null;
      const exact = state.hospitals.some((item) => item.name === text);
      return exact ? null : '＋ 新增醫院「' + escapeHtml(text) + '」';
    },
    onFooter: (q) => {
      openManage({ initialTab: 'hospitals', initialNew: { name: String(q || '').trim() } });
    },
    onPick: (item) => selectHospital(item),
  });

  el.hospitalInput.addEventListener('input', () => {
    if (!state.hospitalId) return;
    const current = currentHospital();
    if (current && el.hospitalInput.value.trim() !== current.name) detachHospital();
  });
  el.hospitalClear.addEventListener('click', () => {
    el.hospitalInput.value = '';
    detachHospital();
    el.hospitalInput.focus();
  });

  el.invoiceNote.addEventListener('input', () => {
    state.note = el.invoiceNote.value;
    renderPaperView(currentTotals());
  });

  el.addRow.addEventListener('click', addRow);
  el.saveBtn.addEventListener('click', saveNewItems);
  el.saveDismiss.addEventListener('click', () => {
    state.dismissed = newItemSignature();
    el.saveBar.hidden = true;
  });
  el.zoomRange.addEventListener('input', onPreviewScaleInput);
  el.copyImage.addEventListener('click', copyPaperImage);
  el.downloadImage.addEventListener('click', downloadPaperImage);
  $('btn-manage').addEventListener('click', () => openManage({ initialTab: 'hospitals' }));
  $('btn-backup').addEventListener('click', () => openManage({ initialTab: 'backup' }));
  el.updateBtn.addEventListener('click', () => checkUpdates({ silent: false }));

  document.querySelectorAll('input[name="form-mode"]').forEach((radio) => {
    radio.addEventListener('change', () => setMode(radio.value));
  });
  document.querySelectorAll('input[name="price-mode"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      if (radio.value === state.priceMode) return;
      for (const row of state.rows) {
        if (!Number.isFinite(Number(row.price))) continue;
        row.price = convertPrice(row.price, state.priceMode, radio.value);
        row.inputs.price.value = formatPrice(row.price);
      }
      state.priceMode = radio.value;
      state.taxOverride = null;
      update();
    });
  });

  window.addEventListener('resize', fitPaper);
  if (window.ResizeObserver) new ResizeObserver(() => fitPaper()).observe(el.paperScroll);
  window.addEventListener('beforeunload', () => {
    if (store && storage) storage.save(store.exportBytes());
  });

  allowance = createAllowance({
    getStore: () => store,
    getHospitalId: () => state.hospitalId,
    getHospital: () => currentHospital(),
    getItems: () => state.items,
    getPaperEl: () => el.paper,
    onPreviewChanged: () => requestAnimationFrame(fitPaper),
    persistNow,
    toast,
    confirmDialog,
    setHospitalById: setHospitalByIdForAllowance,
    requestRenderAll: () => renderAll(),
  });
  allowance.init();

  state.hospitals = store.listHospitals();
  renderAll();
  renderVersion();
  setTimeout(() => checkUpdates({ silent: true }), 5000);

  setInterval(() => {
    const day = new Date().toDateString();
    if (day !== currentDay) {
      currentDay = day;
      update();
    }
  }, 30000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) update();
  });

  if (loaded.recovered) {
    setTimeout(() => toast('上次的資料檔讀取異常，已自動使用備份。', { duration: 8000 }), 600);
  }
}

window.__invoiceApp = {
  paperPng: async () => (await paperToCanvas()).toDataURL('image/png'),
  state,
  get store() {
    return store;
  },
  get storage() {
    return storage;
  },
  get allowance() {
    return allowance;
  },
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