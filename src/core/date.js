// 民國年、雙月份別與發票日期

const CN_MONTH = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];

export function rocYear(date = new Date()) {
  return date.getFullYear() - 1911;
}

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function periodMonths(date = new Date()) {
  const m = date.getMonth() + 1;
  const start = m % 2 === 1 ? m : m - 1;
  return `${CN_MONTH[start]}、${CN_MONTH[start + 1]}月份`;
}

export function invoiceDate(date = new Date()) {
  return {
    year: rocYear(date),
    month: date.getMonth() + 1,
    day: date.getDate(),
    month2: pad2(date.getMonth() + 1),
    day2: pad2(date.getDate()),
    period: periodMonths(date),
  };
}
