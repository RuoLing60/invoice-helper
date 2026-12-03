// 軟體更新視窗：檢查、下載進度、立即套用
import { escapeHtml } from './paper.js';
import { toast, confirmDialog } from './toast.js';

export function openUpdateDialog(info) {
  const api = window.invoiceAPI;
  const root = document.getElementById('modal-root');
  root.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.innerHTML = [
    '<div class="modal update-modal" role="dialog" aria-modal="true" aria-label="軟體更新">',
    '<div class="modal-head"><h3>軟體更新</h3><button class="modal-close" type="button" aria-label="關閉">×</button></div>',
    '<div class="update-body">',
    '<div class="update-meta"><span>目前版本 <b id="u-current"></b></span><span>最新版本 <b id="u-latest"></b></span></div>',
    '<pre class="update-notes" id="u-notes"></pre>',
    '<div class="update-status" id="u-status"></div>',
    '<div class="update-progress" id="u-progress" hidden><div class="bar" id="u-bar"></div><span id="u-pct">0%</span></div>',
    '<div class="update-actions">',
    '<button class="btn primary" type="button" id="u-main"></button>',
    '<button class="btn" type="button" id="u-page">開啟 Release 頁面</button>',
    '<button class="btn" type="button" id="u-later">稍後</button>',
    '</div>',
    '</div>',
    '</div>',
  ].join('');
  root.appendChild(wrap);
  wrap.querySelector('#u-current').textContent = 'v' + (info.current || '');
  wrap.querySelector('#u-latest').textContent = 'v' + (info.latest || '');
  wrap.querySelector('#u-notes').textContent = info.notes || '（這個版本沒有提供說明）';

  const mainBtn = wrap.querySelector('#u-main');
  const status = wrap.querySelector('#u-status');
  const progress = wrap.querySelector('#u-progress');
  const bar = wrap.querySelector('#u-bar');
  const pct = wrap.querySelector('#u-pct');
  let downloaded = false;
  let applied = false;
  let busy = false;
  let offProgress = null;

  const close = () => {
    if (offProgress) offProgress();
    wrap.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };

  if (!info.isNewer) {
    mainBtn.textContent = '已是最新版本';
    mainBtn.disabled = true;
    status.textContent = '目前使用的已經是最新版本。';
  } else if (!info.hasAsset) {
    mainBtn.textContent = '這個版本沒有更新檔';
    mainBtn.disabled = true;
    status.textContent = 'Release 沒有附這個版本需要的檔案，請到 Release 頁面查看。';
  } else {
    mainBtn.textContent = '下載並更新';
    status.textContent = '下載完成後會關閉程式、換成新版並自動重新開啟；醫院與品項資料不會動。';
  }

  async function startDownload() {
    busy = true;
    mainBtn.disabled = true;
    mainBtn.textContent = '下載中…';
    progress.hidden = false;
    status.textContent = '正在下載更新檔…';
    offProgress = api.onUpdateProgress((p) => {
      if (p.done) {
        bar.style.width = '100%';
        pct.textContent = '完成';
        return;
      }
      const total = p.total || 0;
      const percent = total ? Math.min(100, Math.round((p.received / total) * 100)) : 0;
      bar.style.width = percent + '%';
      pct.textContent = total ? percent + '%' : Math.round(p.received / 1024 / 1024) + ' MB';
    });
    const r = await api.downloadUpdate();
    busy = false;
    if (!r.ok) {
      mainBtn.disabled = false;
      mainBtn.textContent = '重試下載';
      status.textContent = '下載失敗：' + r.error;
      return;
    }
    downloaded = true;
    progress.hidden = true;
    status.textContent = 'v' + r.version + ' 已下載完成，可以立即更新。';
    mainBtn.disabled = false;
    mainBtn.textContent = '立即更新並重新開啟';
  }

  async function applyNow() {
    const ok = await confirmDialog({
      title: '套用更新',
      message: '程式會自動關閉、把 v' + info.latest + ' 覆蓋到原本的資料夾，然後重新開啟。醫院與品項資料不會動。要繼續嗎？',
      okText: '更新並重開',
    });
    if (!ok) return;
    status.textContent = '正在準備新版（解壓縮可能需要一點時間）…';
    mainBtn.disabled = true;
    try {
      if (window.__invoiceApp?.persistNow) await window.__invoiceApp.persistNow();
      const r = await api.applyUpdate();
      if (!r.ok) {
        mainBtn.disabled = false;
        status.textContent = r.error;
        toast(r.error);
        return;
      }
      applied = true;
      downloaded = false;
      progress.hidden = true;
      if (r.auto) {
        mainBtn.disabled = true;
        mainBtn.textContent = '正在重新開啟…';
        status.textContent = '已開始更新，程式會自動關閉並重新開啟，請稍等…';
        return;
      }
      mainBtn.disabled = false;
      mainBtn.textContent = '關閉程式';
      status.textContent = '新版已放到：' + (r.path || '') + '\n請關閉本程式，再雙擊新的 exe。';
    } catch (err) {
      mainBtn.disabled = false;
      status.textContent = '更新失敗：' + (err?.message || err);
    }
  }

  mainBtn.addEventListener('click', () => {
    if (busy) return;
    if (applied) {
      window.close();
      return;
    }
    if (downloaded) applyNow();
    else startDownload();
  });
  wrap.querySelector('#u-page').addEventListener('click', () => api.openRelease(info.page));
  wrap.querySelector('#u-later').addEventListener('click', close);
  wrap.querySelector('.modal-close').addEventListener('click', close);
  wrap.addEventListener('mousedown', (e) => {
    if (e.target === wrap) close();
  });
  document.addEventListener('keydown', onKey);
  return { close };
}