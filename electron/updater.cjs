// GitHub Releases 檢查／下載／套用（可攜式 exe）
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { net, app, shell } = require('electron');

const REPO = process.env.INVOICE_UPDATE_REPO || 'RuoLing60/invoice-helper';
const API_LATEST = 'https://api.github.com/repos/' + REPO + '/releases/latest';
const UA = 'invoice-helper-updater';

function parseVersion(value) {
  return String(value || '')
    .replace(/^v/i, '')
    .split(/[^0-9]+/)
    .filter(Boolean)
    .map((n) => Number(n));
}

function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

async function fetchJson(url) {
  const res = await net.fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/vnd.github+json' },
  });
  if (!res.ok) {
    if (res.status === 404) throw new Error('這個 repo 還沒有發布版本');
    throw new Error('GitHub 回應 ' + res.status);
  }
  return res.json();
}

async function sha256(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function createUpdater({ currentVersion, dataDir, getWindow }) {
  let release = null;
  let pending = null;
  let downloading = false;

  function progress(payload) {
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.send('update:progress', payload);
  }

  async function check() {
    const data = await fetchJson(API_LATEST);
    const version = String(data.tag_name || '').replace(/^v/i, '');
    const assets = Array.isArray(data.assets) ? data.assets : [];
    const exe = assets.find((a) => /\.exe$/i.test(a.name) && !/setup|blockmap/i.test(a.name)) || null;
    const sums = assets.find((a) => /sha256sums?\.txt$/i.test(a.name)) || null;
    release = {
      version,
      notes: String(data.body || '').trim(),
      page: data.html_url || 'https://github.com/' + REPO + '/releases',
      publishedAt: data.published_at || '',
      exe: exe
        ? { name: exe.name, url: exe.browser_download_url, size: Number(exe.size) || 0 }
        : null,
      sums: sums ? sums.browser_download_url : null,
    };
    return {
      ok: true,
      current: currentVersion,
      latest: version,
      isNewer: compareVersions(version, currentVersion) > 0,
      notes: release.notes,
      page: release.page,
      hasAsset: Boolean(exe),
      publishedAt: release.publishedAt,
    };
  }

  async function download() {
    if (downloading) throw new Error('正在下載中');
    if (!release) await check();
    if (!release?.exe) throw new Error('這個版本沒有可下載的 exe');
    downloading = true;
    const dir = path.join(dataDir(), 'updates', release.version);
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(dir, release.exe.name);
    const tmp = target + '.part';
    try {
      const res = await net.fetch(release.exe.url, { headers: { 'User-Agent': UA } });
      if (!res.ok || !res.body) throw new Error('下載失敗：GitHub 回應 ' + res.status);
      const total = Number(res.headers.get('content-length')) || release.exe.size || 0;
      const reader = res.body.getReader();
      const out = fs.createWriteStream(tmp);
      let received = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          received += value.byteLength;
          if (!out.write(Buffer.from(value))) {
            await new Promise((resolve) => out.once('drain', resolve));
          }
          progress({ received, total });
        }
      } finally {
        await new Promise((resolve) => out.end(resolve));
      }
      if (release.sums) {
        const sumsRes = await net.fetch(release.sums, { headers: { 'User-Agent': UA } });
        if (sumsRes.ok) {
          const text = await sumsRes.text();
          const line = text.split(/\r?\n/).find((l) => l.includes(release.exe.name));
          if (line) {
            const expected = line.trim().split(/\s+/)[0].toLowerCase();
            const actual = await sha256(tmp);
            if (expected !== actual) {
              fs.rmSync(tmp, { force: true });
              throw new Error('下載檔驗證失敗，請再試一次');
            }
          }
        }
      }
      fs.renameSync(tmp, target);
      pending = { version: release.version, file: target, name: release.exe.name };
      progress({ received: 1, total: 1, done: true });
      return { ok: true, version: pending.version, file: target };
    } finally {
      downloading = false;
      fs.rmSync(tmp, { force: true });
    }
  }

  function apply() {
    if (!pending) return { ok: false, error: '尚未下載更新檔' };
    const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
    const currentExe = process.env.PORTABLE_EXECUTABLE_FILE;
    if (!portableDir || !currentExe) {
      return { ok: false, error: '這個版本不是可攜式 exe，無法自動替換；請到 Release 頁面下載。' };
    }
    const newExe = path.join(portableDir, path.basename(pending.file));
    fs.copyFileSync(pending.file, newExe);
    const script = path.join(dataDir(), 'updates', 'apply-update.ps1');
    const log = path.join(dataDir(), 'updates', 'apply-update.log');
    const ps = [
      "$ErrorActionPreference = 'SilentlyContinue'",
      "$new = " + JSON.stringify(newExe),
      "$old = " + JSON.stringify(currentExe),
      "$log = " + JSON.stringify(log),
      '"start " + (Get-Date -Format o) | Out-File -FilePath $log -Encoding utf8 -Append',
      "while (Get-Process -Id " + process.pid + " -ErrorAction SilentlyContinue) { Start-Sleep -Seconds 1 }",
      'Start-Sleep -Seconds 2',
      'Start-Process -FilePath $new',
      'Start-Sleep -Seconds 3',
      'Remove-Item -LiteralPath $old -Force',
      'Remove-Item -LiteralPath $PSCommandPath -Force',
    ].join('\r\n');
    fs.writeFileSync(script, '\uFEFF' + ps + '\r\n', 'utf8');
    const { spawn } = require('node:child_process');
    spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    }).unref();
    setTimeout(() => app.quit(), 700);
    return { ok: true, version: pending.version };
  }

  function openRelease(page) {
    const url = page || release?.page || 'https://github.com/' + REPO + '/releases';
    if (/^https:\/\/github\.com\//i.test(url)) shell.openExternal(url);
    return true;
  }

  return { check, download, apply, openRelease, compareVersions };
}

module.exports = { createUpdater, compareVersions };