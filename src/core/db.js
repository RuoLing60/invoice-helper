// SQLite 資料層（sql.js 在瀏覽器與 Electron 都能跑）
import { normalizeTaxId } from './tax-id.js';
import { round2 } from './format.js';

export const SCHEMA_VERSION = 1;

const nowIso = () => new Date().toISOString();

function all(db, sql, params = []) {
  const stmt = db.prepare(sql);
  try {
    if (params.length) stmt.bind(params);
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    return rows;
  } finally {
    stmt.free();
  }
}

function one(db, sql, params = []) {
  return all(db, sql, params)[0] ?? null;
}

function str(v, max = 200) {
  return String(v ?? '').trim().slice(0, max);
}

function money(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return round2(n);
}

function qty(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.round(n * 100) / 100;
}

function mode(v) {
  return v === 'incl' ? 'incl' : 'excl';
}

function mapHospital(row) {
  if (!row) return null;
  return {
    id: row.id,
    shortName: row.short_name,
    title: row.title,
    taxId: row.tax_id,
    address: row.address,
    phone: row.phone,
    note: row.note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastUsedAt: row.last_used_at || '',
    itemCount: row.item_count ?? 0,
  };
}

function mapItem(row) {
  if (!row) return null;
  return {
    id: row.id,
    hospitalId: row.hospital_id,
    name: row.name,
    price: row.price,
    priceMode: row.price_mode,
    lastQty: row.last_qty,
    useCount: row.use_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastUsedAt: row.last_used_at || '',
  };
}

export function openStore(SQL, bytes) {
  const db = bytes && bytes.length ? new SQL.Database(bytes) : new SQL.Database();
  db.run('PRAGMA foreign_keys = ON');
  const integrity = one(db, 'PRAGMA integrity_check');
  if (integrity && integrity.integrity_check !== 'ok') {
    throw new Error('資料庫檢查失敗：' + integrity.integrity_check);
  }
  migrate(db);
  return new Store(db);
}

function migrate(db) {
  const version = Number(one(db, 'PRAGMA user_version')?.user_version ?? 0);
  if (version < 1) {
    db.run(`CREATE TABLE IF NOT EXISTS hospitals (
      id TEXT PRIMARY KEY,
      short_name TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      tax_id TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_used_at TEXT
    )`);
    db.run(`CREATE TABLE IF NOT EXISTS items (
      id TEXT PRIMARY KEY,
      hospital_id TEXT NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      price REAL NOT NULL DEFAULT 0,
      price_mode TEXT NOT NULL DEFAULT 'excl',
      last_qty REAL NOT NULL DEFAULT 1,
      use_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_used_at TEXT
    )`);
    db.run('CREATE INDEX IF NOT EXISTS idx_items_hospital ON items(hospital_id, name)');
    db.run('PRAGMA user_version = 1');
  }
}

export class Store {
  constructor(db) {
    this.db = db;
  }

  exportBytes() {
    return this.db.export();
  }

  close() {
    this.db.close();
  }

  listHospitals() {
    const rows = all(
      this.db,
      `SELECT h.*, (SELECT COUNT(*) FROM items i WHERE i.hospital_id = h.id) AS item_count
       FROM hospitals h
       ORDER BY COALESCE(h.last_used_at, '') DESC, h.updated_at DESC`,
    );
    return rows.map(mapHospital);
  }

  getHospital(id) {
    return mapHospital(one(this.db, 'SELECT * FROM hospitals WHERE id = ?', [id]));
  }

  createHospital(data) {
    const id = 'h_' + crypto.randomUUID();
    const ts = nowIso();
    this.db.run(
      `INSERT INTO hospitals (id, short_name, title, tax_id, address, phone, note, created_at, updated_at, last_used_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        str(data.shortName, 60),
        str(data.title, 120),
        normalizeTaxId(data.taxId),
        str(data.address, 200),
        str(data.phone, 40),
        str(data.note, 300),
        ts,
        ts,
        ts,
      ],
    );
    return this.getHospital(id);
  }

  updateHospital(id, data) {
    const exists = this.getHospital(id);
    if (!exists) return null;
    this.db.run(
      `UPDATE hospitals SET short_name = ?, title = ?, tax_id = ?, address = ?, phone = ?, note = ?, updated_at = ?
       WHERE id = ?`,
      [
        str(data.shortName, 60),
        str(data.title, 120),
        normalizeTaxId(data.taxId),
        str(data.address, 200),
        str(data.phone, 40),
        str(data.note, 300),
        nowIso(),
        id,
      ],
    );
    return this.getHospital(id);
  }

  deleteHospital(id) {
    const before = this.getHospital(id);
    this.db.run('DELETE FROM hospitals WHERE id = ?', [id]);
    return before;
  }

  touchHospital(id) {
    this.db.run('UPDATE hospitals SET last_used_at = ? WHERE id = ?', [nowIso(), id]);
  }

  listItems(hospitalId) {
    const rows = all(
      this.db,
      `SELECT * FROM items WHERE hospital_id = ?
       ORDER BY COALESCE(last_used_at, '') DESC, use_count DESC, name COLLATE NOCASE`,
      [hospitalId],
    );
    return rows.map(mapItem);
  }

  getItem(id) {
    return mapItem(one(this.db, 'SELECT * FROM items WHERE id = ?', [id]));
  }

  findItemByName(hospitalId, name) {
    const n = str(name, 120);
    if (!n) return null;
    return mapItem(one(this.db, 'SELECT * FROM items WHERE hospital_id = ? AND name = ? COLLATE NOCASE', [hospitalId, n]));
  }

  createItem(data) {
    const id = 'i_' + crypto.randomUUID();
    const ts = nowIso();
    this.db.run(
      `INSERT INTO items (id, hospital_id, name, price, price_mode, last_qty, use_count, created_at, updated_at, last_used_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        data.hospitalId,
        str(data.name, 120),
        money(data.price),
        mode(data.priceMode),
        qty(data.lastQty),
        1,
        ts,
        ts,
        ts,
      ],
    );
    return this.getItem(id);
  }

  updateItem(id, data) {
    const exists = this.getItem(id);
    if (!exists) return null;
    const ts = nowIso();
    this.db.run(
      `UPDATE items SET name = ?, price = ?, price_mode = ?, last_qty = ?, use_count = use_count + 1, updated_at = ?, last_used_at = ?
       WHERE id = ?`,
      [
        str(data.name ?? exists.name, 120),
        money(data.price ?? exists.price),
        mode(data.priceMode ?? exists.priceMode),
        qty(data.lastQty ?? exists.lastQty),
        ts,
        ts,
        id,
      ],
    );
    return this.getItem(id);
  }

  deleteItem(id) {
    const before = this.getItem(id);
    this.db.run('DELETE FROM items WHERE id = ?', [id]);
    return before;
  }

  saveItem(data) {
    if (data.id) return this.updateItem(data.id, data);
    const existing = this.findItemByName(data.hospitalId, data.name);
    if (existing) return this.updateItem(existing.id, data);
    return this.createItem(data);
  }
}
