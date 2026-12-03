// Electron 主程序：視窗、SQLite 檔讀寫、備份、匯出／匯入
const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, nativeImage, ClipboardItem } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { createStorageService, isSqlite } = require('./storage.cjs');
const { createUpdater } = require('./updater.cjs');

if (process.env.INVOICE_DEBUG_PORT) {
  app.commandLine.appendSwitch('remote-debugging-port', process.env.INVOICE_DEBUG_PORT);
}

const isDev = !app.isPackaged;
let win = null;
let service = null;
let updater = null;

function baseDir() {
  if (isDev) return process.cwd();
  if (process.env.PORTABLE_EXECUTABLE_DIR) return process.env.PORTABLE_EXECUTABLE_DIR;
  return path.dirname(app.getPath('exe'));
}

function initPortableUserData() {
  if (!app.isPackaged) return;
  const dir = path.join(baseDir(), 'userdata');
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, '.write-test');
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
    app.setPath('userData', dir);
    app.setPath('sessionData', dir);
  } catch {
    /* 資料夾不能寫入時，維持 Electron 預設的 AppData */
  }
}

initPortableUserData();

function createWindow() {
  const icon = path.join(__dirname, '..', 'assets', 'icon.ico');
  win = new BrowserWindow({
    width: 1280,
    height: 900,
    minWidth: 940,
    minHeight: 700,
    backgroundColor: '#eef2f8',
    autoHideMenuBar: true,
    show: false,
    icon: fs.existsSync(icon) ? icon : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  win.setMenu(null);
  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

function startApp() {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    service = createStorageService({ baseDir: baseDir(), userDataDir: app.getPath('userData') });
    service.init();
    updater = createUpdater({
      currentVersion: app.getVersion(),
      dataDir: () => service.info().dataDir,
      getWindow: () => win,
    });
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

if (app.requestSingleInstanceLock()) {
  startApp();
} else {
  // 更新時新版可能比舊版早一步啟動；等舊版退出後再接手
  let tries = 0;
  const retry = setInterval(() => {
    tries += 1;
    if (app.requestSingleInstanceLock()) {
      clearInterval(retry);
      startApp();
    } else if (tries >= 30) {
      clearInterval(retry);
      app.quit();
    }
  }, 500);
}

ipcMain.handle('db:load', () => {
  if (!service) return { bytes: null, path: '', recovered: false, message: '' };
  const r = service.load();
  return { bytes: r.bytes, path: r.path, recovered: r.recovered, message: r.message };
});

ipcMain.handle('db:save', (_event, data) => service.save(data));

ipcMain.handle('db:export', async (_event, data) => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const suggested = '發票備份-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '.sqlite';
  const res = await dialog.showSaveDialog(win, {
    title: '匯出發票資料備份',
    defaultPath: path.join(app.getPath('documents'), suggested),
    filters: [{ name: 'SQLite 資料庫', extensions: ['sqlite', 'db'] }],
  });
  if (res.canceled || !res.filePath) return { ok: false };
  fs.writeFileSync(res.filePath, Buffer.from(data));
  return { ok: true, path: res.filePath };
});

ipcMain.handle('db:import', async () => {
  const res = await dialog.showOpenDialog(win, {
    title: '選擇要匯入的備份檔',
    properties: ['openFile'],
    filters: [{ name: 'SQLite 資料庫', extensions: ['sqlite', 'db'] }],
  });
  if (res.canceled || !res.filePaths[0]) return null;
  const buf = fs.readFileSync(res.filePaths[0]);
  if (!isSqlite(buf)) throw new Error('這個檔案不是有效的 SQLite 資料庫');
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
});

ipcMain.handle('app:copy-image', async (_event, dataUrl) => {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png')) throw new Error('圖片資料格式不正確');
  const image = nativeImage.createFromDataURL(dataUrl);
  if (image.isEmpty()) throw new Error('圖片建立失敗');
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const blob = new Blob([Buffer.from(base64, 'base64')], { type: 'image/png' });
  if (typeof clipboard.write === 'function' && typeof ClipboardItem === 'function') {
    await clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  }
  if (typeof clipboard.writeImage === 'function') {
    clipboard.writeImage(image);
    return true;
  }
  throw new Error('這個 Electron 版本不支援圖片剪貼簿');
});

ipcMain.handle('app:info', () => {
  const info = service ? service.info() : { dbPath: '', dataDir: '', fallbackReason: '' };
  return { ...info, platform: 'electron', packaged: app.isPackaged, version: app.getVersion() };
});

ipcMain.handle('update:check', async () => {
  if (!updater) return { ok: false, error: '更新服務尚未就緒' };
  try {
    return await updater.check();
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});

ipcMain.handle('update:download', async () => {
  if (!updater) return { ok: false, error: '更新服務尚未就緒' };
  try {
    return await updater.download();
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});

ipcMain.handle('update:apply', async () => {
  if (!updater) return { ok: false, error: '更新服務尚未就緒' };
  try {
    const result = updater.apply();
    if (result.ok && result.auto) setTimeout(() => app.quit(), 1200);
    return result;
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});

ipcMain.handle('debug:apply-file', async (_event, file) => {
  if (!process.env.INVOICE_DEBUG_PORT || !updater) return { ok: false };
  try {
    const result = updater.applyFile(file);
    if (result.ok && result.auto) setTimeout(() => app.quit(), 1200);
    return result;
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});

ipcMain.handle('update:open', (_event, page) => {
  if (!updater) return false;
  return updater.openRelease(page);
});

ipcMain.handle('app:reveal', () => {
  const info = service ? service.info() : null;
  if (info && fs.existsSync(info.dbPath)) shell.showItemInFolder(info.dbPath);
  else if (info) shell.openPath(info.dataDir);
  return true;
});