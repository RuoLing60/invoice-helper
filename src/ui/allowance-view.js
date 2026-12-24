// 折讓單分頁：編輯明細、即時稅金、可直接編輯的證明單預覽、手動草稿
import { Combo } from './combobox.js';
import { rankItems } from '../core/search.js';
import { escapeHtml } from './paper.js';
import { renderAllowancePaper } from './allowance-paper.js';
import { calcFromExcl, calcFromTax, calcFromGross, calcContractAllowance, sumAllowance, scaleAllowanceForQty, wholeYuan } from '../core/allowance.js';
import { formatInt, formatPrice, formatQty, parseMoney, toInputNumber } from '../core/format.js';

const byId = (id) => document.getElementById(id);
const pad2 = (n) => String(n).padStart(2, '0');

function todayText(d = new Date()) {
  return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
}

function todayCompact(d = new Date()) {
  return String(d.getFullYear()) + pad2(d.getMonth() + 1) + pad2(d.getDate());
}

function formatSavedAt(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return (
    d.getFullYear() + '/' + pad2(d.getMonth() + 1) + '/' + pad2(d.getDate()) +
    ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes())
  );
}

function newKey() {
  return 'a_' + Math.random().toString(36).slice(2, 10);
}

function normalizeQty(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.round(n * 100) / 100;
}

function wholeFromInput(raw) {
  const n = parseMoney(raw);
  return n == null ? 0 : wholeYuan(n);
}

function priceValue(raw) {
  const n = parseMoney(raw);
  if (n == null || n <= 0) return 0;
  return Math.round(n * 100) / 100;
}

function cleanRow(data = {}) {
  return {
    key: String(data.key || newKey()),
    model: String(data.model ?? '').toUpperCase(),
    name: String(data.name ?? ''),
    qty: normalizeQty(data.qty),
    amountQty: normalizeQty(data.amountQty ?? data.qty),
    amountBasis: data.amountBasis === 'excl' || data.amountBasis === 'tax' ? data.amountBasis : 'gross',
    excl: wholeYuan(data.excl),
    tax: wholeYuan(data.tax),
    gross: wholeYuan(data.gross),
    price: priceValue(data.price),
    autoCalc: Boolean(data.autoCalc),
    invType: data.invType === '二' || data.invType === '三' ? data.invType : '',
    invDate: String(data.invDate ?? ''),
    invNumber: String(data.invNumber ?? ''),
  };
}

function rowHasData(row) {
  if (!row) return false;
  return Boolean(
    String(row.model || '').trim() ||
    String(row.name || '').trim() ||
    String(row.invType || '') ||
    String(row.invDate || '').trim() ||
    String(row.invNumber || '').trim() ||
    wholeYuan(row.excl) || wholeYuan(row.tax) || wholeYuan(row.gross) ||
    Number(row.price) > 0 ||
    Number(row.qty) !== 1
  );
}

function autoDraftName(store, hospital, currentId) {
  const d = new Date();
  const base = '折讓單-' + (hospital?.name || '未選醫院') + '-' + todayCompact(d) + '-' + pad2(d.getHours()) + pad2(d.getMinutes());
  const used = new Set(
    store.listAllowanceDrafts().filter((x) => x.id !== currentId).map((x) => x.name),
  );
  let name = base;
  let i = 2;
  while (used.has(name)) {
    name = base + '-' + i;
    i += 1;
  }
  return name;
}

export function createAllowance(ctx) {
  let state = null;
  let els = null;

  function init() {
    els = {
      rows: byId('allowance-rows'),
      add: byId('allowance-add-row'),
      draftName: byId('allowance-draft-name'),
      save: byId('save-draft-btn'),
      newBtn: byId('new-draft-btn'),
      listBtn: byId('draft-list-btn'),
      count: byId('draft-count'),
      status: byId('allowance-draft-status'),
      totalExcl: byId('al-total-excl'),
      totalTax: byId('al-total-tax'),
      totalGross: byId('al-total-gross'),
      section: byId('allowance-section'),
      advancedToggle: byId('allowance-advanced-toggle'),
      advancedBar: byId('allowance-advanced-bar'),
      rateInput: byId('allowance-rate'),
      basisSelect: byId('allowance-basis'),
      importAll: byId('allowance-import-all'),
    };
    state = { rows: [], dateText: todayText(), draftId: null, draftName: '', savedAt: '', dirty: false, advanced: false, rate: 1, basis: 'incl' };
    els.add.addEventListener('click', addRow);
    els.save.addEventListener('click', saveDraft);
    els.newBtn.addEventListener('click', newDraft);
    els.listBtn.addEventListener('click', openDraftList);
    els.advancedToggle.addEventListener('change', () => setAdvanced(els.advancedToggle.checked));
    els.rateInput.addEventListener('input', () => {
      const n = Number(els.rateInput.value);
      state.rate = Number.isFinite(n) && n >= 0 ? n : 0;
      recalcAutoRows();
      markDirty();
      refreshTotals();
      refreshPreview();
    });
    els.rateInput.addEventListener('blur', () => {
      els.rateInput.value = String(state.rate);
    });
    els.basisSelect.addEventListener('change', () => {
      state.basis = els.basisSelect.value === 'excl' ? 'excl' : 'incl';
      recalcAutoRows();
      markDirty();
      refreshTotals();
      refreshPreview();
    });
    els.importAll.addEventListener('click', importAllItems);
    els.draftName.addEventListener('input', () => {
      state.draftName = els.draftName.value;
      markDirty();
    });
    syncAdvancedUI();
    setRows([{}]);
    refreshDraftUI();
  }

  function syncAdvancedUI() {
    if (!els) return;
    els.advancedToggle.checked = Boolean(state.advanced);
    els.advancedBar.hidden = !state.advanced;
    els.section.classList.toggle('is-advanced', Boolean(state.advanced));
    els.rateInput.value = String(state.rate);
    els.basisSelect.value = state.basis === 'excl' ? 'excl' : 'incl';
  }

  function setAmountInputs(row) {
    if (!row?.inputs) return;
    row.inputs.gross.value = formatInt(row.gross);
    row.inputs.excl.value = formatInt(row.excl);
    row.inputs.tax.value = formatInt(row.tax);
  }

  function applyRowAuto(row) {
    if (!row || !state.advanced) return;
    const res = calcContractAllowance(row.price, row.qty, state.rate, state.basis);
    row.excl = res.excl;
    row.tax = res.tax;
    row.gross = res.gross;
    row.amountBasis = 'gross';
    row.amountQty = normalizeQty(row.qty);
    setAmountInputs(row);
  }

  function applyQuantityChange(row, qtyValue) {
    const nextQty = normalizeQty(qtyValue);
    const prevQty = normalizeQty(row.amountQty ?? row.qty ?? 1);
    row.qty = nextQty;
    row.amountQty = nextQty;
    if (nextQty === prevQty) return;
    if (state.advanced && Number(row.price) > 0) {
      row.autoCalc = true;
      applyRowAuto(row);
      return;
    }
    const res = scaleAllowanceForQty(row, prevQty, nextQty);
    row.excl = res.excl;
    row.tax = res.tax;
    row.gross = res.gross;
    setAmountInputs(row);
  }

  function recalcAutoRows() {
    if (!state?.advanced) return;
    for (const row of state.rows) {
      if (row.autoCalc && Number(row.price) > 0) applyRowAuto(row);
    }
  }

  function setAdvanced(on) {
    state.advanced = Boolean(on);
    syncAdvancedUI();
    if (state.advanced) {
      for (const row of state.rows) {
        if (Number(row.price) > 0) {
          row.autoCalc = true;
          applyRowAuto(row);
        }
      }
      refreshTotals();
      refreshPreview();
    }
    markDirty();
  }

  function currentTotals() {
    return sumAllowance(state.rows);
  }

  function refreshTotals() {
    const totals = currentTotals();
    els.totalExcl.textContent = formatInt(totals.excl);
    els.totalTax.textContent = formatInt(totals.tax);
    els.totalGross.textContent = formatInt(totals.gross);
  }

  function refreshStatus() {
    if (!state || !els) return;
    let status = '新草稿（尚未儲存）';
    els.status.classList.remove('is-dirty', 'is-saved');
    if (state.dirty) {
      status = state.draftId ? '有未儲存變更（' + state.draftName + '）' : '有未儲存變更';
      els.status.classList.add('is-dirty');
    } else if (state.draftId) {
      status = '已儲存：' + state.draftName + (state.savedAt ? '・' + formatSavedAt(state.savedAt) : '');
      els.status.classList.add('is-saved');
    }
    els.status.textContent = status;
  }

  function refreshDraftCount() {
    const store = ctx.getStore();
    if (!els || !els.count) return;
    const n = store ? store.listAllowanceDrafts().length : 0;
    els.count.textContent = n ? '（' + n + '）' : '';
  }

  function refreshDraftUI() {
    refreshStatus();
    refreshDraftCount();
  }

  function markDirty() {
    if (!state) return;
    state.dirty = true;
    refreshStatus();
  }

  function buildRow(data) {
    const row = cleanRow(data);
    const wrap = document.createElement('div');
    wrap.className = 'arow';
    wrap.dataset.key = row.key;
    wrap.innerHTML = [
      '<div class="combo model-combo">',
      '<input class="al-model" type="text" placeholder="商品型號" autocomplete="off" role="combobox" aria-expanded="false">',
      '<div class="combo-list" role="listbox" hidden></div>',
      '</div>',
      '<input class="al-name" type="text" placeholder="品名" autocomplete="off" aria-label="品名">',
      '<div class="qty-stepper">' +
        '<button class="qty-btn qty-dec" type="button" aria-label="數量減一">−</button>' +
        '<input class="qty" type="text" inputmode="decimal" placeholder="1" autocomplete="off" aria-label="數量">' +
        '<button class="qty-btn qty-inc" type="button" aria-label="數量加一">＋</button>' +
      '</div>',
      '<input class="al-price" type="text" inputmode="decimal" placeholder="0" autocomplete="off" aria-label="售價（含稅）">',
      '<input class="al-gross al-amount" type="text" inputmode="numeric" placeholder="0" autocomplete="off" aria-label="含稅金額（輔助）">',
      '<input class="al-excl al-amount" type="text" inputmode="numeric" placeholder="0" autocomplete="off" aria-label="未稅金額">',
      '<input class="al-tax al-amount" type="text" inputmode="numeric" placeholder="0" autocomplete="off" aria-label="營業稅額">',
      '<button class="del al-del" type="button" title="刪除" aria-label="刪除品項">×</button>',
    ].join('');

    const modelInput = wrap.querySelector('.al-model');
    const nameInput = wrap.querySelector('.al-name');
    const qtyInput = wrap.querySelector('.qty');
    const priceInput = wrap.querySelector('.al-price');
    const grossInput = wrap.querySelector('.al-gross');
    const exclInput = wrap.querySelector('.al-excl');
    const taxInput = wrap.querySelector('.al-tax');
    const list = wrap.querySelector('.combo-list');
    const inputs = { model: modelInput, name: nameInput, qty: qtyInput, price: priceInput, gross: grossInput, excl: exclInput, tax: taxInput };
    row.el = wrap;
    row.inputs = inputs;

    modelInput.value = row.model;
    nameInput.value = row.name;
    qtyInput.value = formatQty(row.qty);
    priceInput.value = formatPrice(row.price);
    grossInput.value = formatInt(row.gross);
    exclInput.value = formatInt(row.excl);
    taxInput.value = formatInt(row.tax);

    row.combo = new Combo({
      input: modelInput,
      list,
      openAllOnFocus: false,
      getOptions: (q) => (ctx.getHospitalId() ? rankItems(ctx.getItems(), q) : []),
      emptyText: () =>
        ctx.getHospitalId()
          ? '這家醫院還沒存過品項；可直接輸入型號與品名，折讓不會寫回商品資料。'
          : '先選醫院，才會出現這家醫院存過的品項。',
      renderOption: (it) =>
        '<div class="ci-main"><div class="ci-name">' + escapeHtml(it.model || '（無型號）') + '</div>' +
        '<div class="ci-meta">' + escapeHtml(it.name) + '</div></div>' +
        (state.advanced ? '<div class="ci-side">' + formatPrice(it.price) + '</div>' : ''),
      onPick: (it) => {
        const upperModel = String(it.model || '').toUpperCase();
        row.model = upperModel;
        row.name = it.name;
        modelInput.value = upperModel;
        nameInput.value = it.name;
        if (state.advanced) {
          row.price = priceValue(it.price);
          row.autoCalc = true;
          priceInput.value = formatPrice(row.price);
          applyRowAuto(row);
        }
        markDirty();
        refreshTotals();
        refreshPreview();
        if (state.advanced) {
          qtyInput.focus();
          qtyInput.select?.();
        } else {
          grossInput.focus();
          grossInput.select?.();
        }
      },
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
      markDirty();
      refreshPreview();
    });
    nameInput.addEventListener('input', () => {
      row.name = nameInput.value;
      markDirty();
      refreshPreview();
    });
    qtyInput.addEventListener('focus', () => {
      qtyInput.value = toInputNumber(row.qty);
    });
    qtyInput.addEventListener('input', () => {
      const parsed = parseMoney(qtyInput.value);
      if (parsed != null && parsed > 0) {
        applyQuantityChange(row, parsed);
      } else {
        row.qty = '';
      }
      markDirty();
      refreshTotals();
      refreshPreview();
    });
    qtyInput.addEventListener('blur', () => {
      applyQuantityChange(row, parseMoney(qtyInput.value));
      qtyInput.value = formatQty(row.qty);
      markDirty();
      refreshTotals();
      refreshPreview();
    });
    function stepQty(delta) {
      const base = normalizeQty(Number(row.qty));
      const nextQty = Math.max(1, Math.round((base + delta) * 100) / 100);
      applyQuantityChange(row, nextQty);
      qtyInput.value = formatQty(row.qty);
      markDirty();
      refreshTotals();
      refreshPreview();
    }
    wrap.querySelector('.qty-dec').addEventListener('click', () => stepQty(-1));
    wrap.querySelector('.qty-inc').addEventListener('click', () => stepQty(1));

    function bindAmount(field, input) {
      input.addEventListener('focus', () => {
        input.value = String(row[field] || 0);
        input.select?.();
      });
      input.addEventListener('input', () => {
        const raw = wholeFromInput(input.value);
        let res;
        if (field === 'gross') res = calcFromGross(raw);
        else if (field === 'excl') res = calcFromExcl(raw);
        else res = calcFromTax(row.excl, raw);
        row.excl = res.excl;
        row.tax = res.tax;
        row.gross = res.gross;
        row.autoCalc = false;
        row.amountBasis = field;
        row.amountQty = normalizeQty(row.qty);
        for (const f of ['gross', 'excl', 'tax']) {
          if (f !== field) inputs[f].value = formatInt(row[f]);
        }
        markDirty();
        refreshTotals();
        refreshPreview();
      });
      input.addEventListener('blur', () => {
        input.value = formatInt(row[field]);
      });
    }
    bindAmount('gross', grossInput);
    bindAmount('excl', exclInput);
    bindAmount('tax', taxInput);

    priceInput.addEventListener('focus', () => {
      priceInput.value = String(row.price || 0);
      priceInput.select?.();
    });
    priceInput.addEventListener('input', () => {
      row.price = priceValue(priceInput.value);
      if (state.advanced && row.price > 0) {
        row.autoCalc = true;
        applyRowAuto(row);
      }
      markDirty();
      refreshTotals();
      refreshPreview();
    });
    priceInput.addEventListener('blur', () => {
      priceInput.value = formatPrice(row.price);
    });

    wrap.querySelector('.al-del').addEventListener('click', () => removeRow(row));
    els.rows.appendChild(wrap);
    return row;
  }

  function setRows(rowsData) {
    for (const row of state.rows) row.combo?.destroy();
    els.rows.innerHTML = '';
    const list = Array.isArray(rowsData) && rowsData.length ? rowsData : [{}];
    state.rows = list.map((data) => buildRow(data));
    refreshTotals();
  }

  function addRow() {
    const row = buildRow({});
    state.rows.push(row);
    markDirty();
    refreshTotals();
    refreshPreview();
    row.inputs.model.focus();
  }

  function removeRow(row) {
    row.combo?.destroy();
    row.el.remove();
    if (state.rows.length <= 1) {
      const fresh = buildRow({});
      state.rows = [fresh];
      markDirty();
      refreshTotals();
      refreshPreview();
      fresh.inputs.model.focus();
      return;
    }
    state.rows = state.rows.filter((r) => r !== row);
    markDirty();
    refreshTotals();
    refreshPreview();
  }

  function bindPreview(paperEl) {
    const paper = paperEl.querySelector('.paper--allowance');
    if (!paper) return;
    const dateInput = paper.querySelector('[data-al-date]');
    if (dateInput) {
      dateInput.addEventListener('input', () => {
        state.dateText = dateInput.value;
        markDirty();
      });
    }
    paper.querySelectorAll('tr[data-al-key]').forEach((tr) => {
      const row = state.rows.find((r) => r.key === tr.dataset.alKey);
      if (!row) return;
      tr.querySelector('[data-al-type]')?.addEventListener('change', (e) => {
        row.invType = e.target.value;
        markDirty();
      });
      tr.querySelector('[data-al-inv-date]')?.addEventListener('input', (e) => {
        row.invDate = e.target.value;
        markDirty();
      });
      tr.querySelector('[data-al-inv-number]')?.addEventListener('input', (e) => {
        row.invNumber = e.target.value.toUpperCase();
        if (e.target.value !== row.invNumber) e.target.value = row.invNumber;
        markDirty();
      });
    });
  }

  function refreshPreview() {
    if (!state) return;
    const paperEl = ctx.getPaperEl();
    if (!paperEl) return;
    paperEl.innerHTML = renderAllowancePaper({
      rows: state.rows,
      dateText: state.dateText,
      buyer: ctx.getHospital()?.name || '',
      totals: currentTotals(),
    });
    bindPreview(paperEl);
    ctx.onPreviewChanged?.();
  }

  function snapshotPayload() {
    return {
      version: 1,
      dateText: state.dateText,
      advanced: Boolean(state.advanced),
      rate: state.rate,
      basis: state.basis,
      rows: state.rows.map((row) => ({
        key: row.key,
        model: row.model,
        name: row.name,
        qty: row.qty,
        amountQty: row.amountQty,
        amountBasis: row.amountBasis,
        price: row.price,
        autoCalc: Boolean(row.autoCalc),
        excl: row.excl,
        tax: row.tax,
        gross: row.gross,
        invType: row.invType,
        invDate: row.invDate,
        invNumber: row.invNumber,
      })),
    };
  }

  function hasContent() {
    return Boolean(state.draftId) || state.dirty || state.rows.some(rowHasData);
  }

  async function importAllItems() {
    if (!state.advanced) return;
    if (!ctx.getHospitalId()) {
      ctx.toast('先選一家醫院，才能帶入它的品項。');
      return;
    }
    const items = ctx.getItems() || [];
    if (!items.length) {
      ctx.toast('這家醫院還沒有品項，請先到「醫院與品項」建立。');
      return;
    }
    const keyOf = (it) => String(it.model || '').trim() + '|' + String(it.name || '').trim();
    const existing = new Set(state.rows.filter((row) => row.model || row.name).map(keyOf));
    const fresh = items.filter((it) => !existing.has(keyOf(it)));
    if (!fresh.length) {
      ctx.toast('這家醫院的品項都已經在折讓明細裡了。');
      return;
    }
    const h = ctx.getHospital();
    const ok = await ctx.confirmDialog({
      title: '帶入醫院品項',
      message: '要把「' + h.name + '」的 ' + fresh.length + ' 個品項帶入折讓明細嗎？每個數量先設 1、售價用醫院設定的含稅價格，再依目前 ' + state.rate + '% 計算折讓。',
      okText: '帶入 ' + fresh.length + ' 項',
      cancelText: '取消',
    });
    if (!ok) return;
    const blanks = state.rows.filter((row) => !rowHasData(row));
    for (const blank of blanks) {
      blank.combo?.destroy();
      blank.el.remove();
    }
    state.rows = state.rows.filter((row) => !blanks.includes(row));
    for (const it of fresh) {
      const row = buildRow({ model: it.model, name: it.name, price: it.price, qty: 1, autoCalc: true });
      state.rows.push(row);
      applyRowAuto(row);
    }
    markDirty();
    refreshTotals();
    refreshPreview();
    ctx.toast('已帶入 ' + fresh.length + ' 個品項，數量與比例可再調整');
  }

  async function saveDraft() {
    if (!state) return;
    const store = ctx.getStore();
    if (!store) {
      ctx.toast('資料庫尚未就緒，請稍後再試');
      return;
    }
    const h = ctx.getHospital();
    let name = els.draftName.value.trim();
    if (!name) name = autoDraftName(store, h, state.draftId);
    let saved;
    try {
      saved = store.saveAllowanceDraft({
        id: state.draftId,
        name,
        hospitalId: ctx.getHospitalId() || '',
        hospitalName: h?.name || '',
        payload: snapshotPayload(),
      });
    } catch (err) {
      ctx.toast('儲存草稿失敗：' + (err?.message || err));
      return;
    }
    state.draftId = saved.id;
    state.draftName = saved.name;
    state.savedAt = saved.updatedAt;
    state.dirty = false;
    els.draftName.value = saved.name;
    await ctx.persistNow();
    refreshDraftUI();
    ctx.toast('草稿已儲存：' + saved.name);
  }

  async function newDraft() {
    if (!state) return;
    if (state.dirty) {
      const ok = await ctx.confirmDialog({
        title: '開新折讓單',
        message: '目前折讓內容有尚未儲存的變更，要直接開新的一張嗎？未儲存的內容會消失。',
        okText: '開新折讓單',
        cancelText: '取消',
      });
      if (!ok) return;
    }
    state.dateText = todayText();
    state.draftId = null;
    state.draftName = '';
    state.savedAt = '';
    state.dirty = false;
    state.advanced = false;
    state.rate = 1;
    state.basis = 'incl';
    syncAdvancedUI();
    els.draftName.value = '';
    ctx.setHospitalById(null);
    setRows([{}]);
    ctx.requestRenderAll();
    refreshDraftUI();
    ctx.toast('已開新折讓單');
  }

  function loadDraft(draft) {
    const payload = draft.payload || {};
    state.draftId = draft.id;
    state.draftName = draft.name || '';
    state.savedAt = draft.updatedAt || '';
    state.dirty = false;
    state.dateText = typeof payload.dateText === 'string' ? payload.dateText : todayText();
    state.advanced = Boolean(payload.advanced);
    state.rate = Number.isFinite(Number(payload.rate)) && Number(payload.rate) >= 0 ? Number(payload.rate) : 1;
    state.basis = payload.basis === 'excl' ? 'excl' : 'incl';
    syncAdvancedUI();
    els.draftName.value = state.draftName;
    setRows(Array.isArray(payload.rows) && payload.rows.length ? payload.rows : [{}]);
    const hospitalId = payload.hospitalId || draft.hospitalId || null;
    ctx.setHospitalById(hospitalId);
    ctx.requestRenderAll();
    refreshDraftUI();
    ctx.toast('已載入草稿：' + state.draftName);
  }

  function draftTotals(draft) {
    const rows = Array.isArray(draft?.payload?.rows) ? draft.payload.rows : [];
    return sumAllowance(rows);
  }

  function draftCardHtml(draft) {
    const t = draftTotals(draft);
    const isCurrent = draft.id === state.draftId;
    return (
      '<div class="draft-card' + (isCurrent ? ' is-current' : '') + '">' +
      '<div class="draft-main">' +
      '<div class="draft-title"><b>' + escapeHtml(draft.name || '（未命名草稿）') + '</b>' +
      (isCurrent ? '<span class="draft-current">目前草稿</span>' : '') + '</div>' +
      '<div class="draft-meta">醫院：' + escapeHtml(draft.hospitalName || '未選醫院') + '・更新：' + escapeHtml(formatSavedAt(draft.updatedAt) || '—') + '</div>' +
      '<div class="draft-totals">未稅 ' + formatInt(t.excl) + '　稅額 ' + formatInt(t.tax) + '　含稅 ' + formatInt(t.gross) + ' 元</div>' +
      '</div>' +
      '<div class="draft-actions">' +
      '<button type="button" class="btn small primary" data-draft-load="' + escapeHtml(draft.id) + '">載入</button>' +
      '<button type="button" class="btn small" data-draft-delete="' + escapeHtml(draft.id) + '">刪除</button>' +
      '</div>' +
      '</div>'
    );
  }

  function openDraftList() {
    const store = ctx.getStore();
    if (!store) {
      ctx.toast('資料庫尚未就緒，請稍後再試');
      return;
    }
    const rootEl = byId('modal-root');
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    rootEl.appendChild(wrap);

    const close = () => {
      wrap.remove();
      document.removeEventListener('keydown', onKey);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close();
    };

    function paint() {
      const drafts = store.listAllowanceDrafts();
      wrap.innerHTML =
        '<div class="modal draft-modal" role="dialog" aria-modal="true" aria-label="折讓草稿">' +
        '<div class="modal-head"><h3>折讓草稿</h3><button class="modal-close" type="button" aria-label="關閉">×</button></div>' +
        '<div class="draft-modal-body">' +
        (drafts.length
          ? drafts.map(draftCardHtml).join('')
          : '<div class="draft-empty">還沒有儲存的折讓草稿。<br>在折讓單上方按「儲存草稿」就會出現在這裡。</div>') +
        '</div></div>';
      wrap.querySelector('.modal-close').addEventListener('click', close);
      wrap.onmousedown = (e) => {
        if (e.target === wrap) close();
      };
      wrap.querySelectorAll('[data-draft-load]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const draft = store.getAllowanceDraft(btn.dataset.draftLoad);
          if (!draft) {
            paint();
            return;
          }
          if (state.dirty) {
            const ok = await ctx.confirmDialog({
              title: '載入草稿',
              message: '目前折讓內容有尚未儲存的變更，載入「' + draft.name + '」會覆蓋目前內容。要繼續嗎？',
              okText: '載入草稿',
              cancelText: '取消',
            });
            if (!ok) return;
          }
          close();
          loadDraft(draft);
        });
      });
      wrap.querySelectorAll('[data-draft-delete]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const draft = store.getAllowanceDraft(btn.dataset.draftDelete);
          if (!draft) {
            paint();
            return;
          }
          const ok = await ctx.confirmDialog({
            title: '刪除草稿',
            message: '要刪除「' + draft.name + '」這張折讓草稿嗎？刪除後無法復原。',
            okText: '刪除',
            cancelText: '取消',
            danger: true,
          });
          if (!ok) return;
          store.deleteAllowanceDraft(draft.id);
          await ctx.persistNow();
          if (state.draftId === draft.id) {
            state.draftId = null;
            state.savedAt = '';
            state.draftName = '';
            state.dirty = state.rows.some(rowHasData);
            els.draftName.value = '';
            refreshStatus();
          }
          refreshDraftCount();
          ctx.toast('已刪除草稿');
          paint();
        });
      });
    }

    paint();
    document.addEventListener('keydown', onKey);
  }

  function getExportFileName() {
    const raw = state?.draftName?.trim() || todayCompact();
    const safe = raw.replace(/[\\/:*?"<>|]/g, '_').slice(0, 80) || todayCompact();
    return '折讓單-' + safe + '.png';
  }

  return {
    init,
    renderPreview: refreshPreview,
    setVisible(visible) {
      if (visible) refreshDraftUI();
    },
    onHospitalChanged() {
      if (!state) return;
      if (state.draftId || state.dirty || state.rows.some(rowHasData)) markDirty();
    },
    markDirty,
    refreshDraftUI,
    getExportFileName,
    getState: () => state,
    loadDraft,
  };
}
