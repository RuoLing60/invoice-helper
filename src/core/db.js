// SQLite 資料層（sql.js 在瀏覽器與 Electron 都能跑）
import { round2 } from './format.js';

export const SCHEMA_VERSION = 5;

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

function mapHospital(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name || row.short_name || row.title || '',
    code: row.code || '',
    note: row.note || '',
    priceNote: row.price_note || '',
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
    model: String(row.model || '').toUpperCase(),
    name: row.name,
    price: row.price,
    priceNote: row.price_note || '',
    priceUpdatedAt: row.price_updated_at || row.updated_at || '',
    lastQty: 1,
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

  if (version < 2) {
    const hospitalCols = all(db, 'PRAGMA table_info(hospitals)').map((c) => c.name);
    if (!hospitalCols.includes('name')) {
      db.run("ALTER TABLE hospitals ADD COLUMN name TEXT NOT NULL DEFAULT ''");
      db.run("UPDATE hospitals SET name = CASE WHEN TRIM(short_name) <> '' THEN short_name ELSE title END WHERE TRIM(name) = ''");
    }
    const itemCols = all(db, 'PRAGMA table_info(items)').map((c) => c.name);
    if (!itemCols.includes('model')) {
      db.run("ALTER TABLE items ADD COLUMN model TEXT NOT NULL DEFAULT ''");
    }
    db.run("UPDATE items SET price_mode = 'incl'");
    db.run('PRAGMA user_version = 2');
  }

  if (version < 3) {
    const hospitalCols = all(db, 'PRAGMA table_info(hospitals)').map((c) => c.name);
    if (!hospitalCols.includes('price_note')) {
      db.run("ALTER TABLE hospitals ADD COLUMN price_note TEXT NOT NULL DEFAULT ''");
    }
    const itemCols = all(db, 'PRAGMA table_info(items)').map((c) => c.name);
    if (!itemCols.includes('price_note')) {
      db.run("ALTER TABLE items ADD COLUMN price_note TEXT NOT NULL DEFAULT ''");
    }
    if (!itemCols.includes('price_updated_at')) {
      db.run('ALTER TABLE items ADD COLUMN price_updated_at TEXT');
    }
    db.run("UPDATE items SET price_updated_at = updated_at WHERE price_updated_at IS NULL OR price_updated_at = ''");
    db.run('PRAGMA user_version = 3');
  }

  if (version < 4) {
    const hospitalCols = all(db, 'PRAGMA table_info(hospitals)').map((c) => c.name);
    if (!hospitalCols.includes('code')) {
      db.run("ALTER TABLE hospitals ADD COLUMN code TEXT NOT NULL DEFAULT ''");
    }
    db.run('PRAGMA user_version = 4');
  }

  if (version < 5) {
    db.run(`CREATE TABLE IF NOT EXISTS allowance_drafts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL DEFAULT '',
      hospital_id TEXT NOT NULL DEFAULT '',
      hospital_name TEXT NOT NULL DEFAULT '',
      payload TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`);
    db.run('CREATE INDEX IF NOT EXISTS idx_allowance_drafts_updated ON allowance_drafts(updated_at)');
    db.run('PRAGMA user_version = 5');
  }
}

function mapAllowanceDraft(row) {
  if (!row) return null;
  let payload = {};
  try {
    payload = JSON.parse(row.payload || '{}');
  } catch {
    payload = {};
  }
  return {
    id: row.id,
    name: row.name || '',
    hospitalId: row.hospital_id || '',
    hospitalName: row.hospital_name || '',
    payload,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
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
       ORDER BY CASE WHEN TRIM(COALESCE(h.code, '')) = '' THEN 1 ELSE 0 END,
                h.code COLLATE NOCASE, h.name COLLATE NOCASE`,
    );
    return rows.map(mapHospital);
  }

  getHospital(id) {
    return mapHospital(one(this.db, 'SELECT * FROM hospitals WHERE id = ?', [id]));
  }

  createHospital(data) {
    const id = 'h_' + crypto.randomUUID();
    const ts = nowIso();
    const name = str(data.name, 80);
    this.db.run(
      `INSERT INTO hospitals (id, short_name, title, tax_id, address, phone, note, name, code, price_note, created_at, updated_at, last_used_at)
       VALUES (?, ?, '', '', '', '', ?, ?, ?, '', ?, ?, ?)`,
      [id, name, str(data.note, 2000), name, str(data.code, 24), ts, ts, ts],
    );
    return this.getHospital(id);
  }

  updateHospital(id, data) {
    const exists = this.getHospital(id);
    if (!exists) return null;
    const name = str(data.name, 80);
    this.db.run(
      `UPDATE hospitals SET name = ?, short_name = ?, note = ?, code = ?, updated_at = ? WHERE id = ?`,
      [name, name, str(data.note, 2000), str(data.code, 24), nowIso(), id],
    );
    return this.getHospital(id);
  }

  setHospitalPriceNote(id, note) {
    this.db.run('UPDATE hospitals SET price_note = ? WHERE id = ?', [str(note, 4000), id]);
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
       ORDER BY CASE WHEN TRIM(model) = '' THEN 1 ELSE 0 END, model COLLATE NOCASE, name COLLATE NOCASE`,
      [hospitalId],
    );
    return rows.map(mapItem);
  }

  getItem(id) {
    return mapItem(one(this.db, 'SELECT * FROM items WHERE id = ?', [id]));
  }

  findItem(hospitalId, model, name) {
    const m = str(model, 40).toUpperCase();
    const n = str(name, 120);
    if (!n) return null;
    return mapItem(
      one(this.db, 'SELECT * FROM items WHERE hospital_id = ? AND model = ? COLLATE NOCASE AND name = ? COLLATE NOCASE', [
        hospitalId,
        m,
        n,
      ]),
    );
  }

  createItem(data) {
    const id = 'i_' + crypto.randomUUID();
    const ts = nowIso();
    this.db.run(
      `INSERT INTO items (id, hospital_id, model, name, price, price_mode, last_qty, use_count, price_note, price_updated_at, created_at, updated_at, last_used_at)
       VALUES (?, ?, ?, ?, ?, 'incl', 1, 1, '', ?, ?, ?, ?)`,
      [id, data.hospitalId, str(data.model, 40).toUpperCase(), str(data.name, 120), money(data.price), ts, ts, ts, ts],
    );
    return this.getItem(id);
  }

  updateItem(id, data) {
    const exists = this.getItem(id);
    if (!exists) return null;
    const ts = nowIso();
    const nextPrice = money(data.price ?? exists.price);
    const priceChanged = nextPrice !== Number(exists.price);
    this.db.run(
      `UPDATE items SET model = ?, name = ?, price = ?, price_mode = 'incl', last_qty = 1, use_count = use_count + 1, price_note = ?, price_updated_at = ?, updated_at = ?, last_used_at = ?
       WHERE id = ?`,
      [
        str(data.model ?? exists.model, 40).toUpperCase(),
        str(data.name ?? exists.name, 120),
        nextPrice,
        str(data.priceNote ?? exists.priceNote, 1000),
        priceChanged ? ts : exists.priceUpdatedAt || ts,
        ts,
        ts,
        id,
      ],
    );
    return this.getItem(id);
  }

  setItemPriceNote(id, note) {
    this.db.run('UPDATE items SET price_note = ? WHERE id = ?', [str(note, 1000), id]);
    return this.getItem(id);
  }

  deleteItem(id) {
    const before = this.getItem(id);
    this.db.run('DELETE FROM items WHERE id = ?', [id]);
    return before;
  }

  saveItem(data) {
    if (data.id) return this.updateItem(data.id, data);
    const existing = this.findItem(data.hospitalId, data.model, data.name);
    if (existing) return this.updateItem(existing.id, data);
    return this.createItem(data);
  }

  listAllowanceDrafts() {
    return all(this.db, 'SELECT * FROM allowance_drafts ORDER BY updated_at DESC, created_at DESC').map(mapAllowanceDraft);
  }

  getAllowanceDraft(id) {
    return mapAllowanceDraft(one(this.db, 'SELECT * FROM allowance_drafts WHERE id = ?', [id]));
  }

  saveAllowanceDraft(data) {
    const ts = nowIso();
    const name = str(data.name, 120);
    const hospitalId = str(data.hospitalId || '', 80);
    const hospitalName = str(data.hospitalName || '', 80);
    const payload = JSON.stringify(data.payload ?? {});
    let id = data.id ? String(data.id) : '';
    const exists = id ? one(this.db, 'SELECT id FROM allowance_drafts WHERE id = ?', [id]) : null;
    if (exists) {
      this.db.run(
        'UPDATE allowance_drafts SET name = ?, hospital_id = ?, hospital_name = ?, payload = ?, updated_at = ? WHERE id = ?',
        [name, hospitalId, hospitalName, payload, ts, id],
      );
    } else {
      id = 'd_' + crypto.randomUUID();
      this.db.run(
        'INSERT INTO allowance_drafts (id, name, hospital_id, hospital_name, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, name, hospitalId, hospitalName, payload, ts, ts],
      );
    }
    return this.getAllowanceDraft(id);
  }

  deleteAllowanceDraft(id) {
    const before = this.getAllowanceDraft(id);
    this.db.run('DELETE FROM allowance_drafts WHERE id = ?', [id]);
    return before;
  }
}