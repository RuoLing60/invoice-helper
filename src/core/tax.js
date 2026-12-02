// 發票稅額試算（與參考工具相同的四捨五入規則）

export const TAX_RATE = 0.05;

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const round0 = (n) => Math.round(Number(n) + Number.EPSILON);

function sum(arr) {
  return arr.reduce((a, b) => a + b, 0);
}

// 把 target 依 weights 比例分成整數，總和保證等於 target（最大餘數法）
export function allocate(weights, target) {
  const totalWeight = sum(weights);
  if (totalWeight <= 0 || target <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => (w / totalWeight) * target);
  const out = exact.map((v) => Math.floor(v));
  let rest = target - sum(out);
  const order = exact
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac);
  let k = 0;
  while (rest > 0) {
    out[order[k % order.length].i] += 1;
    rest -= 1;
    k += 1;
  }
  return out;
}

/**
 * rows: [{ qty, price }]
 * mode: '2' 二聯式（價格含稅） | '3' 三聯式
 * priceMode: 'excl' 未稅 | 'incl' 含稅（僅三聯式有意義）
 */
export function computeInvoice(rows, mode, priceMode = 'excl', taxOverride = null) {
  const override = taxOverride === null || taxOverride === undefined || taxOverride === '' || !Number.isFinite(Number(taxOverride))
    ? null
    : Math.max(0, Math.round(Number(taxOverride)));
  const clean = rows.map((r) => ({
    qty: num(r.qty),
    price: num(r.price),
  }));
  const raw = clean.map((r) => r.qty * r.price);
  const amountRounded = raw.map((v) => round0(v));

  if (mode === '3' && priceMode === 'incl') {
    const total = sum(amountRounded);
    const autoTax = round0((total / (1 + TAX_RATE)) * TAX_RATE);
    const tax = override === null ? autoTax : Math.min(override, total);
    const sales = total - tax;
    const amounts = allocate(amountRounded, sales);
    const lines = clean.map((r, i) => ({
      ...r,
      amount: amounts[i],
      unitPrice: r.qty ? Math.round((amounts[i] / r.qty) * 100) / 100 : r.price,
    }));
    return { mode, priceMode, lines, sales, tax, total, override: override !== null, overflow: total > 999999999 };
  }

  if (mode === '3') {
    const lines = clean.map((r, i) => ({
      ...r,
      amount: amountRounded[i],
      unitPrice: r.price,
    }));
    const sales = sum(lines.map((l) => l.amount));
    const tax = override === null ? round0(sales * TAX_RATE) : override;
    const total = sales + tax;
    return { mode, priceMode, lines, sales, tax, total, override: override !== null, overflow: total > 999999999 };
  }

  // 二聯式：單價與總計都是含稅，稅額只做資訊顯示
  const lines = clean.map((r, i) => ({
    ...r,
    amount: amountRounded[i],
    unitPrice: r.price,
  }));
  const total = sum(lines.map((l) => l.amount));
  const autoTax = round0((total / (1 + TAX_RATE)) * TAX_RATE);
  const tax = override === null ? autoTax : Math.min(override, total);
  const sales = total - tax;
  return { mode, priceMode: 'incl', lines, sales, tax, total, overflow: total > 999999999 };
}