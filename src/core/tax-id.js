// 統一編號檢查（加權 1,2,1,2,1,2,4,1，乘積位數相加後除以 5）

const WEIGHTS = [1, 2, 1, 2, 1, 2, 4, 1];

export function normalizeTaxId(value) {
  return String(value ?? '').replace(/\D/g, '').slice(0, 8);
}

export function checkTaxId(value) {
  const b = normalizeTaxId(value);
  if (b.length !== 8) {
    return { ok: false, code: 'length', message: b.length ? `還差 ${8 - b.length} 位數字。` : '請輸入 8 位數字。' };
  }
  let sum = 0;
  for (let i = 0; i < 8; i += 1) {
    const p = Number(b[i]) * WEIGHTS[i];
    sum += Math.floor(p / 10) + (p % 10);
  }
  const ok = sum % 5 === 0 || (b[6] === '7' && (sum + 1) % 5 === 0);
  return {
    ok,
    code: ok ? 'ok' : 'checksum',
    message: ok ? '格式正確（只檢查號碼規則，不代表公司一定存在）。' : '這組號碼不符合統編檢查規則，請再和買方確認。',
  };
}
