// 醫院與品項的搜尋排序：前綴命中優先，再用最近使用排序

function compareHospitalCode(a, b) {
  const ca = String(a.code || '').trim();
  const cb = String(b.code || '').trim();
  if (ca && !cb) return -1;
  if (!ca && cb) return 1;
  const byCode = ca.localeCompare(cb, 'zh-Hant', { numeric: true, sensitivity: 'base' });
  if (byCode) return byCode;
  return String(a.name || '').localeCompare(String(b.name || ''), 'zh-Hant');
}

export function rankHospitals(hospitals, query, limit = 12) {
  const q = String(query ?? '').trim().toLowerCase();
  const matched = q
    ? hospitals.filter((h) => [h.name, h.code, h.note].some((v) => String(v || '').toLowerCase().includes(q)))
    : hospitals.slice();
  matched.sort(compareHospitalCode);
  return matched.slice(0, limit);
}

export function rankItems(items, query, limit = 60) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return items.slice(0, limit);
  const scored = [];
  for (const it of items) {
    const model = (it.model || '').toLowerCase();
    const name = (it.name || '').toLowerCase();
    let rank = -1;
    if (model === q) rank = 0;
    else if (name === q) rank = 1;
    else if (model.startsWith(q)) rank = 2;
    else if (name.startsWith(q)) rank = 3;
    else if (model.includes(q) || name.includes(q)) rank = 4;
    if (rank >= 0) scored.push({ it, rank });
  }
  scored.sort(
    (a, b) =>
      a.rank - b.rank ||
      String(a.it.model || '').localeCompare(String(b.it.model || ''), 'zh-Hant') ||
      String(a.it.name || '').localeCompare(String(b.it.name || ''), 'zh-Hant'),
  );
  return scored.slice(0, limit).map((x) => x.it);
}

export function isImeComposing(event) {
  return Boolean(event.isComposing || event.keyCode === 229);
}