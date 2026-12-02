// 中文大寫金額（發票上的 9 個格子）

export const DIGITS = '零壹貳參肆伍陸柒捌玖';
export const UNITS = ['億', '仟', '佰', '拾', '萬', '仟', '佰', '拾', '元'];
export const MAX_AMOUNT = 999999999;

export function uppercaseCells(total) {
  const n = Math.floor(Number(total) || 0);
  if (n < 0 || n > MAX_AMOUNT) return null;
  if (n === 0) return Array(9).fill('');
  const s = String(n);
  const cells = Array(9 - s.length).fill('');
  for (const ch of s) cells.push(DIGITS[Number(ch)]);
  return cells;
}

export function uppercaseText(total) {
  const cells = uppercaseCells(total);
  if (!cells) return '';
  return cells.map((c, i) => (c === '' ? '' : c + UNITS[i])).join('');
}