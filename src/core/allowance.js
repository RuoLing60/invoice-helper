// 折讓單金額換算：固定應稅 5%，全部以整數元四捨五入
export const ALLOWANCE_TAX_RATE = 0.05;

export function wholeYuan(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n);
}

export function calcFromExcl(exclValue) {
  const excl = wholeYuan(exclValue);
  const tax = Math.round(excl * ALLOWANCE_TAX_RATE);
  return { excl, tax, gross: excl + tax };
}

export function calcFromTax(exclValue, taxValue) {
  const excl = wholeYuan(exclValue);
  const tax = wholeYuan(taxValue);
  return { excl, tax, gross: excl + tax };
}

export function calcFromGross(grossValue) {
  const gross = wholeYuan(grossValue);
  const excl = Math.round(gross / (1 + ALLOWANCE_TAX_RATE));
  return { excl, tax: gross - excl, gross };
}

export function sumAllowance(rows = []) {
  return rows.reduce(
    (sum, row) => ({
      excl: sum.excl + wholeYuan(row.excl),
      tax: sum.tax + wholeYuan(row.tax),
      gross: sum.gross + wholeYuan(row.gross),
    }),
    { excl: 0, tax: 0, gross: 0 },
  );
}
// 進階合約折讓：依「售價 × 數量 × 比例」算含稅折讓，再換算未稅與稅額
export function calcContractAllowance(priceValue, qtyValue, ratePercent, basis = 'incl') {
  const price = Number(priceValue);
  const qty = Number(qtyValue);
  const rate = Number(ratePercent);
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(rate) || rate < 0) {
    return { excl: 0, tax: 0, gross: 0 };
  }
  if (basis === 'excl') {
    const baseExcl = price / (1 + ALLOWANCE_TAX_RATE);
    const excl = Math.round(baseExcl * qty * (rate / 100));
    return calcFromExcl(excl);
  }
  const gross = Math.round(price * qty * (rate / 100));
  return calcFromGross(gross);
}
// 手動折讓：數量增減時，依新舊數量比例放大／縮小該列目前的金額，再依最後編輯的欄位重算
export function scaleAllowanceForQty(row, oldQty, newQty) {
  const prev = Number(oldQty) > 0 ? Number(oldQty) : 1;
  const next = Number(newQty) > 0 ? Number(newQty) : 1;
  const ratio = next / prev;
  const excl = wholeYuan(row?.excl);
  const tax = wholeYuan(row?.tax);
  const gross = wholeYuan(row?.gross);
  if (!excl && !tax && !gross) return { excl: 0, tax: 0, gross: 0 };
  const basis = row?.amountBasis;
  if (basis === 'excl') return calcFromExcl(Math.round(excl * ratio));
  if (basis === 'tax') return calcFromTax(Math.round(excl * ratio), Math.round(tax * ratio));
  return calcFromGross(Math.round(gross * ratio));
}
