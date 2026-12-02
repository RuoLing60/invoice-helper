// 儲存層：Electron 用 exe 旁邊的 SQLite 檔；瀏覽器用 IndexedDB

export function createStorage() {
  if (window.invoiceAPI) return electronStorage();
  return browserStorage();
}

function electronStorage() {
  const api = window.invoiceAPI;
  return {
    kind: 'electron',
    async load() {
      const r = await api.loadDb();
      return {
        bytes: r?.bytes ? new Uint8Array(r.bytes) : null,
        path: r?.path || '',
        recovered: Boolean(r?.recovered),
        message: r?.message || '',
      };
    },
    async save(bytes) {
      await api.saveDb(bytes);
    },
    async exportDb(bytes) {
      return api.exportDb(bytes);
    },
    async importDb() {
      const r = await api.importDb();
      return r ? new Uint8Array(r) : null;
    },
    async info() {
      return api.info();
    },
    reveal() {
      api.reveal();
    },
  };
}

const IDB_NAME = 'invoice-helper';
const IDB_STORE = 'kv';
const IDB_KEY = 'database';

function openIdb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet() {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(bytes) {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(bytes, IDB_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function downloadName() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `發票資料-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.sqlite`;
}

function browserStorage() {
  return {
    kind: 'browser',
    async load() {
      try {
        const bytes = await idbGet();
        return { bytes: bytes ? new Uint8Array(bytes) : null, path: '瀏覽器資料庫（IndexedDB）' };
      } catch (err) {
        return { bytes: null, path: '瀏覽器資料庫（IndexedDB）', message: String(err?.message || err) };
      }
    },
    async save(bytes) {
      await idbPut(bytes);
    },
    async exportDb(bytes) {
      const blob = new Blob([bytes], { type: 'application/x-sqlite3' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = downloadName();
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    },
    async importDb() {
      return new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.sqlite,.db,application/x-sqlite3';
        input.addEventListener('change', async () => {
          const file = input.files?.[0];
          if (!file) return resolve(null);
          const buf = await file.arrayBuffer();
          resolve(new Uint8Array(buf));
        });
        input.click();
      });
    },
    async info() {
      return { path: '瀏覽器資料庫（IndexedDB）', platform: 'browser' };
    },
    reveal() {},
  };
}
