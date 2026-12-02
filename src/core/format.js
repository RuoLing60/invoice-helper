// 數字格式與價格換算

export function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function parseMoney(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const s = String(value ?? '').replace(/[,\s]/g, '').replace(/^NT\$?/i, '');
  if (s === '' || s === '-' || s === '.') return null;
  if (!/^-?\d*(\.\d*)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function formatInt(n) {
  const v = Math.round(Number(n) || 0);
  return v.toLocaleString('zh-TW');
}

export function formatPrice(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '0';
  if (Number.isInteger(v)) return v.toLocaleString('zh-TW');
  return v.toLocaleString('zh-TW', { maximumFractionDigits: 2 });
}

export function formatQty(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '1';
  if (Number.isInteger(v)) return String(v);
  return String(Math.round(v * 100) / 100);
}

export function toInputNumber(n) {
  if (!Number.isFinite(Number(n))) return '';
  return String(Math.round(Number(n) * 100) / 100).replace(/\.0$/, '');
}

// 價格記憶：含稅 <-> 未稅
export function convertPrice(price, from, to) {
  const p = Number(price);
  if (!Number.isFinite(p) || from === to) return p;
  if (from === 'incl' && to === 'excl') return round2(p / 1.05);
  return round2(p * 1.05);
}
