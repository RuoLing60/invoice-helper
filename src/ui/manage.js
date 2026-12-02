// 醫院／品項管理與備份匯入視窗
import { checkTaxId, normalizeTaxId } from '../core/tax-id.js';
import { formatPrice, formatQty, parseMoney } from '../core/format.js';
import { escapeHtml } from './paper.js';
import { toast, confirmDialog } from './toast.js';

const $ = (id) => document.getElementById(id);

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
    '<button class="tab-btn" type="button" data-tab="backup">備份與匯入</button>',
    '</div>',
    '<div class="modal-body" id="manage-body"></div>',
    '</div>',
  ].join('');
  root.appendChild(wrap);

  const body = wrap.querySelector('#manage-body');
  let tab = initialTab === 'backup' ? 'backup' : 'hospitals';
  let selectedId = null;
  let isNew = Boolean(initialNew);
  let search = '';
  let newDraft = initialNew ? { shortName: initialNew.shortName || '', taxId: initialNew.taxId || '' } : null;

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
    return $(id)?.value?.trim() ?? '';
  }

  function render() {
    markTabs();
    if (tab === 'backup') {
      renderBackup();
      return;
    }
    const store = app.store;
    const hospitals = store.listHospitals();
    if (!isNew && !selectedId && hospitals.length) selectedId = hospitals[0].id;
    const selected = !isNew && selectedId ? store.getHospital(selectedId) : null;
    if (!isNew && !selected) isNew = true;

    const filtered = search
      ? hospitals.filter((h) =>
          [h.shortName, h.title, h.taxId, h.address].filter(Boolean).join(' ').toLowerCase().includes(search.toLowerCase()),
        )
      : hospitals;

    const listHtml = filtered.length
      ? filtered
          .map(
            (h) =>
              '<div class="hosp-item' + (h.id === selectedId && !isNew ? ' is-on' : '') + '" data-act="select" data-id="' + h.id + '">' +
              '<b>' + escapeHtml(h.shortName || h.title) + '</b>' +
              '<small>' + escapeHtml([h.title, h.taxId].filter(Boolean).join('・') || '（沒有統編）') + '・' + h.itemCount + ' 項</small>' +
              '</div>',
          )
          .join('')
      : '<div class="combo-empty">沒有符合的醫院</div>';

    const items = selected ? store.listItems(selected.id) : [];
    const detailHtml = buildDetail(selected, items);

    body.innerHTML =
      '<div class="manage-split">' +
      '<div class="hosp-list-pane">' +
      '<div class="hosp-search"><input id="m-search" type="text" placeholder="搜尋醫院" value="' + escapeHtml(search) + '"><button class="btn small" type="button" data-act="new-hospital">＋ 新增</button></div>' +
      '<div class="hosp-list" id="m-list">' + listHtml + '</div>' +
      '</div>' +
      '<div class="hosp-detail">' + detailHtml + '</div>' +
      '</div>';

    bindHospitals(selected);
  }

  function buildDetail(selected, items) {
    if (!isNew && !selected) {
      return '<div class="combo-empty">選一家醫院，或按左上角「＋ 新增」。</div>';
    }
    const d = selected || {
      shortName: newDraft?.shortName || '',
      title: '',
      taxId: normalizeTaxId(newDraft?.taxId || ''),
      address: '',
      phone: '',
      note: '',
    };
    let html = '<h3 style="margin:0 0 12px;font-size:15px;color:#0b2a5b">' + (isNew ? '新增醫院' : '編輯醫院') + '</h3>';
    html +=
      '<div class="form-grid">' +
      '<div><label for="m-short">簡稱（搜尋用）</label><input id="m-short" type="text" value="' + escapeHtml(d.shortName) + '" placeholder="例如：嘉義長庚"></div>' +
      '<div><label for="m-tax">統一編號</label><input id="m-tax" type="text" inputmode="numeric" maxlength="8" value="' + escapeHtml(d.taxId) + '" placeholder="8 位數字"></div>' +
      '<div class="full"><label for="m-title">全名（發票抬頭）</label><input id="m-title" type="text" value="' + escapeHtml(d.title) + '" placeholder="例如：嘉義長庚紀念醫院"></div>' +
      '<div><label for="m-phone">電話</label><input id="m-phone" type="text" value="' + escapeHtml(d.phone) + '"></div>' +
      '<div><label for="m-address">地址</label><input id="m-address" type="text" value="' + escapeHtml(d.address) + '"></div>' +
      '<div class="full"><label for="m-note">備註</label><input id="m-note" type="text" value="' + escapeHtml(d.note) + '"></div>' +
      '</div>' +
      '<p class="editor-hint" id="m-tax-hint"></p>' +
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
              '<input class="item-field" data-field="name" value="' + escapeHtml(it.name) + '" aria-label="品項名稱">' +
              '<input class="item-field" data-field="price" value="' + escapeHtml(formatPrice(it.price)) + '" inputmode="decimal" aria-label="價格">' +
              '<select class="item-field mode-select" data-field="priceMode" aria-label="稅別">' +
              '<option value="excl"' + (it.priceMode === 'excl' ? ' selected' : '') + '>未稅</option>' +
              '<option value="incl"' + (it.priceMode === 'incl' ? ' selected' : '') + '>含稅</option>' +
              '</select>' +
              '<input class="item-field" data-field="lastQty" value="' + escapeHtml(formatQty(it.lastQty)) + '" inputmode="decimal" aria-label="上次數量">' +
              '<button class="del" type="button" data-act="delete-item" data-id="' + it.id + '" title="刪除品項">×</button>' +
              '</div>',
          )
          .join('')
      : '<p class="editor-hint">還沒有品項；直接在發票上輸入，再按「儲存」就會存進來。</p>';

    return (
      '<div class="items-editor"><h4>品項與價格（' + items.length + '）</h4>' +
      '<div class="item-head-row"><span>品項名稱</span><span>價格</span><span>稅別</span><span>上次數量</span><span></span></div>' + rows +
      '<div class="add-item-row">' +
      '<input id="ni-name" type="text" placeholder="新增品項名稱">' +
      '<input id="ni-price" type="text" inputmode="decimal" placeholder="價格">' +
      '<select id="ni-mode"><option value="excl">未稅</option><option value="incl">含稅</option></select>' +
      '<input id="ni-qty" type="text" inputmode="decimal" placeholder="數量" value="1">' +
      '<button class="btn small" type="button" data-act="add-item">＋</button>' +
      '</div>' +
      '<p class="editor-hint">名稱、價格、數量改完離開欄位就會自動儲存。</p></div>'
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
          newDraft = { shortName: '', taxId: '' };
          render();
          setTimeout(() => $('m-short')?.focus(), 0);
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

    const taxInput = $('m-tax');
    if (taxInput) {
      const hint = () => {
        const v = normalizeTaxId(taxInput.value);
        const msg = $('m-tax-hint');
        if (!v) {
          msg.textContent = '';
          msg.className = 'editor-hint';
          return;
        }
        const c = checkTaxId(v);
        msg.textContent = c.message;
        msg.className = 'editor-hint ' + (c.ok ? 'good' : 'bad');
      };
      taxInput.addEventListener('input', hint);
      hint();
    }

    body.querySelectorAll('.item-field').forEach((input) => {
      input.addEventListener('change', () => {
        const row = input.closest('.item-row');
        const item = app.store.getItem(row.dataset.item);
        if (!item) return;
        const name = row.querySelector('[data-field="name"]').value.trim();
        const price = parseMoney(row.querySelector('[data-field="price"]').value);
        const priceMode = row.querySelector('[data-field="priceMode"]').value;
        const lastQty = parseMoney(row.querySelector('[data-field="lastQty"]').value);
        if (!name) {
          row.querySelector('[data-field="name"]').value = item.name;
          return;
        }
        const saved = app.store.updateItem(item.id, {
          name,
          price: price == null || price < 0 ? item.price : price,
          priceMode,
          lastQty: lastQty == null || lastQty <= 0 ? 1 : lastQty,
        });
        row.querySelector('[data-field="name"]').value = saved.name;
        row.querySelector('[data-field="price"]').value = formatPrice(saved.price);
        row.querySelector('[data-field="lastQty"]').value = formatQty(saved.lastQty);
        app.syncFromStore();
        app.persistNow();
      });
    });
  }

  function saveHospital(selected) {
    const shortName = value('m-short');
    const title = value('m-title');
    if (!shortName && !title) {
      toast('至少要填「簡稱」或「全名」。');
      return;
    }
    const data = {
      shortName: shortName || title,
      title: title || shortName,
      taxId: normalizeTaxId(value('m-tax')),
      address: value('m-address'),
      phone: value('m-phone'),
      note: value('m-note'),
    };
    const wasNew = isNew;
    const saved = wasNew || !selected ? app.store.createHospital(data) : app.store.updateHospital(selected.id, data);
    if (!saved) {
      toast('儲存失敗，請再試一次。');
      return;
    }
    if (selected) {
      const oldTitle = selected.title || selected.shortName;
      if (app.state.buyer === oldTitle) {
        app.state.buyer = saved.title || saved.shortName;
        const buyerInput = document.getElementById('buyer');
        if (buyerInput) buyerInput.value = app.state.buyer;
      }
      if (app.state.taxId === selected.taxId) {
        app.state.taxId = saved.taxId;
        const taxInput = document.getElementById('taxid');
        if (taxInput) taxInput.value = saved.taxId;
      }
    }
    selectedId = saved.id;
    isNew = false;
    newDraft = null;
    app.syncFromStore();
    app.persistNow();
    if (wasNew && initialNew && app.selectHospitalById) {
      app.selectHospitalById(saved.id);
      toast('已新增並選取「' + (saved.shortName || saved.title) + '」');
      close();
      return;
    }
    render();
    toast('已儲存「' + (saved.shortName || saved.title) + '」');
  }

  async function deleteHospital(selected) {
    if (!selected) return;
    const ok = await confirmDialog({
      title: '刪除醫院',
      message: '要刪除「' + (selected.shortName || selected.title) + '」嗎？底下的 ' + selected.itemCount + ' 個品項也會一起刪除。',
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

  function addItem(selected) {
    if (!selected) return;
    const name = value('ni-name');
    if (!name) {
      $('ni-name')?.focus();
      toast('請先填品項名稱。');
      return;
    }
    const price = parseMoney(value('ni-price'));
    const lastQty = parseMoney(value('ni-qty'));
    app.store.saveItem({
      hospitalId: selected.id,
      name,
      price: price == null || price < 0 ? 0 : price,
      priceMode: $('ni-mode').value,
      lastQty: lastQty == null || lastQty <= 0 ? 1 : lastQty,
    });
    app.syncFromStore();
    app.persistNow();
    render();
    setTimeout(() => $('ni-name')?.focus(), 0);
  }

  async function deleteItem(id) {
    const item = app.store.getItem(id);
    if (!item) return;
    const ok = await confirmDialog({
      title: '刪除品項',
      message: '要刪除「' + item.name + '」嗎？',
      okText: '刪除',
      danger: true,
    });
    if (!ok) return;
    app.store.deleteItem(id);
    app.syncFromStore();
    app.persistNow();
    render();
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
    setTimeout(() => $('m-short')?.focus(), 0);
  }
}