// 醫院與品項的搜尋排序：前綴命中優先，再用最近使用排序

export function rankHospitals(hospitals, query, limit = 12) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return hospitals.slice(0, limit);
  const scored = [];
  for (const h of hospitals) {
    const short = (h.shortName || '').toLowerCase();
    const title = (h.title || '').toLowerCase();
    const tax = (h.taxId || '').toLowerCase();
    const addr = (h.address || '').toLowerCase();
    let rank = -1;
    if (tax === q) rank = 0;
    else if (short.startsWith(q)) rank = 1;
    else if (title.startsWith(q)) rank = 2;
    else if (short.includes(q)) rank = 3;
    else if (title.includes(q)) rank = 4;
    else if (tax.includes(q)) rank = 5;
    else if (addr.includes(q)) rank = 6;
    if (rank >= 0) scored.push({ h, rank });
  }
  scored.sort(
    (a, b) =>
      a.rank - b.rank ||
      String(b.h.lastUsedAt || '').localeCompare(String(a.h.lastUsedAt || '')) ||
      String(a.h.shortName).localeCompare(String(b.h.shortName), 'zh-Hant'),
  );
  return scored.slice(0, limit).map((x) => x.h);
}

export function rankItems(items, query, limit = 60) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return items.slice(0, limit);
  const scored = [];
  for (const it of items) {
    const name = (it.name || '').toLowerCase();
    let rank = -1;
    if (name === q) rank = 0;
    else if (name.startsWith(q)) rank = 1;
    else if (name.includes(q)) rank = 2;
    if (rank >= 0) scored.push({ it, rank });
  }
  scored.sort(
    (a, b) =>
      a.rank - b.rank ||
      String(b.it.lastUsedAt || '').localeCompare(String(a.it.lastUsedAt || '')) ||
      b.it.useCount - a.it.useCount ||
      String(a.it.name).localeCompare(String(b.it.name), 'zh-Hant'),
  );
  return scored.slice(0, limit).map((x) => x.it);
}

export function isImeComposing(event) {
  return Boolean(event.isComposing || event.keyCode === 229);
}
