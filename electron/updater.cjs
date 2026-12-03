// GitHub Releases 檢查／下載／套用（可攜 exe 與快速資料夾版）
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');
const { net, shell, app } = require('electron');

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

function psQuote(value) {
  return "'" + String(value).replace(/'/g, "''") + "'";
}

function runPowerShell(command, timeout = 180000) {
  return execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command],
    { windowsHide: true, timeout, stdio: ['ignore', 'pipe', 'pipe'] },
  );
}

function modeInfo() {
  const testDir = process.env.INVOICE_UPDATE_TEST_DIR || '';
  const portable = Boolean(process.env.PORTABLE_EXECUTABLE_DIR || testDir);
  const exePath = process.execPath;
  const appDir = path.dirname(exePath);
  const portableFile = testDir
    ? path.join(testDir, path.basename(exePath))
    : process.env.PORTABLE_EXECUTABLE_FILE || exePath;
  return {
    portable,
    kind: portable ? 'portable' : 'fast',
    appDir,
    exePath,
    exeName: path.basename(exePath),
    portableFile,
  };
}

function tempRoot() {
  try {
    return fs.realpathSync.native(os.tmpdir());
  } catch {
    return os.tmpdir();
  }
}

function writeHelper(script) {
  const dir = path.join(tempRoot(), 'invoice-update-' + Date.now());
  fs.mkdirSync(dir, { recursive: true });
  const helper = path.join(dir, 'update.ps1');
  fs.writeFileSync(helper, '\uFEFF' + script, 'utf8');
  const vbs = path.join(dir, 'run.vbs');
  const command = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File ""' + helper + '""';
  fs.writeFileSync(vbs, 'CreateObject("WScript.Shell").Run "' + command + '", 0, False\r\n', 'utf8');
  return { helper, vbs };
}

function launchHelper(script) {
  const { helper, vbs } = writeHelper(script);
  const child = spawn('explorer.exe', [vbs], { detached: true, windowsHide: true, stdio: 'ignore' });
  child.unref();
  return helper;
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
    const mode = modeInfo();
    const wanted = mode.kind === 'portable'
      ? assets.find((a) => /\.exe$/i.test(a.name) && !/setup|blockmap/i.test(a.name))
      : assets.find((a) => /\.zip$/i.test(a.name) && /fast/i.test(a.name)) ||
        assets.find((a) => /\.zip$/i.test(a.name));
    const sums = assets.find((a) => /sha256sums?\.txt$/i.test(a.name)) || null;
    release = {
      version,
      notes: String(data.body || '').trim(),
      page: data.html_url || 'https://github.com/' + REPO + '/releases',
      publishedAt: data.published_at || '',
      kind: mode.kind,
      asset: wanted
        ? { name: wanted.name, url: wanted.browser_download_url, size: Number(wanted.size) || 0 }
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
      hasAsset: Boolean(wanted),
      kind: mode.kind,
      publishedAt: release.publishedAt,
    };
  }

  async function download() {
    if (downloading) throw new Error('正在下載中');
    if (!release) await check();
    if (!release?.asset) throw new Error('這個版本沒有適合的更新檔');
    downloading = true;
    const dir = path.join(dataDir(), 'updates', release.version);
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(dir, release.asset.name);
    const tmp = target + '.part';
    try {
      const res = await net.fetch(release.asset.url, { headers: { 'User-Agent': UA } });
      if (!res.ok || !res.body) throw new Error('下載失敗：GitHub 回應 ' + res.status);
      const total = Number(res.headers.get('content-length')) || release.asset.size || 0;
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
      let verified = false;
      if (release.sums) {
        const sumsRes = await net.fetch(release.sums, { headers: { 'User-Agent': UA } });
        if (sumsRes.ok) {
          const text = await sumsRes.text();
          const line = text.split(/\r?\n/).find((l) => l.includes(release.asset.name));
          if (line) {
            const expected = line.trim().split(/\s+/)[0].toLowerCase();
            const actual = await sha256(tmp);
            if (expected !== actual) {
              fs.rmSync(tmp, { force: true });
              throw new Error('下載檔驗證失敗，請再試一次');
            }
            verified = true;
          }
        }
      }
      fs.renameSync(tmp, target);
      pending = { version: release.version, file: target, name: release.asset.name, kind: release.kind, verified };
      progress({ received: 1, total: 1, done: true });
      return { ok: true, version: pending.version, file: target, kind: pending.kind, verified };
    } finally {
      downloading = false;
      fs.rmSync(tmp, { force: true });
    }
  }

  function apply() {
    if (!pending) return { ok: false, error: '尚未下載更新檔' };
    if (!app.isPackaged && !process.env.INVOICE_UPDATE_TEST_DIR) {
      return { ok: false, error: '開發模式不套用更新，請使用打包後的版本。' };
    }
    const mode = modeInfo();
    const log = path.join(tempRoot(), 'invoice-update.log');
    const pid = process.pid;

    if (mode.kind === 'portable') {
      const dest = mode.portableFile;
      const script = [
        '$ErrorActionPreference = "Continue"',
        '$log = ' + psQuote(log),
        '"start $(Get-Date -Format o) pid=' + pid + '" | Out-File -LiteralPath $log -Encoding utf8',
        'try { Wait-Process -Id ' + pid + ' -Timeout 90 -ErrorAction Stop } catch { "wait: $_" | Out-File -LiteralPath $log -Append }',
        'Start-Sleep -Milliseconds 1200',
        'Copy-Item -LiteralPath ' + psQuote(pending.file) + ' -Destination ' + psQuote(dest) + ' -Force -ErrorAction Continue *>> $log',
        'Start-Process -FilePath ' + psQuote(dest) + ' *>> $log',
      ].join('\r\n');
      launchHelper(script);
      return { ok: true, auto: true, kind: 'portable', version: pending.version, log };
    }

    // 快速資料夾版：先解壓，再由 helper 等程式結束後覆蓋資料夾（保留 data/userdata）
    const extract = path.join(path.dirname(pending.file), 'extract');
    runPowerShell(
      'if (Test-Path -LiteralPath ' + psQuote(extract) + ') { Remove-Item -LiteralPath ' + psQuote(extract) + ' -Recurse -Force }; ' +
      'Expand-Archive -LiteralPath ' + psQuote(pending.file) + ' -DestinationPath ' + psQuote(extract) + ' -Force',
      180000,
    );
    const newExe = path.join(extract, mode.exeName);
    if (!fs.existsSync(newExe)) {
      return { ok: false, error: '更新檔裡找不到 ' + mode.exeName };
    }
    const targetExe = path.join(mode.appDir, mode.exeName);
    const script = [
      '$ErrorActionPreference = "Continue"',
      '$log = ' + psQuote(log),
      '"start $(Get-Date -Format o) pid=' + pid + '" | Out-File -LiteralPath $log -Encoding utf8',
      'try { Wait-Process -Id ' + pid + ' -Timeout 120 -ErrorAction Stop } catch { "wait: $_" | Out-File -LiteralPath $log -Append }',
      'Start-Sleep -Milliseconds 1500',
      'robocopy ' + psQuote(extract) + ' ' + psQuote(mode.appDir) + ' /E /XD data userdata /R:4 /W:1 /NFL /NDL /NJH /NJS *>> $log',
      'Start-Process -FilePath ' + psQuote(targetExe) + ' -WorkingDirectory ' + psQuote(mode.appDir) + ' *>> $log',
      'Remove-Item -LiteralPath ' + psQuote(extract) + ' -Recurse -Force -ErrorAction SilentlyContinue',
    ].join('\r\n');
    launchHelper(script);
    return { ok: true, auto: true, kind: 'fast', version: pending.version, log };
  }

  function applyFile(file) {
    pending = { version: 'test', file, name: path.basename(file), kind: modeInfo().kind, verified: false };
    return apply();
  }

  function openRelease(page) {
    const url = page || release?.page || 'https://github.com/' + REPO + '/releases';
    if (/^https:\/\/github\.com\//i.test(url)) shell.openExternal(url);
    return true;
  }

  return { check, download, apply, applyFile, openRelease, compareVersions, modeInfo };
}

module.exports = { createUpdater, compareVersions };