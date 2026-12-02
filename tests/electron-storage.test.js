import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createStorageService, isSqlite } = require('../electron/storage.cjs');

const SQLITE_PREFIX = Buffer.from('SQLite format 3\0', 'latin1');
const makeDb = (text) => Buffer.concat([SQLITE_PREFIX, Buffer.from(text)]);

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'invoice-store-'));
}

test('寫入、讀回與路徑', () => {
  const dir = tempDir();
  try {
    const svc = createStorageService({ baseDir: dir, userDataDir: path.join(dir, 'userdata') });
    const paths = svc.init();
    assert.equal(paths.dbPath, path.join(dir, 'data', 'invoice.sqlite'));
    svc.save(makeDb('one'));
    assert.ok(fs.existsSync(paths.dbPath));
    const loaded = svc.load();
    assert.equal(Buffer.from(loaded.bytes).toString('latin1'), makeDb('one').toString('latin1'));
    assert.equal(loaded.recovered, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('主檔損壞時退回 .bak', () => {
  const dir = tempDir();
  try {
    const svc = createStorageService({ baseDir: dir, userDataDir: path.join(dir, 'userdata') });
    const paths = svc.init();
    svc.save(makeDb('first'));
    svc.save(makeDb('second'));
    fs.writeFileSync(paths.dbPath, 'not a database');
    const loaded = svc.load();
    assert.equal(loaded.recovered, true);
    assert.match(loaded.message, /備份/);
    assert.equal(Buffer.from(loaded.bytes).toString('latin1'), makeDb('first').toString('latin1'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('每日備份會建立且不重複', () => {
  const dir = tempDir();
  try {
    const svc = createStorageService({ baseDir: dir, userDataDir: path.join(dir, 'userdata') });
    svc.init();
    svc.save(makeDb('a'));
    svc.save(makeDb('b'));
    const backups = svc.listBackups();
    assert.equal(backups.length, 1);
    assert.ok(isSqlite(fs.readFileSync(backups[0])));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('資料夾不能寫時改存 userData', () => {
  const dir = tempDir();
  try {
    const blocked = path.join(dir, 'blocked');
    fs.writeFileSync(blocked, 'file');
    const svc = createStorageService({ baseDir: blocked, userDataDir: path.join(dir, 'userdata') });
    const paths = svc.init();
    assert.match(paths.fallbackReason, /不能寫入/);
    assert.ok(paths.dbPath.startsWith(path.join(dir, 'userdata')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('非 SQLite 內容拒絕寫入', () => {
  const dir = tempDir();
  try {
    const svc = createStorageService({ baseDir: dir, userDataDir: path.join(dir, 'userdata') });
    svc.init();
    assert.throws(() => svc.save(Buffer.from('hello')), /SQLite/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test('主檔損壞後再存檔，不會覆蓋好的 .bak', () => {
  const dir = tempDir();
  try {
    const svc = createStorageService({ baseDir: dir, userDataDir: path.join(dir, 'userdata') });
    const paths = svc.init();
    svc.save(makeDb('one'));
    svc.save(makeDb('two'));
    fs.writeFileSync(paths.dbPath, 'broken');
    svc.save(makeDb('three'));
    const bak = fs.readFileSync(paths.dbPath + '.bak').toString('latin1');
    assert.equal(bak, makeDb('one').toString('latin1'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
