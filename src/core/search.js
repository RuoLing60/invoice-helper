// 醫院與品項的搜尋排序：前綴命中優先，再用最近使用排序

export function rankHospitals(hospitals, query, limit = 12) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return hospitals.slice(0, limit);
  const scored = [];
  for (const h of hospitals) {
    const name = (h.name || '').toLowerCase();
    const code = (h.code || '').toLowerCase();
    const note = (h.note || '').toLowerCase();
    let rank = -1;
    if (name === q || code === q) rank = 0;
    else if (name.startsWith(q) || code.startsWith(q)) rank = 1;
    else if (name.includes(q) || code.includes(q)) rank = 2;
    else if (note.includes(q)) rank = 3;
    if (rank >= 0) scored.push({ h, rank });
  }
  scored.sort(
    (a, b) =>
      a.rank - b.rank ||
      String(b.h.lastUsedAt || '').localeCompare(String(a.h.lastUsedAt || '')) ||
      String(a.h.name).localeCompare(String(b.h.name), 'zh-Hant'),
  );
  return scored.slice(0, limit).map((x) => x.h);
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