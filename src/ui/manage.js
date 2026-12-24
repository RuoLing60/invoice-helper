// 醫院／品項管理與備份匯入視窗
import { formatPrice, parseMoney } from '../core/format.js';
import { escapeHtml } from './paper.js';
import { toast, confirmDialog } from './toast.js';

const $ = (id) => document.getElementById(id);

function forceUppercase(input) {
  if (!input) return;
  input.addEventListener('input', () => {
    const upper = input.value.toUpperCase();
    if (upper === input.value) return;
    const pos = input.selectionStart;
    input.value = upper;
    try {
      input.setSelectionRange(pos, pos);
    } catch {
      /* 忽略不支援選取範圍的輸入型態 */
    }
  });
}

export function openManage({ initialTab = 'hospitals', initialNew = null } = {}) {
  const app = window.__invoiceApp;
  if (!app) return;

  const root = $('modal-root');
  root.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.innerHTML = [
    '<div class="modal" role="dialog" aria-modal="true" aria-label="資料管理">',
    '<div class="modal-head"><h3>資料管理</h3><button class="modal-close" type="button" aria-label="關閉">×</button></div>',
    '<div class="modal-tabs">',
    '<button class="tab-btn" type="button" data-tab="hospitals">醫院與品項</button>',
    '<button class="tab-btn" type="button" data-tab="price">售價表</button>',
    '<button class="tab-btn" type="button" data-tab="backup">備份與匯入</button>',
    '</div>',
    '<div class="modal-body" id="manage-body"></div>',
    '</div>',
  ].join('');
  root.appendChild(wrap);

  const body = wrap.querySelector('#manage-body');
  let tab = initialTab === 'backup' ? 'backup' : initialTab === 'price' ? 'price' : 'hospitals';
  let selectedId = null;
  let isNew = Boolean(initialNew);
  let search = '';
  let newDraft = initialNew ? { name: initialNew.name || '', code: initialNew.code || '' } : null;

  const close = () => {
    document.removeEventListener('keydown', onKey);
    wrap.remove();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);
  wrap.querySelector('.modal-close').addEventListener('click', close);
  wrap.addEventListener('mousedown', (e) => {
    if (e.target === wrap) close();
  });
  wrap.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      tab = btn.dataset.tab;
      render();
    });
  });

  function markTabs() {
    wrap.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('is-on', b.dataset.tab === tab));
  }

  function value(id) {
    return $(id)?.value ?? '';
  }

  function render() {
    markTabs();
    if (tab === 'backup') {
      renderBackup();
      return;
    }
    if (tab === 'price') {
      renderPrice();
      return;
    }
    const store = app.store;
    const hospitals = store.listHospitals();
    if (!isNew && !selectedId && hospitals.length) selectedId = hospitals[0].id;
    const selected = !isNew && selectedId ? store.getHospital(selectedId) : null;
    if (!isNew && !selected) isNew = true;

    const filtered = search
      ? hospitals.filter((h) => [h.name, h.code, h.note].filter(Boolean).join(' ').toLowerCase().includes(search.toLowerCase()))
      : hospitals;

    const listHtml = filtered.length
      ? filtered
          .map(
            (h) =>
              '<div class="hosp-item' + (h.id === selectedId && !isNew ? ' is-on' : '') + '" data-act="select" data-id="' + h.id + '">' +
              '<b>' + escapeHtml(h.name || '（未命名）') + '</b>' +
              (h.code ? '<span class="hosp-code">' + escapeHtml(h.code) + '</span>' : '') +
              '</div>',
          )
          .join('')
      : '<div class="combo-empty">沒有符合的醫院</div>';

    body.innerHTML =
      '<div class="manage-split">' +
      '<div class="hosp-list-pane">' +
      '<div class="hosp-search"><input id="m-search" type="text" placeholder="搜尋醫院" value="' + escapeHtml(search) + '"><button class="btn small" type="button" data-act="new-hospital">＋ 新增</button></div>' +
      '<div class="hosp-list" id="m-list">' + listHtml + '</div>' +
      '</div>' +
      '<div class="hosp-detail">' + buildDetail(selected) + '</div>' +
      '</div>';

    bindHospitals(selected);
  }

  function buildDetail(selected) {
    if (!isNew && !selected) return '<div class="combo-empty">選一家醫院，或按左上角「＋ 新增」。</div>';
    const d = selected || { name: newDraft?.name || '', code: newDraft?.code || '', note: '' };
    const items = selected ? app.store.listItems(selected.id) : [];

    let html = '<h3 style="margin:0 0 12px;font-size:15px;color:#0b2a5b">' + (isNew ? '新增醫院' : '編輯醫院') + '</h3>';
    html +=
      '<div class="form-grid">' +
      '<div><label for="m-name">醫院名稱</label><input id="m-name" type="text" value="' + escapeHtml(d.name) + '" placeholder="例如：嘉義長庚"></div>' +
      '<div><label for="m-code">醫院代碼</label><input id="m-code" type="text" value="' + escapeHtml(d.code || '') + '" placeholder="例如：A01" maxlength="24"></div>' +
      '<div class="full"><label for="m-note">發票備註（會顯示在編輯區下方當範本）</label><textarea id="m-note" rows="4" placeholder="例如：固定窗口、請款流程、聯絡人…">' + escapeHtml(d.note) + '</textarea></div>' +
      '</div>' +
      '<div class="detail-actions">' +
      '<button class="btn primary" type="button" data-act="save-hospital">' + (isNew ? '新增醫院' : '儲存') + '</button>' +
      (isNew
        ? '<button class="btn" type="button" data-act="cancel-new">取消</button>'
        : '<button class="btn danger" type="button" data-act="delete-hospital">刪除醫院</button>') +
      '</div>';

    if (selected) html += buildItemsEditor(items);
    return html;
  }

  function buildItemsEditor(items) {
    const rows = items.length
      ? items
          .map(
            (it) =>
              '<div class="item-row" data-item="' + it.id + '">' +
              '<input class="item-field" data-field="model" value="' + escapeHtml(String(it.model || '').toUpperCase()) + '" placeholder="型號" aria-label="商品型號">' +
              '<input class="item-field" data-field="name" value="' + escapeHtml(it.name) + '" aria-label="品名">' +
              '<input class="item-field" data-field="price" value="' + escapeHtml(formatPrice(it.price)) + '" inputmode="decimal" aria-label="含稅價格">' +
              '<button class="del" type="button" data-act="delete-item" data-id="' + it.id + '" title="刪除品項">×</button>' +
              '</div>',
          )
          .join('')
      : '<p class="editor-hint">還沒有品項；用下面新增。</p>';

    return (
      '<div class="items-editor"><h4>品項與價格（' + items.length + '）</h4>' +
      '<div class="item-head-row"><span>商品型號</span><span>品名</span><span>價格（含稅）</span><span></span></div>' +
      rows +
      '<div class="add-item-row">' +
      '<input id="ni-model" type="text" placeholder="型號">' +
      '<input id="ni-name" type="text" placeholder="品名">' +
      '<input id="ni-price" type="text" inputmode="decimal" placeholder="含稅價格">' +
      '<button class="btn small" type="button" data-act="add-item">＋</button>' +
      '</div>' +
      '<p class="editor-hint">型號、品名、價格改完離開欄位就會自動儲存；排序會依型號。</p></div>'
    );
  }

  function bindHospitals(selected) {
    const searchInput = $('m-search');
    if (searchInput) {
      searchInput.addEventListener('input', () => {
        search = searchInput.value;
        const q = search.trim().toLowerCase();
        $('m-list').querySelectorAll('.hosp-item').forEach((node) => {
          node.style.display = !q || node.textContent.toLowerCase().includes(q) ? '' : 'none';
        });
      });
    }

    body.querySelectorAll('[data-act]').forEach((node) => {
      node.addEventListener('click', async () => {
        const act = node.dataset.act;
        if (act === 'select') {
          selectedId = node.dataset.id;
          isNew = false;
          newDraft = null;
          render();
        } else if (act === 'new-hospital') {
          isNew = true;
          selectedId = null;
          newDraft = { name: '', code: '' };
          render();
          setTimeout(() => $('m-name')?.focus(), 0);
        } else if (act === 'cancel-new') {
          isNew = false;
          newDraft = null;
          render();
        } else if (act === 'save-hospital') {
          saveHospital(selected);
        } else if (act === 'delete-hospital') {
          deleteHospital(selected);
        } else if (act === 'add-item') {
          addItem(selected);
        } else if (act === 'delete-item') {
          deleteItem(node.dataset.id);
        }
      });
    });

    forceUppercase($('ni-model'));
    const draftInputs = ['ni-model', 'ni-name', 'ni-price'].map((id) => $(id)).filter(Boolean);
    const hasDraft = () => draftInputs.some((input) => input.value.trim() !== '');
    draftInputs.forEach((input) => {
      input.addEventListener('keydown', (e) => {
        if (!hasDraft()) return;
        if (e.key !== 'Enter' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        addItem(selected, true);
      });
    });

    body.querySelectorAll('.item-field').forEach((input) => {
      if (input.dataset.field === 'model') forceUppercase(input);
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        const rows = Array.from(body.querySelectorAll('.item-row'));
        const current = input.closest('.item-row');
        const index = rows.indexOf(current);
        const target = rows[index + (e.key === 'ArrowDown' ? 1 : -1)];
        if (target) target.querySelector('[data-field="' + input.dataset.field + '"]')?.focus();
      });

      input.addEventListener('change', () => {
        const row = input.closest('.item-row');
        const item = app.store.getItem(row.dataset.item);
        if (!item) return;
        const model = row.querySelector('[data-field="model"]').value.trim().toUpperCase();
        const name = row.querySelector('[data-field="name"]').value.trim();
        const price = parseMoney(row.querySelector('[data-field="price"]').value);
        if (!model && !name) {
          row.querySelector('[data-field="model"]').value = item.model;
          row.querySelector('[data-field="name"]').value = item.name;
          return;
        }
        const saved = app.store.updateItem(item.id, {
          model,
          name: name || model,
          price: price == null || price < 0 ? item.price : price,
        });
        row.querySelector('[data-field="model"]').value = saved.model;
        row.querySelector('[data-field="name"]').value = saved.name;
        row.querySelector('[data-field="price"]').value = formatPrice(saved.price);
        app.syncFromStore();
        app.persistNow();
      });
    });
  }

  function saveHospital(selected) {
    const name = value('m-name').trim();
    if (!name) {
      toast('請先填醫院名稱。');
      $('m-name')?.focus();
      return;
    }
    const data = { name, code: value('m-code'), note: value('m-note') };
    const wasNew = isNew;
    const saved = wasNew || !selected ? app.store.createHospital(data) : app.store.updateHospital(selected.id, data);
    if (!saved) {
      toast('儲存失敗，請再試一次。');
      return;
    }
    selectedId = saved.id;
    isNew = false;
    newDraft = null;
    app.syncFromStore();
    app.persistNow();
    if (wasNew && initialNew && app.selectHospitalById) {
      app.selectHospitalById(saved.id);
      toast('已新增並選取「' + saved.name + '」');
      close();
      return;
    }
    render();
    toast('已儲存「' + saved.name + '」');
  }

  async function deleteHospital(selected) {
    if (!selected) return;
    const ok = await confirmDialog({
      title: '刪除醫院',
      message: '要刪除「' + selected.name + '」嗎？底下的 ' + selected.itemCount + ' 個品項也會一起刪除。',
      okText: '刪除',
      danger: true,
    });
    if (!ok) return;
    app.store.deleteHospital(selected.id);
    selectedId = null;
    isNew = false;
    app.syncFromStore();
    app.persistNow();
    render();
    toast('已刪除');
  }

  function addItem(selected, silent = false) {
    if (!selected) return;
    const model = value('ni-model').trim().toUpperCase();
    const name = value('ni-name').trim();
    if (!model && !name) {
      if (!silent) {
        $('ni-model')?.focus();
        toast('請先填商品型號或品名。');
      }
      return;
    }

    const price = parseMoney(value('ni-price'));
    app.store.saveItem({
      hospitalId: selected.id,
      model,
      name: name || model,
      price: price == null || price < 0 ? 0 : price,
    });
    app.syncFromStore();
    app.persistNow();
    render();
    setTimeout(() => $('ni-model')?.focus(), 0);
  }

  async function deleteItem(id) {
    const item = app.store.getItem(id);
    if (!item) return;
    const ok = await confirmDialog({
      title: '刪除品項',
      message: '要刪除「' + (item.model ? item.model + ' ' : '') + item.name + '」嗎？',
      okText: '刪除',
      danger: true,
    });
    if (!ok) return;
    app.store.deleteItem(id);
    app.syncFromStore();
    app.persistNow();
    render();
  }

function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '/' + p(d.getMonth() + 1) + '/' + p(d.getDate());
}

function renderPrice() {
  const store = app.store;
  const hospitals = store.listHospitals();
  if (!selectedId && hospitals.length) selectedId = hospitals[0].id;
  const selected = selectedId ? store.getHospital(selectedId) : null;
  const filtered = search
    ? hospitals.filter((h) => [h.name, h.code, h.note].filter(Boolean).join(' ').toLowerCase().includes(search.toLowerCase()))
    : hospitals;

  const listHtml = filtered.length
    ? filtered
        .map(
          (h) =>
            '<div class="hosp-item' + (h.id === selectedId ? ' is-on' : '') + '" data-act="select" data-id="' + h.id + '">' +
            '<b>' + escapeHtml(h.name || '（未命名）') + '</b>' + (h.code ? '<span class="hosp-code">' + escapeHtml(h.code) + '</span>' : '') + '</div>',
        )
        .join('')
    : '<div class="combo-empty">沒有符合的醫院</div>';

  let detail = '';
  if (!selected) {
    detail = '<div class="combo-empty">先到「醫院與品項」新增醫院。</div>';
  } else {
    const items = store.listItems(selected.id);
    const latest = items.reduce((a, i) => ((i.priceUpdatedAt || '') > a ? i.priceUpdatedAt || '' : a), '');
    const rows = items.length
      ? items
          .map(
            (it) =>
              '<tr>' +
              '<td>' + escapeHtml(it.model || '') + '</td>' +
              '<td>' + escapeHtml(it.name) + '</td>' +
              '<td class="num">' + escapeHtml(formatPrice(it.price)) + '</td>' +
              '<td>' + formatDate(it.priceUpdatedAt) + '</td>' +
              '<td><input class="price-note-input" data-id="' + it.id + '" value="' + escapeHtml(it.priceNote) + '"></td>' +
              '</tr>',
          )
          .join('')
      : '<tr><td colspan="5" class="combo-empty">這家醫院還沒有品項。</td></tr>';

    detail =
      '<h3 style="margin:0 0 4px;font-size:15px;color:#0b2a5b">' + escapeHtml(selected.name) + '</h3>' +
      '<div class="price-meta">價格最後更新：' + formatDate(latest) + '</div>' +
      '<div class="price-notes price-notes-top"><div><label for="p-price-note">備註</label><textarea id="p-price-note" rows="3">' + escapeHtml(selected.priceNote) + '</textarea></div></div>' +
      '<table class="price-table"><colgroup><col style="width:110px"><col><col style="width:100px"><col style="width:90px"><col style="width:180px"></colgroup>' +
      '<thead><tr><th>商品型號</th><th>品名</th><th>含稅價格</th><th>更新日期</th><th>備註</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table>' +
      '<div class="price-notes">' +
      '<div class="invoice-ref"><b>發票備註</b><div>' + (escapeHtml(selected.note) || '（沒有發票備註）') + '</div></div>' +
      '</div>';
  }

  body.innerHTML =
    '<div class="manage-split">' +
    '<div class="hosp-list-pane">' +
    '<div class="hosp-search"><input id="p-search" type="text" placeholder="搜尋醫院" value="' + escapeHtml(search) + '"></div>' +
    '<div class="hosp-list" id="p-list">' + listHtml + '</div>' +
    '</div>' +
    '<div class="hosp-detail price-detail">' + detail + '</div>' +
    '</div>';

  bindPrice(selected);
}

function bindPrice(selected) {
  const searchInput = $('p-search');
  if (searchInput) {
    searchInput.addEventListener('input', () => {
      search = searchInput.value;
      const q = search.trim().toLowerCase();
      $('p-list').querySelectorAll('.hosp-item').forEach((node) => {
        node.style.display = !q || node.textContent.toLowerCase().includes(q) ? '' : 'none';
      });
    });
  }
  body.querySelectorAll('[data-act="select"]').forEach((node) => {
    node.addEventListener('click', () => {
      selectedId = node.dataset.id;
      render();
    });
  });
  body.querySelectorAll('.price-note-input').forEach((input) => {
    input.addEventListener('change', () => {
      app.store.setItemPriceNote(input.dataset.id, input.value);
      app.persistNow();
    });
  });
  const note = $('p-price-note');
  if (note && selected) {
    note.addEventListener('change', () => {
      app.store.setHospitalPriceNote(selected.id, note.value);
      app.syncFromStore();
      app.persistNow();
    });
  }
}

  async function renderBackup() {
    const store = app.store;
    const hospitals = store.listHospitals();
    const itemCount = hospitals.reduce((a, h) => a + h.itemCount, 0);
    let info = {};
    try {
      info = (await app.storage.info()) || {};
    } catch {
      info = {};
    }
    const path = info.dbPath || info.path || '（無法取得）';
    body.innerHTML =
      '<div class="backup-pane">' +
      '<div class="backup-card"><h4>目前資料</h4>' +
      '<p>醫院 ' + hospitals.length + ' 家、品項 ' + itemCount + ' 個。每次修改都會自動存檔。</p>' +
      '<div class="path-box">' + escapeHtml(path) + '</div>' +
      '<div class="backup-actions">' +
      '<button class="btn primary" type="button" data-act="export">匯出備份</button>' +
      '<button class="btn" type="button" data-act="import">匯入備份</button>' +
      (app.storage.kind === 'electron' ? '<button class="btn" type="button" data-act="reveal">開啟資料夾</button>' : '') +
      '</div></div>' +
      '<div class="backup-card"><h4>備份檔</h4>' +
      '<p>匯出會下載一個 <code>.sqlite</code> 檔；換電腦時把這個檔匯入就好。建議固定備份到雲端硬碟。</p>' +
      '<p>匯入會「整份取代」目前的醫院與品項，執行前會再問一次。</p></div>' +
      '</div>';

    body.querySelectorAll('[data-act]').forEach((node) => {
      node.addEventListener('click', async () => {
        const act = node.dataset.act;
        if (act === 'export') {
          try {
            await app.storage.exportDb(store.exportBytes());
            toast('已匯出備份');
          } catch (err) {
            toast('匯出失敗：' + (err?.message || err));
          }
        } else if (act === 'import') {
          const ok = await confirmDialog({
            title: '匯入備份',
            message: '匯入會取代目前所有醫院與品項。建議先按「匯出備份」保留現在的資料。要繼續嗎？',
            okText: '匯入',
            danger: true,
          });
          if (!ok) return;
          try {
            const bytes = await app.storage.importDb();
            if (!bytes) return;
            const done = await app.replaceDatabase(bytes);
            if (done) render();
          } catch (err) {
            toast('匯入失敗：' + (err?.message || err));
          }
        } else if (act === 'reveal') {
          app.storage.reveal();
        }
      });
    });
  }

  render();
  if (tab === 'hospitals' && isNew) {
    setTimeout(() => $('m-name')?.focus(), 0);
  }
}