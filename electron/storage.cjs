// Electron 資料檔：原子寫入、.bak、每日備份、損壞回復（不依賴 Electron，方便測試）
const fs = require('node:fs');
const path = require('node:path');

const SQLITE_HEADER = 'SQLite format 3';

function isSqlite(buf) {
  return Buffer.isBuffer(buf) && buf.length > 16 && buf.subarray(0, 15).toString('latin1') === SQLITE_HEADER;
}

function readValid(file) {
  try {
    const buf = fs.readFileSync(file);
    return isSqlite(buf) ? buf : null;
  } catch {
    return null;
  }
}

function toArrayBuffer(buf) {
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

function createStorageService({ baseDir, userDataDir }) {
  let dataDir = '';
  let dbPath = '';
  let fallbackReason = '';

  function init() {
    const primary = path.join(baseDir, 'data');
    try {
      fs.mkdirSync(primary, { recursive: true });
      const probe = path.join(primary, '.write-test');
      fs.writeFileSync(probe, 'ok');
      fs.unlinkSync(probe);
      dataDir = primary;
    } catch (err) {
      dataDir = path.join(userDataDir, 'data');
      fs.mkdirSync(dataDir, { recursive: true });
      fallbackReason = 'exe 旁邊的資料夾不能寫入，已改存到 ' + dataDir;
    }
    dbPath = path.join(dataDir, 'invoice.sqlite');
    return { dataDir, dbPath, fallbackReason };
  }

  function paths() {
    return { dataDir, dbPath, fallbackReason };
  }

  function listBackups() {
    const dir = path.join(dataDir, 'backups');
    try {
      return fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.sqlite'))
        .sort()
        .reverse()
        .map((f) => path.join(dir, f));
    } catch {
      return [];
    }
  }

  function snapshotDaily() {
    if (!fs.existsSync(dbPath)) return;
    const dir = path.join(dataDir, 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    const name = 'invoice-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '.sqlite';
    const target = path.join(dir, name);
    if (!fs.existsSync(target)) fs.copyFileSync(dbPath, target);
    for (const old of listBackups().slice(10)) {
      try {
        fs.unlinkSync(old);
      } catch {
        /* ignore */
      }
    }
  }

  function load() {
    const primary = readValid(dbPath);
    if (primary) return { bytes: toArrayBuffer(primary), recovered: false, message: '', path: dbPath };
    const bak = readValid(dbPath + '.bak');
    if (bak) {
      return {
        bytes: toArrayBuffer(bak),
        recovered: true,
        message: '主要資料檔讀取失敗，已使用上一版備份。',
        path: dbPath,
      };
    }
    for (const file of listBackups()) {
      const buf = readValid(file);
      if (buf) {
        return {
          bytes: toArrayBuffer(buf),
          recovered: true,
          message: '主要資料檔讀取失敗，已使用 ' + path.basename(file) + '。',
          path: dbPath,
        };
      }
    }
    return { bytes: null, recovered: false, message: '', path: dbPath };
  }

  function save(data) {
    const buf = Buffer.from(data);
    if (!isSqlite(buf)) throw new Error('存檔內容不是有效的 SQLite 檔');
    fs.mkdirSync(dataDir, { recursive: true });
    if (fs.existsSync(dbPath) && isSqlite(fs.readFileSync(dbPath))) {
      try {
        fs.copyFileSync(dbPath, dbPath + '.bak');
      } catch {
        /* ignore */
      }
      snapshotDaily();
    }
    const tmp = dbPath + '.tmp';
    const fd = fs.openSync(tmp, 'w');
    try {
      fs.writeSync(fd, buf);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, dbPath);
    return { ok: true, path: dbPath };
  }

  function info() {
    return { dbPath, dataDir, fallbackReason };
  }

  return { init, paths, load, save, listBackups, info };
}

module.exports = { createStorageService, isSqlite, readValid, toArrayBuffer };